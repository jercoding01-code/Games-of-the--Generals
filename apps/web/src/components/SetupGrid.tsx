import { useEffect, useMemo, useState } from 'react';
import {
  ARMY_SIZE,
  COLS,
  RANKS,
  RANK_INFO,
  ROWS,
  homeRows,
  randomSetup,
  validateSetup,
  type ColorId,
  type FlagId,
  type Placement,
  type Player,
  type Rank,
  type Square,
} from '@generals/engine';
import { orient } from '../lib/helpers.js';
import { ColorPicker } from './ColorPicker.js';
import { FlagArt } from './FlagArt.js';
import { FlagPicker } from './FlagPicker.js';
import { PieceTile } from './PieceTile.js';

interface SetupGridProps {
  player: Player;
  playerName: string;
  flagId: FlagId;
  onChangeFlag?: (flagId: FlagId) => void;
  colorId?: ColorId;
  onChangeColor?: (colorId: ColorId) => void;
  takenColor?: ColorId | null;
  grid: (Rank | null)[][];
  onChangeGrid: (next: (Rank | null)[][]) => void;
  onSubmit: (placements: Placement[]) => void;
  onOpenGuide: () => void;
  locked?: boolean;
  submitLabel?: string;
  hint?: string;
  headerRight?: React.ReactNode;
}

export function createEmptySetupGrid(): (Rank | null)[][] {
  return Array.from({ length: ROWS }, () => Array<Rank | null>(COLS).fill(null));
}

export function placementsToGrid(placements: Placement[]): (Rank | null)[][] {
  const g = createEmptySetupGrid();
  for (const p of placements) g[p.row][p.col] = p.rank;
  return g;
}

export function gridToPlacements(grid: (Rank | null)[][], p: Player): Placement[] {
  const out: Placement[] = [];
  for (const row of homeRows(p)) {
    for (let col = 0; col < COLS; col++) {
      const rank = grid[row][col];
      if (rank) out.push({ row, col, rank });
    }
  }
  return out;
}

