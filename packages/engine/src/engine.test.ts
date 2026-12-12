import { describe, expect, test } from 'vitest';
import {
  ARMY_SIZE,
  RANKS,
  applyMove,
  armyList,
  cancelGame,
  concede,
  createGame,
  emptyBoard,
  forfeit,
  hasAnyMove,
  inBounds,
  legalMoves,
  randomSetup,
  resolveClash,
  validateSetup,
  viewFor,
  type GameState,
  type Placement,
  type Player,
  type Rank,
} from './engine.js';
import {
  APP_NAME,
  COLOR_INFO,
  COLOR_OPTIONS,
  DEFAULT_COLORS,
  DEFAULT_FLAGS,
  EMOTE_TEXT,
  FLAG_NAMES,
  FLAG_OPTIONS,
  PRESET_EMOTES,
  isColorId,
  isEmoteId,
  isFlagId,
  pickDistinctColor,
} from './constants.js';

// Deterministic PRNG for reproducible playout and ID-shuffle tests.
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// Build a small custom position for rule tests.
function position(pieces: [Player, Rank, number, number][], turn: Player = 0): GameState {
  const board = emptyBoard();
  let id = 1;
  for (const [owner, rank, row, col] of pieces) {
    board[row][col] = { id: id++, owner, rank, wins: 0 };
  }
  return {
    board,
    turn,
    over: false,
    winner: null,
    reason: null,
    flagRace: null,
    lost: [[], []],
    moveCount: 0,
    lastEvent: null,
  };
}

describe('constants', () => {
  test('exposes working title and preset emotes', () => {
    expect(APP_NAME).toBe('Generals');
    expect(PRESET_EMOTES.length).toBe(5);
    expect(isEmoteId('gg')).toBe(true);
    expect(isEmoteId('free text')).toBe(false);
    expect(EMOTE_TEXT.gg).toBe('Good game!');
  });

  test('exposes unique flag options, defaults, and validators', () => {
    expect(FLAG_OPTIONS.length).toBe(12);
    const ids = new Set(FLAG_OPTIONS.map((f) => f.id));
    expect(ids.size).toBe(FLAG_OPTIONS.length);
    expect(DEFAULT_FLAGS).toEqual(['ph', 'ca']);
    expect(isFlagId('ph')).toBe(true);
    expect(isFlagId('crest')).toBe(true);
    expect(isFlagId('__proto__')).toBe(false);
    expect(isFlagId('unknown')).toBe(false);
    expect(FLAG_NAMES.ph).toBe('Philippines');
    expect(FLAG_NAMES.crest).toBe('Generals Crest');
  });

  test('exposes unique military color palette, collision helper, and validators', () => {
    expect(COLOR_OPTIONS.length).toBe(8);
    expect(new Set(COLOR_OPTIONS.map((c) => c.id)).size).toBe(COLOR_OPTIONS.length);
    expect(DEFAULT_COLORS).toEqual(['cobalt', 'crimson']);
    expect(isColorId('cobalt')).toBe(true);
    expect(isColorId('olive')).toBe(true);
    expect(isColorId('__proto__')).toBe(false);
    expect(COLOR_INFO.olive.hex).toBe('#5a6322');
    expect(pickDistinctColor('teal', 'crimson')).toBe('teal');
    expect(pickDistinctColor('cobalt', 'cobalt')).not.toBe('cobalt');
  });
});

describe('army', () => {
  test('has 21 pieces with the right counts', () => {
    expect(ARMY_SIZE).toBe(21);
    const list = armyList();
    expect(list.length).toBe(21);
    expect(list.filter((r) => r === 'PVT').length).toBe(6);
    expect(list.filter((r) => r === 'SPY').length).toBe(2);
    expect(list.filter((r) => r === 'FLAG').length).toBe(1);
    expect(RANKS.length).toBe(15);
  });
});

