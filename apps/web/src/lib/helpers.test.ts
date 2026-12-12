import { describe, expect, test } from 'vitest';
import type { PlayerView } from '@generals/engine';
import {
  clashOutcomeForViewer,
  describeLast,
  flagRaceNote,
  formatCountdown,
  formatEndSummary,
  orient,
  soundKindForView,
  topSurvivor,
} from './helpers.js';

function baseView(overrides: Partial<PlayerView> = {}): PlayerView {
  return {
    viewer: 0,
    board: Array.from({ length: 8 }, () => Array(9).fill(null)),
    turn: 0,
    over: false,
    winner: null,
    reason: null,
    flagRace: null,
    ownLost: [],
    enemyLostCount: 0,
    enemyLost: null,
    moveCount: 0,
    lastEvent: null,
    ...overrides,
  };
}

describe('web helpers', () => {
  test('orient keeps player 0 normal and flips player 1 180 degrees', () => {
    const p0 = orient(0);
    expect(p0.rows[0]).toBe(0);
    expect(p0.rows[7]).toBe(7);
    expect(p0.cols[0]).toBe(0);

    const p1 = orient(1);
    expect(p1.rows[0]).toBe(7);
    expect(p1.rows[7]).toBe(0);
    expect(p1.cols[0]).toBe(8);
    expect(p1.cols[8]).toBe(0);
  });

  test('flagRaceNote informs only the Flag owner and never the defending opponent', () => {
    const names: [string, string] = ['Alice', 'Bob'];
    const ownerView = baseView({ viewer: 0, flagRace: 0 });
    expect(flagRaceNote(ownerView, names)).toContain('Your Flag reached the far row');

    const oppView = baseView({ viewer: 1, flagRace: 0 });
    expect(flagRaceNote(oppView, names)).toBe('');
  });

  test('describeLast hides opponent rank during play and shows it when over', () => {
    const names: [string, string] = ['Alice', 'Bob'];
    const mid = baseView({
      viewer: 0,
      over: false,
      lastEvent: {
        player: 0,
        from: { row: 4, col: 4 },
        to: { row: 3, col: 4 },
        clash: true,
        result: 'attacker',
        yourRank: 'COL',
        opponentRank: null,
      },
    });
    expect(describeLast(mid, names)).toBe('Your Colonel won the challenge. The enemy piece is out.');

    const end = baseView({
      viewer: 0,
      over: true,
      winner: 0,
      reason: 'concede',
      lastEvent: {
        player: 0,
        from: { row: 4, col: 4 },
        to: { row: 3, col: 4 },
        clash: true,
        result: 'attacker',
        yourRank: 'COL',
        opponentRank: 'SGT',
      },
    });
    expect(describeLast(end, names)).toContain('(Sergeant)');
  });

  test('formatCountdown and formatEndSummary handle edge cases cleanly', () => {
    expect(formatCountdown(65_000)).toBe('1:05');
    expect(formatCountdown(-200)).toBe('0:00');
    expect(formatEndSummary('cancelled', null, ['A', 'B'])).toContain('cancelled');
    expect(formatEndSummary('timeout', 1, ['Alice', 'Bob'])).toBe('Alice ran out of time.');
  });

  test('clashOutcomeForViewer, soundKindForView, and topSurvivor classify clashes and reveals accurately', () => {
    const attWin = baseView({
      viewer: 0,
      moveCount: 1,
      lastEvent: {
        player: 0,
        from: { row: 4, col: 4 },
        to: { row: 3, col: 4 },
        clash: true,
        result: 'attacker',
        yourRank: 'COL',
        opponentRank: null,
      },
    });
    expect(clashOutcomeForViewer(attWin)).toBe('win');
    expect(soundKindForView(attWin)).toBe('win');

    const defHeld = baseView({
      viewer: 1,
      moveCount: 1,
      lastEvent: {
        player: 0,
        from: { row: 4, col: 4 },
        to: { row: 3, col: 4 },
        clash: true,
        result: 'defender',
        yourRank: 'G5',
        opponentRank: null,
      },
    });
    expect(clashOutcomeForViewer(defHeld)).toBe('defend');
    expect(soundKindForView(defHeld)).toBe('defend');

    const board = Array.from({ length: 8 }, () => Array(9).fill(null)) as PlayerView['board'];
    board[3][4] = { id: 1, owner: 0, rank: 'PVT', wins: 3 };
    board[1][1] = { id: 2, owner: 1, rank: 'G4', wins: 1 };
    const overWin = baseView({
      viewer: 0,
      over: true,
      winner: 0,
      reason: 'flag-captured',
      board,
    });
    expect(soundKindForView(overWin)).toBe('victory');
    expect(topSurvivor(overWin)).toEqual({ owner: 0, rank: 'PVT', wins: 3 });
  });
});
