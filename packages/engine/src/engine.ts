// Game of the Generals - rules engine.
// Pure TypeScript, no DOM. Shared across browser and authoritative Node server.
//
// Coordinates: board[row][col]. 8 rows (0-7) by 9 columns (0-8).
// Player 0 starts in rows 5-7 and advances toward row 0.
// Player 1 starts in rows 0-2 and advances toward row 7.

export const COLS = 9;
export const ROWS = 8;
export const HOME_ROWS = 3;

export type Player = 0 | 1;

export type Rank =
  | 'G5' | 'G4' | 'G3' | 'G2' | 'G1'
  | 'COL' | 'LTC' | 'MAJ' | 'CPT' | 'LT1' | 'LT2' | 'SGT'
  | 'PVT' | 'SPY' | 'FLAG';

export interface RankInfo {
  rank: Rank;
  name: string;
  short: string;
  count: number;
}

// Highest officer first. Display order for the tray and the rank guide.
export const RANKS: RankInfo[] = [
  { rank: 'G5', name: '5-Star General', short: '5★', count: 1 },
  { rank: 'G4', name: '4-Star General', short: '4★', count: 1 },
  { rank: 'G3', name: '3-Star General', short: '3★', count: 1 },
  { rank: 'G2', name: '2-Star General', short: '2★', count: 1 },
  { rank: 'G1', name: '1-Star General', short: '1★', count: 1 },
  { rank: 'COL', name: 'Colonel', short: 'COL', count: 1 },
  { rank: 'LTC', name: 'Lieutenant Colonel', short: 'LTC', count: 1 },
  { rank: 'MAJ', name: 'Major', short: 'MAJ', count: 1 },
  { rank: 'CPT', name: 'Captain', short: 'CPT', count: 1 },
  { rank: 'LT1', name: '1st Lieutenant', short: '1LT', count: 1 },
  { rank: 'LT2', name: '2nd Lieutenant', short: '2LT', count: 1 },
  { rank: 'SGT', name: 'Sergeant', short: 'SGT', count: 1 },
  { rank: 'PVT', name: 'Private', short: 'PVT', count: 6 },
  { rank: 'SPY', name: 'Spy', short: 'SPY', count: 2 },
  { rank: 'FLAG', name: 'Flag', short: 'FLAG', count: 1 },
];

export const ARMY_SIZE = RANKS.reduce((n, r) => n + r.count, 0); // 21

export const RANK_INFO: Record<Rank, RankInfo> = Object.fromEntries(
  RANKS.map((r) => [r.rank, r]),
) as Record<Rank, RankInfo>;

// Officer strength: higher number wins. Spy, Private and Flag have special rules
// handled in resolveClash, so they are not compared with these numbers.
const STRENGTH: Record<Rank, number> = {
  G5: 14, G4: 13, G3: 12, G2: 11, G1: 10,
  COL: 9, LTC: 8, MAJ: 7, CPT: 6, LT1: 5, LT2: 4, SGT: 3,
  PVT: 2, SPY: 1, FLAG: 0,
};

export type ClashResult = 'attacker' | 'defender' | 'both';

/** Who is removed when `att` challenges `def`. */
export function resolveClash(att: Rank, def: Rank): ClashResult {
  if (def === 'FLAG') return 'attacker'; // any piece captures a Flag, Flag vs Flag too
  if (att === 'FLAG') return 'defender'; // a Flag loses to anything but another Flag
  if (att === 'SPY' && def === 'SPY') return 'both';
  if (att === 'SPY') return def === 'PVT' ? 'defender' : 'attacker';
  if (def === 'SPY') return att === 'PVT' ? 'attacker' : 'defender';
  const a = STRENGTH[att];
  const d = STRENGTH[def];
  if (a > d) return 'attacker';
  if (a < d) return 'defender';
  return 'both';
}

export interface Piece {
  id: number;
  owner: Player;
  rank: Rank;
  wins: number;
}

export type Cell = Piece | null;
export type Board = Cell[][];

export interface Square {
  row: number;
  col: number;
}

export interface Placement extends Square {
  rank: Rank;
}

export type EndReason =
  | 'flag-captured'
  | 'flag-reached'
  | 'no-moves'
  | 'concede'
  | 'timeout'
  | 'disconnect'
  | 'cancelled';