describe('clashes', () => {
  const officers: Rank[] = ['G5', 'G4', 'G3', 'G2', 'G1', 'COL', 'LTC', 'MAJ', 'CPT', 'LT1', 'LT2', 'SGT'];

  test('higher officer beats lower officer, from either side', () => {
    for (let i = 0; i < officers.length; i++) {
      for (let j = i + 1; j < officers.length; j++) {
        expect(resolveClash(officers[i], officers[j])).toBe('attacker');
        expect(resolveClash(officers[j], officers[i])).toBe('defender');
      }
    }
  });

  test('equal officers and equal privates remove both', () => {
    for (const r of [...officers, 'PVT' as Rank]) expect(resolveClash(r, r)).toBe('both');
  });

  test('every officer beats a Private', () => {
    for (const o of officers) {
      expect(resolveClash(o, 'PVT')).toBe('attacker');
      expect(resolveClash('PVT', o)).toBe('defender');
    }
  });

  test('Spy beats every officer including the 5-Star General', () => {
    for (const o of officers) {
      expect(resolveClash('SPY', o)).toBe('attacker');
      expect(resolveClash(o, 'SPY')).toBe('defender');
    }
  });

  test('Private beats Spy from either side, Spy vs Spy removes both', () => {
    expect(resolveClash('PVT', 'SPY')).toBe('attacker');
    expect(resolveClash('SPY', 'PVT')).toBe('defender');
    expect(resolveClash('SPY', 'SPY')).toBe('both');
  });

  test('every piece captures the Flag, and Flag vs Flag goes to the attacker', () => {
    for (const r of [...officers, 'PVT', 'SPY', 'FLAG'] as Rank[]) {
      expect(resolveClash(r, 'FLAG')).toBe('attacker');
    }
  });

  test('a Flag that challenges anything but a Flag loses', () => {
    for (const r of [...officers, 'PVT', 'SPY'] as Rank[]) {
      expect(resolveClash('FLAG', r)).toBe('defender');
    }
  });
});

describe('setup', () => {
  test('random setups are valid for both players across many seeds', () => {
    const rng = mulberry32(101);
    for (let i = 0; i < 200; i++) {
      expect(validateSetup(0, randomSetup(0, rng))).toBeNull();
      expect(validateSetup(1, randomSetup(1, rng))).toBeNull();
    }
  });

  test('random setup keeps the Flag on the back row', () => {
    const rng = mulberry32(202);
    for (let i = 0; i < 50; i++) {
      expect(randomSetup(0, rng).find((p) => p.rank === 'FLAG')!.row).toBe(7);
      expect(randomSetup(1, rng).find((p) => p.rank === 'FLAG')!.row).toBe(0);
    }
  });

  test('rejects wrong count, outside rows, shared squares and wrong ranks', () => {
    const good = randomSetup(0, mulberry32(303));
    expect(validateSetup(0, good.slice(1))).not.toBeNull();
    expect(validateSetup(1, good)).not.toBeNull(); // player 0 rows are not player 1 rows
    const shared = good.map((p) => ({ ...p }));
    shared[1].row = shared[0].row;
    shared[1].col = shared[0].col;
    expect(validateSetup(0, shared)).not.toBeNull();
    const wrong = good.map((p) => ({ ...p }));
    wrong.find((p) => p.rank === 'SPY')!.rank = 'PVT';
    expect(validateSetup(0, wrong)).not.toBeNull();
  });

  test('rejects NaN, floats, and invalid/prototype rank strings', () => {
    expect(inBounds(Number.NaN, 0)).toBe(false);
    expect(inBounds(1.5, 2)).toBe(false);
    expect(inBounds(0, 0)).toBe(true);

    const good = randomSetup(0, mulberry32(404));
    const withNaN = good.map((p) => ({ ...p }));
    withNaN[0].col = Number.NaN;
    expect(validateSetup(0, withNaN)).not.toBeNull();

    const withFloat = good.map((p) => ({ ...p }));
    withFloat[0].row = 5.5;
    expect(validateSetup(0, withFloat)).not.toBeNull();

    const withProto = good.map((p) => ({ ...p })) as unknown as Placement[];
    (withProto[0] as unknown as { rank: string }).rank = 'toString';
    expect(validateSetup(0, withProto)).not.toBeNull();

    const withDunder = good.map((p) => ({ ...p })) as unknown as Placement[];
    (withDunder[0] as unknown as { rank: string }).rank = '__proto__';
    expect(validateSetup(0, withDunder)).not.toBeNull();
  });

  test('createGame places 42 pieces with shuffled IDs, zero wins, and rejects bad setups', () => {
    const rng = mulberry32(505);
    const g = createGame(randomSetup(0, rng), randomSetup(1, rng), 1, rng);
    const pieces = g.board.flat().filter((p): p is NonNullable<typeof p> => Boolean(p));
    expect(pieces.length).toBe(42);
    expect(pieces.every((p) => p.wins === 0)).toBe(true);
    expect(g.turn).toBe(1);
    expect(() => createGame([], randomSetup(1, rng))).toThrow();

    // Verify all IDs 1..42 are unique and FLAG/G5 do not stick to fixed IDs 1, 2, 22, 23.
    const uniqueIds = new Set(pieces.map((p) => p.id));
    expect(uniqueIds.size).toBe(42);

    const flag0Ids = new Set<number>();
    const g5Ids = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const game = createGame(randomSetup(0, rng), randomSetup(1, rng), 0, rng);
      const all = game.board.flat().filter((p): p is NonNullable<typeof p> => Boolean(p));
      flag0Ids.add(all.find((p) => p.owner === 0 && p.rank === 'FLAG')!.id);
      g5Ids.add(all.find((p) => p.owner === 0 && p.rank === 'G5')!.id);
    }
    expect(flag0Ids.size).toBeGreaterThan(10);
    expect(g5Ids.size).toBeGreaterThan(10);
  });
});

