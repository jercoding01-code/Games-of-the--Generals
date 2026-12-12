import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  COLS,
  RANK_INFO,
  ROWS,
  goalRow,
  homeRows,
  type FlagId,
  type PlayerView,
  type Square,
} from '@generals/engine';
import { clashOutcomeForViewer, orient, type ViewerClashOutcome } from '../lib/helpers.js';
import { PieceTile } from './PieceTile.js';

interface BoardProps {
  view: PlayerView;
  names: [string, string];
  flags: [FlagId, FlagId];
  interactive: boolean;
  selected: Square | null;
  targets: Square[];
  animate?: boolean;
  onSelectCell?: (row: number, col: number) => void;
}

interface ActiveMoveFx {
  key: number;
  from: Square;
  to: Square;
  clash: boolean;
  outcome: ViewerClashOutcome | null;
  result: 'attacker' | 'defender' | 'both' | null;
}

const sameSq = (a: Square | null, r: number, c: number): boolean =>
  Boolean(a && a.row === r && a.col === c);

const CALLOUT_TEXT: Record<ViewerClashOutcome, string> = {
  win: 'WON!',
  defend: 'HELD!',
  loss: 'OUT!',
  tie: 'BOTH OUT!',
};

export function Board({
  view,
  names,
  flags,
  interactive,
  selected,
  targets,
  animate = true,
  onSelectCell,
}: BoardProps) {
  const { rows, cols } = orient(view.viewer);
  const mineRows = homeRows(view.viewer);
  const goal = goalRow(view.viewer);
  const last = view.lastEvent;

  const prevMoveRef = useRef<number>(view.moveCount);
  const [fx, setFx] = useState<ActiveMoveFx | null>(null);

  useEffect(() => {
    if (!animate || !view.lastEvent || view.moveCount <= 0) {
      prevMoveRef.current = view.moveCount;
      setFx(null);
      return;
    }
    if (view.moveCount === prevMoveRef.current) return;
    prevMoveRef.current = view.moveCount;

    const e = view.lastEvent;
    setFx({
      key: view.moveCount,
      from: e.from,
      to: e.to,
      clash: e.clash,
      outcome: clashOutcomeForViewer(view),
      result: e.result,
    });

    const duration = e.clash ? 1150 : 320;
    const timer = setTimeout(() => {
      setFx((cur) => (cur && cur.key === view.moveCount ? null : cur));
    }, duration);
    return () => clearTimeout(timer);
  }, [animate, view]);

  const toRowIdx = fx ? rows.indexOf(fx.to.row) : -1;
  const toColIdx = fx ? cols.indexOf(fx.to.col) : -1;
  const fromRowIdx = fx ? rows.indexOf(fx.from.row) : -1;
  const fromColIdx = fx ? cols.indexOf(fx.from.col) : -1;

  const moveDeltaStyle: CSSProperties | undefined =
    fx && fromRowIdx >= 0 && toRowIdx >= 0
      ? ({
          '--dx': `${(fromColIdx - toColIdx) * 100}%`,
          '--dy': `${(fromRowIdx - toRowIdx) * 100}%`,
        } as CSSProperties)
      : undefined;

  const boardClass = `board${fx?.clash ? ' board-clash' : ''}`;

  return (
    <div className={boardClass} role="group" aria-label="Game board">
      {rows.flatMap((r, ri) =>
        cols.map((c, ci) => {
          const cell = view.board[r][c];
          const isTarget = targets.some((t) => t.row === r && t.col === c);
          const isAnimDest = Boolean(fx && sameSq(fx.to, r, c));

          const classes = [
            'cell',
            mineRows.includes(r) ? 'home' : '',
            r === goal ? 'goal' : '',
            last && sameSq(last.from, r, c) ? 'from' : '',
            last && sameSq(last.to, r, c) ? 'to' : '',
            interactive && sameSq(selected, r, c) ? 'sel' : '',
            isTarget ? (cell ? 'cap' : 'tgt') : '',
            isAnimDest ? 'anim-dest' : '',
          ]
            .filter(Boolean)
            .join(' ');

          let pieceMotionClass = '';
          let pieceStyle: CSSProperties | undefined;
          if (isAnimDest && fx && cell) {
            if (!fx.clash) {
              pieceMotionClass = 'piece-slide';
              pieceStyle = moveDeltaStyle;
            } else if (fx.result === 'attacker') {
              pieceMotionClass = 'piece-lunge';
              pieceStyle = moveDeltaStyle;
            } else if (fx.result === 'defender') {
              pieceMotionClass = 'piece-defend';
            }
          }

          const winsInfo = cell && cell.wins > 0 ? `, ${cell.wins} clash win${cell.wins === 1 ? '' : 's'}` : '';
          const who = cell
            ? cell.rank
              ? `${cell.owner === view.viewer ? 'Your' : names[cell.owner]} ${RANK_INFO[cell.rank].name}${winsInfo}`
              : `Enemy piece${winsInfo}`
            : 'Empty';
          const aria = `Row ${ri + 1}, column ${ci + 1}${r === goal ? ' (Flag goal row)' : ''}: ${who}`;

          const pieceEl = cell ? (
            <PieceTile
              key={isAnimDest && fx ? `${cell.id}-${fx.key}` : cell.id}
              rank={cell.rank}
              owner={cell.owner}
              flagId={flags[cell.owner]}
              wins={cell.wins}
              className={pieceMotionClass || undefined}
              style={pieceStyle}
            />
          ) : null;

          if (interactive) {
            return (
              <button
                key={`${r}-${c}`}
                type="button"
                className={classes}
                aria-label={aria}
                onClick={() => onSelectCell?.(r, c)}
              >
                {pieceEl}
              </button>
            );
          }

          return (
            <div key={`${r}-${c}`} className={classes} role="img" aria-label={aria}>
              {pieceEl}
            </div>
          );
        }),
      )}

      {fx && fx.clash && fx.outcome && toRowIdx >= 0 && toColIdx >= 0 && (
        <div
          key={`clash-${fx.key}`}
          className={`clash-overlay ${fx.outcome}`}
          style={{
            left: `${((toColIdx + 0.5) / COLS) * 100}%`,
            top: `${((toRowIdx + 0.5) / ROWS) * 100}%`,
          }}
          aria-hidden="true"
        >
          <svg viewBox="0 0 64 64" className="clash-burst">
            <polygon
              points="32,2 39,22 60,14 44,31 62,42 40,42 44,62 31,45 16,60 22,40 2,36 22,26 8,10 26,20"
              fill="currentColor"
            />
          </svg>
          <span
            className={`clash-callout ${fx.outcome}${toRowIdx === 0 ? ' below' : ''}${toColIdx === 0 ? ' edge-left' : toColIdx === COLS - 1 ? ' edge-right' : ''}`}
          >
            {CALLOUT_TEXT[fx.outcome]}
          </span>
        </div>
      )}
    </div>
  );
}
