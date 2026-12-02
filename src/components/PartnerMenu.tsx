import { SheetGrabber } from './SheetGrabber.tsx';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CloseButton } from './CloseButton.tsx';
import { Funnel, LockSimple, MagnifyingGlass, Prohibit } from '../icons.ts';
import { LinkMark, type LinkMarkKind } from './LinkMark.tsx';
import { TogetherChild } from './TogetherChild.tsx';
import { dynastyNames } from '../lib/generations.ts';
import { dynastyRiskMap } from '../lib/dynastyMenu.ts';
import { SimCard } from './SimCard.tsx';
import { useFitMenuInStage } from '../hooks/useFitMenuInStage.ts';
import { cardName, plannedChildren } from '../lib/plan.ts';
import {
  coupleLine,
  couplesNow,
  filterPartners,
  moveInChoices,
  partnerBand,
  partnerCounts,
  partnerOptions,
  partnerSearch,
  partnerStage,
  partnerWorlds,
  type PartnerFilters,
  partnerMarkerCounts,
  partnerTitleChoices,
  type PartnerRelation,
  UNBORN_STAGE,
} from '../lib/partners.ts';
import { withoutSecretLinks } from '../lib/secrets.ts';
import { NOT_IN_WORLD } from '../lib/constants.ts';
import { MoveInAsk } from './MoveInAsk.tsx';
import type { CoupleLots } from './MoveToLotForm.tsx';
import { simCardClass } from '../lib/simCard.ts';
import { PARTNER_LABEL, type PartnerChoice, type PartnerMenuState } from '../hooks/useWhiteboard.ts';
import type { Edge, SaveGameInfo, SimMarker, SimNode } from '../types/whiteboard.ts';
import { useLightDismiss } from '../hooks/useLightDismiss.ts';

type Props = {
  menu: PartnerMenuState;
  nodes: SimNode[];
  byid: Record<string, SimNode>;
  edges: Edge[];
  saveGame?: SaveGameInfo | null;
  /** The link to make, or Co-parent: a child together, not a couple. */
  onChoice: (choice: PartnerChoice | 'coparent') => void;
  onPick: (id: string) => void;
  /** Secret lovers come with Royalty & Legacy: false leaves the padlock out. */
  secrets: boolean;
  /** Why a parent link would loop, for a co-parent's child (Connect's check). */
  cycle: (parent: string, child: string) => string | null;
  /** A co-parent picked: back to the list, a new baby of the two, or their child on the board. */
  onBack: () => void;
  /** Plan `count` new babies of the two. */
  onNewBaby: (count: number) => void;
  onPickChild: (child: string) => void;
  /** One partner moves into the other's household. */
  onMove: (mover: string, host: string) => void;
  /** Once picked, both can move onto a free lot instead (none when no world has one). */
  lots?: CoupleLots & { who: string };
  onClose: () => void;
  /** Secrets hidden (Filters): a secret romance isn't named on a card. */
  hideSecrets?: boolean;
  /** Light these sims up on the board while their card is pointed at; null to stop. */
  onHover?: (ids: string[] | null) => void;
  /** The board's labels (markers in the data), for the Label menu and the cards. */
  markers?: readonly SimMarker[];
};

/** Cards listed before "Show more": the closest few. */
const SHOWN = 3;

/** The link row: each kind with the mark it draws on the board. Secret lovers is Partners with the padlock on. */
const KINDS: { kind: PartnerChoice | 'coparent'; label: string; mark: LinkMarkKind }[] = [
  { kind: 'marriage', label: 'Married', mark: 'married' },
  { kind: 'romance', label: 'Partners', mark: 'partners' },
  { kind: 'divorced', label: 'Divorced', mark: 'divorced' },
  { kind: 'coparent', label: 'Co-parent', mark: 'together' },
];

const GENDERS = ['Female', 'Male', 'Non-Binary'] as const;

