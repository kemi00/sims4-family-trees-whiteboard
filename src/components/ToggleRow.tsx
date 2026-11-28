import type { Icon } from '../icons.ts';

/**
 * An on/off setting in a panel: its name, what it does, and a switch on the
 * right. Filters, Highlight, Calendar years and stage lengths share it.
 */
export function ToggleRow({
  icon: Glyph,
  label,
  note,
  tip,
  on,
  disabled,
  onClick,
}: {
  icon: Icon;
  label: string;
  note?: string;
  /** More on what it does, as the board's tip. */
  tip?: string;
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} className="fpanel__row" data-tip={tip} onClick={onClick}>
      <Glyph aria-hidden="true" />
      <span className="fpanel__text">
        {label}
        {note && <small>{note}</small>}
      </span>
      <span className="switch" aria-hidden="true" />
    </button>
  );
}
