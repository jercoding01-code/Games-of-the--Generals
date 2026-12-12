import { randomBytes } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  DEFAULT_COLORS,
  DEFAULT_FLAGS,
  EMOTE_COOLDOWN_MS,
  EMOTE_TEXT,
  REJOIN_WINDOW_MS,
  applyMove,
  cancelGame,
  concede,
  createGame,
  forfeit,
  isColorId,
  isEmoteId,
  isFlagId,
  other,
  pickDistinctColor,
  validateSetup,
  viewFor,
  type ColorId,
  type FlagId,
  type GameState,
  type Placement,
  type Player,
  type TurnTimerOption,
} from '@generals/engine';
import {
  generateRoomCode,
  isValidSquare,
  normalizeRoomCode,
  sanitizeNickname,
  validateColorId,
  validateFlagId,
  validateTurnSeconds,
  type ClientToServerEvents,
  type RoomPhase,
  type ServerToClientEvents,
} from './protocol.js';

export interface RoomManagerOptions {
  rejoinWindowMs?: number;
  doubleDisconnectGraceMs?: number;
  emoteCooldownMs?: number;
  idleCleanupMs?: number;
  /** Test hook: overrides positive turnSeconds durations in milliseconds (0 still disables timers). */
  turnDurationMsOverride?: number;
  rng?: () => number;
  onMatchStarted?: (info: { mode: 'online'; roomCode: string; matchId: number }) => void;
  onMatchEnded?: (info: {
    mode: 'online';
    roomCode: string;
    matchId: number;
    moveCount: number;
    reason: string;
  }) => void;
}

interface SeatState {
  seat: Player;
  nickname: string;
  flagId: FlagId;
  colorId: ColorId;
  rejoinToken: string;
  socketId: string | null;
  connected: boolean;
  reconnectDeadline: number | null;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
  lastEmoteAt: number;
}

interface Room {
  roomCode: string;
  matchId: number;
  turnSeconds: TurnTimerOption;
  phase: RoomPhase;
  players: [SeatState, SeatState | null];
  setups: [Placement[] | null, Placement[] | null];
  game: GameState | null;
  turnTimer: ReturnType<typeof setTimeout> | null;
  turnDeadline: number | null;
  doubleDisconnectTimer: ReturnType<typeof setTimeout> | null;
  idleCleanupTimer: ReturnType<typeof setTimeout> | null;
  rematchVotes: [boolean, boolean];
}

export type TypedServer = Server<ClientToServerEvents, ServerToClientEvents>;
export type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

export class RoomManager {
  private readonly io: TypedServer;
  private readonly rooms = new Map<string, Room>();
  private readonly socketMembership = new Map<string, { roomCode: string; seat: Player }>();
  private readonly rejoinWindowMs: number;
  private readonly doubleDisconnectGraceMs: number;
  private readonly emoteCooldownMs: number;
  private readonly idleCleanupMs: number;
  private readonly turnDurationMsOverride: number | undefined;
  private readonly rng: () => number;
  private readonly onMatchStarted?: RoomManagerOptions['onMatchStarted'];
  private readonly onMatchEnded?: RoomManagerOptions['onMatchEnded'];

  constructor(io: TypedServer, options: RoomManagerOptions = {}) {
    this.io = io;
    this.rejoinWindowMs = options.rejoinWindowMs ?? REJOIN_WINDOW_MS;
    this.doubleDisconnectGraceMs = options.doubleDisconnectGraceMs ?? Math.min(this.rejoinWindowMs, 30_000);
    this.emoteCooldownMs = options.emoteCooldownMs ?? EMOTE_COOLDOWN_MS;
    this.idleCleanupMs = options.idleCleanupMs ?? 15 * 60_000;
    this.turnDurationMsOverride = options.turnDurationMsOverride;
    this.rng = options.rng ?? Math.random;
    this.onMatchStarted = options.onMatchStarted;
    this.onMatchEnded = options.onMatchEnded;
  }