/** A life stage as the Age menu says it: "Young adults". */
const STAGE_PLURAL: Record<string, string> = {
  [UNBORN_STAGE]: 'Not born yet',
  Infant: 'Infants',
  Toddler: 'Toddlers',
  Child: 'Children',
  Teen: 'Teens',
  'Young Adult': 'Young adults',
  Adult: 'Adults',
  Elder: 'Elders',
};

const RELATIONS: { value: PartnerRelation; label: string }[] = [
  { value: 'single', label: 'Single' },
  { value: 'romance', label: 'In a romance' },
  { value: 'married', label: 'Married' },
];

/** Where this browser remembers "Hide sims with no home", for every finder. */
const HOUSED_ONLY_KEY = 'partners-housed-only';
/** And "Second cousins and further too". */
const FAR_KIN_KEY = 'partners-far-kin';

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeFlag(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    // Private mode: forgotten when the page closes.
  }
}

/** "First cousin" from "first cousin". */
const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The Title menu's words for a choice: "Any title", "Rank 9 or higher". */
function titleChoiceText(value: string): string {
  return value === 'titled' ? 'Any title' : `Rank ${value.slice(1)} or higher`;
}

/**
 * The partner menu, from the ♥ on a card's side. Pick the link in one row,
 * each with the mark it draws (the padlock makes Partners secret lovers),
 * then the partner: the closest three in life first, then Show more; a
 * name typed, or a click on the board. The filters fold out of Filters,
 * which counts the ones changed. For a marriage or a romance, two who live
 * apart are then asked about one household (MoveInAsk), as Connect asks.
 * Co-parent finds the other parent of a child the two have without being
 * a couple, then asks for that child: a new baby, or a sim on the board
 * (TogetherChild, as Connect's A child together).
 */
