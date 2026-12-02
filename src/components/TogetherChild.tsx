import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CaretLeft } from '../icons.ts';
import { NewBabyRow } from './BabyCount.tsx';
import { coChildSearch } from '../lib/coParents.ts';
import { dynastyNames } from '../lib/generations.ts';
import { dynastyRiskMap } from '../lib/dynastyMenu.ts';
import { youngWord, youngWords } from '../lib/pets.ts';
import { simCardClass } from '../lib/simCard.ts';
import type { Edge, SaveGameInfo, SimNode } from '../types/whiteboard.ts';
import { CloseButton } from './CloseButton.tsx';
import { SimCard } from './SimCard.tsx';

type Props = {
  a: SimNode;
  b: SimNode;
  /** The two are a couple now: their child, not co-parents'. */
  couple: boolean;
  nodes: SimNode[];
  edges: Edge[];
  saveGame?: SaveGameInfo | null;
  unborn: ReadonlySet<string>;
  cycle: (parent: string, child: string) => string | null;
  /** A phone's sheet: no focus in the search, or the keyboard covers the board. */
  compact: boolean;
  onBack: () => void;
  /** Plan `count` new babies of the two. */
  onNewBaby: (count: number) => void;
  onPick: (child: string) => void;
  onClose: () => void;
};

/**
 * "A child together", Connect's page for two sims' child: a new baby of
 * the two (planned, asked where it lives when they live apart), or a sim on
 * the board, from a list of who could be (coChildSearch: younger than
 * both, a child of one of them first) or clicked on the board.
 */
export function TogetherChild({ a, b, couple, nodes, edges, saveGame, unborn, cycle, compact, onBack, onNewBaby, onPick, onClose }: Props) {
  const listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  /** How many new babies: the New baby row's count. */
  const [babies, setBabies] = useState(1);
  const firstRef = useRef<HTMLButtonElement>(null);
  const hits = useMemo(
    () => coChildSearch({ a: a.id, b: b.id, nodes, edges, cycle, unborn, query, game: saveGame, limit: query.trim() ? 30 : 8 }),
    [a.id, b.id, nodes, edges, cycle, unborn, query, saveGame],
  );
  const dynasties = useMemo(() => dynastyNames(nodes), [nodes]);
  const risks = useMemo(() => dynastyRiskMap(nodes), [nodes]);
  useEffect(() => {
    // A frame later: the menu is hidden while it measures where it fits.
    if (compact) return;
    const f = requestAnimationFrame(() => firstRef.current?.focus());
    return () => cancelAnimationFrame(f);
  }, [compact]);
  const pets = !!a.species && !!b.species;
  const young = pets ? youngWord(a.species) : 'baby';
  const youngs = pets ? youngWords(a.species) : 'babies';
  const hit = hits[Math.min(active, hits.length - 1)];
  const optionId = (id: string) => `${listId}-${id}`;
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => Math.max(0, Math.min(hits.length - 1, i + step)));
    } else if (e.key === 'Enter' && hit && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onPick(hit.id);
    } else if (e.key === 'Escape' && query) {
      // The first Esc clears the name; the next closes the menu.
      e.stopPropagation();
      setQuery('');
      setActive(0);
    }
  };
  const who = (id: string | null) => (id === a.id ? a.first : id === b.id ? b.first : null);
  const flag = (parentOf: string | null, livesWith: string | null) =>
    who(parentOf) ? [`${who(parentOf)}’s child`] : who(livesWith) ? [`lives with ${who(livesWith)}`] : [];

  return (
    <>
      <div className="pmenu__head cnx__head">
        <button type="button" className="pmenu__back" onClick={onBack}>
          <CaretLeft aria-hidden="true" weight="bold" />
          <b>{`A child of ${a.first} and ${b.first}`}</b>
        </button>
        <CloseButton label="Close" onClick={onClose} />
      </div>
      {!couple && <p className="cnx__now">Co-parents, not a couple.</p>}
      <NewBabyRow firstRef={firstRef} count={babies} onCount={setBabies} onPlan={() => onNewBaby(babies)} young={young} youngs={youngs} pet={pets} />
      <p className="cnx__label">{pets ? 'Or a pet on the board' : 'Or a sim on the board'}</p>
      <input
        className="pmenu__search"
        type="search"
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls={listId}
        aria-activedescendant={hit ? optionId(hit.id) : undefined}
        aria-label="Find their child by name"
        placeholder="Type a name, or click them on the board"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKey}
      />
      {hits.length > 0 ? (
        <ul id={listId} className="simcards pmenu__list" role="listbox" aria-label="Who could be their child">
          {hits.map((h, i) => {
            const n = nodes.find((x) => x.id === h.id);
            if (!n) return null;
            return (
              <li key={h.id} id={optionId(h.id)} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  tabIndex={-1}
                  className={simCardClass(n, i === active)}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => onPick(h.id)}
                >
                  <SimCard sim={n} candidate={h.candidate} dynasties={dynasties} risks={risks} extra={flag(h.parentOf, h.livesWith)} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="pmenu__empty">
          {query.trim() ? `No one by that name could be their child here. Click them on the board instead.` : `No one younger than both is missing a parent. Click their child on the board instead.`}
        </p>
      )}
      <p className="pmenu__hint">{`Younger than ${a.first} and ${b.first}, with no other parent: a child of one of them first, then who lives with them.`}</p>
    </>
  );
}
