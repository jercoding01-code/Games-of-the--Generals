import { io, type Socket } from 'socket.io-client';
import type { Player } from '@generals/engine';
import type { ClientToServerEvents, ServerToClientEvents } from './protocol.js';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface StoredSession {
  roomCode: string;
  matchId: number;
  seat: Player;
  rejoinToken: string;
  nickname: string;
}

const SESSION_KEY = 'generals.onlineSession.v1';

let sharedSocket: GameSocket | null = null;

export function getSocket(): GameSocket {
  if (!sharedSocket) {
    const serverUrl = import.meta.env.VITE_SERVER_URL?.trim();
    sharedSocket = serverUrl
      ? io(serverUrl, { autoConnect: true })
      : io({ autoConnect: true });
  }
  return sharedSocket;
}

export function saveStoredSession(session: StoredSession): void {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage failures in private browsing modes.
  }
}

export function loadStoredSession(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (
      typeof parsed.roomCode === 'string' &&
      typeof parsed.rejoinToken === 'string' &&
      (parsed.seat === 0 || parsed.seat === 1)
    ) {
      return {
        roomCode: parsed.roomCode,
        matchId: typeof parsed.matchId === 'number' ? parsed.matchId : 1,
        seat: parsed.seat,
        rejoinToken: parsed.rejoinToken,
        nickname: typeof parsed.nickname === 'string' ? parsed.nickname : `Player ${parsed.seat + 1}`,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearStoredSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors.
  }
}