  public activeCount(): number {
    return this.rooms.size;
  }

  public attachSocket(socket: TypedSocket): void {
    socket.on('room:create', (payload) => this.handleCreate(socket, payload));
    socket.on('room:join', (payload) => this.handleJoin(socket, payload));
    socket.on('room:flag', (payload) => this.handleFlagChange(socket, payload));
    socket.on('room:color', (payload) => this.handleColorChange(socket, payload));
    socket.on('room:leave', (payload) => this.handleLeave(socket, payload));
    socket.on('setup:submit', (payload) => this.handleSetupSubmit(socket, payload));
    socket.on('move', (payload) => this.handleMove(socket, payload));
    socket.on('concede', (payload) => this.handleConcede(socket, payload));
    socket.on('emote', (payload) => this.handleEmote(socket, payload));
    socket.on('rejoin', (payload) => this.handleRejoin(socket, payload));
    socket.on('match:rematch', (payload) => this.handleRematch(socket, payload));
    socket.on('disconnect', () => this.handleDisconnect(socket));
  }

  public dispose(): void {
    for (const room of this.rooms.values()) {
      this.clearAllTimers(room);
    }
    this.rooms.clear();
    this.socketMembership.clear();
  }

  private emitError(socket: TypedSocket, code: string, message: string): void {
    socket.emit('error', { code, message });
  }

  private emitToSeat<K extends keyof ServerToClientEvents>(
    seat: SeatState | null,
    event: K,
    ...args: Parameters<ServerToClientEvents[K]>
  ): void {
    if (!seat || !seat.connected || !seat.socketId) return;
    this.io.to(seat.socketId).emit(event, ...args);
  }