export function PartnerMenu(props: Props) {
  const { menu, nodes, byid, edges, saveGame, onChoice, onPick, onMove, lots, onClose, hideSecrets, onHover, markers = [] } = props;
  // A sim's card is a pick: clicking one on the board makes them the partner
  // (or, for a co-parent picked, their child). Once a partner is picked, a
  // press anywhere else keeps them apart and closes the menu.
  const picks = !menu.picked || !!menu.coparent;
  const { compact, ref, style, sheet } = useFitMenuInStage(menu.x, menu.y, picks ? { keep: '.node' } : {});
  useLightDismiss(ref, onClose, picks ? { keep: '.node' } : {});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const firstMoveRef = useRef<HTMLButtonElement>(null);
  const me = byid[menu.id];
  const picked = menu.picked ? byid[menu.picked] : undefined;

  // The filters: each finder starts at their own life stage, any gender, anyone, any world.
  const [stagePick, setStagePick] = useState<string | null>(null);
  const [gender, setGender] = useState('');
  const [relation, setRelation] = useState<'' | PartnerRelation>('');
  const [world, setWorld] = useState('');
  const [housedOnly, setHousedOnlyState] = useState(() => readFlag(HOUSED_ONLY_KEY));
  const [farKin, setFarKinState] = useState(() => readFlag(FAR_KIN_KEY));
  const [title, setTitle] = useState('');
  const [marker, setMarker] = useState('');
  const [all, setAll] = useState(false);
  const setHousedOnly = (on: boolean) => {
    setHousedOnlyState(on);
    writeFlag(HOUSED_ONLY_KEY, on);
  };
  const setFarKin = (on: boolean) => {
    setFarKinState(on);
    writeFlag(FAR_KIN_KEY, on);
  };
  const options = useMemo(
    () => (me ? partnerOptions({ id: me.id, nodes, edges, game: saveGame, farKin }) : []),
    [me, nodes, edges, saveGame, farKin],
  );
  /** Who each sim is with, as the board shows it: with secrets hidden, a secret romance isn't there. */
  const couples = useMemo(() => couplesNow(nodes, hideSecrets ? withoutSecretLinks(edges) : edges), [nodes, edges, hideSecrets]);
  /** Planned children not born yet: their place in the Life stage menu, and on their cards. */
  const unborn = useMemo(() => plannedChildren(nodes, edges).unborn, [nodes, edges]);
  const myStage = me ? partnerStage(me, unborn) : '';
  const band = partnerBand(myStage) ?? [];
  const base: PartnerFilters = { stage: '', gender, relation, world, housedOnly, title, marker };
  const stageCounts = partnerCounts(options, base, 'stage');
  // Their own stage until another is picked, or the first with anyone in it.
  const stage = stagePick ?? (stageCounts.get(myStage) ? myStage : (band.find((st) => stageCounts.get(st)) ?? myStage));
  const filters: PartnerFilters = { ...base, stage };
  const relationCounts = partnerCounts(options, filters, 'relation');
  const worldCounts = partnerCounts(options, filters, 'world');
  const worlds = partnerWorlds(worldCounts, me?.world ?? '', world);
  const titleChoices = partnerTitleChoices(options, filters);
  const markerCounts = partnerMarkerCounts(options, filters);
  const markerChoices = markers.filter((m) => markerCounts.has(m.id) || m.id === marker);
  const listed = filterPartners(options, filters);
  const searching = !!query.trim();
  const hits = useMemo(
    () => (me && query.trim() ? partnerSearch({ id: me.id, nodes, edges, query, game: saveGame }) : []),
    [me, nodes, edges, query, saveGame],
  );
  /** What the list shows: every match for a name, else the filtered partners, the first few until Show more. */
  const shown = searching
    ? hits.map((h) => ({ id: h.id, candidate: h.candidate, related: h.related, kin: h.kin, forbidden: h.forbidden }))
    : (all ? listed : listed.slice(0, SHOWN)).map((o) => ({ id: o.id, candidate: o.candidate, related: false, kin: o.candidate.kin, forbidden: false }));
  // Nothing stays lit once the menu closes (the latest onHover, not the first).
  const hoverRef = useRef(onHover);
  useEffect(() => {
    hoverRef.current = onHover;
  });
  useEffect(() => () => hoverRef.current?.(null), []);
  const dynasties = useMemo(() => dynastyNames(nodes), [nodes]);
  const risks = useMemo(() => dynastyRiskMap(nodes), [nodes]);
  useEffect(() => {
    // A frame later: the menu is hidden while it measures where it fits.
    // On a phone the keyboard would cover the board, where you can also pick.
    if ((compact && !picked) || (picked && menu.coparent)) return;
    const f = requestAnimationFrame(() => (picked ? firstMoveRef.current : inputRef.current)?.focus());
    return () => cancelAnimationFrame(f);
  }, [picked, compact, menu.coparent]);
  if (!me) return null;

  const name = cardName(me);
  const close = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    // Esc closes this menu, not the panel or selection behind it.
    e.stopPropagation();
    onClose();
  };

  if (picked && menu.coparent) {
    return (
      <div
        ref={ref}
        id="menu"
        className={compact ? 'menu menu--sheet pmenu cnx' : 'menu pmenu cnx'}
        role="dialog"
        aria-label={`A child of ${me.first} and ${picked.first}`}
        style={style}
        onKeyDown={close}
      >
        <SheetGrabber sheet={sheet} what="the menu" />
        <TogetherChild
          a={me}
          b={picked}
          couple={false}
          nodes={nodes}
          edges={edges}
          saveGame={saveGame}
          unborn={unborn}
          cycle={props.cycle}
          compact={compact}
          onBack={props.onBack}
          onNewBaby={props.onNewBaby}
          onPick={props.onPickChild}
          onClose={onClose}
        />
      </div>
    );
  }

  if (picked) {
    const pickedName = cardName(picked);
    return (
      <div
        ref={ref}
        id="menu"
        className={compact ? 'menu menu--sheet pmenu' : 'menu pmenu'}
        role="dialog"
        aria-label={`Move ${pickedName} and ${name} into one household?`}
        style={style}
        onKeyDown={close}
      >
        <SheetGrabber sheet={sheet} what="the menu" />
        <MoveInAsk
          done={`✓ ${PARTNER_LABEL[menu.choice]}: ${name} and ${pickedName}`}
          ask="They live apart. Will one move in with the other?"
          // The one picked moves in with the sim whose ♥ was clicked: Lucas into Mara's.
          moves={moveInChoices(me, picked)}
          {...(lots ? { lots } : {})}
          firstRef={firstMoveRef}
          onMove={onMove}
          onKeep={onClose}
        />
      </div>
    );
  }

  const hit = shown[Math.min(active, shown.length - 1)];
  const optionId = (id: string) => `${listId}-${id}`;
  const nameOf = (id: string) => (byid[id] ? cardName(byid[id]!) : 'someone not on the board');
  const anyone = [...relationCounts.values()].reduce((a, b) => a + b, 0);
  const anyWorld = [...worldCounts.values()].reduce((a, b) => a + b, 0);
  const own = me.world && me.world !== NOT_IN_WORLD && worldCounts.has(me.world) ? me.world : '';
  const others = worlds.filter((w) => w !== own && w !== NOT_IN_WORLD);
  const reset = () => {
    setActive(0);
    setAll(false);
  };
  const secret = !menu.coparent && menu.choice === 'secretromance';
  // How many filters are off their start, on the Filters button: the two remembered switches too.
  const autoStage = stageCounts.get(myStage) ? myStage : (band.find((st) => stageCounts.get(st)) ?? myStage);
  const changed = [stagePick !== null && stagePick !== autoStage, gender, relation, world, title, marker, housedOnly, farKin].filter(Boolean).length;
  const countText = searching
    ? `${hits.length} named like “${query.trim()}”`
    : band.length === 0
      ? 'No life stage yet'
      : `${listed.length} ${(STAGE_PLURAL[stage] ?? stage).toLocaleLowerCase()}`;
  const orderText = searching
    ? 'any age or world, family too'
    : myStage === UNBORN_STAGE
      ? 'not born yet first, then the youngest'
      : 'closest in age first';
  return (
    <div
      ref={ref}
      id="menu"
      className={compact ? 'menu menu--sheet pmenu' : 'menu pmenu'}
      role="dialog"
      aria-label={`Plan a partner for ${name}`}
      style={style}
      onKeyDown={close}
    >
      <SheetGrabber sheet={sheet} what="the menu" />
      <div className="pmenu__head cnx__head">
        <b className="cnx__pair">
          <span>{menu.coparent ? 'Co-parent for ' : 'Partner for '}</span>
          <span className="cnx__name">{name}</span>
        </b>
        <CloseButton label="Close" onClick={onClose} />
      </div>
      {/* The padlock first (user, Dec 2), making Partners secret lovers; then the link, each with the mark it draws. */}
      <div className="ptnr__kinds">
        {(props.secrets || secret) && (
          <button
            type="button"
            className="ptnr__lock"
            aria-pressed={secret}
            aria-label="Secret"
            data-tip={secret ? 'Secret lovers: turn it off for partners everyone knows of' : 'Secret: make them secret lovers'}
            onClick={() => onChoice(secret ? 'romance' : 'secretromance')}
          >
            <LockSimple aria-hidden="true" weight={secret ? 'fill' : 'regular'} />
          </button>
        )}
        <div className="ptnr__seg" role="radiogroup" aria-label="Link">
          {KINDS.map(({ kind, label, mark }) => {
            const on = kind === 'coparent' ? !!menu.coparent : !menu.coparent && (menu.choice === kind || (kind === 'romance' && secret));
            const off = secret && kind !== 'romance';
            return (
              <button
                key={kind}
                type="button"
                role="radio"
                aria-checked={on}
                aria-disabled={off ? true : undefined}
                aria-label={kind === 'romance' && secret ? 'Secret lovers' : label}
                className="ptnr__kind"
                data-tip={off ? 'Only partners can be secret' : undefined}
                onClick={() => {
                  if (!off) onChoice(kind);
                }}
              >
                <LinkMark kind={kind === 'romance' && secret ? 'secretlovers' : mark} />
                {/* "Secret" under the heart and padlock: "Secret lovers" would wrap and the row would jump. */}
                <span>{kind === 'romance' && secret ? 'Secret' : label}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="ptnr__find">
        <span className="ptnr__search">
          <MagnifyingGlass aria-hidden="true" />
          <input
            ref={inputRef}
            className="pmenu__search"
            type="search"
            role="combobox"
            aria-expanded={shown.length > 0}
            aria-controls={listId}
            aria-activedescendant={hit ? optionId(hit.id) : undefined}
            aria-label={menu.coparent ? 'Find a co-parent by name' : 'Find a partner by name'}
            placeholder="Find by name"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const step = e.key === 'ArrowDown' ? 1 : -1;
                setActive((i) => Math.max(0, Math.min(shown.length - 1, i + step)));
              } else if (e.key === 'Enter' && hit && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onPick(hit.id);
              } else if (e.key === 'Escape' && query) {
                // The first Esc clears the name; the next closes the menu.
                e.stopPropagation();
                setQuery('');
                setActive(0);
              }
            }}
          />
        </span>
        <button
          type="button"
          className="ptnr__filtersbtn"
          aria-expanded={filtersOpen}
          aria-controls={`${listId}-filters`}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          <Funnel aria-hidden="true" />
          <span>Filters</span>
          {changed > 0 && (
            <span className="ptnr__badge" aria-label={`${changed} changed`}>
              {changed}
            </span>
          )}
        </button>
      </div>
      {/* The filters, in the order they narrow, each with how many it leaves. A name searched looks everywhere. */}
      {filtersOpen && (
      <fieldset id={`${listId}-filters`} className="pmenu__filters ptnr__fold" disabled={searching} aria-label="Filters">
        <div className="pmenu__row">
          <select
            aria-label="Life stage"
            value={stage}
            onChange={(e) => {
              setStagePick(e.target.value);
              reset();
            }}
          >
            {band.length === 0 && <option value={stage}>No life stage</option>}
            {band.map((st) => (
              <option key={st} value={st}>{`${STAGE_PLURAL[st] ?? st} (${stageCounts.get(st) ?? 0})`}</option>
            ))}
          </select>
          <select
            aria-label="Gender"
            value={gender}
            onChange={(e) => {
              setGender(e.target.value);
              reset();
            }}
          >
            <option value="">Any gender</option>
            {GENDERS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>
        <div className="pmenu__row pmenu__row--wide">
          <select
            aria-label="Relationship"
            value={relation}
            onChange={(e) => {
              setRelation(e.target.value as '' | PartnerRelation);
              reset();
            }}
          >
            <option value="">{`Anyone (${anyone})`}</option>
            {RELATIONS.map((r) => (
              <option key={r.value} value={r.value}>{`${r.label} (${relationCounts.get(r.value) ?? 0})`}</option>
            ))}
          </select>
          <select
            aria-label="World"
            value={world}
            onChange={(e) => {
              setWorld(e.target.value);
              reset();
            }}
          >
            <option value="">{`Any world (${anyWorld})`}</option>
            {own && (
              <optgroup label="Their world">
                <option value={own}>{`${own} (${worldCounts.get(own) ?? 0})`}</option>
              </optgroup>
            )}
            {others.length > 0 && (
              <optgroup label="Other worlds">
                {others.map((w) => (
                  <option key={w} value={w}>{`${w} (${worldCounts.get(w) ?? 0})`}</option>
                ))}
              </optgroup>
            )}
            {worlds.includes(NOT_IN_WORLD) && (
              <optgroup label="No home">
                <option value={NOT_IN_WORLD}>{`${NOT_IN_WORLD} (${worldCounts.get(NOT_IN_WORLD) ?? 0})`}</option>
              </optgroup>
            )}
          </select>
        </div>
        {(titleChoices.length > 0 || title || markerChoices.length > 0) && (
          <div className="pmenu__row pmenu__row--wide">
            {(titleChoices.length > 0 || title) && (
              <select
                aria-label="Title"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  reset();
                }}
              >
                <option value="">Titled or not</option>
                {titleChoices.map((c) => (
                  <option key={c.value} value={c.value}>{`${titleChoiceText(c.value)} (${c.count})`}</option>
                ))}
                {title && !titleChoices.some((c) => c.value === title) && <option value={title}>{`${titleChoiceText(title)} (0)`}</option>}
              </select>
            )}
            {markerChoices.length > 0 && (
              <select
                aria-label="Label"
                value={marker}
                onChange={(e) => {
                  setMarker(e.target.value);
                  reset();
                }}
              >
                <option value="">Any label or none</option>
                {markerChoices.map((m) => (
                  <option key={m.id} value={m.id}>{`${m.mark} ${m.label} (${markerCounts.get(m.id) ?? 0})`}</option>
                ))}
              </select>
            )}
          </div>
        )}
        <button
          type="button"
          role="switch"
          aria-checked={housedOnly}
          className="ptnr__switch"
          data-tip="Not in any world, and the Unhoused sims in each world"
          onClick={() => {
            setHousedOnly(!housedOnly);
            reset();
          }}
        >
          <span className="switch" aria-hidden="true" />
          Hide sims with no home
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={farKin}
          className="ptnr__switch"
          data-tip="Blood relatives stay out. With this on, kin who share no ancestor closer than a great-grandparent come in, each named on their card. Siblings’ grandchildren are second cousins."
          onClick={() => {
            setFarKin(!farKin);
            reset();
          }}
        >
          <span className="switch" aria-hidden="true" />
          Second cousins too
        </button>
      </fieldset>
      )}
      <p className="ptnr__count">
        <b>{countText}</b>
        <span>{orderText}</span>
      </p>
      {shown.length > 0 ? (
        <ul id={listId} className="simcards pmenu__list" role="listbox" aria-label="Partners">
          {shown.map((h, i) => {
            const p = byid[h.id];
            if (!p) return null;
            return (
              <li key={h.id} id={optionId(h.id)} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  tabIndex={-1}
                  className={simCardClass(p, i === active)}
                  onMouseEnter={() => {
                    setActive(i);
                    onHover?.([h.id]);
                  }}
                  onMouseLeave={() => onHover?.(null)}
                  onClick={() => onPick(h.id)}
                >
                  <SimCard
                    sim={p}
                    {...(h.candidate ? { candidate: h.candidate } : {})}
                    dynasties={dynasties}
                    risks={risks}
                    related={h.related}
                    {...(h.kin ? { kin: h.kin } : {})}
                    {...(h.forbidden ? { forbidden: `${upperFirst(h.kin ?? 'close family')}: the game won’t let them romance or marry` } : {})}
                    {...(!h.candidate && unborn.has(h.id) ? { what: UNBORN_STAGE } : {})}
                    markerDefs={markers}
                    couples={coupleLine(couples.get(h.id), nameOf)}
                  />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="pmenu__empty">
          {searching
            ? `No sim matches “${query.trim()}”.`
            : band.length === 0
              ? `${name} has no life stage yet. Give them one in their editor to see partners here, or find anyone by name.`
              : 'No one left with these filters: try another world or relationship.'}
        </p>
      )}
      {!searching && listed.length > SHOWN && (
        <button type="button" className="ptnr__more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show ${listed.length - SHOWN} more`}
        </button>
      )}
      {/* The mark explained where it shows: a tap on a card picks it, so its tip is for a pointer only. */}
      {shown.some((h) => h.forbidden) && (
        <p className="pmenu__hint pmenu__hint--no">
          <Prohibit weight="bold" aria-hidden="true" />
          <span>Close family: the game won’t let them romance or marry.</span>
        </p>
      )}
    </div>
  );
}