export interface MoveEvent {
  player: Player;
  from: Square;
  to: Square;
  clash: boolean;
  result: ClashResult | null; // null when there was no clash
  // Full information. The server/UI must not expose these to the other player during play.
  attackerRank: Rank | null;
  defenderRank: Rank | null;
}

export interface GameState {
  board: Board;
  turn: Player;
  over: boolean;
  winner: Player | null;
  reason: EndReason | null;
  // A Flag reached the far row with an enemy next to it. Set to that player's
  // number. They win if the Flag survives the opponent's next turn.
  flagRace: Player | null;
  lost: [Rank[], Rank[]]; // pieces each player has lost, in order
  moveCount: number;
  lastEvent: MoveEvent | null;
}

export const other = (p: Player): Player => (p === 0 ? 1 : 0);

export function homeRows(p: Player): number[] {
  return p === 0 ? [5, 6, 7] : [0, 1, 2];
}

/** The row a player's Flag must reach to win by crossing the board. */
export function goalRow(p: Player): number {
  return p === 0 ? 0 : ROWS - 1;
}

/** The row at the very back of a player's home area. */
export function backRow(p: Player): number {
  return p === 0 ? ROWS - 1 : 0;
}

export function inBounds(row: number, col: number): boolean {
  return (
    Number.isInteger(row) &&
    Number.isInteger(col) &&
    row >= 0 &&
    row < ROWS &&
    col >= 0 &&
    col < COLS
  );
}

export function isRank(value: unknown): value is Rank {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(RANK_INFO, value);
}

export function armyList(): Rank[] {
  const list: Rank[] = [];
  for (const r of RANKS) for (let i = 0; i < r.count; i++) list.push(r.rank);
  return list;
}

/** Returns an error message, or null when the setup is legal. */
export function validateSetup(player: Player, placements: Placement[]): string | null {
  if (!Array.isArray(placements)) {
    return 'Setup must be an array of placements.';
  }
  if (placements.length !== ARMY_SIZE) {
    return `Place all ${ARMY_SIZE} pieces (placed ${placements.length}).`;
  }
  const rows = homeRows(player);
  const seen = new Set<string>();
  const counts = new Map<Rank, number>();
  for (const p of placements) {
    if (!p || typeof p !== 'object') {
      return 'Invalid piece placement.';
    }
    if (!Number.isInteger(p.row) || !Number.isInteger(p.col)) {
      return 'Coordinates must be whole numbers.';
    }
    if (!rows.includes(p.row) || p.col < 0 || p.col >= COLS) {
      return 'Every piece must sit in your own three rows.';
    }
    if (!isRank(p.rank)) {
      return 'Unknown piece rank.';
    }
    const key = `${p.row},${p.col}`;
    if (seen.has(key)) return 'Two pieces share one square.';
    seen.add(key);
    counts.set(p.rank, (counts.get(p.rank) ?? 0) + 1);
  }
  for (const r of RANKS) {
    if ((counts.get(r.rank) ?? 0) !== r.count) return `Wrong number of ${r.name}.`;
  }
  return null;
}

/** A quick random setup: Flag on the back row, everything else anywhere in the home rows. */
export function randomSetup(player: Player, rng: () => number = Math.random): Placement[] {
  const rows = homeRows(player);
  const all: Square[] = [];
  for (const row of rows) for (let col = 0; col < COLS; col++) all.push({ row, col });

  const flagCol = Math.floor(rng() * COLS);
  const flagSq: Square = { row: backRow(player), col: flagCol };
  const rest = all.filter((s) => !(s.row === flagSq.row && s.col === flagSq.col));
  shuffle(rest, rng);

  const ranks = armyList().filter((r) => r !== 'FLAG');
  const placements: Placement[] = [{ ...flagSq, rank: 'FLAG' }];
  ranks.forEach((rank, i) => placements.push({ ...rest[i], rank }));
  return placements;
}

function shuffle<T>(arr: T[], rng: () => number): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

export function emptyBoard(): Board {
  return Array.from({ length: ROWS }, () => Array<Cell>(COLS).fill(null));
}