  private createUniqueCode(): string {
    for (let i = 0; i < 20; i++) {
      const code = generateRoomCode(this.rng);
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Failed to generate unique room code.');
  }

  private detachSocketFromPriorRoom(socket: TypedSocket): void {
    const prior = this.socketMembership.get(socket.id);
    if (!prior) return;
    this.socketMembership.delete(socket.id);
    const room = this.rooms.get(prior.roomCode);
    if (!room) return;

    const seat = room.players[prior.seat];
    if (seat && seat.socketId === socket.id) {
      seat.socketId = null;
      seat.connected = false;
      if (room.phase === 'waiting') {
        this.deleteRoom(room);
      } else if (room.phase === 'over') {
        this.scheduleIdleCleanupIfEmpty(room);
      } else {
        this.startDisconnectCountdown(room, prior.seat);
      }
    }
  }

  private handleCreate(
    socket: TypedSocket,
    payload: { nickname?: unknown; turnSeconds?: unknown; flagId?: unknown; colorId?: unknown } | undefined,
  ): void {
    this.detachSocketFromPriorRoom(socket);

    const roomCode = this.createUniqueCode();
    const nickname = sanitizeNickname(payload?.nickname, 'Player 1');
    const flagId = validateFlagId(payload?.flagId, DEFAULT_FLAGS[0]);
    const colorId = validateColorId(payload?.colorId, DEFAULT_COLORS[0]);
    const turnSeconds = validateTurnSeconds(payload?.turnSeconds);
    const rejoinToken = randomBytes(16).toString('hex');

    const seat0: SeatState = {
      seat: 0,
      nickname,
      flagId,
      colorId,
      rejoinToken,
      socketId: socket.id,
      connected: true,
      reconnectDeadline: null,
      disconnectTimer: null,
      lastEmoteAt: 0,
    };

    const room: Room = {
      roomCode,
      matchId: 1,
      turnSeconds,
      phase: 'waiting',
      players: [seat0, null],
      setups: [null, null],
      game: null,
      turnTimer: null,
      turnDeadline: null,
      doubleDisconnectTimer: null,
      idleCleanupTimer: null,
      rematchVotes: [false, false],
    };

    this.rooms.set(roomCode, room);
    this.socketMembership.set(socket.id, { roomCode, seat: 0 });

    socket.emit('room:created', {
      roomCode,
      matchId: room.matchId,
      seat: 0,
      rejoinToken,
      turnSeconds,
      nickname,
      flagId,
      colorId,
    });
  }

  private handleJoin(
    socket: TypedSocket,
    payload: { roomCode: unknown; nickname?: unknown; flagId?: unknown; colorId?: unknown } | undefined,
  ): void {
    const code = normalizeRoomCode(payload?.roomCode);
    if (!code) {
      this.emitError(socket, 'INVALID_ROOM_CODE', 'Enter a valid 6-character room code.');
      return;
    }

    const room = this.rooms.get(code);
    if (!room) {
      this.emitError(socket, 'ROOM_NOT_FOUND', 'Room not found. Check the code and try again.');
      return;
    }

    if (room.players[1] !== null) {
      this.emitError(socket, 'ROOM_FULL', 'That room already has two players.');
      return;
    }

    if (room.phase !== 'waiting') {
      this.emitError(socket, 'ROOM_UNAVAILABLE', 'That room is no longer accepting new players.');
      return;
    }

    this.detachSocketFromPriorRoom(socket);

    const nickname = sanitizeNickname(payload?.nickname, 'Player 2');
    const flagId = validateFlagId(payload?.flagId, DEFAULT_FLAGS[1]);
    const preferredColor = validateColorId(payload?.colorId, DEFAULT_COLORS[1]);
    const colorId = pickDistinctColor(preferredColor, room.players[0].colorId);
    const rejoinToken = randomBytes(16).toString('hex');

    const seat1: SeatState = {
      seat: 1,
      nickname,
      flagId,
      colorId,
      rejoinToken,
      socketId: socket.id,
      connected: true,
      reconnectDeadline: null,
      disconnectTimer: null,
      lastEmoteAt: 0,
    };

    room.players[1] = seat1;
    room.phase = 'setup';
    this.socketMembership.set(socket.id, { roomCode: code, seat: 1 });

    socket.emit('room:joined', {
      roomCode: code,
      matchId: room.matchId,
      seat: 1,
      rejoinToken,
      turnSeconds: room.turnSeconds,
      phase: room.phase,
      players: [room.players[0].nickname, seat1.nickname],
      flags: [room.players[0].flagId, seat1.flagId],
      colors: [room.players[0].colorId, seat1.colorId],
      ready: [false, false],
    });

    this.emitToSeat(room.players[0], 'match:found', {
      roomCode: code,
      matchId: room.matchId,
      opponentNickname: seat1.nickname,
      opponentFlag: seat1.flagId,
      opponentColor: seat1.colorId,
    });
    this.emitToSeat(seat1, 'match:found', {
      roomCode: code,
      matchId: room.matchId,
      opponentNickname: room.players[0].nickname,
      opponentFlag: room.players[0].flagId,
      opponentColor: room.players[0].colorId,
    });

    this.broadcastSetupStatus(room);
  }

  private handleFlagChange(
    socket: TypedSocket,
    payload: { roomCode: unknown; flagId: unknown } | undefined,
  ): void {
    const ctx = this.getRoomAndSeat(socket, payload?.roomCode);
    if (!ctx) return;

    const { room, seatState } = ctx;
    if (room.phase !== 'waiting' && room.phase !== 'setup') {
      this.emitError(socket, 'WRONG_PHASE', 'Flags can only be changed before the match starts.');
      return;
    }

    if (!isFlagId(payload?.flagId)) {
      this.emitError(socket, 'INVALID_FLAG', 'Choose a valid flag.');
      return;
    }

    seatState.flagId = payload.flagId;
    const flags: [FlagId, FlagId | null] = [
      room.players[0].flagId,
      room.players[1]?.flagId ?? null,
    ];
    this.emitToSeat(room.players[0], 'room:flags', { roomCode: room.roomCode, flags });
    this.emitToSeat(room.players[1], 'room:flags', { roomCode: room.roomCode, flags });
  }

  private handleColorChange(
    socket: TypedSocket,
    payload: { roomCode: unknown; colorId: unknown } | undefined,
  ): void {
    const ctx = this.getRoomAndSeat(socket, payload?.roomCode);
    if (!ctx) return;

    const { room, seat, seatState } = ctx;
    if (room.phase !== 'waiting' && room.phase !== 'setup') {
      this.emitError(socket, 'WRONG_PHASE', 'Colors can only be changed before the match starts.');
      return;
    }

    if (!isColorId(payload?.colorId)) {
      this.emitError(socket, 'INVALID_COLOR', 'Choose a valid military color.');
      return;
    }

    const opp = room.players[other(seat)];
    if (opp && opp.colorId === payload.colorId) {
      this.emitError(socket, 'COLOR_TAKEN', 'Your opponent is already using that color. Pick another.');
      return;
    }

    seatState.colorId = payload.colorId;
    const colors: [ColorId, ColorId | null] = [
      room.players[0].colorId,
      room.players[1]?.colorId ?? null,
    ];
    this.emitToSeat(room.players[0], 'room:colors', { roomCode: room.roomCode, colors });
    this.emitToSeat(room.players[1], 'room:colors', { roomCode: room.roomCode, colors });
  }

  private getRoomAndSeat(
    socket: TypedSocket,
    rawRoomCode: unknown,
  ): { room: Room; seat: Player; seatState: SeatState } | null {
    const membership = this.socketMembership.get(socket.id);
    if (!membership) {
      this.emitError(socket, 'NOT_IN_ROOM', 'You are not connected to a room.');
      return null;
    }

    const code = normalizeRoomCode(rawRoomCode);
    if (!code || code !== membership.roomCode) {
      this.emitError(socket, 'ROOM_MISMATCH', 'Room code does not match your active room.');
      return null;
    }

    const room = this.rooms.get(code);
    if (!room) {
      this.emitError(socket, 'ROOM_NOT_FOUND', 'Room no longer exists.');
      return null;
    }

    const seatState = room.players[membership.seat];
    if (!seatState || seatState.socketId !== socket.id) {
      this.emitError(socket, 'SEAT_MISMATCH', 'Your session is no longer active on this seat.');
      return null;
    }

    return { room, seat: membership.seat, seatState };
  }

  private handleLeave(socket: TypedSocket, payload: { roomCode: unknown } | undefined): void {
    const ctx = this.getRoomAndSeat(socket, payload?.roomCode);
    if (!ctx) {
      this.detachSocketFromPriorRoom(socket);
      return;
    }

    const { room, seat, seatState } = ctx;
    this.socketMembership.delete(socket.id);
    seatState.socketId = null;
    seatState.connected = false;

    if (room.phase === 'waiting') {
      this.deleteRoom(room);
      return;
    }

    if (room.phase === 'setup') {
      this.cancelActiveRoom(room);
      return;
    }

    if (room.phase === 'playing') {
      // Explicit leave while playing acts like disconnect countdown so opponent isn't surprised
      // unless they explicitly conceded.
      this.startDisconnectCountdown(room, seat);
      return;
    }

    this.scheduleIdleCleanupIfEmpty(room);
  }

  private handleSetupSubmit(
    socket: TypedSocket,
    payload: { roomCode: unknown; placements: unknown } | undefined,
  ): void {
    const ctx = this.getRoomAndSeat(socket, payload?.roomCode);
    if (!ctx) return;

    const { room, seat } = ctx;
    if (room.phase !== 'setup') {
      this.emitError(socket, 'WRONG_PHASE', 'Setup is not active.');
      return;
    }
    if (room.setups[seat]) {
      this.emitError(socket, 'ALREADY_LOCKED', 'Your army is already locked in.');
      return;
    }

    const placements = payload?.placements as Placement[];
    const err = validateSetup(seat, placements);
    if (err) {
      this.emitError(socket, 'INVALID_SETUP', err);
      return;
    }

    room.setups[seat] = placements.map((p) => ({ row: p.row, col: p.col, rank: p.rank }));
    this.broadcastSetupStatus(room);

    if (room.setups[0] && room.setups[1]) {
      const first: Player = this.rng() < 0.5 ? 0 : 1;
      room.game = createGame(room.setups[0], room.setups[1], first, this.rng);
      room.phase = 'playing';
      this.resetTurnTimer(room);
      this.broadcastMatchState(room);
      this.onMatchStarted?.({ mode: 'online', roomCode: room.roomCode, matchId: room.matchId });
    }
  }

  private handleMove(
    socket: TypedSocket,
    payload: { roomCode: unknown; from: unknown; to: unknown } | undefined,
  ): void {
    const ctx = this.getRoomAndSeat(socket, payload?.roomCode);
    if (!ctx) return;

    const { room, seat } = ctx;
    if (room.phase !== 'playing' || !room.game || room.game.over) {
      this.emitError(socket, 'WRONG_PHASE', 'The match is not currently active.');
      return;
    }

    if (room.game.turn !== seat) {
      this.emitError(socket, 'NOT_YOUR_TURN', 'Wait for your opponent to move.');
      return;
    }

    if (!isValidSquare(payload?.from) || !isValidSquare(payload?.to)) {
      this.emitError(socket, 'ILLEGAL_MOVE', 'Invalid board coordinates.');
      return;
    }

    try {
      room.game = applyMove(room.game, payload.from, payload.to);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Illegal move.';
      this.emitError(socket, 'ILLEGAL_MOVE', msg);
      return;
    }

    if (room.game.over) {
      this.finishMatch(room);
    } else {
      this.resetTurnTimer(room);
      this.broadcastMatchState(room);
    }
  }

  private handleConcede(socket: TypedSocket, payload: { roomCode: unknown } | undefined): void {
    const ctx = this.getRoomAndSeat(socket, payload?.roomCode);
    if (!ctx) return;

    const { room, seat } = ctx;
    if (room.phase !== 'playing' || !room.game || room.game.over) {
      this.emitError(socket, 'GAME_OVER', 'The match is already over.');
      return;
    }

    room.game = concede(room.game, seat);
    this.finishMatch(room);
  }

  private handleEmote(
    socket: TypedSocket,
    payload: { roomCode: unknown; emoteId: unknown } | undefined,
  ): void {
    const ctx = this.getRoomAndSeat(socket, payload?.roomCode);
    if (!ctx) return;

    const { room, seat, seatState } = ctx;
    if (!isEmoteId(payload?.emoteId)) {
      this.emitError(socket, 'INVALID_EMOTE', 'Only preset messages are allowed.');
      return;
    }

    const now = Date.now();
    if (now - seatState.lastEmoteAt < this.emoteCooldownMs) {
      this.emitError(socket, 'RATE_LIMIT', 'Wait a moment before sending another message.');
      return;
    }

    seatState.lastEmoteAt = now;
    const msg = {
      fromSeat: seat,
      emoteId: payload.emoteId,
      text: EMOTE_TEXT[payload.emoteId],
      sentAt: now,
    };

    this.emitToSeat(room.players[0], 'emote', msg);
    this.emitToSeat(room.players[1], 'emote', msg);
  }

  private handleRematch(socket: TypedSocket, payload: { roomCode: unknown } | undefined): void {
    const ctx = this.getRoomAndSeat(socket, payload?.roomCode);
    if (!ctx) return;

    const { room, seat } = ctx;
    if (room.phase !== 'over' || !room.players[1]) {
      this.emitError(socket, 'WRONG_PHASE', 'Rematch is only available after a match ends.');
      return;
    }

    if (room.game?.reason === 'cancelled') {
      this.emitError(socket, 'ROOM_UNAVAILABLE', 'This room has been cancelled. Create a new room.');
      return;
    }

    room.rematchVotes[seat] = true;
    const votes: [boolean, boolean] = [...room.rematchVotes];
    this.emitToSeat(room.players[0], 'rematch:status', { votes });
    this.emitToSeat(room.players[1], 'rematch:status', { votes });

    if (room.rematchVotes[0] && room.rematchVotes[1]) {
      room.matchId += 1;
      room.phase = 'setup';
      room.setups = [null, null];
      room.game = null;
      room.turnDeadline = null;
      room.rematchVotes = [false, false];
      this.clearTurnTimer(room);
      this.broadcastSetupStatus(room);
    }
  }

  private handleRejoin(
    socket: TypedSocket,
    payload: { roomCode: unknown; rejoinToken: unknown } | undefined,
  ): void {
    const code = normalizeRoomCode(payload?.roomCode);
    const token = typeof payload?.rejoinToken === 'string' ? payload.rejoinToken.trim() : '';
    if (!code || !token) {
      this.emitError(socket, 'REJOIN_FAILED', 'Missing room code or rejoin token.');
      return;
    }

    const room = this.rooms.get(code);
    if (!room) {
      this.emitError(socket, 'REJOIN_FAILED', 'Room expired or no longer exists.');
      return;
    }

    const seatIndex = room.players.findIndex((p) => p?.rejoinToken === token);
    if (seatIndex !== 0 && seatIndex !== 1) {
      this.emitError(socket, 'REJOIN_FAILED', 'Invalid rejoin token.');
      return;
    }

    const seat = seatIndex as Player;
    const seatState = room.players[seat]!;

    // Detach caller from any other room first.
    const prior = this.socketMembership.get(socket.id);
    if (prior && (prior.roomCode !== code || prior.seat !== seat)) {
      this.detachSocketFromPriorRoom(socket);
    }

    // If an old socket ID was still mapped to this seat, remove it.
    if (seatState.socketId && seatState.socketId !== socket.id) {
      this.socketMembership.delete(seatState.socketId);
    }

    if (seatState.disconnectTimer) {
      clearTimeout(seatState.disconnectTimer);
      seatState.disconnectTimer = null;
    }
    if (room.doubleDisconnectTimer) {
      clearTimeout(room.doubleDisconnectTimer);
      room.doubleDisconnectTimer = null;
    }
    if (room.idleCleanupTimer) {
      clearTimeout(room.idleCleanupTimer);
      room.idleCleanupTimer = null;
    }

    seatState.socketId = socket.id;
    seatState.connected = true;
    seatState.reconnectDeadline = null;
    this.socketMembership.set(socket.id, { roomCode: code, seat });

    const opp = room.players[other(seat)];
    this.emitToSeat(opp, 'opponent:status', {
      connected: true,
      reconnectDeadline: null,
    });

    socket.emit('room:joined', {
      roomCode: code,
      matchId: room.matchId,
      seat,
      rejoinToken: seatState.rejoinToken,
      turnSeconds: room.turnSeconds,
      phase: room.phase,
      players: [room.players[0].nickname, room.players[1]?.nickname ?? null],
      flags: [room.players[0].flagId, room.players[1]?.flagId ?? null],
      colors: [room.players[0].colorId, room.players[1]?.colorId ?? null],
      ready: [Boolean(room.setups[0]), Boolean(room.setups[1])],
    });

    if (opp && !opp.connected && opp.reconnectDeadline) {
      socket.emit('opponent:status', {
        connected: false,
        reconnectDeadline: opp.reconnectDeadline,
      });
    }

    if (room.phase === 'setup') {
      socket.emit('setup:status', {
        roomCode: code,
        matchId: room.matchId,
        ready: [Boolean(room.setups[0]), Boolean(room.setups[1])],
        ownPlacements: room.setups[seat] ? [...room.setups[seat]!] : undefined,
      });
    } else if (room.game) {
      const view = viewFor(room.game, seat);
      socket.emit('match:state', {
        roomCode: code,
        matchId: room.matchId,
        seat,
        phase: room.phase,
        turnSeconds: room.turnSeconds,
        turnDeadline: room.turnDeadline,
        players: [room.players[0].nickname, room.players[1]?.nickname ?? 'Player 2'],
        flags: [room.players[0].flagId, room.players[1]?.flagId ?? DEFAULT_FLAGS[1]],
        colors: [
          room.players[0].colorId,
          room.players[1]?.colorId ?? pickDistinctColor(DEFAULT_COLORS[1], room.players[0].colorId),
        ],
        view,
      });
      if (room.phase === 'over' && room.game.reason) {
        socket.emit('match:end', {
          roomCode: code,
          matchId: room.matchId,
          winner: room.game.winner,
          reason: room.game.reason,
          view: room.game.reason === 'cancelled' ? null : view,
        });
      }
    }
  }

  private handleDisconnect(socket: TypedSocket): void {
    const membership = this.socketMembership.get(socket.id);
    if (!membership) return;
    this.socketMembership.delete(socket.id);

    const room = this.rooms.get(membership.roomCode);
    if (!room) return;

    const seatState = room.players[membership.seat];
    if (!seatState || seatState.socketId !== socket.id) return;

    seatState.socketId = null;
    seatState.connected = false;

    if (room.phase === 'waiting') {
      this.deleteRoom(room);
      return;
    }

    if (room.phase === 'over') {
      this.scheduleIdleCleanupIfEmpty(room);
      return;
    }

    this.startDisconnectCountdown(room, membership.seat);
  }

  private startDisconnectCountdown(room: Room, seat: Player): void {
    const seatState = room.players[seat];
    if (!seatState) return;

    const deadline = Date.now() + this.rejoinWindowMs;
    seatState.reconnectDeadline = deadline;

    if (seatState.disconnectTimer) clearTimeout(seatState.disconnectTimer);
    seatState.disconnectTimer = setTimeout(() => {
      seatState.disconnectTimer = null;
      if (seatState.connected) return;
      if (room.phase === 'playing' && room.game && !room.game.over) {
        room.game = forfeit(room.game, seat, 'disconnect');
        this.finishMatch(room);
      } else if (room.phase === 'setup') {
        this.cancelActiveRoom(room);
      }
    }, this.rejoinWindowMs);

    const opp = room.players[other(seat)];
    this.emitToSeat(opp, 'opponent:status', {
      connected: false,
      reconnectDeadline: deadline,
    });

    if (!room.players[0].connected && room.players[1] && !room.players[1].connected) {
      if (room.doubleDisconnectTimer) clearTimeout(room.doubleDisconnectTimer);
      room.doubleDisconnectTimer = setTimeout(() => {
        room.doubleDisconnectTimer = null;
        if (!room.players[0].connected && room.players[1] && !room.players[1].connected) {
          this.cancelActiveRoom(room);
        }
      }, this.doubleDisconnectGraceMs);
    }
  }

  private resetTurnTimer(room: Room): void {
    this.clearTurnTimer(room);
    if (room.phase !== 'playing' || !room.game || room.game.over || room.turnSeconds <= 0) {
      room.turnDeadline = null;
      return;
    }

    const ms = this.turnDurationMsOverride ?? room.turnSeconds * 1000;
    room.turnDeadline = Date.now() + ms;
    const expectedTurn = room.game.turn;
    const expectedMoveCount = room.game.moveCount;

    room.turnTimer = setTimeout(() => {
      room.turnTimer = null;
      if (
        room.phase !== 'playing' ||
        !room.game ||
        room.game.over ||
        room.game.turn !== expectedTurn ||
        room.game.moveCount !== expectedMoveCount
      ) {
        return;
      }
      room.game = forfeit(room.game, expectedTurn, 'timeout');
      this.finishMatch(room);
    }, ms);
  }

  private clearTurnTimer(room: Room): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    room.turnDeadline = null;
  }

