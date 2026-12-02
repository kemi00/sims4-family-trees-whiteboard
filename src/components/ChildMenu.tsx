import { SheetGrabber } from './SheetGrabber.tsx';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CloseButton } from './CloseButton.tsx';
import { dynastyNames } from '../lib/generations.ts';
import { dynastyRiskMap } from '../lib/dynastyMenu.ts';
import { MoveInAsk } from './MoveInAsk.tsx';
import { NewBabyRow } from './BabyCount.tsx';
import { youngWord, youngWords } from '../lib/pets.ts';
import { SimCard } from './SimCard.tsx';
import { CaretLeft, Plus, X } from '../icons.ts';
import { useFitMenuInStage } from '../hooks/useFitMenuInStage.ts';
import { cardName } from '../lib/plan.ts';
import { hasNoHome } from '../lib/partners.ts';
import { adopteeSearch, whyCantAdopt } from '../lib/adoption.ts';
import { parentSearch } from '../lib/childParents.ts';
import { simCardClass } from '../lib/simCard.ts';
import type { ChildMenuState } from '../hooks/useWhiteboard.ts';
import type { Edge, SaveGameInfo, SimNode } from '../types/whiteboard.ts';
import { useLightDismiss } from '../hooks/useLightDismiss.ts';

type Props = {
  menu: ChildMenuState;
  nodes: SimNode[];
  byid: Record<string, SimNode>;
  edges: Edge[];
  saveGame?: SaveGameInfo | null;
  /** Planned babies, not born yet: never adopted. */
  unborn: ReadonlySet<string>;
  /** When the adopters are grown for it, a sentence: "Ready when Rashidah is a Young Adult: in 7 days of playing the Watson Family." Empty when nothing waits. */
  readyWhen: (ids: readonly string[]) => string;
  /** Plan `count` new babies of the parents (one, or several at once). */
  onNewSim: (count: number) => void;
  onAdoptStep: (step: ChildMenuState['step']) => void;
  /** From a card's ＋: the other parent, picked by name (or on the board, through the stage). */
  onOtherParent: (id: string) => void;
  /** Back to the card's sim alone. */
  onDropOtherParent: () => void;
  onAdopt: (child: string) => void;
  /** The adopted child moves into `host`'s household (an adopter's). */
  onMoveIn: (child: string, host: string) => void;
  onClose: () => void;
};

/** "has 1 parent", "has 2 parents": who the adopted child has already. */
function parentsFlag(n: number): string[] {
  return n ? [`has ${n} parent${n === 1 ? '' : 's'}`] : [];
}

/**
 * The menu from a ＋: a card's (one parent) or a couple's (both). A card's
 * asks for the other parent first, if there is one: No one yet, or a sim
 * picked by name or on the board, linked or not (co-parents need no
 * couple). Then what kind of child: a new baby (planned, as the ＋ always
 * made; two parents may be asked where it lives) or an existing sim to
 * adopt. Adopting lists, as the partner menu does, the
 * sims who could be: younger than each parent, living, and family to none
 * of them yet (no blood relative, partner or ex). Picked and living apart,
 * it asks whether the child moves in, into either parent's home.
 */