describe('movement', () => {
  test('moves one square in four directions only', () => {
    const s = position([[0, 'SGT', 4, 4], [0, 'FLAG', 7, 0], [1, 'FLAG', 0, 0]]);
    const moves = legalMoves(s, { row: 4, col: 4 }).map((m) => `${m.row},${m.col}`).sort();
    expect(moves).toEqual(['3,4', '4,3', '4,5', '5,4']);
  });

  test('cannot move onto own piece, off the board, out of bounds, or move the other side', () => {
    const s = position([[0, 'SGT', 7, 0], [0, 'PVT', 7, 1], [0, 'FLAG', 6, 0], [1, 'FLAG', 0, 8]]);
    expect(legalMoves(s, { row: 7, col: 0 })).toEqual([]);
    expect(legalMoves(s, { row: 0, col: 8 })).toEqual([]); // not player 1's turn
    expect(legalMoves(s, { row: Number.NaN, col: 0 })).toEqual([]);
    expect(hasAnyMove(s, 0)).toBe(true);
    expect(hasAnyMove(s, 1)).toBe(true);
    expect(() => applyMove(s, { row: 7, col: 0 }, { row: 7, col: 1 })).toThrow();
    expect(() => applyMove(s, { row: 7, col: 1 }, { row: 6, col: 2 })).toThrow(); // diagonal
  });

  test('turns alternate and the board is not mutated', () => {
    const s = position([[0, 'SGT', 4, 4], [0, 'FLAG', 7, 0], [1, 'FLAG', 0, 0], [1, 'SGT', 2, 2]]);
    const n = applyMove(s, { row: 4, col: 4 }, { row: 3, col: 4 });
    expect(n.turn).toBe(1);
    expect(s.turn).toBe(0);
    expect(s.board[4][4]).not.toBeNull();
    expect(n.board[3][4]?.rank).toBe('SGT');
  });
});

