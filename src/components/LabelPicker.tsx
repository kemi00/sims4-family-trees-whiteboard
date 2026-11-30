import { useId, useState, type KeyboardEvent } from 'react';
import { Plus } from '../icons.ts';
import { freeMarkerSymbol, markerColor, markerSuggestions, newMarkerId } from '../lib/markers.ts';
import type { SimMarker, SimNode } from '../types/whiteboard.ts';
import { CloseButton } from './CloseButton.tsx';
import { LabelSymbols } from './LabelSymbols.tsx';

/** Labels shown before anything is typed: the most used; typing finds the rest. */
const FIRST = 8;

/** The enter key that picks, not one that ends an input method's composing. */
const picks = (e: KeyboardEvent) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229;

type Props = {
  /** What it labels, said at its top: "Label 5 sims", "Label the 25 sims in this list". */
  title: string;
  /** The sims it labels, pets left out. */
  sims: readonly SimNode[];
  /** A line under the title, such as why some were left out. */
  note?: string;
  /** The board's labels. */
  defs: readonly SimMarker[];
  /** How many sims on the board carry each label: the most used come first. */
  counts: ReadonlyMap<string, number>;
  /** A label given to all of them (`on`) or taken off all of them; `isNew` when it joins the board's list too. */
  onSet: (def: SimMarker, on: boolean, isNew: boolean) => void;
  onClose: () => void;
};

/**
 * Many sims labelled at once, as a mail app labels many messages: each
 * label with a box saying whether all of them have it (ticked), some (a
 * dash) or none, and how many. A press gives it to all of them; on a full
 * tick it takes it off all of them. Find a label by name, or make a new one
 * with its symbol. Each press is one undo step.
 */
export function LabelPicker({ title, sims, note, defs, counts, onSet, onClose }: Props) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [making, setMaking] = useState<string | null>(null);
  const [mark, setMark] = useState('★');
  const total = sims.length;
  const has = (d: SimMarker) => sims.filter((n) => n.markers?.includes(d.id)).length;
  const words = query.trim();
  const { list, exact } = markerSuggestions(defs, counts, query, new Set());
  const shown = words ? list : list.slice(0, FIRST);
  const more = list.length - shown.length;
  const toggle = (d: SimMarker) => onSet(d, has(d) < total, false);
  const startNew = () => {
    setMaking(words);
    setMark(freeMarkerSymbol(defs));
  };
  const add = () => {
    const label = (making ?? '').trim();
    if (!label) return;
    onSet({ id: newMarkerId(defs), label, mark }, true, true);
    setMaking(null);
    setQuery('');
  };
  const many = (k: number) => (k === total ? (total === 1 ? 'has it' : `all ${total}`) : k === 0 ? 'none' : `${k} of ${total}`);

  return (
    <div className="lpick" role="group" aria-labelledby={`${id}-title`}>
      <div className="lpick__head">
        <span className="lpick__title" id={`${id}-title`}>
          {title}
        </span>
        <CloseButton label="Close the labels" onClick={onClose} />
      </div>
      {note && <p className="lpick__note">{note}</p>}
      {making !== null ? (
        <div className="lpick__new" role="group" aria-label="New label">
          <label className="lpick__field">
            <span>New label</span>
            <input
              type="text"
              autoFocus
              value={making}
              onChange={(e) => setMaking(e.target.value)}
              onKeyDown={(e) => {
                if (picks(e)) {
                  e.preventDefault();
                  e.stopPropagation();
                  add();
                } else if (e.key === 'Escape') {
                  e.stopPropagation();
                  setMaking(null);
                }
              }}
            />
          </label>
          <LabelSymbols value={mark} onChange={setMark} label="Its symbol" />
          <div className="lpick__actions">
            <button type="button" className="lpick__btn" onClick={() => setMaking(null)}>
              Cancel
            </button>
            <button type="button" className="lpick__btn lpick__btn--go" disabled={!making.trim()} onClick={add}>
              {total === 1 ? 'Add label' : `Give it to all ${total}`}
            </button>
          </div>
        </div>
      ) : (
        <>
          <input
            type="search"
            className="lpick__find"
            value={query}
            placeholder={defs.length ? 'Find or make a label' : 'Name a new label'}
            aria-label="Find or make a label"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (picks(e)) {
                // Enter: the label named that, else the first found, else a new one.
                e.preventDefault();
                e.stopPropagation();
                const d = exact ?? shown[0];
                if (d) toggle(d);
                else if (words) startNew();
              } else if (e.key === 'Escape') {
                // Clears the search first, then closes.
                e.stopPropagation();
                if (query) setQuery('');
                else onClose();
              }
            }}
          />
          <ul className="lpick__list">
            {shown.map((d) => {
              const k = has(d);
              const state = k === total ? true : k === 0 ? false : 'mixed';
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={state}
                    className="lpick__row"
                    title={k === total ? `Take ${d.label} off ${total === 1 ? 'this sim' : `all ${total}`}` : `Give ${d.label} to ${total === 1 ? 'this sim' : `all ${total}`}`}
                    onClick={() => toggle(d)}
                  >
                    <span className="lpick__box" aria-hidden="true">
                      {state === true ? '✓' : state === 'mixed' ? '–' : ''}
                    </span>
                    <span className="lpick__mark" style={{ color: markerColor(d.mark) }} aria-hidden="true">
                      {d.mark}
                    </span>
                    <span className="lpick__name">{d.label}</span>
                    <span className="lpick__n">{many(k)}</span>
                  </button>
                </li>
              );
            })}
            {words && !exact && (
              <li>
                <button type="button" className="lpick__row lpick__row--new" onClick={startNew}>
                  <Plus size={13} aria-hidden="true" />
                  <span className="lpick__name">New label “{words}”</span>
                </button>
              </li>
            )}
            {!words && (
              <li>
                <button type="button" className="lpick__row lpick__row--new" onClick={startNew}>
                  <Plus size={13} aria-hidden="true" />
                  <span className="lpick__name">New label</span>
                </button>
              </li>
            )}
          </ul>
          {more > 0 && <p className="lpick__note">Type to find {more} more.</p>}
        </>
      )}
    </div>
  );
}
