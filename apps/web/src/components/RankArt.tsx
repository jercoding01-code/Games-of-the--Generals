import { DEFAULT_FLAGS, type FlagId, type Rank } from '@generals/engine';
import { FlagArt } from './FlagArt.js';

interface RankArtProps {
  rank: Rank;
  flagId?: FlagId;
}

function starPoints(cx: number, cy: number, outerR: number, innerR: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    pts.push(`${(cx + Math.cos(angle) * r).toFixed(2)},${(cy + Math.sin(angle) * r).toFixed(2)}`);
  }
  return pts.join(' ');
}

function Star({ cx, cy, r = 4.6 }: { cx: number; cy: number; r?: number }) {
  return (
    <polygon
      points={starPoints(cx, cy, r, r * 0.44)}
      fill="#f5cc3b"
      stroke="#231a04"
      strokeWidth="0.9"
      strokeLinejoin="round"
    />
  );
}

function Sun({ cx, cy, r = 5.4 }: { cx: number; cy: number; r?: number }) {
  const rays: string[] = [];
  for (let i = 0; i < 16; i++) {
    const rad = i % 2 === 0 ? r : r * 0.48;
    const angle = (Math.PI / 8) * i - Math.PI / 2;
    rays.push(`${(cx + Math.cos(angle) * rad).toFixed(2)},${(cy + Math.sin(angle) * rad).toFixed(2)}`);
  }
  return (
    <g>
      <polygon
        points={rays.join(' ')}
        fill="#f7d559"
        stroke="#231a04"
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
      <circle cx={cx} cy={cy} r={r * 0.36} fill="#fff4c4" stroke="#231a04" strokeWidth="0.7" />
    </g>
  );
}

function OfficerTriangle({ cx, cy, size = 5.2 }: { cx: number; cy: number; size?: number }) {
  const top = `${cx},${(cy - size).toFixed(2)}`;
  const left = `${(cx - size * 0.95).toFixed(2)},${(cy + size * 0.72).toFixed(2)}`;
  const right = `${(cx + size * 0.95).toFixed(2)},${(cy + size * 0.72).toFixed(2)}`;
  return (
    <polygon
      points={`${top} ${right} ${left}`}
      fill="#ffffff"
      stroke="#f2c230"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
  );
}

function Chevron({ y, span = 12 }: { y: number; span?: number }) {
  return (
    <polyline
      points={`${20 - span},${y + 4.8} 20,${y} ${20 + span},${y + 4.8}`}
      fill="none"
      stroke="#ffffff"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

export function RankArt({ rank, flagId = DEFAULT_FLAGS[0] }: RankArtProps) {
  if (rank === 'FLAG') {
    return (
      <div className="pc-flag-wrap" aria-hidden="true">
        <span className="pc-pole" />
        <FlagArt flagId={flagId} className="pc-flag-svg" />
      </div>
    );
  }

  return (
    <svg viewBox="0 0 40 26" className="pc-art" aria-hidden="true">
      {renderRankSymbol(rank)}
    </svg>
  );
}

function renderRankSymbol(rank: Exclude<Rank, 'FLAG'>) {
  switch (rank) {
    case 'G5':
      return (
        <>
          <Star cx={14} cy={7.2} r={4.2} />
          <Star cx={26} cy={7.2} r={4.2} />
          <Star cx={9} cy={17.8} r={4.2} />
          <Star cx={20} cy={17.8} r={4.2} />
          <Star cx={31} cy={17.8} r={4.2} />
        </>
      );
    case 'G4':
      return (
        <>
          <Star cx={13.5} cy={7.4} r={4.5} />
          <Star cx={26.5} cy={7.4} r={4.5} />
          <Star cx={13.5} cy={18.4} r={4.5} />
          <Star cx={26.5} cy={18.4} r={4.5} />
        </>
      );
    case 'G3':
      return (
        <>
          <Star cx={20} cy={7.2} r={4.7} />
          <Star cx={12.5} cy={18.2} r={4.7} />
          <Star cx={27.5} cy={18.2} r={4.7} />
        </>
      );
    case 'G2':
      return (
        <>
          <Star cx={12.5} cy={13} r={5.4} />
          <Star cx={27.5} cy={13} r={5.4} />
        </>
      );
    case 'G1':
      return <Star cx={20} cy={13} r={7.8} />;

    case 'COL':
      return (
        <>
          <Sun cx={20} cy={7.2} r={5.1} />
          <Sun cx={12.2} cy={18.2} r={5.1} />
          <Sun cx={27.8} cy={18.2} r={5.1} />
        </>
      );
    case 'LTC':
      return (
        <>
          <Sun cx={12.4} cy={13} r={5.8} />
          <Sun cx={27.6} cy={13} r={5.8} />
        </>
      );
    case 'MAJ':
      return <Sun cx={20} cy={13} r={8.4} />;

    case 'CPT':
      return (
        <>
          <OfficerTriangle cx={20} cy={7.4} size={4.4} />
          <OfficerTriangle cx={12.2} cy={18.4} size={4.4} />
          <OfficerTriangle cx={27.8} cy={18.4} size={4.4} />
        </>
      );
    case 'LT1':
      return (
        <>
          <OfficerTriangle cx={12.4} cy={13} size={5.4} />
          <OfficerTriangle cx={27.6} cy={13} size={5.4} />
        </>
      );
    case 'LT2':
      return <OfficerTriangle cx={20} cy={13.4} size={7.6} />;

    case 'SGT':
      return (
        <>
          <Chevron y={5.2} span={11} />
          <Chevron y={11.2} span={11} />
          <Chevron y={17.2} span={11} />
        </>
      );
    case 'PVT':
      return <Chevron y={10.5} span={12} />;

    case 'SPY':
      return (
        <g>
          {/* Trench coat collar */}
          <polygon
            points="9,24.5 14.5,17.2 20,21.4 25.5,17.2 31,24.5"
            fill="#141a20"
            stroke="#d8dee6"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          {/* Spy shades */}
          <rect x="11.5" y="11.5" width="7.2" height="4.4" rx="1.3" fill="#0d1115" stroke="#f2c230" strokeWidth="1" />
          <rect x="21.3" y="11.5" width="7.2" height="4.4" rx="1.3" fill="#0d1115" stroke="#f2c230" strokeWidth="1" />
          <line x1="18.7" y1="13.1" x2="21.3" y2="13.1" stroke="#f2c230" strokeWidth="1.2" />
          <line x1="13" y1="12.8" x2="15.8" y2="12.8" stroke="rgba(255,255,255,0.75)" strokeWidth="0.9" strokeLinecap="round" />
          <line x1="22.8" y1="12.8" x2="25.6" y2="12.8" stroke="rgba(255,255,255,0.75)" strokeWidth="0.9" strokeLinecap="round" />
          {/* Fedora crown, band, and wide brim */}
          <path d="M12.2,9.2 L14.4,2.8 L20,4.1 L25.6,2.8 L27.8,9.2 Z" fill="#1b222a" stroke="#d8dee6" strokeWidth="1" strokeLinejoin="round" />
          <rect x="12.4" y="7.5" width="15.2" height="2.1" fill="#f2c230" />
          <ellipse cx="20" cy="10.1" rx="14.5" ry="2.2" fill="#11161c" stroke="#d8dee6" strokeWidth="1" />
        </g>
      );
  }
}
