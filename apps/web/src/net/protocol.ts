import type {
  ColorId,
  EmoteId,
  EndReason,
  FlagId,
  Placement,
  Player,
  PlayerView,
  TurnTimerOption,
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
    nickname?: string;
    turnSeconds?: TurnTimerOption;
    flagId?: FlagId;
    colorId?: ColorId;
  }) => void;
  'room:join': (payload: {
    roomCode: string;
    nickname?: string;
    flagId?: FlagId;
    colorId?: ColorId;
  }) => void;
  'room:flag': (payload: { roomCode: string; flagId: FlagId }) => void;
  'room:color': (payload: { roomCode: string; colorId: ColorId }) => void;
  'room:leave': (payload: { roomCode: string }) => void;
  'setup:submit': (payload: { roomCode: string; placements: Placement[] }) => void;
  move: (payload: { roomCode: string; from: { row: number; col: number }; to: { row: number; col: number } }) => void;
  concede: (payload: { roomCode: string }) => void;
  emote: (payload: { roomCode: string; emoteId: EmoteId }) => void;
  rejoin: (payload: { roomCode: string; rejoinToken: string }) => void;
  'match:rematch': (payload: { roomCode: string }) => void;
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
