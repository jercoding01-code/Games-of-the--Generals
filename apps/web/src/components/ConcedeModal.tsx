import { useEffect, useRef } from 'react';

interface ConcedeModalProps {
  open: boolean;
  opponentName: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConcedeModal({ open, opponentName, onConfirm, onCancel }: ConcedeModalProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="modal"
      role="alertdialog"
      aria-modal="true"
      aria-label="Concede the game"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="sheet small">
        <h2 className="h2">Concede the game?</h2>
        <p>{opponentName} wins and the match ends.</p>
        <div className="row">
          <button ref={cancelRef} type="button" className="btn" onClick={onCancel}>
            Keep playing
          </button>
          <button type="button" className="btn danger" onClick={onConfirm}>
            Concede
          </button>
        </div>
      </div>
    </div>
  );
}