export function createGame(
  setup0: Placement[],
  setup1: Placement[],
  first: Player = 0,
  rng: () => number = Math.random,
): GameState {
  const e0 = validateSetup(0, setup0);
  if (e0) throw new Error(`Player 1 setup: ${e0}`);
  const e1 = validateSetup(1, setup1);
  if (e1) throw new Error(`Player 2 setup: ${e1}`);

  // Shuffle piece IDs so exposed enemy piece IDs never leak setup array order or ranks.
  const ids = Array.from({ length: ARMY_SIZE * 2 }, (_, i) => i + 1);
  shuffle(ids, rng);

  const board = emptyBoard();
  let idx = 0;
  for (const p of setup0) board[p.row][p.col] = { id: ids[idx++], owner: 0, rank: p.rank, wins: 0 };
  for (const p of setup1) board[p.row][p.col] = { id: ids[idx++], owner: 1, rank: p.rank, wins: 0 };

  return {
    board,
    turn: first,
    over: false,
    winner: null,
    reason: null,
    flagRace: null,
    lost: [[], []],
    moveCount: 0,
    lastEvent: null,
  };
}

const DIRS: Square[] = [
  { row: -1, col: 0 },
  { row: 1, col: 0 },
  { row: 0, col: -1 },
  { row: 0, col: 1 },
];

/** Squares the piece on `from` may move to. Works with both GameState and PlayerView. */
export function legalMoves(
  state: { board: readonly (readonly (Pick<Piece, 'owner'> | null)[])[]; over: boolean; turn: Player },
  from: Square,
): Square[] {
  if (state.over || !from || !inBounds(from.row, from.col)) return [];
  const piece = state.board[from.row][from.col];
  if (!piece || piece.owner !== state.turn) return [];
  const moves: Square[] = [];
  for (const d of DIRS) {
    const row = from.row + d.row;
    const col = from.col + d.col;
    if (!inBounds(row, col)) continue;
    const target = state.board[row][col];
    if (target && target.owner === piece.owner) continue;
    moves.push({ row, col });
  }
  return moves;
}

export function hasAnyMove(state: GameState, player: Player): boolean {
  const probe: GameState = { ...state, turn: player };
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const piece = state.board[row][col];
      if (piece && piece.owner === player && legalMoves(probe, { row, col }).length > 0) return true;
    }
  }
  return false;
}

function enemyAdjacent(board: Board, sq: Square, player: Player): boolean {
  for (const d of DIRS) {
    const row = sq.row + d.row;
    const col = sq.col + d.col;
    if (!inBounds(row, col)) continue;
    const c = board[row][col];
    if (c && c.owner !== player) return true;
  }
  return false;
}

function cloneBoard(board: Board): Board {
  return board.map((r) => r.map((c) => (c ? { ...c } : null)));
}

/** Play one move and return the new state. Throws when the move is illegal. */
export function applyMove(state: GameState, from: Square, to: Square): GameState {
  if (state.over) throw new Error('The game is over.');
  const legal = legalMoves(state, from);
  if (!to || !legal.some((m) => m.row === to.row && m.col === to.col)) {
    throw new Error('Illegal move.');
  }

  const mover = state.turn;
  const board = cloneBoard(state.board);
  const lost: [Rank[], Rank[]] = [[...state.lost[0]], [...state.lost[1]]];
  const attacker = board[from.row][from.col] as Piece;
  const defender = board[to.row][to.col];

  let result: ClashResult | null = null;
  let winner: Player | null = null;
  let reason: EndReason | null = null;
  let flagMovedToGoal = false;

  board[from.row][from.col] = null;

  if (!defender) {
    board[to.row][to.col] = attacker;
    flagMovedToGoal = attacker.rank === 'FLAG' && to.row === goalRow(mover);
  } else {
    result = resolveClash(attacker.rank, defender.rank);
    if (result === 'attacker') {
      attacker.wins = (attacker.wins ?? 0) + 1;
      board[to.row][to.col] = attacker;
      lost[defender.owner].push(defender.rank);
      if (defender.rank === 'FLAG') {
        winner = mover;
        reason = 'flag-captured';
      }
    } else if (result === 'defender') {
      defender.wins = (defender.wins ?? 0) + 1;
      lost[attacker.owner].push(attacker.rank);
      if (attacker.rank === 'FLAG') {
        winner = other(mover);
        reason = 'flag-captured';
      }
    } else {
      board[to.row][to.col] = null;
      lost[attacker.owner].push(attacker.rank);
      lost[defender.owner].push(defender.rank);
    }
  }

  let flagRace = state.flagRace;

  if (winner === null) {
    // The opponent had one turn to take a Flag that reached the far row. They did not.
    if (flagRace !== null && flagRace !== mover) {
      winner = flagRace;
      reason = 'flag-reached';
    } else if (flagMovedToGoal) {
      if (enemyAdjacent(board, to, mover)) {
        flagRace = mover;
      } else {
        winner = mover;
        reason = 'flag-reached';
      }
    }
  }

  const next = other(mover);
  const event: MoveEvent = {
    player: mover,
    from: { row: from.row, col: from.col },
    to: { row: to.row, col: to.col },
    clash: defender !== null,
    result,
    attackerRank: attacker.rank,
    defenderRank: defender ? defender.rank : null,
  };

  const newState: GameState = {
    board,
    turn: next,
    over: winner !== null,
    winner,
    reason,
    flagRace: winner !== null ? null : flagRace,
    lost,
    moveCount: state.moveCount + 1,
    lastEvent: event,
  };

  if (!newState.over && !hasAnyMove(newState, next)) {
    newState.over = true;
    newState.winner = mover;
    newState.reason = 'no-moves';
    newState.flagRace = null;
  }

  return newState;
}

