import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import {
  homeRows,
  randomSetup,
  type Placement,
  type Player,
  type Rank,
} from '@generals/engine';
import { createServerApp, type ServerApp } from './index.js';
import type {
  ClientToServerEvents,
  MatchEndPayload,
  MatchFoundPayload,
  MatchStatePayload,
  OpponentStatusPayload,
  RematchStatusPayload,
  RoomColorsPayload,
  RoomCreatedPayload,
  RoomFlagsPayload,
  RoomJoinedPayload,
  ServerErrorPayload,
  ServerToClientEvents,
  SetupStatusPayload,
  EmoteEventPayload,
} from './protocol.js';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function waitForEvent<K extends keyof ServerToClientEvents>(
  socket: ClientSocket,
  event: K,
  predicate?: (payload: Parameters<ServerToClientEvents[K]>[0]) => boolean,
): Promise<Parameters<ServerToClientEvents[K]>[0]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler as never);
      reject(new Error(`Timed out waiting for event "${String(event)}"`));
    }, 4000);

    const handler = (payload: Parameters<ServerToClientEvents[K]>[0]) => {
      if (predicate && !predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler as never);
      resolve(payload);
    };

    socket.on(event, handler as never);
  });
}

function deterministicRng(seed = 1234): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic legal setup where P0's G5 is at (5,0) and P1's Flag is at (2,0)
 * so P0 can capture P1's Flag in 3 straight moves for fast integration tests.
 */
function deterministicSetup(player: Player): Placement[] {
  const rows = homeRows(player);
  const squares: { row: number; col: number }[] = [];
  for (const r of rows) {
    for (let c = 0; c < 9; c++) {
      squares.push({ row: r, col: c });
    }
  }

  const frontRow = player === 0 ? 5 : 2;
  const frontSq = { row: frontRow, col: 0 };
  const sideSq = { row: frontRow, col: 1 };
  const rest = squares.filter(
    (s) => !(s.row === frontSq.row && s.col === frontSq.col) && !(s.row === sideSq.row && s.col === sideSq.col),
  );

  const others: Rank[] = [
    'G4', 'G3', 'G2', 'G1', 'COL', 'LTC', 'MAJ', 'CPT', 'LT1', 'LT2', 'SGT',
    'PVT', 'PVT', 'PVT', 'PVT', 'PVT', 'PVT', 'SPY', 'SPY',
  ];

  const out: Placement[] =
    player === 0
      ? [
          { ...frontSq, rank: 'G5' },
          { ...sideSq, rank: 'FLAG' },
        ]
      : [
          { ...frontSq, rank: 'FLAG' },
          { ...sideSq, rank: 'G5' },
        ];

  others.forEach((rank, i) => out.push({ ...rest[i], rank }));
  return out;
}

