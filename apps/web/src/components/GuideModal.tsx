import { useEffect, useRef, useState } from 'react';
import { DEFAULT_FLAGS, RANKS, type FlagId, type Player } from '@generals/engine';
import { PieceTile } from './PieceTile.js';

interface GuideModalProps {
  open: boolean;
  flagId?: FlagId;
  owner?: Player;
  onClose: () => void;
}

export function GuideModal({
  open,
  flagId = DEFAULT_FLAGS[0],
  owner = 0,
  onClose,
}: GuideModalProps) {
  const [tab, setTab] = useState<'howto' | 'ranks'>('ranks');
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal"
      role="dialog"
      aria-modal="true"
      aria-label="Ranks and rules"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet">
        <div className="sheet-head">
          <h2 className="h2">How to play &amp; ranks</h2>
          <button ref={closeRef} type="button" className="link" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ranks'}
            className={`tab-btn${tab === 'ranks' ? ' active' : ''}`}
            onClick={() => setTab('ranks')}
          >
            Ranks &amp; Rules
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'howto'}
            className={`tab-btn${tab === 'howto' ? ' active' : ''}`}
            onClick={() => setTab('howto')}
          >
            Quick Tutorial
          </button>
        </div>

        {tab === 'ranks' ? (
          <>
            <ul className="ranks">
              {RANKS.map((r) => (
                <li key={r.rank}>
                  <PieceTile rank={r.rank} owner={owner} flagId={flagId} small />
                  <span className="rn">{r.name}</span>
                  <span className="rc">&times;{r.count}</span>
                </li>
              ))}
            </ul>
            <h3 className="h3">Moving</h3>
            <p>
              Move one piece one square forward, back or sideways. No diagonals. Move onto an enemy
              piece to challenge it.
            </p>
            <h3 className="h3">Challenges</h3>
            <ul className="rules">
              <li>The higher officer wins. Equal ranks are both removed.</li>
              <li>Every officer beats a Private.</li>
              <li>A Spy beats every officer, even the 5-Star General.</li>
              <li>A Private beats a Spy. Spy against Spy removes both.</li>
              <li>Any piece captures a Flag. A Flag that challenges the other Flag wins.</li>
              <li>You never see the enemy&rsquo;s rank until the game ends.</li>
            </ul>
            <h3 className="h3">Winning</h3>
            <ul className="rules">
              <li>Capture the enemy Flag.</li>
              <li>
                Or walk your Flag to the gold-lined far row. If an enemy piece is orthogonally next
                to it, they get one turn to capture it (without being told it is your Flag). If it
                survives, you win.
              </li>
              <li>Conceding, timing out, or failing to rejoin hands the win to the opponent.</li>
            </ul>
          </>
        ) : (
          <>
            <h3 className="h3">1. Secret Deployment</h3>
            <p>
              Place all 21 pieces anywhere inside your 3 home rows. Put your Flag in a safe spot or
              bluff with decoys — your opponent only sees striped tiles.
            </p>
            <h3 className="h3">2. Bluff &amp; Probe</h3>
            <p>
              Privates and lower officers scout forward to find enemy Spies and draw out high
              Generals. Remember which enemy pieces survived challenges to deduce their rank.
            </p>
            <h3 className="h3">3. The Spy-Private Triangle</h3>
            <p>
              Spies beat every General (5★ down to Sergeant), but all 6 Privates beat Spies! Keep
              your Privates close to protect your 5-Star General.
            </p>
            <h3 className="h3">4. Play on Two Devices</h3>
            <p>
              Tap <strong>Create room</strong> on device 1 and share the 6-character code or invite
              link with device 2. If someone drops Wi-Fi, refreshing automatically rejoins within 2
              minutes.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
