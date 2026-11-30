import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Plus, Trash, X } from '../icons.ts';
import { MARKER_SYMBOLS, freeMarkerSymbol, markerColor, markerSuggestions, newMarkerId } from '../lib/markers.ts';
import type { SimMarker } from '../types/whiteboard.ts';

/** The symbol picker: one symbol of MARKER_SYMBOLS, as a row of buttons. */
function SymbolPicker({ value, onChange, label }: { value: string; onChange: (mark: string) => void; label: string }) {
  return (
    <span className="edmarkers__symbols" role="radiogroup" aria-label={label}>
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

/** How many sims carry a label, in words. */
const carried = (n: number) => (n === 0 ? 'no one yet' : n === 1 ? '1 sim' : `${n} sims`);

/** Suggestions shown before anything is typed: the most used; typing finds the rest. */
const FIRST = 8;

/** The enter key that picks, not one that ends an input method's composing. */
const picks = (e: KeyboardEvent) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229;

/**
 * A sim's labels, in the editor (board only: nothing in the game; "markers"
 * in the data). The sim's labels as chips to take off, then one field that
 * suggests the board's labels as you type, most used first with how many
 * sims carry each, so the same label is given again rather than made twice;
 * a new one only when none fits, with its symbol. Given or taken off with
 * the editor's Save. Edit labels renames, re-symbols or removes them on
 * every card at once (one undo step each).
 */
export function SimMarkers({
  defs,
  counts,
  picked,
  onPick,
  onDefs,
}: {
  defs: readonly SimMarker[];
  /** How many sims on the board carry each label (markerCounts). */
  counts: ReadonlyMap<string, number>;
  picked: readonly string[];
  onPick: (ids: string[]) => void;
  onDefs: (next: SimMarker[], undoLabel: string) => void;
}) {
  const [mode, setMode] = useState<'pick' | 'new' | 'edit'>('pick');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [draft, setDraft] = useState('');
  const [mark, setMark] = useState(MARKER_SYMBOLS[2]!.mark);
  const id = useId();
  const has = new Set(picked);
  const mine = defs.filter((d) => has.has(d.id));
  const words = query.trim();
  const { list, exact } = markerSuggestions(defs, counts, query, has);
  const shown = words ? list : list.slice(0, FIRST);
  const more = list.length - shown.length;
  const given = exact && has.has(exact.id) ? exact : undefined;
  // The options in order: the board's labels that match, then a new one when none is named that.
  const options: ({ kind: 'label'; d: SimMarker } | { kind: 'new' })[] = [
    ...shown.map((d) => ({ kind: 'label' as const, d })),
    ...(words && !exact ? [{ kind: 'new' as const }] : []),
  ];
  const at = Math.min(active, options.length - 1);
  const listOpen = open && (options.length > 0 || !!given || more > 0);
  // The suggestions stay in view as they open and grow, as in a phone's half drawer they'd fall below its fold.
  const listRef = useRef<HTMLUListElement>(null);
  const rows = listOpen ? options.length + (given ? 1 : 0) + (more > 0 ? 1 : 0) : 0;
  useEffect(() => {
    if (rows) listRef.current?.scrollIntoView({ block: 'nearest' });
  }, [rows]);

  const give = (d: SimMarker) => {
    onPick([...picked, d.id]);
    setQuery('');
    setActive(0);
  };
  const startNew = () => {
    setDraft(words);
    setMark(freeMarkerSymbol(defs));
    setQuery('');
    setOpen(false);
    setMode('new');
  };
  const choose = (o: (typeof options)[number]) => (o.kind === 'label' ? give(o.d) : startNew());
  const add = () => {
    const label = draft.trim();
    if (!label) return;
    // Named as one the board has after all: give that one.
    const same = markerSuggestions(defs, counts, label, new Set()).exact;
    if (same) {
      if (!has.has(same.id)) onPick([...picked, same.id]);
    } else {
      const next = newMarkerId(defs);
      onDefs([...defs, { id: next, label, mark }], `New label: ${label}`);
      onPick([...picked, next]);
    }
    setDraft('');
    setMode('pick');
  };

  return (
    <section className="edmarkers" aria-labelledby={`${id}-head`}>
      <div className="edlabel">
        <span className="edlabel__text" id={`${id}-head`}>
          Labels
        </span>
        {mode === 'pick' && defs.length > 0 && (
          <button type="button" className="edlink" onClick={() => setMode('edit')}>
            Edit labels
          </button>
        )}
      </div>
      {mode === 'edit' ? (
        <div className="edmarkers__edit">
          <ul className="edmarkers__list">
            {defs.map((d) => (
              <li key={d.id}>
                <SymbolPicker
                  value={d.mark}
                  label={`Symbol for ${d.label}`}
                  onChange={(m) => m !== d.mark && onDefs(defs.map((x) => (x.id === d.id ? { ...x, mark: m } : x)), `Label ${d.label}: ${m}`)}
                />
                <span className="edmarkers__row">
                  <input
                    type="text"
                    defaultValue={d.label}
                    aria-label={`Name of the label ${d.label}`}
                    onKeyDown={(e) => picks(e) && (e.preventDefault(), e.stopPropagation(), e.currentTarget.blur())}
                    onBlur={(e) => {
                      const words = e.currentTarget.value.trim();
                      if (words && words !== d.label) onDefs(defs.map((x) => (x.id === d.id ? { ...x, label: words } : x)), `Rename the label ${d.label} to ${words}`);
                      else e.currentTarget.value = d.label;
                    }}
                  />
                  <span className="edmarkers__count">{carried(counts.get(d.id) ?? 0)}</span>
                  <button
                    type="button"
                    className="edmarkers__bin"
                    aria-label={`Remove the label ${d.label} from the board`}
                    title="Takes this label off every sim and removes it. Undo brings it back."
                    onClick={() => {
                      onDefs(defs.filter((x) => x.id !== d.id), `Remove the label ${d.label}`);
                      if (has.has(d.id)) onPick(picked.filter((x) => x !== d.id));
                    }}
                  >
                    <Trash aria-hidden="true" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <div className="edmarkers__actions">
            <button type="button" className="edmarkers__done" onClick={() => setMode('pick')}>
              Done
            </button>
          </div>
        </div>
      ) : mode === 'new' ? (
        <div className="edmarkers__new" role="group" aria-label="New label">
          <label className="edmarkers__field">
            <span>New label</span>
            <input
              type="text"
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (picks(e)) {
                  // Adds the label, not saving the editor yet.
                  e.preventDefault();
                  e.stopPropagation();
                  add();
                } else if (e.key === 'Escape') {
                  // Closes the form only, not the editor.
                  e.stopPropagation();
                  setMode('pick');
                }
              }}
            />
          </label>
          <SymbolPicker value={mark} onChange={setMark} label="Its symbol" />
          <div className="edmarkers__actions">
            <button type="button" className="edmarkers__done" onClick={() => setMode('pick')}>
              Cancel
            </button>
            <button type="button" className="edmarkers__add" disabled={!draft.trim()} onClick={add}>
              Add label
            </button>
          </div>
        </div>
      ) : (
        <>
          {mine.length > 0 && (
            <ul className="edmarkers__chips" aria-label="This sim’s labels">
              {mine.map((d) => (
                <li key={d.id} className="edmarkers__chip">
                  <span className="edmarkers__mark" style={{ color: markerColor(d.mark) }} aria-hidden="true">
                    {d.mark}
                  </span>
                  <span>{d.label}</span>
                  <button
                    type="button"
                    className="edmarkers__x"
                    aria-label={`Take ${d.label} off`}
                    title={`Take ${d.label} off`}
                    onClick={() => onPick(picked.filter((x) => x !== d.id))}
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="edmarkers__combo">
            <input
              type="text"
              className="edmarkers__input"
              role="combobox"
              aria-expanded={listOpen}
              aria-controls={`${id}-list`}
              aria-autocomplete="list"
              {...(listOpen && options[at] ? { 'aria-activedescendant': `${id}-opt-${at}` } : {})}
              aria-label="Add a label"
              placeholder="Add a label"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onFocus={() => setOpen(true)}
              onBlur={() => setOpen(false)}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
                setOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  setOpen(true);
                  if (options.length) setActive((at + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
                } else if (picks(e)) {
                  // Enter picks a suggestion; with none to pick it saves the editor, as Enter does in its other fields.
                  const o = options[at];
                  if (listOpen && o) {
                    e.preventDefault();
                    e.stopPropagation();
                    choose(o);
                  }
                } else if (e.key === 'Escape' && (query || listOpen)) {
                  // Closes the suggestions first, not the editor.
                  e.stopPropagation();
                  setQuery('');
                  setOpen(false);
                }
              }}
            />
            {listOpen && (
              <ul ref={listRef} className="edmarkers__opts" id={`${id}-list`} role="listbox" aria-label="Labels on this board">
                {options.map((o, i) => (
                  <li
                    key={o.kind === 'label' ? o.d.id : 'new'}
                    id={`${id}-opt-${i}`}
                    role="option"
                    aria-selected={i === at}
                    className={o.kind === 'new' ? 'edmarkers__opt edmarkers__opt--new' : 'edmarkers__opt'}
                    // Keeps the field focused, so a tap picks and the next label can follow.
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => choose(o)}
                  >
                    {o.kind === 'label' ? (
                      <>
                        <span className="edmarkers__mark" style={{ color: markerColor(o.d.mark) }} aria-hidden="true">
                          {o.d.mark}
                        </span>
                        <span className="edmarkers__optname">{o.d.label}</span>
                        <span className="edmarkers__count">{carried(counts.get(o.d.id) ?? 0)}</span>
                      </>
                    ) : (
                      <>
                        <Plus size={13} aria-hidden="true" />
                        <span className="edmarkers__optname">New label “{words}”</span>
                      </>
                    )}
                  </li>
                ))}
                {given && (
                  <li className="edmarkers__note" role="presentation">
                    {given.label} is given already
                  </li>
                )}
                {more > 0 && (
                  <li className="edmarkers__note" role="presentation">
                    Type to find {more} more
                  </li>
                )}
              </ul>
            )}
          </div>
          <p className="edhint">
            Your own labels, only on the board. Their symbol shows before the name on every card, and Highlight lights up
            everyone with a label.
          </p>
        </>
      )}
    </section>
  );
}