  private clearAllTimers(room: Room): void {
    this.clearTurnTimer(room);
    if (room.doubleDisconnectTimer) {
      clearTimeout(room.doubleDisconnectTimer);
      room.doubleDisconnectTimer = null;
    }
    if (room.idleCleanupTimer) {
      clearTimeout(room.idleCleanupTimer);
      room.idleCleanupTimer = null;
    }
    for (const p of room.players) {
      if (p?.disconnectTimer) {
        clearTimeout(p.disconnectTimer);
        p.disconnectTimer = null;
      }
    }
  }

  private deleteRoom(room: Room): void {
    this.clearAllTimers(room);
    for (const p of room.players) {
      if (p?.socketId) this.socketMembership.delete(p.socketId);
    }
    this.rooms.delete(room.roomCode);
  }

  private scheduleIdleCleanupIfEmpty(room: Room): void {
    const anyConnected = room.players.some((p) => p?.connected);
    if (anyConnected) return;
    if (room.idleCleanupTimer) clearTimeout(room.idleCleanupTimer);
    room.idleCleanupTimer = setTimeout(() => {
      if (!room.players.some((p) => p?.connected)) {
        this.deleteRoom(room);
      }
    }, this.idleCleanupMs);
  }

  private cancelActiveRoom(room: Room): void {
    this.clearAllTimers(room);
    if (room.game && !room.game.over) {
      room.game = cancelGame(room.game);
    }
    room.phase = 'over';

    for (const seat of [0, 1] as const) {
      const p = room.players[seat];
      if (!p) continue;
      this.emitToSeat(p, 'match:end', {
        roomCode: room.roomCode,
        matchId: room.matchId,
        winner: null,
        reason: 'cancelled',
        view: null,
      });
    }

    this.scheduleIdleCleanupIfEmpty(room);
  }

