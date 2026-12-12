import { useId } from 'react';
import { FLAG_NAMES, type FlagId } from '@generals/engine';

interface FlagArtProps {
  flagId: FlagId;
  className?: string;
}

export function FlagArt({ flagId, className }: FlagArtProps) {
  const uid = useId().replace(/:/g, '');
  const clipId = `flag-clip-${uid}`;

  return (
    <svg
      viewBox="0 0 36 24"
      className={className}
      role="img"
      aria-label={`${FLAG_NAMES[flagId]} flag`}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y="0" width="36" height="24" rx="2" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        {renderFlag(flagId, uid)}
      </g>
      <rect
        x="0.5"
        y="0.5"
        width="35"
        height="23"
        rx="2"
        fill="none"
        stroke="rgba(0,0,0,0.32)"
        strokeWidth="1"
      />
    </svg>
  );
}

function renderFlag(flagId: FlagId, uid: string) {
  switch (flagId) {
    case 'ph':
      return (
        <>
          <rect width="36" height="12" fill="#0038a8" />
          <rect y="12" width="36" height="12" fill="#ce1126" />
          <polygon points="0,0 17,12 0,24" fill="#ffffff" />
          <circle cx="6.2" cy="12" r="2.7" fill="#fcd116" />
          <g stroke="#fcd116" strokeWidth="1" strokeLinecap="round">
            <line x1="6.2" y1="7.7" x2="6.2" y2="16.3" />
            <line x1="1.9" y1="12" x2="10.5" y2="12" />
            <line x1="3.2" y1="9" x2="9.2" y2="15" />
            <line x1="9.2" y1="9" x2="3.2" y2="15" />
          </g>
          <circle cx="2.5" cy="3.6" r="1.15" fill="#fcd116" />
          <circle cx="2.5" cy="20.4" r="1.15" fill="#fcd116" />
          <circle cx="13.2" cy="12" r="1.15" fill="#fcd116" />
        </>
      );

    case 'ca':
      return (
        <>
          <rect width="36" height="24" fill="#ffffff" />
          <rect width="9" height="24" fill="#d80621" />
          <rect x="27" width="9" height="24" fill="#d80621" />
          <polygon
            points="18,4.2 19.6,8.2 22.8,7.4 21.3,10.7 24.4,11.6 22,13.6 22.6,15.4 18.8,14.9 18.8,19.4 17.2,19.4 17.2,14.9 13.4,15.4 14,13.6 11.6,11.6 14.7,10.7 13.2,7.4 16.4,8.2"
            fill="#d80621"
          />
        </>
      );

    case 'us':
      return (
        <>
          <rect width="36" height="24" fill="#ffffff" />
          {[0, 2, 4, 6, 8, 10, 12].map((i) => (
            <rect key={i} y={i * (24 / 13)} width="36" height={24 / 13 + 0.2} fill="#b22234" />
          ))}
          <rect width="16" height="13" fill="#3c3b6e" />
          {[2.6, 6.2, 9.8].map((y, ri) =>
            [2.8, 6.4, 10, 13.4].map((x, ci) => (
              <circle
                key={`${ri}-${ci}`}
                cx={x + (ri % 2 === 1 ? 0.8 : 0)}
                cy={y}
                r="0.8"
                fill="#ffffff"
              />
            )),
          )}
        </>
      );

    case 'jp':
      return (
        <>
          <rect width="36" height="24" fill="#ffffff" />
          <circle cx="18" cy="12" r="6.6" fill="#bc002d" />
        </>
      );

    case 'kr':
      return (
        <>
          <rect width="36" height="24" fill="#ffffff" />
          <g transform="translate(18,12) rotate(-32)">
            <path d="M -5.5 0 A 5.5 5.5 0 0 1 5.5 0 Z" fill="#cd2e3a" />
            <path d="M -5.5 0 A 5.5 5.5 0 0 0 5.5 0 Z" fill="#0047a0" />
            <circle cx="-2.75" cy="0" r="2.75" fill="#cd2e3a" />
            <circle cx="2.75" cy="0" r="2.75" fill="#0047a0" />
          </g>
          <g stroke="#111111" strokeWidth="1.3">
            <line x1="5" y1="7" x2="9.5" y2="3.5" />
            <line x1="6.4" y1="8.7" x2="10.9" y2="5.2" />
            <line x1="26.5" y1="3.5" x2="31" y2="7" />
            <line x1="25.1" y1="5.2" x2="29.6" y2="8.7" />
            <line x1="5" y1="17" x2="9.5" y2="20.5" />
            <line x1="6.4" y1="15.3" x2="10.9" y2="18.8" />
            <line x1="26.5" y1="20.5" x2="31" y2="17" />
            <line x1="25.1" y1="18.8" x2="29.6" y2="15.3" />
          </g>
        </>
      );

    case 'gb':
      return (
        <>
          <rect width="36" height="24" fill="#012169" />
          <path d="M0,0 L36,24 M36,0 L0,24" stroke="#ffffff" strokeWidth="5" />
          <path d="M0,0 L36,24 M36,0 L0,24" stroke="#c8102e" strokeWidth="2.4" />
          <rect x="14.5" width="7" height="24" fill="#ffffff" />
          <rect y="8.5" width="36" height="7" fill="#ffffff" />
          <rect x="15.8" width="4.4" height="24" fill="#c8102e" />
          <rect y="9.8" width="36" height="4.4" fill="#c8102e" />
        </>
      );

    case 'au':
      return (
        <>
          <rect width="36" height="24" fill="#00008b" />
          <path d="M0,0 L18,12 M18,0 L0,12" stroke="#ffffff" strokeWidth="2.6" />
          <path d="M0,0 L18,12 M18,0 L0,12" stroke="#ff0000" strokeWidth="1.2" />
          <rect x="7.4" width="3.2" height="12" fill="#ffffff" />
          <rect y="4.4" width="18" height="3.2" fill="#ffffff" />
          <rect x="8.1" width="1.8" height="12" fill="#ff0000" />
          <rect y="5.1" width="18" height="1.8" fill="#ff0000" />
          <circle cx="9" cy="18" r="2.2" fill="#ffffff" />
          <circle cx="27" cy="5.2" r="1.2" fill="#ffffff" />
          <circle cx="23.5" cy="10.2" r="1.2" fill="#ffffff" />
          <circle cx="30.8" cy="9.5" r="1.2" fill="#ffffff" />
          <circle cx="27" cy="17.8" r="1.4" fill="#ffffff" />
          <circle cx="29.4" cy="13.8" r="0.9" fill="#ffffff" />
        </>
      );

    case 'fr':
      return (
        <>
          <rect width="12" height="24" fill="#0055a4" />
          <rect x="12" width="12" height="24" fill="#ffffff" />
          <rect x="24" width="12" height="24" fill="#ef4135" />
        </>
      );

    case 'de':
      return (
        <>
          <rect width="36" height="8" fill="#151515" />
          <rect y="8" width="36" height="8" fill="#dd0000" />
          <rect y="16" width="36" height="8" fill="#ffce00" />
        </>
      );

    case 'br':
      return (
        <>
          <rect width="36" height="24" fill="#009c3b" />
          <polygon points="18,3 32.5,12 18,21 3.5,12" fill="#ffdf00" />
          <circle cx="18" cy="12" r="5.2" fill="#002776" />
          <path d="M13,11.2 Q18,9.5 23,13.1" fill="none" stroke="#ffffff" strokeWidth="1.4" />
        </>
      );

    case 'mx':
      return (
        <>
          <rect width="12" height="24" fill="#006847" />
          <rect x="12" width="12" height="24" fill="#ffffff" />
          <rect x="24" width="12" height="24" fill="#ce1126" />
          <circle cx="18" cy="12" r="3" fill="#8c5a2b" />
          <path d="M15.2,13.5 A3.3,3.3 0 0 0 20.8,13.5" fill="none" stroke="#006847" strokeWidth="1.2" />
        </>
      );

    case 'crest': {
      const gradId = `crest-g-${uid}`;
      return (
        <>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#1b3a30" />
              <stop offset="100%" stopColor="#2f5c4e" />
            </linearGradient>
          </defs>
          <rect width="36" height="24" fill={`url(#${gradId})`} />
          <polygon points="0,19 29,0 36,0 36,5 7,24 0,24" fill="#f2c230" />
          <polygon
            points="18,4.8 19.9,9.4 24.8,9.8 21,13.1 22.2,18 18,15.3 13.8,18 15,13.1 11.2,9.8 16.1,9.4"
            fill="#ffffff"
            stroke="#1b3a30"
            strokeWidth="1"
          />
        </>
      );
    }
  }
}
