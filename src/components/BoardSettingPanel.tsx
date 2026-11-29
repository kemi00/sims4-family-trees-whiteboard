import type { Icon } from '../icons.ts';
import { CaretRight } from '../icons.ts';

/** A board setting summed up in one row (Your save › On the board), opening its panel. */
export function SettingRow({ icon: Glyph, title, summary, onOpen }: { icon: Icon; title: string; summary: string; onOpen: () => void }) {
  return (
    <button type="button" className="calrow" aria-haspopup="dialog" onClick={onOpen}>
      <Glyph aria-hidden="true" />
      <span className="pop__stack">
        {title}
        <span className="pop__sub">{summary}</span>
      </span>
      <CaretRight className="calrow__end" aria-hidden="true" />
    </button>
  );
}
