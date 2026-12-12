import { useState } from 'react';
import { COLOR_INFO, COLOR_OPTIONS, type ColorId } from '@generals/engine';

interface ColorPickerProps {
  value: ColorId;
  onChange: (colorId: ColorId) => void;
  disabledColor?: ColorId | null;
  label?: string;
}

export function ColorPicker({
  value,
  onChange,
  disabledColor = null,
  label = 'Military color',
}: ColorPickerProps) {
  const [open, setOpen] = useState(false);
  const current = COLOR_INFO[value];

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
          <span
            className="color-swatch sm"
            style={{ background: current.hex, borderColor: current.dim }}
            aria-hidden="true"
          />
          <span>{current.name}</span>
        </span>
        <span className="flag-summary-act">{open ? 'Done' : 'Change'}</span>
      </button>

      {open && (
        <div className="color-grid" role="group" aria-label="Choose a military army color">
          {COLOR_OPTIONS.map((c) => {
            const active = c.id === value;
            const taken = disabledColor === c.id;
            return (
              <button
                key={c.id}
                type="button"
                className={`color-opt${active ? ' active' : ''}${taken ? ' taken' : ''}`}
                disabled={taken}
                aria-pressed={active}
                aria-label={`${c.name}${taken ? ' (in use by opponent)' : ''}`}
                onClick={() => {
                  onChange(c.id);
                  setOpen(false);
                }}
              >
                <span
                  className="color-swatch"
                  style={{
                    background: `repeating-linear-gradient(135deg, ${c.hex} 0 6px, ${c.dim} 6px 12px)`,
                  }}
                  aria-hidden="true"
                />
                <span className="flag-opt-name">
                  {c.name}
                  {taken ? ' (In use)' : ''}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