export function ChildMenu({
  menu,
  nodes,
  byid,
  edges,
  saveGame,
  unborn,
  readyWhen,
  onNewSim,
  onAdoptStep,
  onOtherParent,
  onDropOtherParent,
  onAdopt,
  onMoveIn,
  onClose,
}: Props) {
  // Finding the other parent, a sim's card is a pick: clicking one on the board makes them that parent.
  const finding = menu.step === 'parent';
  const { compact, ref, style, sheet } = useFitMenuInStage(menu.x, menu.y, finding ? { keep: '.node' } : {});
  useLightDismiss(ref, onClose, finding ? { keep: '.node' } : {});
  const listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  /** How many new babies: the New baby row's count. */
  const [babies, setBabies] = useState(1);
  const inputRef = useRef<HTMLInputElement>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  const adopters = menu.parents.map((id) => byid[id]).filter((n): n is SimNode => !!n);
  const me = adopters.length === menu.parents.length ? adopters[0] : undefined;
  const couple = adopters.length > 1;
  const picked = menu.picked ? byid[menu.picked] : undefined;
  const choosing = menu.step === 'choose';
  const adopting = menu.step === 'adopt';

  const all = useMemo(
    () => (choosing && me ? adopteeSearch({ ids: menu.parents, nodes, edges, game: saveGame, unborn }) : []),
    [choosing, me, menu.parents, nodes, edges, saveGame, unborn],
  );
  const hits = useMemo(
    () =>
      adopting && me
        ? adopteeSearch({ ids: menu.parents, nodes, edges, query, game: saveGame, unborn, limit: query.trim() ? 30 : 8 })
        : [],
    [adopting, me, menu.parents, nodes, edges, query, saveGame, unborn],
  );
  const dynasties = useMemo(() => dynastyNames(nodes), [nodes]);
  const risks = useMemo(() => dynastyRiskMap(nodes), [nodes]);
  useEffect(() => {
    // A frame later: the menu is hidden while it measures where it fits.
    // On a phone the keyboard would cover the board.
    if (compact && (adopting || finding)) return;
    const f = requestAnimationFrame(() => (adopting || finding ? inputRef.current : firstRef.current)?.focus());
    return () => cancelAnimationFrame(f);
  }, [menu.step, adopting, finding, compact]);
  if (!me) return null;

  const name = adopters.map((a) => cardName(a)).join(' and ');
  const firsts = adopters.map((a) => a.first).join(' and ');
  const adopt = couple ? 'adopt' : 'adopts';
  const close = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    // Esc closes this menu, not the panel or selection behind it.
    e.stopPropagation();
    onClose();
  };
  const head = (title: string, back = false) => (
    <div className="pmenu__head">
      {back ? (
        <button type="button" className="pmenu__back" onClick={() => onAdoptStep('choose')}>
          <CaretLeft aria-hidden="true" weight="bold" />
          <b>{title}</b>
        </button>
      ) : (
        <b>{title}</b>
      )}
      <CloseButton label="Close" onClick={onClose} />
    </div>
  );
  const shell = (label: string, body: ReactNode) => (
    <div
      ref={ref}
      id="menu"
      className={compact ? 'menu menu--sheet pmenu' : 'menu pmenu'}
      role="dialog"
      aria-label={label}
      style={style}
      onKeyDown={close}
    >
      <SheetGrabber sheet={sheet} what="the menu" />
      {body}
    </div>
  );

  if (menu.step === 'move' && picked) {
    // Each parent's home, once: a couple apart offers both.
    const hosts = adopters.filter((a, i) => !hasNoHome(a) && adopters.findIndex((b) => b.gid === a.gid) === i);
    return shell(
      `Move ${cardName(picked)} in with ${name}?`,
      <>
        <MoveInAsk
          done={`✓ Adoption planned: ${name} ${adopt} ${cardName(picked)}`}
          ask={`They live apart. Will ${picked.first} move in?`}
          moves={hosts.map((host) => ({ mover: picked, host }))}
          firstRef={firstRef}
          onMove={onMoveIn}
          onKeep={onClose}
        />
      </>,
    );
  }

  // A card's ＋ asks for the other parent, if there is one: a co-parent, linked or not.
  const asksOther = !menu.couple && menu.entryStep === 'choose' && !me.species;
  if (finding) {
    const found = parentSearch(nodes, query, new Set([me.id]), 8);
    return shell(
      `The other parent of ${cardName(me)}’s child`,
      <>
        {head('Other parent', true)}
        <input
          ref={inputRef}
          className="pmenu__search"
          type="search"
          aria-label="Find the other parent by name"
          placeholder="Type a name, or click them on the board"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && found[0] && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onOtherParent(found[0].id);
            } else if (e.key === 'Escape' && query) {
              // The first Esc clears the name; the next closes the menu.
              e.stopPropagation();
              setQuery('');
            }
          }}
        />
        {query.trim() &&
          (found.length > 0 ? (
            <ul className="simcards pmenu__list" aria-label="Found">
              {found.map((n) => (
                <li key={n.id}>
                  <button type="button" className={simCardClass(n)} onClick={() => onOtherParent(n.id)}>
                    <SimCard sim={n} dynasties={dynasties} risks={risks} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="pmenu__empty">No one by that name who could be a parent.</p>
          ))}
        <p className="pmenu__hint">{`Any living sim, linked to ${me.first} or not: a partner, an ex, a friend, anyone.`}</p>
      </>,
    );
  }

  if (!adopting) {
    const cantOne = adopters.map((a) => [a, whyCantAdopt(a)] as const).find(([, why]) => why);
    const cant = cantOne ? (couple ? `${cantOne[0].first}: ${cantOne[1]}` : cantOne[1]) : null;
    const none =
      !cant && all.length === 0
        ? `No one younger${couple ? ' than both' : ''} who isn’t family already.`
        : null;
    // Any living sim can adopt, as a plan: when they're grown, never whether the game allows it.
    const ready = !cant ? readyWhen(menu.parents) : '';
    return shell(
      `Add a child of ${name}`,
      <>
        {head(`Child of ${name}`)}
        {asksOther && (
          <>
            <p className="cnx__label">Other parent</p>
            {couple && adopters[1] ? (
              <span className="cmenu__other">
                <span>{cardName(adopters[1])}</span>
                <button type="button" className="cmenu__drop" aria-label={`Remove ${adopters[1].first} as the other parent`} data-tip="No other parent" onClick={onDropOtherParent}>
                  <X aria-hidden="true" weight="bold" />
                </button>
              </span>
            ) : (
              <div className="pmenu__kinds cmenu__others" role="group" aria-label="Other parent">
                <span className="pmenu__kind cmenu__none" aria-current="true">No one yet</span>
                <button type="button" className="pmenu__kind" onClick={() => onAdoptStep('parent')}>
                  <Plus aria-hidden="true" weight="bold" />
                  Pick a sim
                </button>
              </div>
            )}
          </>
        )}
        <NewBabyRow
          firstRef={firstRef}
          count={babies}
          onCount={setBabies}
          onPlan={() => onNewSim(babies)}
          {...(me.species ? { young: youngWord(me.species), youngs: youngWords(me.species), pet: true } : {})}
        />
        <button
          type="button"
          className="cmenu__pick"
          disabled={!!(cant ?? none)}
          onClick={() => onAdoptStep('adopt')}
        >
          <span className="cmenu__title">Adopt a sim</span>
          <span className="cmenu__sub">
            {cant ??
              none ??
              `Someone younger${couple ? ' than both' : ''} who isn’t family yet: ${all.length} to pick from`}
          </span>
          {ready && <span className="cmenu__when">{ready}</span>}
        </button>
        <p className="pmenu__hint">{`New ${me.species ? youngWords(me.species) : 'babies'} are planned until a save shows them.`}</p>
      </>,
    );
  }

  const hit = hits[Math.min(active, hits.length - 1)];
  const optionId = (id: string) => `${listId}-${id}`;
  return shell(
    `Plan an adoption by ${name}`,
    <>
      {head(`${couple ? firsts : name} ${adopt}…`, menu.entryStep === 'choose')}
      <input
        ref={inputRef}
        className="pmenu__search"
        type="search"
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls={listId}
        aria-activedescendant={hit ? optionId(hit.id) : undefined}
        aria-label="Find a sim to adopt by name"
        placeholder="Type a name…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const step = e.key === 'ArrowDown' ? 1 : -1;
            setActive((i) => Math.max(0, Math.min(hits.length - 1, i + step)));
          } else if (e.key === 'Enter' && hit && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onAdopt(hit.id);
          } else if (e.key === 'Escape' && query) {
            // The first Esc clears the name; the next closes the menu.
            e.stopPropagation();
            setQuery('');
            setActive(0);
          }
        }}
      />
      <p className="pmenu__label">
        {query.trim()
          ? hits.length
            ? `${hits.length} ${hits.length === 1 ? 'match' : 'matches'}`
            : ''
          : hits.length
            ? 'Youngest first'
            : ''}
      </p>
      {hits.length > 0 ? (
        <ul id={listId} className="simcards pmenu__list" role="listbox" aria-label="Sims to adopt">
          {hits.map((h, i) => {
            const p = byid[h.id];
            if (!p) return null;
            return (
              <li key={h.id} id={optionId(h.id)} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  tabIndex={-1}
                  className={simCardClass(p, i === active)}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => onAdopt(h.id)}
                >
                  <SimCard sim={p} candidate={h.candidate} dynasties={dynasties} risks={risks} extra={parentsFlag(h.parents)} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="pmenu__empty">
          {query.trim()
            ? `No one to adopt matches “${query.trim()}”.`
            : `No one younger${couple ? ' than both' : ''} who isn’t family already.`}
        </p>
      )}
      <p className="pmenu__hint">
        {couple
          ? `Only sims younger than ${firsts} who aren’t family to either yet: no relatives, partners or exes.`
          : `Only sims younger than ${me.first} who aren’t family yet: no relatives, partners or exes.`}
      </p>
    </>,
  );
}