export function concede(state: GameState, player: Player): GameState {
  if (state.over) return state;
  return {
    ...state,
    over: true,
    winner: other(player),
    reason: 'concede',
    flagRace: null,
  };
}

export function forfeit(
  state: GameState,
  loser: Player,
  reason: 'timeout' | 'disconnect',
): GameState {
  if (state.over) return state;
  return {
    ...state,
    over: true,
    winner: other(loser),
    reason,
    flagRace: null,
  };
}

export function cancelGame(state: GameState): GameState {
  if (state.over) return state;
  return {
    ...state,
    over: true,
    winner: null,
    reason: 'cancelled',
    flagRace: null,
  };
}

// ---------- What a player is allowed to see ----------

export interface VisiblePiece {
  id: number;
  owner: Player;
  rank: Rank | null; // null = hidden enemy piece
  wins: number;
}

export interface PlayerView {
  viewer: Player;
  board: (VisiblePiece | null)[][];
  turn: Player;
  over: boolean;
  winner: Player | null;
  reason: EndReason | null;
  // Never exposed to the defending opponent while in progress, so reaching the far
  // row next to an enemy piece does not reveal that the piece is a Flag.
  flagRace: Player | null;
  ownLost: Rank[];
  enemyLostCount: number;
  enemyLost: Rank[] | null; // null until the game finishes (and stays null if cancelled)
  moveCount: number;
  // Public part of the last move. `yourRank` is the viewer's own piece rank in a clash;
  // `opponentRank` stays null until the game finishes cleanly.
  lastEvent: {
    player: Player;
    from: Square;
    to: Square;
    clash: boolean;
    result: ClashResult | null;
    yourRank: Rank | null;
    opponentRank: Rank | null;
  } | null;
}

/** The arbiter's view for one player. After a non-cancelled game ends everything is revealed. */
export function viewFor(state: GameState, viewer: Player): PlayerView {
  const revealAll = state.over && state.reason !== 'cancelled';
  const board = state.board.map((row) =>
    row.map((c) =>
      c
        ? {
            id: c.id,
            owner: c.owner,
            rank: revealAll || c.owner === viewer ? c.rank : null,
            wins: c.wins ?? 0,
          }
        : null,
    ),
  );
  const e = state.lastEvent;
  return {
    viewer,
    board,
    turn: state.turn,
    over: state.over,
    winner: state.winner,
    reason: state.reason,
    flagRace: state.over || state.flagRace === viewer ? state.flagRace : null,
    ownLost: [...state.lost[viewer]],
    enemyLostCount: state.lost[other(viewer)].length,
    enemyLost: revealAll ? [...state.lost[other(viewer)]] : null,
    moveCount: state.moveCount,
    lastEvent: e
      ? {
          player: e.player,
          from: e.from,
          to: e.to,
          clash: e.clash,
          result: e.result,
          yourRank: e.clash ? (e.player === viewer ? e.attackerRank : e.defenderRank) : null,
          opponentRank:
            revealAll && e.clash
              ? e.player === viewer
                ? e.defenderRank
                : e.attackerRank
              : null,
        }
      : null,
  };
}
