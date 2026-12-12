import { useEffect, useState } from 'react';
import { formatCountdown } from '../lib/helpers.js';

interface TimerBadgeProps {
  deadline: number | null;
  turnSeconds: number;
  label?: string;
}

export function TimerBadge({ deadline, turnSeconds, label }: TimerBadgeProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!deadline) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [deadline]);

  if (turnSeconds <= 0 || !deadline) {
    return <span className="timer">{label ? `${label}: ` : ''}No timer</span>;
  }

  const leftMs = deadline - now;
  const urgent = leftMs > 0 && leftMs <= 15_000;

  return (
    <span className={`timer${urgent ? ' urgent' : ''}`} aria-label="Turn countdown timer">
      {label ? `${label} ` : ''}
      {formatCountdown(leftMs)}
    </span>
  );
}
