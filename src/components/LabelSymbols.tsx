import { MARKER_SYMBOLS } from '../lib/markers.ts';

/**
 * A label's symbol, picked from the sixteen (MARKER_SYMBOLS) in two rows of
 * eight, each in its colour: the label editor, a new label, the Labels panel.
 */
export function LabelSymbols({ value, onChange, label }: { value: string; onChange: (mark: string) => void; label: string }) {
  return (
    <span className="labelsyms" role="radiogroup" aria-label={label}>
      {MARKER_SYMBOLS.map((s) => (
        <button
          key={s.mark}
          type="button"
          role="radio"
          aria-checked={value === s.mark}
          aria-label={s.name}
          title={s.name}
          style={{ color: s.color }}
          onClick={() => onChange(s.mark)}
        >
          {s.mark}
        </button>
      ))}
    </span>
  );
}