describe('capturing and losing pieces', () => {
  test('attacker wins: defender removed, recorded as lost, and attacker earns a veteran win without mutating prior state', () => {
    const s = position([[0, 'COL', 4, 4], [1, 'SGT', 3, 4], [0, 'FLAG', 7, 0], [1, 'FLAG', 0, 0]]);
    const n = applyMove(s, { row: 4, col: 4 }, { row: 3, col: 4 });
    expect(n.board[3][4]?.rank).toBe('COL');
    expect(n.board[3][4]?.wins).toBe(1);
    expect(s.board[4][4]?.wins).toBe(0);
    expect(n.board[4][4]).toBeNull();
    expect(n.lost[1]).toEqual(['SGT']);
    expect(n.lastEvent?.result).toBe('attacker');

    // Non-clash move preserves veteran wins.
    const moved = applyMove(n, { row: 0, col: 0 }, { row: 0, col: 1 });
    expect(moved.board[3][4]?.wins).toBe(1);
  });

  test('defender wins: attacker removed, defender stays put with +1 win, and viewFor exposes wins while keeping enemy rank hidden', () => {
    const s = position([[0, 'SGT', 4, 4], [1, 'COL', 3, 4], [0, 'FLAG', 7, 0], [1, 'FLAG', 0, 0]]);
    const n = applyMove(s, { row: 4, col: 4 }, { row: 3, col: 4 });
    expect(n.board[3][4]?.rank).toBe('COL');
    expect(n.board[3][4]?.wins).toBe(1);
    expect(n.board[4][4]).toBeNull();
    expect(n.lost[0]).toEqual(['SGT']);

    const v0 = viewFor(n, 0);
    expect(v0.board[3][4]?.rank).toBeNull();
    expect(v0.board[3][4]?.wins).toBe(1);
  });

  test('equal ranks both removed', () => {
    const s = position([[0, 'MAJ', 4, 4], [1, 'MAJ', 3, 4], [0, 'FLAG', 7, 0], [1, 'FLAG', 0, 0]]);
    const n = applyMove(s, { row: 4, col: 4 }, { row: 3, col: 4 });
    expect(n.board[3][4]).toBeNull();
    expect(n.board[4][4]).toBeNull();
    expect(n.lost[0]).toEqual(['MAJ']);
    expect(n.lost[1]).toEqual(['MAJ']);
  });
});

