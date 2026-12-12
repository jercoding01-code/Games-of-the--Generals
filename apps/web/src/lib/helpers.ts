import {
  COLS,
  RANK_INFO,
  ROWS,
  other,
  type EndReason,
  type Player,
  type PlayerView,
  type Rank,
} from '@generals/engine';
import type { SoundEffect } from './sound.js';

export function orient(viewer: Player): { rows: number[]; cols: number[] } {
  const rows = Array.from({ length: ROWS }, (_, i) => i);
  const cols = Array.from({ length: COLS }, (_, i) => i);
  return viewer === 0 ? { rows, cols } : { rows: rows.reverse(), cols: cols.reverse() };
}

export function describeLast(v: PlayerView, names: [string, string]): string {
  const e = v.lastEvent;
  if (!e) return '';
  const mine = e.player === v.viewer;
  const actor = names[e.player];
  const label = e.yourRank ? RANK_INFO[e.yourRank].name : 'piece';
  const oppLabel = e.opponentRank ? ` (${RANK_INFO[e.opponentRank].name})` : '';

  if (!e.clash) return mine ? 'Your piece moved.' : `${actor} moved a piece.`;
  if (mine) {
    if (e.result === 'attacker') {
      return `Your ${label} won the challenge. The enemy piece${oppLabel} is out.`;
    }
    if (e.result === 'defender') {
      return `Your ${label} lost the challenge${oppLabel ? ` to ${RANK_INFO[e.opponentRank!].name}` : ''} and is out.`;
    }
    return `Your ${label} and the enemy piece${oppLabel} are both out.`;
  }
  if (e.result === 'attacker') {
    return `${actor} challenged your ${label}${oppLabel ? ` with ${RANK_INFO[e.opponentRank!].name}` : ''}. Your ${label} is out.`;
  }
  if (e.result === 'defender') {
    return `${actor} challenged your ${label}. It held and their piece${oppLabel} is out.`;
  }
  return `${actor} challenged your ${label}${oppLabel ? ` with ${RANK_INFO[e.opponentRank!].name}` : ''}. Both pieces are out.`;
}

/**
 * Only the Flag owner ever learns about a contested Flag reaching the far row.
 * Returns empty string for the defending opponent so the Flag's identity is never leaked.
 */
export function flagRaceNote(v: PlayerView, names: [string, string]): string {
  if (v.over || v.flagRace === null) return '';
  if (v.flagRace === v.viewer) {
    return 'Your Flag reached the far row. It wins if it survives one more turn.';
  }
  // Defensive guard: the server already hides flagRace from the opponent.
  void names;
  return '';
}

export function formatCountdown(ms: number): string {
  const clamped = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatEndSummary(
  reason: EndReason | null,
  winner: Player | null,
  names: [string, string],
  lastEvent?: PlayerView['lastEvent'],
): string {
  if (reason === 'cancelled' || winner === null) {
    return 'Match cancelled — no winner recorded and armies remain hidden.';
  }
  const loser = other(winner);
  const winnerName = names[winner];
  const loserName = names[loser];

  switch (reason) {
    case 'flag-captured':
      if (lastEvent?.clash && lastEvent.player === loser) {
        return `${loserName}'s Flag challenged an enemy piece and was lost.`;
      }
      return `${winnerName} captured ${loserName}'s Flag.`;
    case 'flag-reached':
      return `${winnerName}'s Flag crossed the board and survived.`;
    case 'no-moves':
      return `${loserName} has no pieces left to move.`;
    case 'timeout':
      return `${loserName} ran out of time.`;
    case 'disconnect':
      return `${loserName} did not reconnect in time.`;
    case 'concede':
    default:
      return `${loserName} conceded.`;
  }
}

export function buildInviteUrl(roomCode: string): string {
  if (typeof window === 'undefined') return `?room=${roomCode}`;
  const url = new URL(window.location.href);
  url.search = `?room=${encodeURIComponent(roomCode)}`;
  return url.toString();
}

export type ViewerClashOutcome = 'win' | 'defend' | 'loss' | 'tie';

export function clashOutcomeForViewer(v: PlayerView): ViewerClashOutcome | null {
  const e = v.lastEvent;
  if (!e || !e.clash || !e.result) return null;
  if (e.result === 'both') return 'tie';
  const isAttacker = e.player === v.viewer;
  if (isAttacker) {
    return e.result === 'attacker' ? 'win' : 'loss';
  }
  return e.result === 'defender' ? 'defend' : 'loss';
}

export function soundKindForView(v: PlayerView): SoundEffect | null {
  if (v.over) {
    if (v.winner === null) return 'tie';
    return v.winner === v.viewer ? 'victory' : 'defeat';
  }
  if (!v.lastEvent) return null;
  if (!v.lastEvent.clash) return 'step';
  return clashOutcomeForViewer(v);
}

export function topSurvivor(v: PlayerView): { owner: Player; rank: Rank; wins: number } | null {
  if (!v.over || v.reason === 'cancelled') return null;
  let best: { owner: Player; rank: Rank; wins: number } | null = null;
  for (const row of v.board) {
    for (const cell of row) {
      if (!cell || !cell.rank || cell.wins <= 0) continue;
      if (!best || cell.wins > best.wins) {
        best = { owner: cell.owner, rank: cell.rank, wins: cell.wins };
      }
    }
  }
  return best;
}
