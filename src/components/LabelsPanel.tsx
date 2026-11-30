import { useState, type KeyboardEvent } from 'react';
import { Trash } from '../icons.ts';
import { markerColor, markerNamed } from '../lib/markers.ts';
import type { SimMarker } from '../types/whiteboard.ts';
import { BarPanel } from './BarPanel.tsx';
import { LabelSymbols } from './LabelSymbols.tsx';

type Props = {
  defs: readonly SimMarker[];
  /** How many sims carry each label. */
  counts: ReadonlyMap<string, number>;
  /** The board's list changed: renamed, a new symbol, or one removed (it comes off every sim). One undo step. */
  onDefs: (next: SimMarker[], undoLabel: string) => void;
  /** One label folded into another: every sim with `from` gets `into`. One undo step. */
  onMerge: (from: SimMarker, into: SimMarker) => void;
  /** Says what happened on the board's status line. */
  flash: (msg: string) => void;
  /** Set when opened from Highlight: its way back. */
  back?: () => void;
  onClose: () => void;
};

const simsWord = (n: number) => (n === 1 ? '1 sim' : `${n} sims`);

/** The enter key that picks, not one that ends an input method's composing. */
const picks = (e: KeyboardEvent) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229;

/**
 * Your labels, in one place: each with its symbol, its name and how many
 * sims carry it. A label belongs to the board and sims point to it, so a new
 * name or symbol shows on every one of them at once, and removing it takes
 * it off them all; each change is one undo step. Renaming one to a name
 * another has asks first: merge them, or keep both as they were.
 */
export function LabelsPanel({ defs, counts, onDefs, onMerge, flash, back, onClose }: Props) {
  /** The label whose symbols are open. */
  const [symbolsOf, setSymbolsOf] = useState<string | null>(null);
  /** A rename onto a name another label has, waiting on Merge or Keep both. */
  const [clash, setClash] = useState<{ from: SimMarker; into: SimMarker } | null>(null);
  /** Bumped to put the name fields back to the names they had. */
  const [reset, setReset] = useState(0);

  const rename = (d: SimMarker, words: string) => {
    if (!words || words === d.label) return false;
    const other = markerNamed(defs, words, d.id);
    if (other) {
      setClash({ from: d, into: other });
      return true;
    }
    onDefs(
      defs.map((x) => (x.id === d.id ? { ...x, label: words } : x)),
      `Rename the label ${d.label} to ${words}`,
    );
    const n = counts.get(d.id) ?? 0;
    if (n) flash(`Renamed ${d.label} to ${words} on ${simsWord(n)}`);
    return true;
  };

  return (
    <BarPanel
      id="labelsPanel"
      className="labelsp"
      title="Your labels"
      description="Change one here and every sim with it changes. Undo takes it back."
      {...(back ? { back: { label: 'Highlight', onBack: back } } : {})}
      onClose={onClose}
    >
      {defs.length === 0 ? (
        <p className="labelsp__empty">No labels yet. Give a sim one in their editor, or select sims and press Label.</p>
      ) : (
        <ul className="labelsp__list" key={reset}>
          {defs.map((d) => {
            const n = counts.get(d.id) ?? 0;
            const open = symbolsOf === d.id;
            return (
              <li key={d.id} className={open ? 'labelsp__item labelsp__item--open' : 'labelsp__item'}>
                <div className="labelsp__row">
                  <button
                    type="button"
                    className="labelsp__sym"
                    style={{ color: markerColor(d.mark) }}
                    aria-expanded={open}
                    aria-label={`Symbol of ${d.label}: change it`}
                    title="Change its symbol"
                    onClick={() => setSymbolsOf(open ? null : d.id)}
                  >
                    {d.mark}
                  </button>
                  <input
                    // A new name (or an undo) puts the field back to the label's own.
                    key={d.label}
                    type="text"
                    className="labelsp__name"
                    defaultValue={d.label}
                    aria-label={`Name of the label ${d.label}`}
                    spellCheck={false}
                    autoComplete="off"
                    onKeyDown={(e) => {
                      if (picks(e)) {
                        e.preventDefault();
                        e.currentTarget.blur();
                      } else if (e.key === 'Escape' && e.currentTarget.value !== d.label) {
                        // Puts the name back first, then Esc closes the panel.
                        e.stopPropagation();
                        e.currentTarget.value = d.label;
                      }
                    }}
                    onBlur={(e) => {
                      const words = e.currentTarget.value.trim();
                      if (!rename(d, words)) e.currentTarget.value = d.label;
                    }}
                  />
                  <span className="labelsp__n">{simsWord(n)}</span>
                  <button
                    type="button"
                    className="labelsp__bin"
                    aria-label={`Remove the label ${d.label}`}
                    title={n ? `Takes ${d.label} off ${simsWord(n)} and removes it. Undo brings it back.` : `Removes ${d.label}. Undo brings it back.`}
                    onClick={() => {
                      onDefs(
                        defs.filter((x) => x.id !== d.id),
                        `Remove the label ${d.label}`,
                      );
                      flash(n ? `Removed ${d.label} from ${simsWord(n)}. Undo brings it back.` : `Removed ${d.label}. Undo brings it back.`);
                    }}
                  >
                    <Trash aria-hidden="true" />
                  </button>
                </div>
                {open && (
                  <LabelSymbols
                    value={d.mark}
                    label={`Symbol for ${d.label}`}
                    onChange={(m) => {
                      if (m !== d.mark) onDefs(defs.map((x) => (x.id === d.id ? { ...x, mark: m } : x)), `Label ${d.label}: ${m}`);
                      setSymbolsOf(null);
                    }}
                  />
                )}
                {clash?.from.id === d.id && (
                  <div className="labelsp__clash" role="group" aria-label={`Rename ${d.label}`}>
                    <p>
                      You have a label called {clash.into.label} already. Merge {d.label} into it? {n ? `Its ${simsWord(n)} get ${clash.into.label}.` : ''}
                    </p>
                    <div className="labelsp__actions">
                      <button
                        type="button"
                        className="lpick__btn"
                        onClick={() => {
                          setClash(null);
                          setReset((r) => r + 1);
                        }}
                      >
                        Keep both
                      </button>
                      <button
                        type="button"
                        className="lpick__btn lpick__btn--go"
                        onClick={() => {
                          onMerge(clash.from, clash.into);
                          flash(`Merged ${clash.from.label} into ${clash.into.label}${n ? ` on ${simsWord(n)}` : ''}`);
                          setClash(null);
                        }}
                      >
                        Merge into {clash.into.label}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </BarPanel>
  );
}