describe('winning', () => {
  test('capturing the enemy Flag wins at once', () => {
    const s = position([[0, 'PVT', 1, 0], [1, 'FLAG', 0, 0], [0, 'FLAG', 7, 0]]);
    const n = applyMove(s, { row: 1, col: 0 }, { row: 0, col: 0 });
    expect(n.over).toBe(true);
    expect(n.winner).toBe(0);
    expect(n.reason).toBe('flag-captured');
  });

  test('a Flag that attacks the enemy Flag wins', () => {
    const s = position([[0, 'FLAG', 1, 0], [1, 'FLAG', 0, 0]]);
    const n = applyMove(s, { row: 1, col: 0 }, { row: 0, col: 0 });
    expect(n.winner).toBe(0);
  });

  test('losing your own Flag by attacking with it loses the game', () => {
    const s = position([[0, 'FLAG', 4, 4], [1, 'SGT', 3, 4], [1, 'FLAG', 0, 0]]);
    const n = applyMove(s, { row: 4, col: 4 }, { row: 3, col: 4 });
    expect(n.over).toBe(true);
    expect(n.winner).toBe(1);
    expect(n.reason).toBe('flag-captured');
  });

  test('Flag reaching the far row with no enemy beside it wins at once', () => {
    const s = position([[0, 'FLAG', 1, 4], [0, 'PVT', 7, 0], [1, 'FLAG', 0, 0], [1, 'PVT', 3, 8]]);
    const n = applyMove(s, { row: 1, col: 4 }, { row: 0, col: 4 });
    expect(n.over).toBe(true);
    expect(n.winner).toBe(0);
    expect(n.reason).toBe('flag-reached');
  });

  test('player 1 Flag reaches row 7', () => {
    const s = position([[1, 'FLAG', 6, 4], [1, 'PVT', 0, 0], [0, 'FLAG', 7, 0], [0, 'PVT', 3, 8]], 1);
    const n = applyMove(s, { row: 6, col: 4 }, { row: 7, col: 4 });
    expect(n.winner).toBe(1);
  });

  test('enemy beside the Flag gets one turn; if it survives the Flag wins', () => {
    const s = position([
      [0, 'FLAG', 1, 4], [0, 'PVT', 7, 0],
      [1, 'FLAG', 0, 0], [1, 'SGT', 0, 5], [1, 'PVT', 3, 8],
    ]);
    const race = applyMove(s, { row: 1, col: 4 }, { row: 0, col: 4 });
    expect(race.over).toBe(false);
    expect(race.flagRace).toBe(0);
    const done = applyMove(race, { row: 3, col: 8 }, { row: 3, col: 7 }); // enemy ignores the Flag
    expect(done.over).toBe(true);
    expect(done.winner).toBe(0);
    expect(done.reason).toBe('flag-reached');
  });

  test('enemy beside the Flag can capture it and win', () => {
    const s = position([
      [0, 'FLAG', 1, 4], [0, 'PVT', 7, 0],
      [1, 'FLAG', 0, 0], [1, 'SGT', 0, 5],
    ]);
    const race = applyMove(s, { row: 1, col: 4 }, { row: 0, col: 4 });
    const done = applyMove(race, { row: 0, col: 5 }, { row: 0, col: 4 });
    expect(done.winner).toBe(1);
    expect(done.reason).toBe('flag-captured');
  });

  test('diagonal enemies do not count as beside the Flag', () => {
    const s = position([[0, 'FLAG', 1, 4], [0, 'PVT', 7, 0], [1, 'FLAG', 0, 0], [1, 'SGT', 1, 5]]);
    const n = applyMove(s, { row: 1, col: 4 }, { row: 0, col: 4 });
    expect(n.winner).toBe(0);
  });

  test('a player left with no pieces to move loses', () => {
    const s = position([[0, 'COL', 4, 4], [1, 'SGT', 3, 4], [0, 'FLAG', 7, 0]]);
    const n = applyMove(s, { row: 4, col: 4 }, { row: 3, col: 4 });
    expect(n.over).toBe(true);
    expect(n.winner).toBe(0);
    expect(n.reason).toBe('no-moves');
  });

  test('conceding ends the game for the other player', () => {
    const rng = mulberry32(606);
    const s = createGame(randomSetup(0, rng), randomSetup(1, rng), 0, rng);
    const n = concede(s, 0);
    expect(n.over).toBe(true);
    expect(n.winner).toBe(1);
    expect(n.reason).toBe('concede');
    expect(legalMoves(n, { row: 5, col: 0 })).toEqual([]);
    expect(() => applyMove(n, { row: 5, col: 0 }, { row: 4, col: 0 })).toThrow();
  });

  test('forfeit handles timeout and disconnect; cancelGame leaves winner null', () => {
    const rng = mulberry32(707);
    const s = createGame(randomSetup(0, rng), randomSetup(1, rng), 0, rng);

    const t = forfeit(s, 0, 'timeout');
    expect(t.over).toBe(true);
    expect(t.winner).toBe(1);
    expect(t.reason).toBe('timeout');

    const d = forfeit(s, 1, 'disconnect');
    expect(d.over).toBe(true);
    expect(d.winner).toBe(0);
    expect(d.reason).toBe('disconnect');

    const c = cancelGame(s);
    expect(c.over).toBe(true);
    expect(c.winner).toBeNull();
    expect(c.reason).toBe('cancelled');
  });
});

