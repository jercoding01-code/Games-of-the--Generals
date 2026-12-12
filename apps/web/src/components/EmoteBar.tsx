import { useEffect, useState } from 'react';
import { PRESET_EMOTES, type EmoteId } from '@generals/engine';

interface EmoteBarProps {
  muted: boolean;
  onToggleMute: () => void;
  onSend: (id: EmoteId) => void;
  cooldownUntil: number;
  lastEmote: { senderName: string; text: string; id: number } | null;
}

export function EmoteBar({
  muted,
  onToggleMute,
  onSend,
  cooldownUntil,
  lastEmote,
}: EmoteBarProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    setNow(Date.now());
    const id = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= cooldownUntil) clearInterval(id);
    }, 200);
    return () => clearInterval(id);
  }, [cooldownUntil]);

  const coolingDown = cooldownUntil > now;

  return (
    <section className="stack" aria-label="Preset messages">
      {!muted && lastEmote && (
        <p className="emote-toast" aria-live="polite">
          {lastEmote.senderName}: &ldquo;{lastEmote.text}&rdquo;
        </p>
      )}
      <div className="emote-bar">
        {PRESET_EMOTES.map((e) => (
          <button
            key={e.id}
            type="button"
            className="emote-btn"
            disabled={coolingDown}
            onClick={() => onSend(e.id)}
          >
            {e.text}
          </button>
        ))}
        <button type="button" className="emote-btn" onClick={onToggleMute}>
          {muted ? 'Unmute chat' : 'Mute'}
        </button>
      </div>
    </section>
  );
}