export function SetupGrid({
  player,
  playerName,
  flagId,
  onChangeFlag,
  colorId,
  onChangeColor,
  takenColor = null,
  grid,
  onChangeGrid,
  onSubmit,
  onOpenGuide,
  locked = false,
  submitLabel = 'Lock in my army',
  hint,
  headerRight,
}: SetupGridProps) {
  const [trayPick, setTrayPick] = useState<Rank | null>(null);
  const [gridPick, setGridPick] = useState<Square | null>(null);
  const [notice, setNotice] = useState('');
  const [confirmReset, setConfirmReset] = useState<'random' | 'clear' | null>(null);

  useEffect(() => {
    if (!confirmReset) return;
    const t = setTimeout(() => setConfirmReset(null), 3000);
    return () => clearTimeout(t);
  }, [confirmReset]);

  const { rows, cols } = useMemo(() => orient(player), [player]);
  const mine = useMemo(() => homeRows(player), [player]);
  const showRows = useMemo(() => rows.filter((r) => mine.includes(r)), [rows, mine]);

  const remaining = useMemo(() => {
    const left = {} as Record<Rank, number>;
    for (const r of RANKS) left[r.rank] = r.count;
    for (const row of mine) {
      for (let c = 0; c < COLS; c++) {
        const rk = grid[row][c];
        if (rk) left[rk] -= 1;
      }
    }
    return left;
  }, [grid, mine]);

  const placed = useMemo(
    () => ARMY_SIZE - Object.values(remaining).reduce((a, b) => a + b, 0),
    [remaining],
  );

  function cloneGrid(): (Rank | null)[][] {
    return grid.map((r) => [...r]);
  }

  function handleTapTray(rank: Rank): void {
    if (locked || remaining[rank] <= 0) return;
    setConfirmReset(null);
    setNotice('');
    setGridPick(null);
    setTrayPick((cur) => (cur === rank ? null : rank));
  }

  function handleTapCell(r: number, c: number): void {
    if (locked) return;
    setConfirmReset(null);
    setNotice('');

    if (trayPick) {
      const next = cloneGrid();
      const prevRank = next[r][c];
      next[r][c] = trayPick;
      onChangeGrid(next);

      const nextCount = remaining[trayPick] - (prevRank === trayPick ? 0 : 1);
      if (nextCount <= 0) setTrayPick(null);
      return;
    }

    if (gridPick) {
      if (gridPick.row === r && gridPick.col === c) {
        setGridPick(null);
        return;
      }
      const next = cloneGrid();
      const tmp = next[r][c];
      next[r][c] = next[gridPick.row][gridPick.col];
      next[gridPick.row][gridPick.col] = tmp;
      onChangeGrid(next);
      setGridPick(null);
      return;
    }

    if (grid[r][c]) {
      setGridPick({ row: r, col: c });
    }
  }

  function handleRandom(): void {
    if (locked) return;
    if (placed > 0 && confirmReset !== 'random') {
      setConfirmReset('random');
      return;
    }
    setConfirmReset(null);
    onChangeGrid(placementsToGrid(randomSetup(player)));
    setTrayPick(null);
    setGridPick(null);
    setNotice('');
  }

  function handleClear(): void {
    if (locked) return;
    if (placed > 0 && confirmReset !== 'clear') {
      setConfirmReset('clear');
      return;
    }
    setConfirmReset(null);
    onChangeGrid(createEmptySetupGrid());
    setTrayPick(null);
    setGridPick(null);
    setNotice('');
  }

  function handleUnplace(): void {
    if (locked || !gridPick) return;
    setConfirmReset(null);
    const next = cloneGrid();
    next[gridPick.row][gridPick.col] = null;
    onChangeGrid(next);
    setGridPick(null);
  }

  function handleSubmit(): void {
    if (locked) return;
    const placements = gridToPlacements(grid, player);
    const err = validateSetup(player, placements);
    if (err) {
      setNotice(err);
      return;
    }
    setNotice('');
    setTrayPick(null);
    setGridPick(null);
    onSubmit(placements);
  }

  return (
    <>
      <header className="bar">
        <span className={`pip p${player}`} />
        <FlagArt flagId={flagId} className="flag-badge" />
        <h2 className="h2">{playerName}: arrange army</h2>
        {headerRight}
        <button type="button" className="link" onClick={onOpenGuide}>
          Ranks
        </button>
      </header>

      {!locked && onChangeFlag && (
        <FlagPicker value={flagId} onChange={onChangeFlag} label="Your flag" />
      )}

      {!locked && colorId && onChangeColor && (
        <ColorPicker
          value={colorId}
          onChange={onChangeColor}
          disabledColor={takenColor}
          label="Military color"
        />
      )}

      <p className="muted">
        {hint ?? 'Tap a piece below, then tap a square. Tap a placed piece to move or swap it.'}
      </p>

      <p className="edge">
        <span>Enemy side</span>
        <span>{placed}/{ARMY_SIZE} placed</span>
      </p>

      <div className="board setup" role="group" aria-label="Your three rows">
        {showRows.flatMap((r) =>
          cols.map((c) => {
            const rk = grid[r][c];
            const isSel = Boolean(gridPick && gridPick.row === r && gridPick.col === c);
            const cls = ['cell', 'home', isSel ? 'sel' : ''].filter(Boolean).join(' ');
            const rowName = r === showRows[0] ? 'front' : r === showRows[2] ? 'back' : 'middle';
            const label = rk ? `${RANK_INFO[rk].name}, ${rowName} row` : `Empty ${rowName} square`;

            return (
              <button
                key={`${r}-${c}`}
                type="button"
                className={cls}
                disabled={locked}
                aria-label={label}
                onClick={() => handleTapCell(r, c)}
              >
                {rk && <PieceTile rank={rk} owner={player} flagId={flagId} />}
              </button>
            );
          }),
        )}
      </div>

      <p className="edge">
        <span>Your back row</span>
      </p>

      <div className="tray" role="group" aria-label="Pieces left to place">
        {RANKS.map((r) => {
          const n = remaining[r.rank];
          const cls = ['chip', trayPick === r.rank ? 'sel' : '', n === 0 ? 'empty' : '']
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={r.rank}
              type="button"
              className={cls}
              disabled={locked || n === 0}
              aria-label={`${r.name}, ${n} left to place`}
              onClick={() => handleTapTray(r.rank)}
            >
              <PieceTile rank={r.rank} owner={player} flagId={flagId} />
              <span className="n">&times;{n}</span>
            </button>
          );
        })}
      </div>

      {!locked && (
        <div className="row">
          <button type="button" className="btn" onClick={handleRandom}>
            {confirmReset === 'random' ? 'Tap again: Random' : 'Random'}
          </button>
          <button type="button" className="btn" onClick={handleClear} disabled={placed === 0}>
            {confirmReset === 'clear' ? 'Tap again: Clear' : 'Clear'}
          </button>
          {gridPick && (
            <button type="button" className="btn" onClick={handleUnplace}>
              Return to tray
            </button>
          )}
        </div>
      )}

      {notice && (
        <p className="note bad" role="alert">
          {notice}
        </p>
      )}

      <button
        type="button"
        className="btn primary wide"
        disabled={locked || placed !== ARMY_SIZE}
        onClick={handleSubmit}
      >
        {locked
          ? 'Army locked in'
          : placed === ARMY_SIZE
            ? submitLabel
            : `Place ${ARMY_SIZE - placed} more`}
      </button>
    </>
  );
}