describe('what each player can see', () => {
  test('enemy ranks are hidden until a non-cancelled game ends', () => {
    const rng = mulberry32(808);
    const s = createGame(randomSetup(0, rng), randomSetup(1, rng), 0, rng);
    const v0 = viewFor(s, 0);
    for (const row of v0.board) {
      for (const c of row) {
        if (c && c.owner === 0) expect(c.rank).not.toBeNull();
        if (c && c.owner === 1) expect(c.rank).toBeNull();
      }
    }

    const cancelled = cancelGame(s);
    for (const row of viewFor(cancelled, 0).board) {
      for (const c of row) {
        if (c && c.owner === 1) expect(c.rank).toBeNull();
      }
    }
    expect(viewFor(cancelled, 0).enemyLost).toBeNull();

    const over = concede(s, 1);
    for (const row of viewFor(over, 0).board) {
      for (const c of row) if (c) expect(c.rank).not.toBeNull();
    }
  });

  test('last event carries only the viewer\'s own rank while active, and reveals opponent rank when over', () => {
    const s = position([[0, 'COL', 4, 4], [1, 'SGT', 3, 4], [0, 'FLAG', 7, 0], [1, 'FLAG', 0, 0], [1, 'PVT', 0, 5]]);
    const n = applyMove(s, { row: 4, col: 4 }, { row: 3, col: 4 });
    const asDefender = JSON.stringify(viewFor(n, 1).lastEvent);
    expect(asDefender).toContain('SGT');
    expect(asDefender).not.toContain('COL');
    const asAttacker = JSON.stringify(viewFor(n, 0).lastEvent);
    expect(asAttacker).toContain('COL');
    expect(asAttacker).not.toContain('SGT');

    const over = concede(n, 1);
    expect(viewFor(over, 0).lastEvent?.opponentRank).toBe('SGT');
    expect(viewFor(over, 1).lastEvent?.opponentRank).toBe('COL');
  });

  test('a view reports only the enemy loss count during play, and full enemyLost when over', () => {
    const s = position([[0, 'COL', 4, 4], [1, 'SGT', 3, 4], [0, 'FLAG', 7, 0], [1, 'FLAG', 0, 0], [1, 'PVT', 0, 5]]);
    const n = applyMove(s, { row: 4, col: 4 }, { row: 3, col: 4 });
    const v = viewFor(n, 0);
    expect(v.enemyLostCount).toBe(1);
    expect(v.ownLost).toEqual([]);
    expect(v.enemyLost).toBeNull();

    const over = concede(n, 1);
    expect(viewFor(over, 0).enemyLost).toEqual(['SGT']);
  });

  test('flagRace is visible only to the Flag owner and never leaked to the defending opponent', () => {
    const s = position([
      [0, 'FLAG', 1, 4], [0, 'PVT', 7, 0],
      [1, 'FLAG', 0, 0], [1, 'SGT', 0, 5],
    ]);
    const race = applyMove(s, { row: 1, col: 4 }, { row: 0, col: 4 });
    expect(race.over).toBe(false);
    expect(race.flagRace).toBe(0);
    expect(viewFor(race, 0).flagRace).toBe(0);
    expect(viewFor(race, 1).flagRace).toBeNull();
  });
});

describe('full random games', () => {
  test('1000 seeded random playouts finish without errors or illegal states', () => {
    const rng = mulberry32(2026);
    for (let g = 0; g < 1000; g++) {
      let s = createGame(randomSetup(0, rng), randomSetup(1, rng), (g % 2) as Player, rng);
      let steps = 0;
      while (!s.over && steps < 4000) {
        const options: { from: { row: number; col: number }; to: { row: number; col: number } }[] = [];
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 9; c++) {
            for (const to of legalMoves(s, { row: r, col: c })) options.push({ from: { row: r, col: c }, to });
          }
        }
        expect(options.length).toBeGreaterThan(0);
        const pick = options[Math.floor(rng() * options.length)];
        s = applyMove(s, pick.from, pick.to);
        steps++;

        if (steps % 25 === 0 && !s.over) {
          const vTurn = viewFor(s, s.turn);
          expect(vTurn.enemyLost).toBeNull();
          for (const row of vTurn.board) {
            for (const cell of row) {
              if (cell && cell.owner !== s.turn) expect(cell.rank).toBeNull();
            }
          }
        }
      }
      // Piece counts never exceed the army size.
      const alive = s.board.flat().filter(Boolean).length;
      expect(alive + s.lost[0].length + s.lost[1].length).toBe(42);
    }
  }, 60_000);
});
