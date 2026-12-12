import type { ReactNode } from 'react';
import { RANK_INFO, other, type EndReason, type FlagId, type Player, type PlayerView } from '@generals/engine';
import { describeLast, formatEndSummary, topSurvivor } from '../lib/helpers.js';
import { Board } from './Board.js';
import { FlagArt } from './FlagArt.js';
import { PieceTile } from './PieceTile.js';

interface GameOverPanelProps {
  view: PlayerView | null;
  winner: Player | null;
  reason: EndReason | null;
  names: [string, string];
  flags: [FlagId, FlagId];
  mySeat: Player;
  isOnline: boolean;
  rematchVotes?: [boolean, boolean];
  opponentConnected?: boolean;
  onPrimaryAction: () => void;
  onMainMenu: () => void;
  emoteSlot?: ReactNode;
}

export function GameOverPanel({
  view,
  winner,
  reason,
  names,
  flags,
  mySeat,
  isOnline,
  rematchVotes,
  opponentConnected = true,
  onPrimaryAction,
  onMainMenu,
  emoteSlot,
}: GameOverPanelProps) {
  const isCancelled = reason === 'cancelled' || winner === null;
  const headerClass = isCancelled ? 'win neutral' : `win p${winner}`;
  const heading = isCancelled ? 'Match cancelled' : `${names[winner]} wins`;
  const summary = formatEndSummary(reason, winner, names, view?.lastEvent ?? null);

  const opp = other(mySeat);
  const myVote = rematchVotes?.[mySeat] ?? false;
  const oppVote = rematchVotes?.[opp] ?? false;
  const mvp = view ? topSurvivor(view) : null;

  let primaryLabel = 'Play again';
  if (isOnline) {
    if (isCancelled || !opponentConnected) primaryLabel = 'Back to lobby';
    else if (myVote) primaryLabel = 'Waiting for opponent...';
    else if (oppVote) primaryLabel = 'Accept rematch!';
    else primaryLabel = 'Rematch';
  }

  return (
    <>
      <section className={headerClass}>
        <p className="kicker">Game over{view ? ` · ${view.moveCount} moves` : ''}</p>
        <h1 className="win-head">
          {!isCancelled && winner !== null && (
            <>
              <FlagArt flagId={flags[winner]} className="flag-badge" />{' '}
            </>
          )}
          {heading}
        </h1>
        <p>{summary}</p>
      </section>

      {view && (
        <>
          {view.lastEvent && <p className="note">{describeLast(view, names)}</p>}
          {mvp && (
            <p className="mvp-banner">
              <FlagArt flagId={flags[mvp.owner]} className="flag-badge" />
              <span>
                Top survivor: <b>{names[mvp.owner]}&rsquo;s {RANK_INFO[mvp.rank].name}</b> &mdash;{' '}
                {mvp.wins} clash win{mvp.wins === 1 ? '' : 's'}
              </span>
            </p>
          )}
          <p className="muted">Both armies are revealed.</p>
          <Board
            view={view}
            names={names}
            flags={flags}
            interactive={false}
            selected={null}
            targets={[]}
            animate={false}
          />

          <div className="card">
            <div className="lost">
              <FlagArt flagId={flags[mySeat]} className="flag-badge" />
              <span className="muted">{names[mySeat]} out:</span>
              <span className="chips">
                {view.ownLost.length > 0
                  ? view.ownLost.map((r, i) => (
                      <PieceTile key={i} rank={r} owner={mySeat} flagId={flags[mySeat]} small />
                    ))
                  : <span className="muted">none</span>}
              </span>
            </div>
            <div className="lost">
              <FlagArt flagId={flags[opp]} className="flag-badge" />
              <span className="muted">{names[opp]} out:</span>
              <span className="chips">
                {view.enemyLost && view.enemyLost.length > 0
                  ? view.enemyLost.map((r, i) => (
                      <PieceTile key={i} rank={r} owner={opp} flagId={flags[opp]} small />
                    ))
                  : <span className="muted">none</span>}
              </span>
            </div>
          </div>
        </>
      )}

      {emoteSlot}

      <div className="row">
        <button
          type="button"
          className="btn primary"
          disabled={isOnline && !isCancelled && opponentConnected && myVote}
          onClick={onPrimaryAction}
        >
          {primaryLabel}
        </button>
        <button type="button" className="btn" onClick={onMainMenu}>
          Main menu
        </button>
      </div>
    </>
  );
}