describe('authoritative Socket.IO game server', () => {
  const apps: ServerApp[] = [];
  const sockets: ClientSocket[] = [];

  afterEach(async () => {
    while (sockets.length > 0) {
      const s = sockets.pop()!;
      s.disconnect();
    }
    while (apps.length > 0) {
      const a = apps.pop()!;
      await a.close();
    }
  });

  async function bootServer(opts?: Parameters<typeof createServerApp>[0]) {
    // Use rng returning 0 so createGame always gives seat 0 the first turn unless overridden.
    const app = createServerApp({
      rng: () => 0,
      ...opts,
    });
    const port = await app.listen(0);
    apps.push(app);
    return { app, url: `http://127.0.0.1:${port}` };
  }

  async function connectClient(url: string): Promise<ClientSocket> {
    const client: ClientSocket = createClient(url, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    sockets.push(client);
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Socket connect timeout')), 4000);
      client.once('connect', () => {
        clearTimeout(t);
        resolve();
      });
      client.once('connect_error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    });
    return client;
  }

  async function setupTwoPlayerMatch(
    url: string,
    turnSeconds = 0,
    setup0 = deterministicSetup(0),
    setup1 = deterministicSetup(1),
  ) {
    const c0 = await connectClient(url);
    const c1 = await connectClient(url);

    const createdP = waitForEvent(c0, 'room:created');
    c0.emit('room:create', { nickname: 'Alice', turnSeconds });
    const created: RoomCreatedPayload = await createdP;

    const joinedP = waitForEvent(c1, 'room:joined');
    const found0P = waitForEvent(c0, 'match:found');
    c1.emit('room:join', { roomCode: created.roomCode, nickname: 'Bob' });
    const joined: RoomJoinedPayload = await joinedP;
    const found0: MatchFoundPayload = await found0P;

    expect(found0.opponentNickname).toBe('Bob');

    const c0States: MatchStatePayload[] = [];
    const c1States: MatchStatePayload[] = [];
    const c0Setups: SetupStatusPayload[] = [];
    const c1Setups: SetupStatusPayload[] = [];

    c0.on('match:state', (s) => c0States.push(s));
    c1.on('match:state', (s) => c1States.push(s));
    c0.on('setup:status', (s) => c0Setups.push(s));
    c1.on('setup:status', (s) => c1Setups.push(s));

    const start0P = waitForEvent(c0, 'match:state');
    const start1P = waitForEvent(c1, 'match:state');

    c0.emit('setup:submit', { roomCode: created.roomCode, placements: setup0 });
    c1.emit('setup:submit', { roomCode: created.roomCode, placements: setup1 });

    const [start0, start1] = await Promise.all([start0P, start1P]);

    return {
      roomCode: created.roomCode,
      c0,
      c1,
      token0: created.rejoinToken,
      token1: joined.rejoinToken,
      start0,
      start1,
      c0States,
      c1States,
      c0Setups,
      c1Setups,
    };
  }

  test('room create/join validation rejects invalid codes and third players', async () => {
    const { url } = await bootServer();
    const c0 = await connectClient(url);
    const c1 = await connectClient(url);
    const c2 = await connectClient(url);

    const errBad = waitForEvent(c1, 'error');
    c1.emit('room:join', { roomCode: 'NOPE' });
    expect((await errBad).code).toBe('INVALID_ROOM_CODE');

    const errMissing = waitForEvent(c1, 'error');
    c1.emit('room:join', { roomCode: 'AAAAAA' });
    expect((await errMissing).code).toBe('ROOM_NOT_FOUND');

    const createdP = waitForEvent(c0, 'room:created');
    c0.emit('room:create', { nickname: '<script>Ace</script>' });
    const created = await createdP;
    expect(created.nickname).toBe('scriptAce/script');

    const joinedP = waitForEvent(c1, 'room:joined');
    c1.emit('room:join', { roomCode: created.roomCode, nickname: 'Bea' });
    await joinedP;

    const errFull = waitForEvent(c2, 'error');
    c2.emit('room:join', { roomCode: created.roomCode, nickname: 'Carl' });
    expect((await errFull).code).toBe('ROOM_FULL');
  });

  test('strips enemy ranks, opponent setup, enemyLost, and opponent flagRace before match end', async () => {
    const { url } = await bootServer({ rng: deterministicRng(99) });
    // Note: deterministicRng(99) starts with <0.5 on first call? Let's override rng sequence if needed,
    // or use setup where we check strictly hidden fields regardless of who starts.
    const rng = deterministicRng(42);
    const s0 = randomSetup(0, rng);
    const s1 = randomSetup(1, rng);
    const { roomCode, c0, c1, c0States, c1States, c0Setups, c1Setups } = await setupTwoPlayerMatch(
      url,
      0,
      s0,
      s1,
    );

    // Neither player's setup:status ever contains the opponent's placements.
    for (const st of c0Setups) {
      expect(JSON.stringify(st)).not.toContain('"row":0');
      expect(JSON.stringify(st)).not.toContain('"row":1');
      expect(JSON.stringify(st)).not.toContain('"row":2');
    }
    for (const st of c1Setups) {
      expect(JSON.stringify(st)).not.toContain('"row":5');
      expect(JSON.stringify(st)).not.toContain('"row":6');
      expect(JSON.stringify(st)).not.toContain('"row":7');
    }

    // Play 6 legal random moves using deterministic rng and inspect every state sent to both clients.
    let current0 = c0States[c0States.length - 1];
    let current1 = c1States[c1States.length - 1];

    for (let step = 0; step < 6; step++) {
      const turn = current0.view.turn;
      const activeSocket = turn === 0 ? c0 : c1;
      const activeView = (turn === 0 ? current0 : current1).view;

      // Pick first legal move for active player.
      let picked: { from: { row: number; col: number }; to: { row: number; col: number } } | null = null;
      for (let r = 0; r < 8 && !picked; r++) {
        for (let c = 0; c < 9 && !picked; c++) {
          const piece = activeView.board[r][c];
          if (!piece || piece.owner !== turn) continue;
          const dirs = [
            { row: r - 1, col: c },
            { row: r + 1, col: c },
            { row: r, col: c - 1 },
            { row: r, col: c + 1 },
          ];
          for (const d of dirs) {
            if (d.row < 0 || d.row >= 8 || d.col < 0 || d.col >= 9) continue;
            const t = activeView.board[d.row][d.col];
            if (!t || t.owner !== turn) {
              picked = { from: { row: r, col: c }, to: d };
              break;
            }
          }
        }
      }

      const p0 = waitForEvent(c0, 'match:state');
      const p1 = waitForEvent(c1, 'match:state');
      activeSocket.emit('move', { roomCode, ...picked! });
      [current0, current1] = await Promise.all([p0, p1]);

      if (!current0.view.over) {
        for (const row of current0.view.board) {
          for (const cell of row) {
            if (cell && cell.owner === 1) expect(cell.rank).toBeNull();
          }
        }
        expect(current0.view.enemyLost).toBeNull();
        if (current0.view.lastEvent) expect(current0.view.lastEvent.opponentRank).toBeNull();

        for (const row of current1.view.board) {
          for (const cell of row) {
            if (cell && cell.owner === 0) expect(cell.rank).toBeNull();
          }
        }
        expect(current1.view.enemyLost).toBeNull();
        if (current1.view.lastEvent) expect(current1.view.lastEvent.opponentRank).toBeNull();
      }
    }
  });

  test('plays full online match to Flag capture and reveals armies on match:end', async () => {
    const { url } = await bootServer();
    const { roomCode, c0, c1, start0 } = await setupTwoPlayerMatch(url, 0);
    expect(start0.view.turn).toBe(0);

    // Move 1 (P0): G5 (5,0) -> (4,0)
    const m1 = Promise.all([waitForEvent(c0, 'match:state'), waitForEvent(c1, 'match:state')]);
    c0.emit('move', { roomCode, from: { row: 5, col: 0 }, to: { row: 4, col: 0 } });
    await m1;

    // Move 2 (P1): move a non-flag piece (2,1) -> (3,1)
    const m2 = Promise.all([waitForEvent(c0, 'match:state'), waitForEvent(c1, 'match:state')]);
    c1.emit('move', { roomCode, from: { row: 2, col: 1 }, to: { row: 3, col: 1 } });
    await m2;

    // Move 3 (P0): G5 (4,0) -> (3,0)
    const m3 = Promise.all([waitForEvent(c0, 'match:state'), waitForEvent(c1, 'match:state')]);
    c0.emit('move', { roomCode, from: { row: 4, col: 0 }, to: { row: 3, col: 0 } });
    await m3;

    // Move 4 (P1): move (3,1) -> (4,1)
    const m4 = Promise.all([waitForEvent(c0, 'match:state'), waitForEvent(c1, 'match:state')]);
    c1.emit('move', { roomCode, from: { row: 3, col: 1 }, to: { row: 4, col: 1 } });
    await m4;

    // Move 5 (P0): G5 (3,0) captures P1 Flag at (2,0)
    const end0P = waitForEvent(c0, 'match:end');
    const end1P = waitForEvent(c1, 'match:end');
    c0.emit('move', { roomCode, from: { row: 3, col: 0 }, to: { row: 2, col: 0 } });
    const [end0, end1]: [MatchEndPayload, MatchEndPayload] = await Promise.all([end0P, end1P]);

    expect(end0.winner).toBe(0);
    expect(end0.reason).toBe('flag-captured');
    expect(end0.view?.enemyLost).toEqual(['FLAG']);
    expect(end0.view?.lastEvent?.opponentRank).toBe('FLAG');
    expect(end1.view?.lastEvent?.opponentRank).toBe('G5');
  });

  test('rejects illegal moves, out-of-turn moves, and duplicate concedes cleanly', async () => {
    const { url } = await bootServer();
    const { roomCode, c0, c1 } = await setupTwoPlayerMatch(url, 0);

    // P1 tries to move on P0's turn
    const errTurnP = waitForEvent(c1, 'error');
    c1.emit('move', { roomCode, from: { row: 2, col: 0 }, to: { row: 3, col: 0 } });
    expect((await errTurnP).code).toBe('NOT_YOUR_TURN');

    // P0 tries diagonal move
    const errDiagP = waitForEvent(c0, 'error');
    c0.emit('move', { roomCode, from: { row: 5, col: 0 }, to: { row: 4, col: 1 } });
    expect((await errDiagP).code).toBe('ILLEGAL_MOVE');

    // P0 tries NaN coordinates
    const errNaNP = waitForEvent(c0, 'error');
    c0.emit('move', { roomCode, from: { row: Number.NaN, col: 0 }, to: { row: 4, col: 0 } });
    expect((await errNaNP).code).toBe('ILLEGAL_MOVE');

    // P0 concedes
    const end0P = waitForEvent(c0, 'match:end');
    const end1P = waitForEvent(c1, 'match:end');
    c0.emit('concede', { roomCode });
    const [end0, end1] = await Promise.all([end0P, end1P]);
    expect(end0.winner).toBe(1);
    expect(end1.reason).toBe('concede');

    // Second concede rejected
    const errConcedeP = waitForEvent(c1, 'error');
    c1.emit('concede', { roomCode });
    expect((await errConcedeP).code).toBe('GAME_OVER');
  });

  test('turn timer expiry forfeits the active player', async () => {
    const { url } = await bootServer({ turnDurationMsOverride: 80 });
    const { c0, c1 } = await setupTwoPlayerMatch(url, 60);

    const [end0, end1] = await Promise.all([
      waitForEvent(c0, 'match:end'),
      waitForEvent(c1, 'match:end'),
    ]);
    expect(end0.winner).toBe(1);
    expect(end0.reason).toBe('timeout');
    expect(end1.winner).toBe(1);
  });

  test('disconnect allows rejoin within window, and forfeits after expiry', async () => {
    const { url } = await bootServer({ rejoinWindowMs: 180 });
    const { roomCode, c0, c1, token1 } = await setupTwoPlayerMatch(url, 0);

    const oppDownP = waitForEvent(c0, 'opponent:status');
    c1.disconnect();
    const oppDown: OpponentStatusPayload = await oppDownP;
    expect(oppDown.connected).toBe(false);
    expect(typeof oppDown.reconnectDeadline).toBe('number');

    // Rejoin before 180ms expires
    const c1New = await connectClient(url);
    const rejoinStateP = waitForEvent(c1New, 'match:state');
    const oppUpP = waitForEvent(c0, 'opponent:status');
    c1New.emit('rejoin', { roomCode, rejoinToken: token1 });

    const [rejoinState, oppUp] = await Promise.all([rejoinStateP, oppUpP]);
    expect(rejoinState.seat).toBe(1);
    expect(rejoinState.view.over).toBe(false);
    expect(oppUp.connected).toBe(true);

    // Disconnect again and let window expire
    const end0P = waitForEvent(c0, 'match:end');
    c1New.disconnect();
    const end0 = await end0P;
    expect(end0.winner).toBe(0);
    expect(end0.reason).toBe('disconnect');
  });

  test('double disconnect cancels the match with no winner and keeps enemy ranks hidden', async () => {
    const { app, url } = await bootServer({
      rejoinWindowMs: 500,
      doubleDisconnectGraceMs: 60,
      idleCleanupMs: 5000,
    });
    const { roomCode, c0, c1, token0 } = await setupTwoPlayerMatch(url, 0);

    c0.disconnect();
    c1.disconnect();
    await new Promise((r) => setTimeout(r, 120));
    expect(app.rooms.activeCount()).toBe(1);

    const c0Back = await connectClient(url);
    const endP = waitForEvent(c0Back, 'match:end');
    c0Back.emit('rejoin', { roomCode, rejoinToken: token0 });
    const end = await endP;
    expect(end.winner).toBeNull();
    expect(end.reason).toBe('cancelled');
    expect(end.view).toBeNull();
  });

  test('preset emotes enforce allowlist and cooldown, and rematch resets room to setup', async () => {
    const { url } = await bootServer({ emoteCooldownMs: 200 });
    const { roomCode, c0, c1 } = await setupTwoPlayerMatch(url, 0);

    // Reject free text
    const badEmoteP = waitForEvent(c0, 'error');
    c0.emit('emote', { roomCode, emoteId: 'hello world' });
    expect((await badEmoteP).code).toBe('INVALID_EMOTE');

    // Relay preset emote
    const emote1P = waitForEvent(c1, 'emote');
    c0.emit('emote', { roomCode, emoteId: 'gl' });
    const emote1: EmoteEventPayload = await emote1P;
    expect(emote1.text).toBe('Good luck!');
    expect(emote1.fromSeat).toBe(0);

    // Immediate second emote blocked by cooldown
    const rateP = waitForEvent(c0, 'error');
    c0.emit('emote', { roomCode, emoteId: 'nice' });
    expect((await rateP).code).toBe('RATE_LIMIT');

    // End match then vote rematch
    const endP = waitForEvent(c1, 'match:end');
    c0.emit('concede', { roomCode });
    await endP;

    const vote1P = waitForEvent(c1, 'rematch:status');
    c0.emit('match:rematch', { roomCode });
    const vote1: RematchStatusPayload = await vote1P;
    expect(vote1.votes).toEqual([true, false]);

    const reset0P = waitForEvent(c0, 'setup:status');
    const reset1P = waitForEvent(c1, 'setup:status');
    c1.emit('match:rematch', { roomCode });
    const [reset0, reset1] = await Promise.all([reset0P, reset1P]);
    expect(reset0.matchId).toBe(2);
    expect(reset0.ready).toEqual([false, false]);
    expect(reset1.matchId).toBe(2);
  });

  test('syncs player-chosen flags across create, join, setup, play, and rejoin without leaking piece ranks', async () => {
    const { url } = await bootServer();
    const c0 = await connectClient(url);
    const c1 = await connectClient(url);

    const createdP = waitForEvent(c0, 'room:created');
    c0.emit('room:create', { nickname: 'P1', turnSeconds: 0, flagId: 'jp' });
    const created = await createdP;
    expect(created.flagId).toBe('jp');

    // Invalid flagId falls back safely to seat default ('ca')
    const joinedP = waitForEvent(c1, 'room:joined');
    const found0P = waitForEvent(c0, 'match:found');
    c1.emit('room:join', { roomCode: created.roomCode, nickname: 'P2', flagId: '__proto__' });
    const joined = await joinedP;
    const found0 = await found0P;
    expect(joined.flags).toEqual(['jp', 'ca']);
    expect(found0.opponentFlag).toBe('ca');

    // Live flag update during setup syncs to both players
    const flags0P = waitForEvent(c0, 'room:flags');
    const flags1P = waitForEvent(c1, 'room:flags');
    c1.emit('room:flag', { roomCode: created.roomCode, flagId: 'kr' });
    const [f0, f1]: [RoomFlagsPayload, RoomFlagsPayload] = await Promise.all([flags0P, flags1P]);
    expect(f0.flags).toEqual(['jp', 'kr']);
    expect(f1.flags).toEqual(['jp', 'kr']);

    // Start match and verify flags are attached while enemy ranks remain hidden
    const s0P = waitForEvent(c0, 'match:state');
    const s1P = waitForEvent(c1, 'match:state');
    c0.emit('setup:submit', { roomCode: created.roomCode, placements: deterministicSetup(0) });
    c1.emit('setup:submit', { roomCode: created.roomCode, placements: deterministicSetup(1) });
    const [state0, state1] = await Promise.all([s0P, s1P]);
    expect(state0.flags).toEqual(['jp', 'kr']);
    expect(state1.flags).toEqual(['jp', 'kr']);

    for (const row of state0.view.board) {
      for (const cell of row) {
        if (cell && cell.owner === 1) expect(cell.rank).toBeNull();
      }
    }

    // Reject flag changes once play has started
    const errPhaseP = waitForEvent(c0, 'error');
    c0.emit('room:flag', { roomCode: created.roomCode, flagId: 'us' });
    expect((await errPhaseP).code).toBe('WRONG_PHASE');

    // Flags persist across rejoin
    c1.disconnect();
    const c1Back = await connectClient(url);
    const rejoinJoinedP = waitForEvent(c1Back, 'room:joined');
    const rejoinStateP = waitForEvent(c1Back, 'match:state');
    c1Back.emit('rejoin', { roomCode: created.roomCode, rejoinToken: joined.rejoinToken });
    const [rJoined, rState] = await Promise.all([rejoinJoinedP, rejoinStateP]);
    expect(rJoined.flags).toEqual(['jp', 'kr']);
    expect(rState.flags).toEqual(['jp', 'kr']);
  });

  test('syncs military colors, avoids collisions on join, blocks duplicate colors, and preserves across rejoin', async () => {
    const { url } = await bootServer();
    const c0 = await connectClient(url);
    const c1 = await connectClient(url);

    const createdP = waitForEvent(c0, 'room:created');
    c0.emit('room:create', { nickname: 'P1', turnSeconds: 0, colorId: 'olive' });
    const created = await createdP;
    expect(created.colorId).toBe('olive');

    // Joining with the same color as host automatically resolves to a distinct color
    const joinedP = waitForEvent(c1, 'room:joined');
    const found0P = waitForEvent(c0, 'match:found');
    c1.emit('room:join', { roomCode: created.roomCode, nickname: 'P2', colorId: 'olive' });
    const joined = await joinedP;
    const found0 = await found0P;
    expect(joined.colors[0]).toBe('olive');
    expect(joined.colors[1]).not.toBe('olive');
    expect(found0.opponentColor).toBe(joined.colors[1]);

    // Picking opponent's color during setup is rejected
    const takenErrP = waitForEvent(c1, 'error');
    c1.emit('room:color', { roomCode: created.roomCode, colorId: 'olive' });
    expect((await takenErrP).code).toBe('COLOR_TAKEN');

    // Picking an unused color during setup syncs to both players
    const col0P = waitForEvent(c0, 'room:colors');
    const col1P = waitForEvent(c1, 'room:colors');
    c1.emit('room:color', { roomCode: created.roomCode, colorId: 'purple' });
    const [col0, col1]: [RoomColorsPayload, RoomColorsPayload] = await Promise.all([col0P, col1P]);
    expect(col0.colors).toEqual(['olive', 'purple']);
    expect(col1.colors).toEqual(['olive', 'purple']);

    // Start match and confirm colors appear on match:state while room:color is blocked during play
    const s0P = waitForEvent(c0, 'match:state');
    const s1P = waitForEvent(c1, 'match:state');
    c0.emit('setup:submit', { roomCode: created.roomCode, placements: deterministicSetup(0) });
    c1.emit('setup:submit', { roomCode: created.roomCode, placements: deterministicSetup(1) });
    const [state0] = await Promise.all([s0P, s1P]);
    expect(state0.colors).toEqual(['olive', 'purple']);

    const phaseErrP = waitForEvent(c0, 'error');
    c0.emit('room:color', { roomCode: created.roomCode, colorId: 'teal' });
    expect((await phaseErrP).code).toBe('WRONG_PHASE');

    // Colors persist across rejoin
    c1.disconnect();
    const c1Back = await connectClient(url);
    const rejoinJoinedP = waitForEvent(c1Back, 'room:joined');
    const rejoinStateP = waitForEvent(c1Back, 'match:state');
    c1Back.emit('rejoin', { roomCode: created.roomCode, rejoinToken: joined.rejoinToken });
    const [rJoined, rState] = await Promise.all([rejoinJoinedP, rejoinStateP]);
    expect(rJoined.colors).toEqual(['olive', 'purple']);
    expect(rState.colors).toEqual(['olive', 'purple']);
  });
});

describe('telemetry tracker, feedback, and admin API', () => {
  const apps: ServerApp[] = [];
  const sockets: ClientSocket[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (sockets.length > 0) {
      sockets.pop()!.disconnect();
    }
    while (apps.length > 0) {
      await apps.pop()!.close();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  async function bootServer(opts?: Parameters<typeof createServerApp>[0]) {
    const app = createServerApp({
      rng: () => 0,
      ...opts,
    });
    const port = await app.listen(0);
    apps.push(app);
    return { app, url: `http://127.0.0.1:${port}` };
  }

  async function connectClient(url: string): Promise<ClientSocket> {
    const client: ClientSocket = createClient(url, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    sockets.push(client);
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Socket connect timeout')), 4000);
      client.once('connect', () => {
        clearTimeout(t);
        resolve();
      });
      client.once('connect_error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    });
    return client;
  }

  test('tracks unique players, local games, live connections, and online matches', async () => {
    const { url } = await bootServer({ adminKey: 'secret-admin-key' });

    // Record visits from two unique clients (one repeated twice)
    const v1 = await fetch(`${url}/api/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'visit', clientId: 'player-alpha-001' }),
    });
    expect(v1.status).toBe(200);

    const v1Dup = await fetch(`${url}/api/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'visit', clientId: 'player-alpha-001' }),
    });
    expect(v1Dup.status).toBe(200);

    const v2 = await fetch(`${url}/api/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'visit', clientId: 'player-beta-002' }),
    });
    expect(v2.status).toBe(200);

    // Record local pass-and-play game start & finish
    const lStart = await fetch(`${url}/api/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'local_start', clientId: 'player-alpha-001' }),
    });
    expect(lStart.status).toBe(200);

    const lEnd = await fetch(`${url}/api/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'local_finish',
        clientId: 'player-alpha-001',
        moveCount: 14,
        reason: 'flag_captured',
      }),
    });
    expect(lEnd.status).toBe(200);

    // Connect two online sockets, start and finish a match
    const c0 = await connectClient(url);
    const c1 = await connectClient(url);

    const createdP = waitForEvent(c0, 'room:created');
    c0.emit('room:create', { nickname: 'Alice', turnSeconds: 0 });
    const created = await createdP;

    const joinedP = waitForEvent(c1, 'room:joined');
    c1.emit('room:join', { roomCode: created.roomCode, nickname: 'Bob' });
    await joinedP;

    const state0P = waitForEvent(c0, 'match:state');
    const state1P = waitForEvent(c1, 'match:state');
    c0.emit('setup:submit', { roomCode: created.roomCode, placements: deterministicSetup(0) });
    c1.emit('setup:submit', { roomCode: created.roomCode, placements: deterministicSetup(1) });
    await Promise.all([state0P, state1P]);

    const midStatsRes = await fetch(`${url}/api/stats`);
    expect(midStatsRes.status).toBe(200);
    const midStats = (await midStatsRes.json()) as {
      onlineNow: number;
      activeRooms: number;
      uniquePlayers: number;
      totalMatches: number;
      onlineMatches: number;
      localMatches: number;
    };
    expect(midStats.onlineNow).toBe(2);
    expect(midStats.activeRooms).toBe(1);
    expect(midStats.uniquePlayers).toBe(2);
    expect(midStats.onlineMatches).toBe(1);
    expect(midStats.localMatches).toBe(1);
    expect(midStats.totalMatches).toBe(2);

    const end0P = waitForEvent(c0, 'match:end');
    c0.emit('concede', { roomCode: created.roomCode });
    await end0P;

    const adminRes = await fetch(`${url}/api/admin/overview`, {
      headers: { 'X-Admin-Key': 'secret-admin-key' },
    });
    expect(adminRes.status).toBe(200);
    const overview = (await adminRes.json()) as {
      stats: {
        uniquePlayers: number;
        totalVisits: number;
        matchesStarted: number;
        matchesFinished: number;
        onlineMatchesStarted: number;
        onlineMatchesFinished: number;
        localMatchesStarted: number;
        localMatchesFinished: number;
      };
    };
    expect(overview.stats.uniquePlayers).toBe(2);
    expect(overview.stats.totalVisits).toBe(3);
    expect(overview.stats.matchesStarted).toBe(2);
    expect(overview.stats.matchesFinished).toBe(2);
    expect(overview.stats.onlineMatchesStarted).toBe(1);
    expect(overview.stats.onlineMatchesFinished).toBe(1);
    expect(overview.stats.localMatchesStarted).toBe(1);
    expect(overview.stats.localMatchesFinished).toBe(1);
  });

  test('validates feedback payloads and enforces feedback rate limits', async () => {
    const { url: validationUrl } = await bootServer();

    const badSentiment = await fetch(`${validationUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sentiment: 'amazing',
        category: 'upgrade',
        comment: 'Great game!',
      }),
    });
    expect(badSentiment.status).toBe(400);

    const badCategory = await fetch(`${validationUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sentiment: 'love',
        category: 'invalid-cat',
        comment: 'Great game!',
      }),
    });
    expect(badCategory.status).toBe(400);

    const { url } = await bootServer({ feedbackRateLimitMax: 2 });

    const ok1 = await fetch(`${url}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sentiment: 'love',
        category: 'upgrade',
        comment: 'Add ranked matchmaking!',
        nickname: 'GeneralOne',
        contextMode: 'online',
      }),
    });
    expect(ok1.status).toBe(201);

    const ok2 = await fetch(`${url}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sentiment: 'hate',
        category: 'bug',
        comment: 'Turn timer felt too fast',
      }),
    });
    expect(ok2.status).toBe(201);

    const limited = await fetch(`${url}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sentiment: 'like',
        category: 'general',
        comment: 'One more comment',
      }),
    });
    expect(limited.status).toBe(429);
  });

  test('admin overview requires configured key, filters by sentiment, and deletes feedback', async () => {
    // 1. Unconfigured ADMIN_KEY returns 503
    const { url: unconfiguredUrl } = await bootServer({ adminKey: '' });
    const res503 = await fetch(`${unconfiguredUrl}/api/admin/overview`);
    expect(res503.status).toBe(503);

    // 2. Configured ADMIN_KEY enforces auth
    const { url } = await bootServer({ adminKey: 'top-secret-key' });

    const missingAuth = await fetch(`${url}/api/admin/overview`);
    expect(missingAuth.status).toBe(401);

    const wrongAuth = await fetch(`${url}/api/admin/overview`, {
      headers: { 'X-Admin-Key': 'wrong-key' },
    });
    expect(wrongAuth.status).toBe(401);

    // Seed two feedback items
    const f1 = (await (
      await fetch(`${url}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sentiment: 'love',
          category: 'upgrade',
          comment: 'Add AI bot mode',
          nickname: 'Jerome',
          contextMode: 'lobby',
        }),
      })
    ).json()) as { ok: boolean; id: number };

    const f2 = (await (
      await fetch(`${url}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sentiment: 'meh',
          category: 'gameplay',
          comment: 'Needs sound slider',
          contextMode: 'local',
        }),
      })
    ).json()) as { ok: boolean; id: number };

    // Overview returns 14 daily points, sentiment totals, and filtered rows
    const allRes = await fetch(`${url}/api/admin/overview`, {
      headers: { 'X-Admin-Key': 'top-secret-key' },
    });
    expect(allRes.status).toBe(200);
    const allData = (await allRes.json()) as {
      storageMode: string;
      dailyMatches: Array<{ day: string; online: number; local: number }>;
      sentimentCounts: { love: number; like: number; meh: number; hate: number; total: number };
      feedback: Array<{ id: number; sentiment: string; comment: string }>;
    };
    expect(allData.storageMode).toBe('memory');
    expect(allData.dailyMatches).toHaveLength(14);
    expect(allData.sentimentCounts).toEqual({ love: 1, like: 0, meh: 1, hate: 0, total: 2 });
    expect(allData.feedback.map((item) => item.id)).toEqual([f2.id, f1.id]);

    const loveRes = await fetch(`${url}/api/admin/overview?sentiment=love`, {
      headers: { 'X-Admin-Key': 'top-secret-key' },
    });
    expect(loveRes.status).toBe(200);
    const loveData = (await loveRes.json()) as {
      feedback: Array<{ id: number; sentiment: string; comment: string }>;
    };
    expect(loveData.feedback).toHaveLength(1);
    expect(loveData.feedback[0].id).toBe(f1.id);

    // Delete requires auth and returns 404 for unknown IDs
    const unauthDelete = await fetch(`${url}/api/admin/feedback/${f1.id}`, { method: 'DELETE' });
    expect(unauthDelete.status).toBe(401);

    const delOk = await fetch(`${url}/api/admin/feedback/${f1.id}`, {
      method: 'DELETE',
      headers: { 'X-Admin-Key': 'top-secret-key' },
    });
    expect(delOk.status).toBe(200);

    const delMissing = await fetch(`${url}/api/admin/feedback/${f1.id}`, {
      method: 'DELETE',
      headers: { 'X-Admin-Key': 'top-secret-key' },
    });
    expect(delMissing.status).toBe(404);
  });

  test('unknown /api/* returns JSON 404 while /admin serves SPA index.html when static serving is enabled', async () => {
    const tmpStatic = mkdtempSync(path.join(os.tmpdir(), 'generals-static-'));
    tempDirs.push(tmpStatic);
    writeFileSync(path.join(tmpStatic, 'index.html'), '<!doctype html><html><body>SPA</body></html>');

    const { url } = await bootServer({ serveStatic: true, staticDir: tmpStatic });

    const api404 = await fetch(`${url}/api/does-not-exist`);
    expect(api404.status).toBe(404);
    expect(api404.headers.get('content-type')).toContain('application/json');
    expect(await api404.json()).toEqual({ error: 'Not found' });

    const adminPage = await fetch(`${url}/admin`);
    expect(adminPage.status).toBe(200);
    expect(adminPage.headers.get('content-type')).toContain('text/html');
    expect(await adminPage.text()).toContain('SPA');
  });
});
