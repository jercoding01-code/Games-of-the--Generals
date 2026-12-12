import type { CSSProperties } from 'react';
import { DEFAULT_FLAGS, RANK_INFO, type FlagId, type Player, type Rank } from '@generals/engine';
import { RankArt } from './RankArt.js';

interface PieceTileProps {
  rank: Rank | null;
  owner: Player;
  flagId?: FlagId;
  wins?: number;
  small?: boolean;
  className?: string;
  style?: CSSProperties;
}

export function PieceTile({
  rank,
  owner,
  flagId,
  wins = 0,
  small = false,
  className,
  style,
}: PieceTileProps) {
  const size = small ? ' sm' : '';
  const extra = className ? ` ${className}` : '';
  const pip =
    wins > 0 ? (
      <span
        className="pc-wins"
        title={`${wins} clash win${wins === 1 ? '' : 's'}`}
      >
        &starf;{wins}
      </span>
    ) : null;

  if (rank === null) {
    return (
      <span className={`pc hid p${owner}${size}${extra}`} style={style} aria-hidden="true">
        {pip}
        <span className="pc-back-mark" />
      </span>
    );
  }

  const info = RANK_INFO[rank];
  const resolvedFlag = flagId ?? DEFAULT_FLAGS[owner];
  return (
    <span
      className={`pc p${owner}${size}${rank === 'FLAG' ? ' flag' : ''}${extra}`}
      style={style}
      aria-hidden="true"
    >
      {pip}
      <RankArt rank={rank} flagId={resolvedFlag} />
      <b className="pc-lbl">{info.short}</b>
    </span>
  );
}
