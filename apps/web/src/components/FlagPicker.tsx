import { useState } from 'react';
import { FLAG_NAMES, FLAG_OPTIONS, type FlagId } from '@generals/engine';
import { FlagArt } from './FlagArt.js';

interface FlagPickerProps {
  value: FlagId;
  onChange: (flagId: FlagId) => void;
  label?: string;
}

export function FlagPicker({ value, onChange, label = 'Representing flag' }: FlagPickerProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flag-picker">
      <button
        type="button"
        className="flag-summary"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="flag-summary-label">{label}</span>
        <span className="flag-summary-val">
          <FlagArt flagId={value} className="flag-badge" />
          <span>{FLAG_NAMES[value]}</span>
        </span>
        <span className="flag-summary-act">{open ? 'Done' : 'Change'}</span>
      </button>

      {open && (
        <div className="flag-grid" role="group" aria-label="Choose a flag to represent">
          {FLAG_OPTIONS.map((f) => {
            const active = f.id === value;
            return (
              <button
                key={f.id}
                type="button"
                className={`flag-opt${active ? ' active' : ''}`}
                aria-pressed={active}
                aria-label={`${f.name} flag`}
                onClick={() => {
                  onChange(f.id);
                  setOpen(false);
                }}
              >
                <FlagArt flagId={f.id} className="flag-opt-art" />
                <span className="flag-opt-name">{f.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