  private finishMatch(room: Room): void {
    this.clearAllTimers(room);
    room.phase = 'over';
    room.rematchVotes = [false, false];

    const game = room.game;
    if (!game || !game.reason) return;

    this.broadcastMatchState(room);

    for (const seat of [0, 1] as const) {
      const p = room.players[seat];
      if (!p) continue;
      this.emitToSeat(p, 'match:end', {
        roomCode: room.roomCode,
        matchId: room.matchId,
        winner: game.winner,
        reason: game.reason,
        view: game.reason === 'cancelled' ? null : viewFor(game, seat),
      });
    }

    this.scheduleIdleCleanupIfEmpty(room);

    if (game.reason !== 'cancelled') {
      this.onMatchEnded?.({
        mode: 'online',
        roomCode: room.roomCode,
        matchId: room.matchId,
        moveCount: game.moveCount,
        reason: game.reason,
      });
    }
  }

  private broadcastSetupStatus(room: Room): void {
    const ready: [boolean, boolean] = [Boolean(room.setups[0]), Boolean(room.setups[1])];
    for (const seat of [0, 1] as const) {
      const p = room.players[seat];
      this.emitToSeat(p, 'setup:status', {
        roomCode: room.roomCode,
        matchId: room.matchId,
        ready,
        ownPlacements: room.setups[seat] ? [...room.setups[seat]!] : undefined,
      });
    }
  }

  private broadcastMatchState(room: Room): void {
    const game = room.game;
    if (!game) return;
    const names: [string, string] = [
      room.players[0].nickname,
      room.players[1]?.nickname ?? 'Player 2',
    ];
    const flags: [FlagId, FlagId] = [
      room.players[0].flagId,
      room.players[1]?.flagId ?? DEFAULT_FLAGS[1],
    ];
    const colors: [ColorId, ColorId] = [
      room.players[0].colorId,
      room.players[1]?.colorId ?? pickDistinctColor(DEFAULT_COLORS[1], room.players[0].colorId),
    ];
    for (const seat of [0, 1] as const) {
      const p = room.players[seat];
      if (!p) continue;
      this.emitToSeat(p, 'match:state', {
        roomCode: room.roomCode,
        matchId: room.matchId,
        seat,
        phase: room.phase,
        turnSeconds: room.turnSeconds,
        turnDeadline: room.turnDeadline,
        players: names,
        flags,
        colors,
        view: viewFor(game, seat),
      });
    }
  }
}
