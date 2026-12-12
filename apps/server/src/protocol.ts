import {
  DEFAULT_COLORS,
  DEFAULT_FLAGS,
  DEFAULT_TURN_SECONDS,
  TURN_TIMER_OPTIONS,
  inBounds,
  isColorId,
  isFlagId,
  type ColorId,
  type EmoteId,
  type EndReason,
  type FlagId,
  type Placement,
  type Player,
  type PlayerView,
  type Square,
  type TurnTimerOption,
} from '@generals/engine';

export type RoomPhase = 'waiting' | 'setup' | 'playing' | 'over';

export interface RoomCreatedPayload {
  roomCode: string;
  matchId: number;
  seat: Player;
  rejoinToken: string;
  turnSeconds: TurnTimerOption;
  nickname: string;
  flagId: FlagId;
  colorId: ColorId;
}

export interface RoomJoinedPayload {
  roomCode: string;
  matchId: number;
  seat: Player;
  rejoinToken: string;
  turnSeconds: TurnTimerOption;
  phase: RoomPhase;
  players: [string, string | null];
  flags: [FlagId, FlagId | null];
  colors: [ColorId, ColorId | null];
  ready: [boolean, boolean];
}

export interface MatchFoundPayload {
  roomCode: string;
  matchId: number;
  opponentNickname: string;
  opponentFlag: FlagId;
  opponentColor: ColorId;
}

export interface RoomFlagsPayload {
  roomCode: string;
  flags: [FlagId, FlagId | null];
}

export interface RoomColorsPayload {
  roomCode: string;
  colors: [ColorId, ColorId | null];
}

export interface SetupStatusPayload {
  roomCode: string;
  matchId: number;
  ready: [boolean, boolean];
  ownPlacements?: Placement[];
}

export interface MatchStatePayload {
  roomCode: string;
  matchId: number;
  seat: Player;
  phase: RoomPhase;
  turnSeconds: TurnTimerOption;
  turnDeadline: number | null;
  players: [string, string];
  flags: [FlagId, FlagId];
  colors: [ColorId, ColorId];
  view: PlayerView;
}

export interface MatchEndPayload {
  roomCode: string;
  matchId: number;
  winner: Player | null;
  reason: EndReason;
  view: PlayerView | null;
}

export interface OpponentStatusPayload {
  connected: boolean;
  reconnectDeadline: number | null;
}

export interface EmoteEventPayload {
  fromSeat: Player;
  emoteId: EmoteId;
  text: string;
  sentAt: number;
}

export interface RematchStatusPayload {
  votes: [boolean, boolean];
}

export interface ServerErrorPayload {
  code: string;
  message: string;
}

export interface ClientToServerEvents {
  'room:create': (payload: {
    nickname?: unknown;
    turnSeconds?: unknown;
    flagId?: unknown;
    colorId?: unknown;
  }) => void;
  'room:join': (payload: {
    roomCode: unknown;
    nickname?: unknown;
    flagId?: unknown;
    colorId?: unknown;
  }) => void;
  'room:flag': (payload: { roomCode: unknown; flagId: unknown }) => void;
  'room:color': (payload: { roomCode: unknown; colorId: unknown }) => void;
  'room:leave': (payload: { roomCode: unknown }) => void;
  'setup:submit': (payload: { roomCode: unknown; placements: unknown }) => void;
  move: (payload: { roomCode: unknown; from: unknown; to: unknown }) => void;
  concede: (payload: { roomCode: unknown }) => void;
  emote: (payload: { roomCode: unknown; emoteId: unknown }) => void;
  rejoin: (payload: { roomCode: unknown; rejoinToken: unknown }) => void;
  'match:rematch': (payload: { roomCode: unknown }) => void;
}

export interface ServerToClientEvents {
  'room:created': (payload: RoomCreatedPayload) => void;
  'room:joined': (payload: RoomJoinedPayload) => void;
  'room:flags': (payload: RoomFlagsPayload) => void;
  'room:colors': (payload: RoomColorsPayload) => void;
  'match:found': (payload: MatchFoundPayload) => void;
  'setup:status': (payload: SetupStatusPayload) => void;
  'match:state': (payload: MatchStatePayload) => void;
  'match:end': (payload: MatchEndPayload) => void;
  'opponent:status': (payload: OpponentStatusPayload) => void;
  emote: (payload: EmoteEventPayload) => void;
  'rematch:status': (payload: RematchStatusPayload) => void;
  error: (payload: ServerErrorPayload) => void;
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

const BLOCKED_WORDS = ['fuck', 'shit', 'bitch', 'asshole', 'cunt', 'nigger', 'faggot', 'slut', 'whore'];

export function generateRoomCode(rng: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(rng() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ROOM_CODE_RE.test(cleaned) ? cleaned : null;
}

export function sanitizeNickname(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>"'`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20);
  if (!cleaned) return fallback;
  const lower = cleaned.toLowerCase();
  if (BLOCKED_WORDS.some((w) => lower.includes(w))) return fallback;
  return cleaned;
}

export function validateTurnSeconds(raw: unknown): TurnTimerOption {
  if (typeof raw === 'number' && (TURN_TIMER_OPTIONS as readonly number[]).includes(raw)) {
    return raw as TurnTimerOption;
  }
  return DEFAULT_TURN_SECONDS;
}

export function validateFlagId(raw: unknown, fallback: FlagId = DEFAULT_FLAGS[0]): FlagId {
  return isFlagId(raw) ? raw : fallback;
}

export function validateColorId(raw: unknown, fallback: ColorId = DEFAULT_COLORS[0]): ColorId {
  return isColorId(raw) ? raw : fallback;
}

export function isValidSquare(raw: unknown): raw is Square {
  if (!raw || typeof raw !== 'object') return false;
  const sq = raw as Partial<Square>;
  return typeof sq.row === 'number' && typeof sq.col === 'number' && inBounds(sq.row, sq.col);
}
