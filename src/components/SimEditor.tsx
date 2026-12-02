import { useSheet } from '../hooks/useSheet.ts';
import { HALF_CSS } from '../lib/sheet.ts';
import { SheetGrabber } from './SheetGrabber.tsx';
import { removalLabel, simLinkRows } from '../lib/simLinks.ts';
import { needsHome } from '../lib/whereTheyLive.ts';
import { CloseButton, IconButton } from './CloseButton.tsx';
import { lifeStatesOffered, packIconUrl, ROYALTY_AND_LEGACY } from '../lib/packs.ts';
import { PET_AGES, PET_GENDERS, PET_KINDS, petAgeLabel, petPack, type PetKind } from '../lib/pets.ts';
import { PetFamily } from './PetFamily.tsx';
import { Crest } from './Crest.tsx';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import { AGES, DECEASED_STATE, DYNASTY_ROLES, GENDERS, GHOST_STATE, LIFE_STATES, OCC, PLAYABILITY, hasDied } from '../lib/constants.ts';
import { useCompactChrome } from '../hooks/useCompactChrome.ts';
import {
  BookOpenText,
  CaretDown,
  ClipboardText,
  Coins,
  Copy,
  DotsThreeVertical,
  GlobeHemisphereWest,
  House,
  Info,
  Rows,
  Trash,
  UserSwitch,
} from '../icons.ts';
import { useLightDismiss } from '../hooks/useLightDismiss.ts';
import { useGameNames } from '../hooks/useGameNames.ts';
import { GameIcon, SimLife } from './SimLife.tsx';
import { trackAction } from '../lib/analytics.ts';
import {
  dynastyKey,
  dynastyLabelText,
  dynastyNames,
  dynastyPhrase,
  generationText,
  newDynastyRef,
  type DynastyGeneration,
  type FamilyGeneration,
} from '../lib/generations.ts';
import {
  TICKS_PER_DAY,
  clockText,
  dayOf,
  dayText,
  daysText,
  frozenText,
  oldAgeSoonText,
  lifeView,
  wholeDaysText,
  yearText,
  type LifeView,
} from '../lib/lifeClock.ts';
import {
  GENDER_NOT_KNOWN,
  NOT_YET_AGE,
  cardName,
  conflictText,
  isPlannedSim,
  notYetText,
  type PlanChoice,
  type PlanConflict,
} from '../lib/plan.ts';
import { isUnhousedGid } from '../lib/unhoused.ts';
import {
  dynastiesNamed,
  dynastyIndex,
  dynastyRiskMap,
  familyDynasties,
  isPlannedOnlyDynasty,
  newDynastyFields,
  renamePlannedDynasty,
} from '../lib/dynastyMenu.ts';
import { HouseholdMoveForm } from './HouseholdMoveForm.tsx';
import type { LotCatalog } from '../lib/places.ts';
import { WorldMoveForm } from './WorldMoveForm.tsx';
import { SimCard } from './SimCard.tsx';
import { SearchSelect, type SearchGroup, type SearchOption } from './SearchSelect.tsx';
import { pronounsLabel, theHousehold } from '../lib/utils.ts';
import { heirAfterChoices, heirAfterHolder, successionLine, withSuccessionChoice, type LinePlace } from '../lib/succession.ts';
import { joinDescendants } from '../lib/dynastyJoin.ts';
import { simCardClass } from '../lib/simCard.ts';
import type { BabyTry, DynastyRole, DynastyStanding, Edge, Group, PlannerCalendar, SaveGameInfo, SimMarker, SimNode, SimTitle, World } from '../types/whiteboard.ts';
import { bornDayOf, calendarYear, dayWithYear, pairKey, parseYear, simYears, yearLabel, type DeathWindow } from '../lib/calendar.ts';
import { gameDeathIconOf, gameDeathOf } from '../lib/simAbout.ts';
import { parentsExpecting, parentsOf, triesSummary } from '../lib/babyTries.ts';
import { BabyTries } from './BabyTries.tsx';
import { SimMarkers } from './SimMarkers.tsx';
import { SimPhoto } from './SimPhoto.tsx';
import { PARKED } from '../lib/parked.ts';
import { SimTitles } from './SimTitles.tsx';

/**
 * The keys of the editor's menus (the ⋮ menu, the household's): the arrows walk
 * the items, and Escape closes the menu only, not the editor, back on its button.
 */
function menuKeys(e: ReactKeyboardEvent<HTMLElement>, close: () => void, back: HTMLElement | null) {
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]')];
  const at = items.indexOf(document.activeElement as HTMLElement);
  if (e.key === 'Escape') {
    e.stopPropagation();
    close();
    back?.focus();
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const step = e.key === 'ArrowDown' ? 1 : -1;
    items[(at + step + items.length) % items.length]?.focus();
  }
}

function pinnedAlpha<T extends string>(items: readonly T[], pin: T): T[] {
  const rest = items
    .filter((x) => x !== pin)
    .slice()
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  return items.includes(pin) ? [pin, ...rest] : rest;
}

/**
 * Why a card shows no sim ID: none of the board came from a save yet, or
 * this card did not (a family-tree relative, a sim added here, a roster
 * premade the save did not have).
 */
function noSimIdNote(n: SimNode, boardHasSave: boolean): string {
  if (!boardHasSave) return 'Upload your save to see the sim ID';
  if (n.treeId) return "No sim ID: only in the game's family tree";
  if (n.added) return 'No sim ID: added on the board';
  return 'No sim ID: not in your save';
}

/** "Day 3, Year 1" for a birth in play; "Day −26, before play (Year 0)" for a premade. */
function bornText(v: LifeView): string {
  const year = v.bornYear === undefined ? '' : yearText(v.bornYear);
  if (v.inPlay || v.bornDay >= 1) return `${dayText(v.bornDay)}${year ? `, ${year}` : ''}`;
  return `${dayText(v.bornDay)}, before play${year ? ` (${year})` : ''}`;
}

/** "Not aging now: …" as a line of its own. */
function frozenLine(frozen: NonNullable<LifeView['frozen']>): string {
  const t = frozenText(frozen);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** " of aging" after a count of days, while the sim's household isn't aging. */
function ofAging(v: LifeView): string {
  return v.frozen ? ' of aging' : '';
}

/** When old age can come: "in 2 days at the earliest", or "any day now" once past. */
function oldAgeText(v: LifeView): string {
  if (!v.oldAgeIn) return 'could come any day now';
  return `in ${wholeDaysText(v.oldAgeIn)}${ofAging(v)} at the earliest`;
}

/** The age in one line, under the life stage: "2% through · Adult in 13 days". */
function lifeSummary(v: LifeView): string {
  if (v.elderDays !== undefined) return `Elder for ${daysText(v.elderDays)} · ${oldAgeSoonText(v.oldAgeIn)}`;
  const parts: string[] = [];
  if (v.newborn) parts.push('Newborn');
  if (v.through !== undefined) parts.push(`${Math.round(v.through * 100)}% through`);
  if (v.next && v.daysToNext !== undefined) {
    parts.push(`${v.next} in ${wholeDaysText(v.daysToNext)}${v.frozen ? ' of aging' : ''}`);
  }
  return parts.join(' · ');
}

/**
 * The sim's age from the last save import: born, days alive, how far into
 * the stage and the days to the next, on the save's lifespan. Read only.
 */
function LifeFacts({ v, died }: { v: LifeView; died?: { at?: number; gone: boolean } }) {
  const stage = v.newborn ? 'Newborn' : v.stage;
  if (died) {
    // Their life as it ended: no stage to come, no aging to wait for.
    const daysAt = died.at === undefined ? undefined : v.daysAlive - (v.at - died.at) / TICKS_PER_DAY;
    const rows: [string, string][] = [
      ['Born', bornText(v)],
      ['Died', died.at === undefined ? 'Your save doesn’t say when' : clockText(died.at)],
      ['Life stage', stage],
    ];
    if (daysAt !== undefined && daysAt >= 0) rows.push(['Days alive', daysText(daysAt)]);
    return (
      <div id="edLife" className={died.gone ? 'ro edlife edlife--gone' : 'ro edlife'}>
        {rows.map(([k, val]) => (
          <div key={k} className="edlife__row">
            <span>{k}</span>
            <b>{val}</b>
          </div>
        ))}
        <div className="edlife__note">
          {v.fromEarlierImport ? 'From an earlier save import, at ' : 'From your save at '}
          {clockText(v.at)}
        </div>
      </div>
    );
  }
  const rows: [string, string][] = [
    ['Born', bornText(v)],
    ['Days alive', daysText(v.daysAlive)],
  ];
  if (v.elderDays !== undefined) rows.push(['Elder for', daysText(v.elderDays)]);
  else if (v.through !== undefined) rows.push([stage, `${Math.round(v.through * 100)}% through`]);
  if (v.next && v.daysToNext !== undefined) {
    rows.push([`${v.next} in`, `${wholeDaysText(v.daysToNext)}${ofAging(v)}`]);
  }
  if (v.grownUpIn !== undefined && v.next !== 'Young Adult') {
    rows.push(['Young Adult in', `${wholeDaysText(v.grownUpIn)}${ofAging(v)}`]);
  }
  if (v.elderDays !== undefined) rows.push(['Old age', oldAgeText(v)]);
  return (
    <div id="edLife" className="ro edlife">
      {rows.map(([k, val]) => (
        <div key={k} className="edlife__row">
          <span>{k}</span>
          <b>{val}</b>
        </div>
      ))}
      {v.frozen && <div className="edlife__note edlife__note--frozen">{frozenText(v.frozen)}</div>}
      {v.elderDays !== undefined && (
        <div className="edlife__note">
          Old age usually comes a few days after the earliest day. Traits like Long Lived stretch it, and
          your save doesn’t say by how much.
        </div>
      )}
      <div className="edlife__note">
        {v.fromEarlierImport ? 'From an earlier save import, at ' : 'From your save at '}
        {clockText(v.at)} · {v.lifespan} lifespan{v.lifespanGuessed ? ' (assumed)' : ''}
        {v.ownLengths ? ', with your stage lengths' : ''}
        {v.fromEarlierImport ? '. Load the save again to refresh.' : ''}
      </div>
    </div>
  );
}

/**
 * An ⓘ beside a field's label that shows or hides its explanation, so the
 * paragraphs are there when wanted and out of the way the rest of the time.
 * A press, not a hover: it works the same with touch and the keyboard.
 */
function TipButton({
  open,
  onToggle,
  controls,
  about,
}: {
  open: boolean;
  onToggle: () => void;
  controls: string;
  about: string;
}) {
  return (
    <button
      type="button"
      className="edtip"
      aria-expanded={open}
      aria-controls={controls}
      aria-label={`About ${about}`}
      title={`About ${about}`}
      onClick={onToggle}
    >
      <Info weight={open ? 'fill' : 'regular'} aria-hidden="true" />
    </button>
  );
}

/**
 * A name typed all in lowercase, as a search often is, capitalized as the
 * game writes names: "moonwood" → "Moonwood". Any capital is kept as typed.
 */
function titleCase(s: string): string {
  return s === s.toLowerCase() ? s.replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : s;
}

/** The Dynasty menu's choice for starting one the game doesn't have yet. */
const NEW_DYNASTY = '__new';

/** The Generation menu's choice for counting from the oldest known ancestor. */
const AUTO_ROOT = '__oldest';

const LIFE_STATE_OPTIONS = pinnedAlpha(LIFE_STATES, 'Sim');
/** A pet is a pet, or has passed away. */
const PET_STATES: readonly string[] = ['Pet', 'Deceased'];
const PLAYABILITY_OPTIONS = pinnedAlpha(PLAYABILITY, 'Resident');

/**
 * The editor's sections, by what you came to do: change the sim, see what
 * they do and are (from the save), or their place in the family. Where
 * they come from folds into the Sim tab's Details; a partner is found with
 * the ♥ beside their card, which the Family tab opens too.
 */
type Tab = 'sim' | 'life' | 'family';

const TAB_LABELS: Record<Tab, string> = { sim: 'Sim', life: 'Life', family: 'Family' };

/** Members listed to count generations from before "Show all". */
const ROOTS_SHOWN = 5;

/**
 * The tab last used, so going through sims to check one thing (each one's
 * generation, say) keeps you on it. For this visit only, not saved.
 */
let lastTab: Tab = 'sim';

type Props = {
  node: SimNode;
  worlds: World[];
  groups: Group[];
  nodes: SimNode[];
  lotCatalog: LotCatalog;
  edges: Edge[];
  /** Game clock and aging options from the last save import. */
  saveGame: SaveGameInfo | null;
  /** Each dynasty member's generation (dynastyGenerations). */
  generations: Map<string, DynastyGeneration>;
  /** Every sim's generation from their oldest known ancestor (familyGenerations). */
  familyGenerations: Map<string, FamilyGeneration>;
  /** Find them a partner: the ♥ finder, as from beside their card. */
  onPlanPartner?: () => void;
  left: number;
  top: number;
  editorRef: RefObject<HTMLDivElement | null>;
  onSave: (patch: {
    first: string;
    sur: string;
    age: string;
    gender: string;
    state: string;
    oplay: string;
    dynastyRole: DynastyRole | undefined;
    /**
     * A role planned on the board (SimNode.dynastyPlan), with the dynasty the
     * board puts them in; present only when they change, undefined clears.
     */
    dynastyPlan?: 'role' | 'member' | 'none';
    dynasty?: string;
    dynastyId?: string;
    /** Heir once this sim is head (SimNode.heirAfter); undefined clears. */
    heirAfter: string | undefined;
    /** Their descendants join the dynasty too, the eldest down the line as heirs (joinDescendants). */
    withDescendants?: true;
    /** Count this dynasty's generations from another Gen 1 (null: the oldest known ancestor). */
    genRoot?: { key: string; id: string | null };
    /** A planned sim's role in the plan; undefined clears it. */
    planLabel?: string;
    /** A pet's kind, breed and the pack it comes with. */
    species?: string;
    breed?: string;
    pack?: string;
    /** What family calls them, their story, how they died, and years typed on the board; undefined clears. */
    nick?: string;
    bio?: string;
    deathCause?: string;
    yearBorn?: number;
    yearDied?: number;
    /** Their titles, the game's and your own (SimTitles); undefined clears. */
    titles?: SimTitle[];
    /** The board's markers they carry; undefined clears. */
    markers?: string[];
  }) => void;
  /** Their photo, kept in this browser (photos.ts): its URL, and adding or removing one. */
  photoUrl?: string;
  onPhoto?: (file: File) => Promise<void>;
  onRemovePhoto?: () => Promise<void>;
  /** Mark a parent link as the declared parent, not by blood, or not (Edge.declared). */
  onDeclareParent?: (edgeId: string, on: boolean) => void;
  /** A dynasty's crest from the last save, by dynasty key, for the dynasty card. */
  crestOf?: (key: string) => DynastyStanding['crest'];
  /** The board's labels (SimMarkers; markers in the data), and a change to that list: one undo step, every card at once. */
  markerDefs: readonly SimMarker[];
  /** How many sims carry each label, for the suggestions (markerCounts). */
  markerCounts: ReadonlyMap<string, number>;
  /** Opens the Labels panel: rename a label, change its symbol, remove it. */
  onEditLabels: () => void;
  onSetMarkers: (next: SimMarker[], undoLabel: string) => void;
  onMove: (world: string, houseGid: string, newName: string) => void;
  /** Move this sim's whole household to another world (moveHouseholdToWorld). */
  onMoveHousehold: (world: string, house?: string) => void;
  onLayout: () => void;
  onClose: () => void;
  /** Take this sim off the board (the Delete key's job too). */
  onDelete: () => void;
  /** Take one of their links off the board, or plan a game couple's end. */
  onDeleteLink: (edgeId: string) => void;
  /** Focus the first name, selected, so a sim just added can be named straight away. */
  focusName?: boolean;
  /** Every plan the game went against (planConflicts); the editor shows this sim's. */
  planIssues: PlanConflict[];
  /** A planned sim with planned parents: "Not born yet" rather than "Age not set". */
  plannedChild: boolean;
  onResolvePlan: (edgeId: string, choice: PlanChoice) => void;
  /** A sim from the save fills this planned sim (linkPlannedSim). */
  onLinkPlanned: (realId: string) => void;
  /** This sim stops filling the planned sim it filled (unlinkPlannedSim). */
  onUnlinkPlanned: () => void;
  /** Their descendants on the board ("1 child, 2 grandchildren"), and lighting them up; none for a pet or no descendants. */
  bloodline?: { text: string; lit: boolean; onToggle: () => void };
  /** Open this sim's household's plan (HouseholdBrief). */
  onOpenPlan: () => void;
  /** Renames a dynasty only the plan has (by key), on all its members: its key now, null when refused. */
  onRenameDynasty: (key: string, to: string) => string | null;
  /** A pet's parent, linked from its Family tab. */
  onLinkParent: (parentId: string, childId: string) => void;
  /** A planned kitten, puppy or foal of these pets. */
  onPlanYoung: (parentIds: string[]) => void;
  /** The pets your packs allow, for a pet added on the board to change its kind. */
  petKinds: readonly PetKind[];
  /** Whether the player has a game: its features show only then (life states, dynasty). */
  hasGame?: (pack: string) => boolean;
  /** Open the Chronicle on this sim's story; absent while the story is empty. */
  onStory?: () => void;
  /** Show their family tree by generation, the rest of the board hidden. */
  onFamilyByGeneration?: () => void;
  /** When this sim reaches a life stage, in words: "Adult in 13 days of playing the Goth household". */
  whenOf?: (stage: string) => string | null;
  /** Their household's money, in the household menu: "§45,500 in funds". */
  funds?: string;
  /** The board's calendar years: birth and death years show, and can be typed. */
  calendar?: PlannerCalendar | null;
  /** When their death came to light, by the story's uploads (deathWindows). */
  death?: DeathWindow;
  /** Log a try for this planned baby, or take one off (BabyTries). */
  onAddTry?: (t: BabyTry) => void;
  onRemoveTry?: (index: number) => void;
  /** When couples the story saw begin got together (unionDays), by pairKey: "m. 1299" on their links. */
  unions?: ReadonlyMap<string, { by: number; type: 'marriage' | 'romance' }>;
};

export function SimEditor({
  node: n,
  worlds,
  groups,
  nodes,
  lotCatalog,
  edges,
  saveGame,
  generations,
  familyGenerations,
  onPlanPartner,
  left,
  top,
  editorRef,
  onSave,
  onMove,
  onMoveHousehold,
  onLayout,
  onClose,
  onDelete,
  onDeleteLink,
  focusName,
  planIssues,
  plannedChild,
  onResolvePlan,
  onLinkPlanned,
  onUnlinkPlanned,
  bloodline,
  onOpenPlan,
  onRenameDynasty,
  onLinkParent,
  onPlanYoung,
  petKinds,
  hasGame = () => true,
  onStory,
  onFamilyByGeneration,
  whenOf,
  funds,
  calendar = null,
  markerDefs,
  markerCounts,
  onEditLabels,
  onSetMarkers,
  onDeclareParent,
  crestOf,
  photoUrl,
  onPhoto,
  onRemovePhoto,
  death,
  onAddTry,
  onRemoveTry,
  unions,
}: Props) {
  const compact = useCompactChrome();
  // A drawer on a phone: half, full, or folded to its bar, typed edits kept.
  const drawer = useSheet(editorRef, { enabled: compact, head: '.ed__titlebar' });
  const isPet = !!n.species;
  // Pets have no dynasty and no partners: their Family tab is parents, young and siblings.
  const tabs: Tab[] = isPet ? ['sim', 'family'] : ['sim', 'life', 'family'];
  // Dynasties come with Royalty & Legacy; one the sim is in already still shows.
  const showDynasty = hasGame(ROYALTY_AND_LEGACY) || !!n.dynasty;
  /** This sim's plans the game went against. */
  const myIssues = planIssues.filter((c) => c.a === n.id || c.b === n.id || c.children.includes(n.id));
  const planned = isPlannedSim(n);
  // An off-plan sim opens where its plan is decided.
  const [tab, setTabState] = useState<Tab>(() =>
    focusName || !tabs.includes(lastTab) ? 'sim' : myIssues.length && !isPet ? 'family' : lastTab,
  );
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const setTab = (t: Tab) => {
    if (t === tab) return;
    lastTab = t;
    trackAction(`/action/editor/${t}`);
    setTabState(t);
  };
  // First and last name apart, as the game keeps them: "Cordelia" and
  // "Thebe V", not one field split at its first space.
  const [first, setFirst] = useState(n.first);
  const [sur, setSur] = useState(n.sur);
  /**
   * Every sim needs a last name, a planned one most of all: unnamed planned
   * sims go by it. Only a card the game gave none (Mayor Whiskers) may stay
   * without one.
   */
  const surMissing = !isPet && !sur.trim() && (!!n.sur.trim() || isPlannedSim(n));
  /** A planned sim's role in the plan: "Heir 1". */
  const [planLabel, setPlanLabel] = useState(n.planLabel ?? '');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkQuery, setLinkQuery] = useState('');
  /** The game's surname from a spouse, when the card shows another. */
  const married =
    n.marriedSur && n.marriedSur.trim().toLowerCase() !== n.sur.trim().toLowerCase()
      ? n.marriedSur
      : '';
  const [age, setAge] = useState(n.age);
  const [gender, setGender] = useState(n.gender);
  const [state, setState] = useState(n.state || 'Sim');
  /** A pet's kind (changeable while it is only on the board) and breed. */
  const [species, setSpecies] = useState(n.species ?? '');
  const [breed, setBreed] = useState(n.breed ?? '');
  const [oplay, setOplay] = useState(n.oplay || 'Resident');
  const [nick, setNick] = useState(n.nick ?? '');
  const [bio, setBio] = useState(n.bio ?? '');
  /** An empty bio folds into an Add a bio link until asked for. */
  const [bioOpen, setBioOpen] = useState(false);
  const [titles, setTitles] = useState<SimTitle[]>(n.titles ?? []);
  const [markerIds, setMarkerIds] = useState<string[]>(n.markers ?? []);
  // Labels changed elsewhere while this is open (many sims labelled, two labels merged)
  // come in, unless you changed this sim's here: Save would put the old ones back.
  const markersKey = (n.markers ?? []).join(',');
  const markersWere = useRef(markersKey);
  useEffect(() => {
    const was = markersWere.current;
    markersWere.current = markersKey;
    if (was === markersKey) return;
    setMarkerIds((cur) => (cur.join(',') === was ? (markersKey ? markersKey.split(',') : []) : cur));
  }, [markersKey]);
  const [deathCause, setDeathCause] = useState(n.deathCause ?? '');
  /** How they died opened to write in, over the game's cause. */
  const [causeOpen, setCauseOpen] = useState(false);
  const [yearBornText, setYearBornText] = useState(n.yearBorn === undefined ? '' : yearLabel(n.yearBorn));
  const [yearDiedText, setYearDiedText] = useState(n.yearDied === undefined ? '' : yearLabel(n.yearDied));
  const [dynastyRole, setDynastyRole] = useState<DynastyRole | ''>(n.dynastyRole ?? '');
  /** Their descendants join the dynasty with them on Save: one click, after a head is named. */
  const [withKin, setWithKin] = useState(false);
  /** Heir after whom, for an heir planned generations ahead; '' for none. */
  const [heirAfter, setHeirAfter] = useState(n.heirAfter ?? '');
  /** In a dynasty as the game has it, not one the board planned them into. */
  const inGameDynasty = !!n.dynasty && n.dynastyPlan !== 'member';
  /** The new dynasty's name, when "Create a new dynasty…" is picked. */
  const [newDynasty, setNewDynasty] = useState(n.sur);
  /**
   * The Move button's choices ('menu': this sim to a household, or the
   * household to a world) and the form picked; null when closed.
   */
  const [moveMode, setMoveMode] = useState<null | 'menu' | 'sim' | 'world'>(null);
  const moveOpen = moveMode === 'sim';
  const worldOpen = moveMode === 'world';
  /** The ⋮ menu in the head: Copy Sim ID, Delete. */
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  useLightDismiss(menuRef, () => setMenuOpen(false), { keep: '.ed__more', enabled: menuOpen });
  /** The household's menu, under where they live: funds, the moves, the plan. */
  const homeMenuRef = useRef<HTMLDivElement>(null);
  const homeRef = useRef<HTMLButtonElement>(null);
  useLightDismiss(homeMenuRef, () => setMoveMode((m) => (m === 'menu' ? null : m)), {
    keep: '.edhomeline',
    enabled: moveMode === 'menu',
  });
  useEffect(() => {
    if (moveMode === 'menu') homeMenuRef.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
  }, [moveMode]);
  useEffect(() => {
    if (menuOpen) menuRef.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
  }, [menuOpen]);
  /** The Sim tab's Details: born, days alive, game pack, Sim ID. */
  const [detailsOpen, setDetailsOpen] = useState(false);
  /** Every member listed to count generations from, not the first few. */
  const [allRoots, setAllRoots] = useState(false);
  const gameNames = useGameNames();
  /** A household of its own that can change worlds: not the Unhoused sims box. */
  const movableHome = !!n.hh && !isUnhousedGid(n.gid);
  /** Explanations opened with ⓘ, by field. */
  const [tips, setTips] = useState<Record<string, boolean>>({});
  const toggleTip = (k: string) => setTips((t) => ({ ...t, [k]: !t[k] }));
  const boardHasSave = useMemo(() => nodes.some((x) => x.saveSimId), [nodes]);
  const boardHasAbout = useMemo(() => nodes.some((x) => x.about), [nodes]);
  const byId = useMemo(() => Object.fromEntries(nodes.map((x) => [x.id, x])), [nodes]);
  const life = useMemo(() => lifeView(n, saveGame), [n, saveGame]);
  /** What each dynasty is called: two of one name carry their founder's tag ("Ngata (Oliana’s line)"). */
  const names = useMemo(() => dynastyNames(nodes), [nodes]);
  /** The dynasties at risk, for "at risk" on the sim cards, as on the board. */
  const risks = useMemo(() => dynastyRiskMap(nodes), [nodes]);
  /** The board's dynasties, to plan a sim into one, by key. */
  const dynasties = useMemo(() => {
    const out = new Map<
      string,
      { key: string; dynasty: string; dynastyId?: string; dynastyRef?: string; label: string; inGame: boolean }
    >();
    for (const x of nodes) {
      const key = dynastyKey(x);
      if (!key || !x.dynasty) continue;
      const inGame = x.dynastyPlan !== 'member';
      const had = out.get(key);
      if (had) {
        had.inGame ||= inGame;
        continue;
      }
      out.set(key, {
        key,
        dynasty: x.dynasty,
        ...(x.dynastyId ? { dynastyId: x.dynastyId } : x.dynastyRef ? { dynastyRef: x.dynastyRef } : {}),
        label: dynastyLabelText(names.get(key) ?? { name: x.dynasty }),
        inGame,
      });
    }
    return [...out.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [nodes, names]);
  /** Each dynasty's members, head and heir, by key. */
  const dynastyRows = useMemo(() => new Map(dynastyIndex(nodes).map((r) => [r.key, r])), [nodes]);
  /**
   * The dynasty they are in, or planned into: theirs; for a planned sim in
   * none, a parent's, else a partner's, the one their last name carries
   * first (Heir Dreamer: the Dreamers, not their mother's Capps), then a
   * head's or heir's. A sim from the save stays as the save has them, so
   * one like Afua, outside her father's dynasty, isn't put in it unasked.
   */
  const suggestedDynasty = useMemo(() => {
    if (n.dynasty || n.dynastyPlan || !isPlannedSim(n)) return '';
    // The family's first, counting only dynasties the game has them in.
    const inGame = nodes.filter((x) => x.dynastyPlan !== 'member');
    return familyDynasties(n.id, inGame, edges)[0]?.key ?? '';
    // Worked out once, for the sim the editor opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** The dynasty card's choices, open from the start when a dynasty is suggested: Save would plan them into it. */
  const [dynOpen, setDynOpen] = useState(() => !!suggestedDynasty);
  /** Their parents' and partners' dynasties: the Dynasty menu's top group. */
  const family = useMemo(() => (isPet ? [] : familyDynasties(n.id, nodes, edges)), [isPet, n.id, nodes, edges]);
  const [dynastyMenuOpen, setDynastyMenuOpen] = useState(false);
  /**
   * The Dynasty menu: no dynasty, then their family's (why each is there),
   * then the game's and the planned ones apart, A to Z, each with how many
   * sims are in it. Searching narrows all of them.
   */
  const dynastyGroups = useMemo((): SearchGroup[] => {
    const members = new Map<string, number>();
    for (const x of nodes) {
      const k = dynastyKey(x);
      if (k && !x.species) members.set(k, (members.get(k) ?? 0) + 1);
    }
    // One of two of a name also says who heads it: pick by the people.
    const option = (d: (typeof dynasties)[number]): SearchOption => {
      const c = members.get(d.key) ?? 0;
      const head = dynastyRows.get(d.key)?.head;
      const meta = names.get(d.key)?.tag
        ? head && byId[head.id]
          ? `Head: ${cardName(byId[head.id]!)}${head.planned ? ' (planned)' : ''}`
          : 'No head yet'
        : undefined;
      return { value: d.key, label: d.label, aside: `${c} ${c === 1 ? 'sim' : 'sims'}`, ...(meta ? { meta } : {}) };
    };
    const near = new Set(family.map((f) => f.key));
    return [
      { key: 'none', options: [{ value: '', label: 'No dynasty' }] },
      {
        key: 'family',
        label: 'Their family',
        options: family.flatMap((f) => {
          const d = dynasties.find((x) => x.key === f.key);
          if (!d) return [];
          const who = f.people
            .map((p) => `${byId[p.id] ? cardName(byId[p.id]!) : 'someone'}, ${p.rel}`)
            .join(' · ');
          return [{ ...option(d), meta: d.inGame ? who : `${who} · planned` }];
        }),
      },
      { key: 'game', label: 'In your game', options: dynasties.filter((d) => d.inGame && !near.has(d.key)).map(option) },
      { key: 'planned', label: 'Planned', options: dynasties.filter((d) => !d.inGame && !near.has(d.key)).map(option) },
    ];
  }, [nodes, byId, dynasties, family, dynastyRows, names]);
  const [dynastyChoice, setDynastyChoice] = useState(() =>
    n.dynastyPlan === 'none' ? '' : (dynastyKey(n) ?? suggestedDynasty),
  );
  /**
   * The picked dynasty's name when only the plan has it: it can be renamed
   * here, on every member at once. A game dynasty is named by the save.
   */
  const picked = dynasties.find((d) => d.key === dynastyChoice);
  const renamable = picked && isPlannedOnlyDynasty(nodes, picked.key) ? picked.dynasty : '';
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameTo, setRenameTo] = useState('');
  const renameName = renameTo.trim();
  /** Other dynasties that already have the name typed: allowed, told apart by founder. */
  const renameTwins = renamable && renameName ? dynastiesNamed(nodes, renameName, dynastyChoice) : [];
  /** The taken name as that dynasty spells it ("Goth" when "goth" was typed), and what this one would show as. */
  const takenName = renameTwins.length ? (dynasties.find((d) => d.key === renameTwins[0])?.dynasty ?? renameName) : '';
  const renameAs = (() => {
    if (!renameTwins.length) return '';
    const done = renamePlannedDynasty(nodes, dynastyChoice, renameName);
    const d = dynastyNames(done.nodes).get(done.key);
    return d ? dynastyLabelText(d) : renameName;
  })();
  const canRename = !!renamable && !!renameName && renameName !== renamable;
  const renameCount = nodes.filter((x) => dynastyKey(x) === dynastyChoice && !x.species).length;
  const doRename = () => {
    if (!canRename) return;
    const key = onRenameDynasty(dynastyChoice, renameName);
    if (!key) return;
    setDynastyChoice(key);
    setRenameOpen(false);
  };
  /** What the closed Dynasty menu shows. */
  const dynastyDisplay = (() => {
    if (dynastyChoice === NEW_DYNASTY) return '➕ Create a new dynasty…';
    return picked ? `${picked.label}${picked.inGame ? '' : ' · planned'}` : 'No dynasty';
  })();
  /** A board id for the new dynasty, kept while the editor is open, should its name be taken. */
  const [newRef] = useState(newDynastyRef);
  /** The dynasty picked, as a card would carry it; null for none. */
  const target = useMemo((): { key: string; dynasty: string; dynastyId?: string; dynastyRef?: string } | null => {
    if (dynastyChoice !== NEW_DYNASTY) return dynasties.find((d) => d.key === dynastyChoice) ?? null;
    const name = newDynasty.trim();
    if (!name) return null;
    // A name another dynasty has: a separate one, with its own board id.
    const fields = newDynastyFields(nodes, name, newRef);
    return { key: dynastyKey(fields)!, ...fields };
  }, [dynastyChoice, newDynasty, dynasties, nodes, newRef]);
  /**
   * What the dynasties will be called once saved: a new Scott beside
   * another, and that other, both carry their founder's tag.
   */
  const previewNames = useMemo(() => {
    if (!target || target.key === dynastyKey(n)) return names;
    const me: SimNode = {
      ...n,
      dynasty: target.dynasty,
      dynastyId: target.dynastyId,
      dynastyRef: target.dynastyRef,
      dynastyRole: dynastyRole || undefined,
      dynastyPlan: 'member',
    };
    return dynastyNames(nodes.map((x) => (x.id === n.id ? me : x)));
  }, [names, nodes, n, target, dynastyRole]);
  /** "Scott dynasty (Travis’s line)": the picked one, for sentences. */
  const targetPhrase = target ? dynastyPhrase(previewNames.get(target.key) ?? { name: target.dynasty }) : '';
  /**
   * What "Also put their descendants in it" would do, as a head: how many
   * join, how many stay in another dynasty, and the line it names (the
   * eldest down the line). Nothing to offer for anyone but a head.
   */
  const kinPreview = useMemo(() => {
    if (!target || dynastyRole !== 'head' || isPet) return null;
    const me: SimNode = { ...n, dynasty: target.dynasty, dynastyId: target.dynastyId, dynastyRef: target.dynastyRef, dynastyRole: 'head', dynastyPlan: 'member' };
    const r = joinDescendants(nodes.map((x) => (x.id === n.id ? me : x)), edges, n.id);
    if (!r.joined && !r.heirs) return null;
    const line = successionLine(r.nodes, target.key).filter((p) => p.place !== 'head').map((p) => r.nodes.find((x) => x.id === p.id)!);
    return { joined: r.joined, elsewhere: r.elsewhere, heirs: r.heirs, line };
  }, [target, dynastyRole, isPet, n, nodes, edges]);
  /** The other dynasties with the new dynasty's name: it is saved apart from them. */
  const newTwins = dynastyChoice === NEW_DYNASTY && target ? dynastiesNamed(nodes, target.dynasty) : [];
  const gen = generations.get(n.id);
  const familyGen = isPet ? undefined : familyGenerations.get(n.id);
  const genLabel = gen ? dynastyLabelText(names.get(gen.key) ?? { name: gen.dynasty }) : '';
  const genLine = gen ? generationText(gen, genLabel) : null;
  /** Who is Gen 1 of the dynasty's count; changed here, applied on Save. */
  const [genRoot, setGenRootPick] = useState(gen?.rootPicked ? gen.rootId : AUTO_ROOT);
  const rootChoices = useMemo(() => {
    if (!gen) return [];
    // The line and the members: anyone the count numbers, in generation order.
    const ids = new Set([gen.rootId, gen.autoRootId, gen.firstHeadId]);
    for (const [id, g] of generations) if (g.key === gen.key && g.gen !== undefined && !g.byMarriage) ids.add(id);
    return [...ids]
      .map((id) => byId[id])
      .filter((x): x is SimNode => !!x && !x.species && x.id !== gen.autoRootId)
      .sort(
        (a, b) =>
          (generations.get(a.id)?.gen ?? 99) - (generations.get(b.id)?.gen ?? 99) ||
          `${a.first} ${a.sur}`.localeCompare(`${b.first} ${b.sur}`),
      );
  }, [gen, generations, byId]);
  /** A sim's name as the board shows it, for plan sentences. */
  const planName = (id: string) => (byId[id] ? cardName(byId[id]!) : 'someone');
  /**
   * Sims from the save that could fill this planned sim: its planned parents'
   * children and its planned partners' partners first, or anyone by name.
   */
  const linkChoices = useMemo(() => {
    if (!planned || !linkOpen) return [];
    const couple = (e: Edge) => e.type === 'marriage' || e.type === 'romance';
    const plannedParents = new Set(edges.filter((e) => e.type === 'parent' && e.b === n.id).map((e) => e.a));
    const plannedPartners = new Set(
      edges.filter((e) => couple(e) && (e.a === n.id || e.b === n.id)).map((e) => (e.a === n.id ? e.b : e.a)),
    );
    // How many of the planned parents (or partners) each sim shares: a child
    // of both comes before a half-sibling.
    const score = new Map<string, number>();
    const bump = (id: string) => score.set(id, (score.get(id) ?? 0) + 1);
    for (const e of edges) {
      if (e.type === 'parent' && plannedParents.has(e.a)) bump(e.b);
      if (couple(e) && plannedPartners.has(e.a)) bump(e.b);
      if (couple(e) && plannedPartners.has(e.b)) bump(e.a);
    }
    const best = Math.max(0, ...score.values());
    const q = linkQuery.trim().toLowerCase();
    return nodes
      .filter(
        (x) =>
          !!x.saveSimId &&
          !x.species &&
          x.id !== n.id &&
          (q ? cardName(x).toLowerCase().includes(q) : score.has(x.id)),
      )
      .map((x) => ({ sim: x, score: score.get(x.id) ?? 0, likely: best > 0 && score.get(x.id) === best }))
      .sort((a, b) => b.score - a.score || cardName(a.sim).localeCompare(cardName(b.sim)))
      .slice(0, 8);
  }, [planned, linkOpen, edges, nodes, n.id, linkQuery]);
  /** Their links, to take one off without finding its line (simLinkRows). */
  const links = useMemo(
    () =>
      simLinkRows(
        n.id,
        edges,
        (id) => {
          const x = byId[id];
          return x ? cardName(x) : 'someone not on the board';
        },
        (id) => byId[id]?.state === DECEASED_STATE,
        (id) => byId[id]?.first.trim() || 'they',
      ),
    [n.id, edges, byId],
  );
  const nameOf = (id: string | undefined) => {
    const x = id ? byId[id] : undefined;
    return x ? `${x.first} ${x.sur}`.trim() : 'someone not on the board';
  };
  /** A sim in the line of succession, a planned one with no name yet by its card's name. */
  const lineName = (id: string) => {
    const x = byId[id];
    return x ? cardName(x) : 'someone not on the board';
  };
  /**
   * Who loses the role on Save: a dynasty has one head and one heir, so
   * naming one here takes it from whoever has it (as updateNode does).
   */
  const roleHolder = useMemo(() => {
    if (dynastyRole !== 'head' && dynastyRole !== 'heir') return null;
    if (!target?.dynasty || (dynastyRole === n.dynastyRole && target.key === dynastyKey(n))) return null;
    return (
      nodes.find(
        (x) =>
          x.id !== n.id &&
          x.dynastyRole === dynastyRole &&
          dynastyKey(x) === target.key,
      ) ?? null
    );
  }, [n, dynastyRole, nodes, target]);
  /** Who they can be planned as heir after: the heir and each heir planned after them. */
  const afterChoices = useMemo(
    () => (target ? heirAfterChoices(nodes, n.id, target.key) : []),
    [nodes, n.id, target],
  );
  /** The heir-after pick that Save writes: one still in line, or the one they had. */
  const after =
    target && heirAfter && (afterChoices.includes(heirAfter) || (heirAfter === n.heirAfter && target.key === dynastyKey(n)))
      ? heirAfter
      : '';
  /** Who loses that place in line on Save. */
  const afterHolder = useMemo(
    () => (target && after && after !== n.heirAfter ? heirAfterHolder(nodes, after, target.key, n.id) : null),
    [nodes, after, target, n.id, n.heirAfter],
  );
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusName) return;
    nameRef.current?.focus();
    nameRef.current?.select();
  }, [focusName]);
  useEffect(() => () => {
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
  }, []);

  const copySimId = async () => {
    const id = n.saveSimId;
    if (!id) return;
    try {
      await navigator.clipboard.writeText(id);
    } catch {
      // No clipboard access (an http page, an old browser): copy the selection.
      idRef.current?.select();
      document.execCommand('copy');
    }
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1600);
  };

  /** Gen 1 of the dynasty's count, picked here, is another than the board's. */
  const genRootChanged = !!gen && (genRoot === AUTO_ROOT ? null : genRoot) !== (gen.rootPicked ? gen.rootId : null);
  /**
   * Something here differs from the card: only then do Save and Cancel
   * show. A dynasty suggested for a planned sim counts, as Save plans it.
   */
  const yearBornTyped = parseYear(yearBornText);
  const yearDiedTyped = parseYear(yearDiedText);
  /** A year typed that isn't one ("soon"): Save waits for a year or nothing. */
  const yearBad = yearBornTyped === null || yearDiedTyped === null;
  const dirty =
    first !== n.first ||
    sur !== n.sur ||
    nick.trim() !== (n.nick ?? '') ||
    bio.trim() !== (n.bio ?? '') ||
    JSON.stringify(titles) !== JSON.stringify(n.titles ?? []) ||
    JSON.stringify([...markerIds].sort()) !== JSON.stringify([...(n.markers ?? [])].sort()) ||
    deathCause.trim() !== (n.deathCause ?? '') ||
    (yearBornTyped ?? undefined) !== n.yearBorn ||
    (yearDiedTyped ?? undefined) !== n.yearDied ||
    (planned && planLabel !== (n.planLabel ?? '')) ||
    age !== n.age ||
    gender !== n.gender ||
    state !== (n.state || 'Sim') ||
    oplay !== (n.oplay || 'Resident') ||
    species !== (n.species ?? '') ||
    breed !== (n.breed ?? '') ||
    Object.entries(dynastyPatch()).some(([k, v]) => (n as unknown as Record<string, unknown>)[k] !== v) ||
    (after || undefined) !== n.heirAfter ||
    (withKin && !!kinPreview) ||
    genRootChanged;

  const save = () => {
    // Nothing to save: Enter just closes, as Esc does.
    if (!dirty) {
      onClose();
      return;
    }
    if (surMissing || yearBad) return;
    const plan = dynastyPatch();
    onSave({
      nick: nick.trim() || undefined,
      bio: bio.trim() || undefined,
      titles: titles.length ? titles : undefined,
      markers: markerIds.some((id) => markerDefs.some((d) => d.id === id)) ? markerIds.filter((id) => markerDefs.some((d) => d.id === id)) : undefined,
      deathCause: deathCause.trim() || undefined,
      yearBorn: yearBornTyped ?? undefined,
      yearDied: yearDiedTyped ?? undefined,
      // A sim always has a first name; a last name can be blank (Mayor Whiskers).
      // A planned sim may have no name yet; its plan label stands in.
      first: first.trim() || (planned ? '' : n.first),
      planLabel: planned ? planLabel.trim() || undefined : n.planLabel,
      sur: sur.trim(),
      age,
      gender,
      state,
      oplay,
      dynastyRole: 'dynastyRole' in plan ? plan.dynastyRole : n.dynastyRole,
      ...plan,
      heirAfter: after || undefined,
      ...(withKin && kinPreview ? { withDescendants: true as const } : {}),
      ...(isPet ? { species, breed: breed.trim() || undefined, pack: petPack(species) || n.pack } : {}),
      ...(gen && genRootChanged ? { genRoot: { key: gen.key, id: genRoot === AUTO_ROOT ? null : genRoot } } : {}),
    });
  };

  /**
   * The dynasty and role a Save writes. Anything set here that the save
   * doesn't show is a plan (SimNode.dynastyPlan), like a link drawn on the
   * board: joining a dynasty ('member'), another role in theirs ('role'),
   * leaving it ('none', the game's dynasty kept until they do).
   */
  function dynastyPatch(): Partial<Pick<SimNode, 'dynasty' | 'dynastyId' | 'dynastyRef' | 'dynastyRole' | 'dynastyPlan'>> {
    const role = target ? dynastyRole || undefined : undefined;
    const now = n.dynastyPlan === 'none' ? '' : (dynastyKey(n) ?? '');
    const want = target?.key ?? '';
    if (want === now && role === n.dynastyRole) return {};
    if (!target) {
      if (!n.dynasty) return { dynastyRole: undefined, dynastyPlan: undefined };
      if (!inGameDynasty) {
        return { dynasty: undefined, dynastyId: undefined, dynastyRef: undefined, dynastyRole: undefined, dynastyPlan: undefined };
      }
      return { dynastyPlan: 'none' };
    }
    if (inGameDynasty && want === (dynastyKey(n) ?? '')) {
      return { dynastyRole: role, dynastyPlan: role === n.dynastyRole && n.dynastyPlan === 'none' ? undefined : 'role' };
    }
    return {
      dynasty: target.dynasty,
      dynastyId: target.dynastyId,
      dynastyRef: target.dynastyRef,
      dynastyRole: role,
      dynastyPlan: 'member',
    };
  }

  /** What the dynasty fields mean now: the game's, a suggestion, or a plan. */
  function dynastyHint(): string {
    const who = n.first.trim() || cardName(n);
    const plan = dynastyPatch();
    const changed = Object.keys(plan).length > 0;
    const kind = changed ? plan.dynastyPlan : n.dynastyPlan;
    const role = target && dynastyRole ? DYNASTY_ROLES[dynastyRole].noun.toLowerCase() : '';
    const holder = roleHolder ? `${roleHolder.first} ${roleHolder.sur}`.trim() : '';
    const swap = holder
      ? roleHolder!.dynastyPlan
        ? ` Saving plans ${who} as ${role} instead of ${holder}, who stays a member.`
        : ` ${holder} stays ${role} until your game changes it.`
      : '';
    const faded = role ? ' Their mark shows faded until a save has it.' : '';
    const replaced = afterHolder ? cardName(afterHolder) : '';
    const later = after
      ? ` ${who} becomes heir once ${lineName(after)} is head.${replaced ? ` Saving plans ${who} in that place instead of ${replaced}.` : ''}`
      : '';
    if (suggestedDynasty && dynastyChoice === suggestedDynasty) {
      return `Suggested from their family: saving plans them into it. Pick No dynasty if they won’t join.${faded}${later}`;
    }
    if (!kind) return target ? `In the ${targetPhrase} in your save.${later ? ` A plan:${later}` : ''}` : '';
    if (kind === 'none') {
      const theirs = dynastyPhrase(names.get(dynastyKey(n) ?? '') ?? { name: n.dynasty ?? '' });
      return `A plan: ${who} leaves the ${theirs}. Your save still has them in it.`;
    }
    if (kind === 'role') return `A plan: ${who} is in the ${targetPhrase} in your save.${swap}${faded}${later}`;
    const isNew = dynastyChoice === NEW_DYNASTY || !dynasties.find((d) => d.key === target?.key)?.inGame;
    const where = isNew
      ? `the ${targetPhrase} isn’t in your game yet.`
      : `${who} isn’t in the ${targetPhrase} in your save yet.`;
    return `A plan: ${where}${swap}${faded}${later}`;
  }

  /**
   * The dynasty's line of succession as Save would leave it, this sim's
   * pick included: shown once it holds more than a head.
   */
  const succession = useMemo((): LinePlace[] => {
    if (!target) return [];
    const plan = dynastyPatch();
    const me: SimNode = {
      ...n,
      dynastyRole: 'dynastyRole' in plan ? plan.dynastyRole : n.dynastyRole,
      ...plan,
      heirAfter: after || undefined,
      ...(isPet ? { species, breed: breed.trim() || undefined, pack: petPack(species) || n.pack } : {}),
    };
    const line = successionLine(withSuccessionChoice(nodes, me), target.key);
    return line.length > 1 ? line : [];
    // dynastyPatch reads the editor's dynasty and role picks, listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, n, target, dynastyRole, after, inGameDynasty]);

  /**
   * Enter saves and closes, as in any form; in the move section it moves the
   * sim, that section's own action. A button keeps Enter for itself, and an
   * Enter that finishes typing with an input method (Japanese, Chinese…) is
   * left to it: Safari reports that one as key code 229.
   */
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return;
    const t = e.target as HTMLElement;
    if (t.closest('button, a, textarea')) return;
    // The move form, the link search and the Dynasty menu handle their own
    // Enter.
    if (t.closest('#edMove, #edLink, .ssel, #edDynastyRename')) return;
    e.preventDefault();
    save();
  };

  /** Arrow keys, Home and End move between tabs, as in any tab list. */
  const onTabKey = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const i = tabs.indexOf(tab);
    const next =
      e.key === 'ArrowRight'
        ? tabs[(i + 1) % tabs.length]
        : e.key === 'ArrowLeft'
          ? tabs[(i - 1 + tabs.length) % tabs.length]
          : e.key === 'Home'
            ? tabs[0]
            : e.key === 'End'
              ? tabs[tabs.length - 1]
              : null;
    if (!next) return;
    e.preventDefault();
    setTab(next);
    tabRefs.current[next]?.focus();
  };

  const mid =
    n.onb && n.onb !== '-'
      ? n.onb
      : n.oplay === 'NPC'
        ? 'NPC'
        : n.oplay !== 'Resident'
          ? 'Townie'
          : '—';

  /**
   * The height the tallest tab needs, in data-reserve, for placing the
   * editor: placed for that, switching tabs never moves the tab bar from
   * under the pointer. Measured once, as it opens: what opens inside a tab
   * later (an ⓘ, more partners, the move form) scrolls within the editor
   * rather than moving it. Hidden tabs are shown just long enough to measure.
   */
  useLayoutEffect(() => {
    const el = editorRef.current;
    const body = el?.querySelector<HTMLElement>('.ed__body');
    if (!el || !body) return;
    let tallest = 0;
    for (const p of body.querySelectorAll<HTMLElement>('[role=tabpanel]')) {
      const hidden = p.hidden;
      if (hidden) p.hidden = false;
      tallest = Math.max(tallest, p.offsetHeight);
      if (hidden) p.hidden = true;
    }
    const cs = getComputedStyle(body);
    const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const reserve = Math.ceil(el.offsetHeight - body.offsetHeight + pad + tallest);
    el.dataset.reserve = String(reserve);
    // The phone sheet rises from the bottom, so a shorter tab would drop the
    // tab bar: it keeps the tallest tab's height instead (within its cap).
    el.style.minHeight = compact ? `min(${reserve}px, ${HALF_CSS})` : '';
    // Again once the game's names are in, so the Life tab is measured too.
  }, [editorRef, compact, gameNames.names]);

  // The move forms open at the body's top: brought into view from any tab.
  useEffect(() => {
    if (moveMode === 'sim' || moveMode === 'world') editorRef.current?.querySelector<HTMLElement>('.ed__body')?.scrollTo({ top: 0 });
  }, [moveMode, editorRef]);

  useEffect(() => {
    onLayout();
  }, [
    tab,
    moveMode,
    linkOpen,
    dynastyMenuOpen,
    renameOpen,
    tips,
    dirty,
    detailsOpen,
    dynOpen,
    allRoots,
    onLayout,
  ]);

  useEffect(() => {
    if (!compact) return;
    const el = editorRef.current;
    const vv = window.visualViewport;
    if (!el || !vv) return;
    const sync = () => {
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      el.style.bottom = `${kb}px`;
    };
    sync();
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
      el.style.bottom = '';
    };
  }, [compact, editorRef]);

  /** Why the age has no days, when it has none. */
  const noLifeNote = isPet
    ? ''
    : n.life && n.life.stage !== n.age
      ? 'Life stage changed on the board since your save, so its days are hidden. Load the save again to see them.'
      : !saveGame
        ? 'Load your save to see when they were born and how long they have lived.'
        : 'Your save has no age for this sim.';

  /**
   * Their age said once, as a when: "Adult in 13 days of playing the Goth
   * household" (the wait the plan uses); an elder's days and old age.
   */
  /**
   * Their death, said in place of an age they no longer reach: when ("Died
   * Day 2, 5:38 AM", or by an upload's day), then how and the stage and days
   * they had ("Broken Heart · a Young Adult, 48.9 days old").
   */
  const deathLine = (() => {
    if (!hasDied(state) || isPet) return null;
    const cause = deathCause.trim() || gameDeathOf(n, gameNames.names);
    const year = (day: number) => (calendar ? ` (${yearLabel(calendarYear(day, calendar))})` : '');
    const when =
      n.diedAt !== undefined
        ? `Died ${clockText(n.diedAt)}${year(dayOf(n.diedAt))}`
        : death
          ? `Died by ${dayText(death.by)}${year(death.by)}`
          : 'Died';
    const daysOld = n.diedAt !== undefined && n.life ? (n.diedAt - n.life.born) / TICKS_PER_DAY : undefined;
    const stage = `${/^[AEIOU]/.test(age) ? 'an' : 'a'} ${age}${daysOld !== undefined && daysOld >= 0 ? `, ${daysText(daysOld)} old` : ''}`;
    return { when, rest: [cause, stage].filter(Boolean).join(' · ') };
  })();
  /** Deceased: let go by the game, or gone before play. Their stage and playability stay as they were. */
  const gone = state === DECEASED_STATE && !isPet;

  const ageLine = (() => {
    if (deathLine || !life) return '';
    if (life.elderDays !== undefined) {
      const t = lifeSummary(life);
      return life.frozen ? `${t}. ${frozenLine(life.frozen)}.` : t;
    }
    return (life.next ? whenOf?.(life.next) : null) ?? lifeSummary(life);
  })();

  /** Where they live, in the header: "Goth household", then "Pendula View, Willow Creek". */
  const homeTitle = isUnhousedGid(n.gid)
    ? n.hh || 'Unhoused sims'
    : needsHome(n.gid)
      ? 'Needs a home'
      : n.hh
        ? `${n.hh} household`
        : 'No household';
  const homePlace = [n.nb, n.world].filter((x) => x && x !== '-').join(', ');
  const planLink = needsHome(n.gid)
    ? 'The plan for the sims who need a home'
    : (() => {
        const t = theHousehold(n.hh);
        return `${t.charAt(0).toUpperCase()}${t.slice(1)}’s plan`;
      })();

  /** The dynasty card's title, from the choices as they stand: "Goth dynasty". */
  const dynWhat = (() => {
    if (dynastyChoice === NEW_DYNASTY && !target) return 'A new dynasty, with no name yet';
    if (!target) return 'Not in a dynasty';
    return `${targetPhrase.charAt(0).toUpperCase()}${targetPhrase.slice(1)}`;
  })();
  /**
   * Its two lines of facts: their place and generation ("⚜️ Heir · Gen 3",
   * "Member · Gen 3"), then who leads it ("Head: 👑 Sachiko Nishidake", or
   * for its head "Next in line: ⚜️ Cassandra Goth").
   */
  const dynMore = ((): { place: string; lead: string } | null => {
    if (!target) return null;
    const parts: string[] = [];
    let lead = '';
    if (after) parts.push(`${DYNASTY_ROLES.heir.mark} Heir after ${lineName(after)}`);
    else if (dynastyRole) parts.push(`${DYNASTY_ROLES[dynastyRole].mark} ${DYNASTY_ROLES[dynastyRole].noun}`);
    else parts.push('Member');
    if (gen && gen.key === target.key) {
      if (gen.gen) parts.push(`Gen ${gen.gen}${gen.byMarriage ? ' by marriage' : ''}`);
      else if (gen.before) parts.push('before the count');
    }
    const head = succession[0]?.place === 'head' ? succession[0].id : dynastyRows.get(target.key)?.head?.id;
    if (dynastyRole === 'head' || head === n.id) {
      const next = succession[1];
      if (next) lead = `Next in line: ${DYNASTY_ROLES.heir.mark} ${lineName(next.id)}`;
    } else if (head) {
      lead = `Head: ${DYNASTY_ROLES.head.mark} ${lineName(head)}`;
    }
    return { place: parts.join(' · '), lead };
  })();
  /** The dynasty or role is the board's plan, not yet the save's. */
  const dynPlanned = (() => {
    const plan = dynastyPatch();
    return !!(Object.keys(plan).length ? plan.dynastyPlan : n.dynastyPlan) || !!after;
  })();

  /**
   * The dynasty's generation count and who is its Gen 1, every choice said
   * in full. Inside the dynasty card when it is theirs; on its own for an
   * ancestor on another dynasty's line.
   */
  const genBlock = gen ? (
    <>
      <div className="edlabel">
        <span className="edlabel__text" id="edGenLabel">
          Generation
        </span>
        <TipButton
          open={!!tips.gen}
          onToggle={() => toggleTip('gen')}
          controls="edGenRootHint"
          about="how generations are counted"
        />
      </div>
      <div className="ro edgen" id="edGen">
        {genLine ?? `No number: no family link to ${nameOf(gen.rootId)}`}
        {gen.planned && <span className="edgen__planned"> · through a planned link</span>}
        {/* An ancestor shared by more than one dynasty's line. */}
        {gen.also?.map((g) => {
          const t = generationText(g, dynastyLabelText(names.get(g.key) ?? { name: g.dynasty }));
          return t ? (
            <div key={g.key} className="edgen__also">
              Also {t}
            </div>
          ) : null;
        })}
      </div>
      <div id="edGenRootHint" className="edhint" hidden={!tips.gen}>
        {gen.rootPicked
          ? `Gen 1 is ${nameOf(gen.rootId)}, picked here. `
          : gen.autoRootId === gen.firstHeadId
            ? `Gen 1 is ${nameOf(gen.firstHeadId)}, the ${genLabel} dynasty's first head: the board knows none of their parents. `
            : `Gen 1 is ${nameOf(gen.autoRootId)}, the oldest known ancestor of ${nameOf(gen.firstHeadId)}, the ${genLabel} dynasty's first head. `}
        Each child is one more, counting the deceased and family-tree relatives.
      </div>
      <fieldset className="edroots">
        <legend>Count Gen 1 from</legend>
        <label className="edroot">
          <input
            type="radio"
            name="edGenRoot"
            value={AUTO_ROOT}
            checked={genRoot === AUTO_ROOT}
            onChange={() => setGenRootPick(AUTO_ROOT)}
          />
          <span className="edroot__name">{`The oldest ancestor, ${nameOf(gen.autoRootId)}`}</span>
        </label>
        {(allRoots
          ? rootChoices
          : rootChoices.filter((x, i) => i < ROOTS_SHOWN || x.id === genRoot)
        ).map((x) => {
          const g = generations.get(x.id)?.gen;
          return (
            <label key={x.id} className="edroot">
              <input
                type="radio"
                name="edGenRoot"
                value={x.id}
                checked={genRoot === x.id}
                onChange={() => setGenRootPick(x.id)}
              />
              <span className="edroot__name">
                {`${`${x.first} ${x.sur}`.trim()}${x.id === gen.firstHeadId ? ' (first head)' : ''}`}
              </span>
              {g !== undefined && <span className="edroot__gen">{`Gen ${g}`}</span>}
            </label>
          );
        })}
        {rootChoices.length > ROOTS_SHOWN && (
          <button type="button" className="edlink" aria-expanded={allRoots} onClick={() => setAllRoots(!allRoots)}>
            {allRoots ? 'Show fewer' : `Show all ${rootChoices.length + 1}`}
          </button>
        )}
      </fieldset>
    </>
  ) : null;
  const genInCard = !!gen && showDynasty && !!target && gen.key === target.key;

  return (
    <div
      ref={editorRef}
      id="editor"
      className={compact ? 'editor editor--sheet' : 'editor'}
      role="dialog"
      aria-label={`Edit ${cardName(n)}`}
      onKeyDown={onKeyDown}
      style={
        compact
          ? { display: 'flex' }
          : // Down to the window's foot from where it was placed, then the tab scrolls.
            { display: 'flex', left, top, maxHeight: `calc(100vh - ${Math.round(top) + 8}px)` }
      }
    >
      <SheetGrabber sheet={drawer} what={`the editor for ${cardName(n)}`} />
      <div className="ed__head">
        {/* The title bar: whose panel this is (the name as the card says it,
            following what's typed), then what acts on the whole panel. The
            name boxes below get the full width. A folded drawer shows this bar. */}
        <div className="ed__titlebar">
          <h2 className="ed__title">{cardName({ ...n, first, sur, planLabel }) || cardName(n)}</h2>
          {/* The sim's story, behind the same book as the household plan's. */}
          {onStory && (
            <IconButton
              label={`The story of ${cardName(n)}`}
              title={`Story: what happened to ${n.first || cardName(n)} in your saves`}
              onClick={onStory}
            >
              <BookOpenText aria-hidden="true" />
            </IconButton>
          )}
          {/* The rare and the risky, out of the way: copying the game's id, taking the sim off the board. */}
          <button
            ref={moreRef}
            type="button"
            className="iconbtn ed__more"
            aria-label={`More for ${cardName(n)}`}
            title="More"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? 'edMenu' : undefined}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <DotsThreeVertical weight="bold" aria-hidden="true" />
          </button>
          <CloseButton label="Close the editor" title="Close without saving (Esc)" onClick={onClose} />
          {menuOpen && (
            <div
              ref={menuRef}
              id="edMenu"
              className="edmenu"
              role="menu"
              aria-label={`More for ${cardName(n)}`}
              onKeyDown={(e) => menuKeys(e, () => setMenuOpen(false), moreRef.current)}
            >
              {onFamilyByGeneration && (
                <button
                  type="button"
                  role="menuitem"
                  className="edmenu__item"
                  title="Their blood relatives and everyone who married in, in rows by generation. The rest of the board hides until you show everyone again."
                  onClick={() => {
                    setMenuOpen(false);
                    onFamilyByGeneration();
                  }}
                >
                  <Rows aria-hidden="true" />
                  <span>Family by generation</span>
                </button>
              )}
              {n.saveSimId && (
                <button type="button" role="menuitem" className="edmenu__item" onClick={() => void copySimId()}>
                  <Copy aria-hidden="true" />
                  <span>{copied ? 'Sim ID copied ✓' : 'Copy Sim ID'}</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="edmenu__item edmenu__item--danger"
                title={`${n.saveSimId || n.treeId || n.fromSave ? 'They’re in your save, so uploading your save again brings them back. ' : ''}Undo takes it back.`}
                onClick={() => {
                  setMenuOpen(false);
                  onDelete();
                }}
              >
                <Trash aria-hidden="true" />
                <span>{`Delete ${cardName(n)} from the board`}</span>
              </button>
            </div>
          )}
        </div>
        <div className="edpair edpair--name">
          <div>
            <label htmlFor="edFirst">First name</label>
            <input
              id="edFirst"
              ref={nameRef}
              className="edname"
              value={first}
              autoComplete="off"
              enterKeyHint="done"
              onChange={(e) => setFirst(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="edLast">Last name</label>
            <input
              id="edLast"
              className={surMissing ? 'edname edname--missing' : 'edname'}
              value={sur}
              autoComplete="off"
              enterKeyHint="done"
              required={surMissing || undefined}
              aria-invalid={surMissing || undefined}
              aria-describedby={[surMissing ? 'edLastMissing' : '', married ? 'edMarried' : ''].filter(Boolean).join(' ') || undefined}
              onChange={(e) => setSur(e.target.value)}
            />
          </div>
        </div>
        {surMissing && (
          <div id="edLastMissing" className="edhint edhint--error" role="alert">
            Enter a last name to save.
          </div>
        )}
        {married && (
          <div id="edMarried" className="edhint">
            In the game: {n.first} {married}, their spouse's surname. Type {married} as the last
            name to show it on the card.
          </div>
        )}
        {/* Where they live, on every tab: its menu holds the funds, the moves and the household's plan. */}
        <div className="edhome">
          <button
            ref={homeRef}
            type="button"
            className="edhomeline"
            aria-haspopup="menu"
            aria-expanded={moveMode !== null}
            aria-controls={moveMode === 'menu' ? 'edHomeMenu' : moveMode ? 'edMoveArea' : undefined}
            onClick={() => setMoveMode(moveMode ? null : 'menu')}
          >
            <House aria-hidden="true" />
            <span className="edhomeline__text">
              <b>{homeTitle}</b>
              {homePlace && <span>{homePlace}</span>}
            </span>
            <CaretDown weight="bold" className="edhomeline__caret" aria-hidden="true" />
          </button>
          {moveMode === 'menu' && (
            <div
              ref={homeMenuRef}
              id="edHomeMenu"
              className="edmenu edmenu--home"
              role="menu"
              aria-label={homeTitle}
              onKeyDown={(e) => menuKeys(e, () => setMoveMode(null), homeRef.current)}
            >
              {funds && (
                <>
                  <div className="edmenu__note" role="presentation">
                    <Coins aria-hidden="true" />
                    <span>{funds}</span>
                  </div>
                  <div className="edmenu__sep" role="separator" />
                </>
              )}
              <button type="button" role="menuitem" className="edmenu__item" onClick={() => setMoveMode('sim')}>
                <UserSwitch aria-hidden="true" />
                <span>{`Move ${n.first || (isPet ? 'this pet' : 'this sim')} to another household`}</span>
              </button>
              {movableHome && (
                <button type="button" role="menuitem" className="edmenu__item" onClick={() => setMoveMode('world')}>
                  <GlobeHemisphereWest aria-hidden="true" />
                  <span>{`Move ${theHousehold(n.hh)} to another world`}</span>
                </button>
              )}
              {n.hh && !isUnhousedGid(n.gid) && (
                <button
                  type="button"
                  role="menuitem"
                  className="edmenu__item"
                  onClick={() => {
                    setMoveMode(null);
                    onOpenPlan();
                  }}
                >
                  <ClipboardText aria-hidden="true" />
                  <span>{planLink}</span>
                </button>
              )}
            </div>
          )}
        </div>
        <div className="edtabs" role="tablist" aria-label="Sections">
          {tabs.map((t) => (
            <button
              key={t}
              ref={(el) => {
                tabRefs.current[t] = el;
              }}
              type="button"
              role="tab"
              id={`edTab-${t}`}
              className="edtab"
              aria-selected={tab === t}
              aria-controls={`edPanel-${t}`}
              tabIndex={tab === t ? 0 : -1}
              onClick={() => setTab(t)}
              onKeyDown={onTabKey}
            >
              {t === 'sim' && isPet ? 'Pet' : TAB_LABELS[t]}
            </button>
          ))}
        </div>
      </div>

      <div className="ed__body">
        <div id="edMoveArea" className="edmovearea">
          {moveOpen && (
            <div id="edMove">
              <HouseholdMoveForm
                idPrefix="edMove"
                worlds={worlds}
                groups={groups}
                nodes={nodes}
                lotCatalog={lotCatalog}
                initialWorld={n.oworld || n.world || worlds[0]?.name || ''}
                exclude={n.gid}
                submitLabel={`Move ${n.first || 'this sim'} here`}
                suggestedName={n.sur}
                onMove={onMove}
                {...(movableHome
                  ? {
                      home: {
                        hh: n.hh,
                        world: n.world,
                        others: nodes.filter((x) => x.gid === n.gid && x.id !== n.id).length,
                      },
                      who: n.first || 'this sim',
                      onMoveHousehold,
                    }
                  : {})}
              />
            </div>
          )}
          {movableHome && worldOpen && (
            <div id="edWorld">
              <WorldMoveForm
                idPrefix="edWorld"
                group={{ gid: n.gid, hh: n.hh, world: n.world }}
                worlds={worlds}
                groups={groups}
                nodes={nodes}
                lotCatalog={lotCatalog}
                onMove={onMoveHousehold}
              />
            </div>
          )}
        </div>
      {/* Hidden panels stay mounted, so a half-filled move form survives a look at another tab. */}
        <div role="tabpanel" id="edPanel-sim" aria-labelledby="edTab-sim" hidden={tab !== 'sim'}>
          {planned && (
            <>
              <label htmlFor="edPlanLabel">Plan label</label>
              <input
                id="edPlanLabel"
                value={planLabel}
                placeholder="e.g. Firstborn, Future spouse"
                autoComplete="off"
                aria-describedby="edPlanLabelHint"
                onChange={(e) => setPlanLabel(e.target.value)}
              />
              <div id="edPlanLabelHint" className="edhint">
                Their role in your plan, on the card until they have a first name. Leave what you
                don't know yet: the game fills it in.
              </div>
            </>
          )}
          {isPet && (
            <div className="edpair">
              <div>
                <label htmlFor="edSpecies">Kind</label>
                {n.added ? (
                  <select id="edSpecies" value={species} onChange={(e) => setSpecies(e.target.value)}>
                    {PET_KINDS.filter((k) => k.species === species || petKinds.some((x) => x.species === k.species)).map((k) => (
                      <option key={k.species} value={k.species}>
                        {k.species}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="ro" id="edSpecies">
                    {species}
                  </div>
                )}
              </div>
              <div>
                <label htmlFor="edBreed">Breed</label>
                <input
                  id="edBreed"
                  value={breed}
                  placeholder={species === 'Horse' ? 'e.g. Appaloosa' : species === 'Dog' ? 'e.g. Beagle' : 'e.g. Tabby'}
                  autoComplete="off"
                  onChange={(e) => setBreed(e.target.value)}
                />
              </div>
            </div>
          )}
          <div className="edpair">
            <div>
              <label htmlFor="edAge">Life stage</label>
              <select
                id="edAge"
                value={age}
                disabled={gone}
                aria-describedby={life || deathLine ? 'edLifeSum' : undefined}
                onChange={(e) => setAge(e.target.value)}
              >
                {/* Not born yet is a planned child's stage; anyone else planned joins at a stage you choose, "Age not set" kept only while it is. */}
                {planned && (plannedChild || age === NOT_YET_AGE) && <option value={NOT_YET_AGE}>{notYetText(plannedChild)}</option>}
                {(isPet ? PET_AGES : AGES).map((a) => (
                  <option key={a} value={a}>
                    {isPet ? petAgeLabel(species, a) : a}
                  </option>
                ))}
                {!(isPet ? (PET_AGES as readonly string[]) : (AGES as readonly string[])).includes(age) &&
                  !(planned && age === NOT_YET_AGE) && <option value={age}>{age}</option>}
              </select>
            </div>
            <div>
              <label htmlFor="edGender">Gender</label>
              <select id="edGender" value={gender} onChange={(e) => setGender(e.target.value)}>
                {planned && <option value={GENDER_NOT_KNOWN}>{plannedChild ? 'Not known yet' : 'Not decided'}</option>}
                {(isPet ? PET_GENDERS : GENDERS).map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
                {!(isPet ? (PET_GENDERS as readonly string[]) : (GENDERS as readonly string[])).includes(gender) &&
                  !(planned && gender === GENDER_NOT_KNOWN) && <option value={gender}>{gender}</option>}
              </select>
              {n.pronouns && (
                <div id="edPronouns" className="edhint" title="As set in your game">
                  Pronouns: {pronounsLabel(n.pronouns)}
                </div>
              )}
            </div>
          </div>
          <div className="edpair">
            <div>
              <label htmlFor="edState">Life state</label>
              <select id="edState" value={state} onChange={(e) => setState(e.target.value)}>
                {(isPet ? PET_STATES : lifeStatesOffered(LIFE_STATE_OPTIONS, hasGame, state)).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
                {!(isPet ? PET_STATES : (LIFE_STATES as readonly string[])).includes(state) && (
                  <option value={state}>{state}</option>
                )}
              </select>
            </div>
            <div>
              <label htmlFor="edPlay">Playability</label>
              <select id="edPlay" value={oplay} disabled={gone} onChange={(e) => setOplay(e.target.value)}>
                {PLAYABILITY_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
                {!PLAYABILITY.includes(oplay as (typeof PLAYABILITY)[number]) && (
                  <option value={oplay}>{oplay}</option>
                )}
              </select>
            </div>
          </div>
          {ageLine && (
            <p id="edLifeSum" className="edwhen">
              {ageLine}
            </p>
          )}
          {(() => {
            // Expecting, by the save: whose baby, and when it's due.
            if (!n.pregnancy || isPet) return null;
            const other = n.pregnancy.with ? byId[n.pregnancy.with] : undefined;
            return (
              <p className="edwhen edexpecting">{`Expecting${other ? `, with ${cardName(other)}` : ''}: due ${clockText(n.pregnancy.dueAt)}`}</p>
            );
          })()}
          {(() => {
            // A born baby keeps the tries that led to it.
            const tried = planned || PARKED.babyTries ? null : triesSummary(n.tries);
            if (!tried) return null;
            const days = tried.first === tried.last ? dayWithYear(tried.first, calendar ?? null) : `${dayWithYear(tried.first, calendar ?? null)} to ${dayWithYear(tried.last, calendar ?? null)}`;
            return <p className="edwhen">{`Born after ${tried.count} ${tried.count === 1 ? 'try' : 'tries'} for a baby, ${days}.`}</p>;
          })()}
          {deathLine && (
            <div id="edLifeSum" className={gone ? 'eddeath eddeath--gone' : 'eddeath'}>
              <span className="eddeath__icon" aria-hidden="true">
                {OCC[state === GHOST_STATE ? GHOST_STATE : DECEASED_STATE]}
              </span>
              <span className="eddeath__text">
                <b>{deathLine.when}</b>
                {deathLine.rest && <span>{deathLine.rest}</span>}
              </span>
            </div>
          )}
          {!life && n.life && !isPet && n.life.stage !== n.age && (
            <div className="edhint">Changed since your save: load it again to see its days.</div>
          )}
          {!PARKED.babyTries && planned && plannedChild && !isPet && onAddTry && onRemoveTry && (() => {
            const expecting = parentsExpecting(parentsOf(n.id, edges, byId));
            return (
              <BabyTries
                tries={n.tries ?? []}
                today={saveGame ? dayOf(saveGame.clock) : 1}
                dayText={(day) => dayWithYear(day, calendar ?? null)}
                {...(expecting?.pregnancy ? { expecting: clockText(expecting.pregnancy.dueAt) } : {})}
                onAdd={onAddTry}
                onRemove={onRemoveTry}
              />
            );
          })()}
          {!isPet && !PARKED.nicknames && (
            <>
              <label htmlFor="edNick">Nickname</label>
              <input
                id="edNick"
                value={nick}
                placeholder={`What family calls ${first.trim() || 'them'}`}
                autoComplete="off"
                aria-describedby="edNickHint"
                onChange={(e) => setNick(e.target.value)}
              />
              <div id="edNickHint" className="edhint">
                On the card in quotes: {first.trim() || 'Leofstan'} “{nick.trim() || 'Leo'}” {sur.trim() || 'Baines'}.
              </div>
            </>
          )}
          {calendar && !isPet && (() => {
            const fromSave = simYears({ ...n, yearBorn: undefined, yearDied: undefined }, calendar, death);
            const shown = simYears(
              { ...n, state, yearBorn: yearBornTyped ?? undefined, yearDied: yearDiedTyped ?? undefined },
              calendar,
              death,
            );
            const bornDay = bornDayOf(n);
            // A ghost died too: a playable one has a year of death and an age at it.
            const dead = hasDied(state);
            const sums: string[] = [];
            if (shown.born !== undefined) {
              sums.push(
                `Born ${yearLabel(shown.born)}${!shown.bornTyped && bornDay !== undefined ? ` (${dayWithYear(bornDay, null)} of your save)` : ''}`,
              );
            }
            if (dead && shown.died !== undefined) {
              const when =
                !shown.diedTyped && death
                  ? death.after !== undefined
                    ? ` (between ${dayWithYear(death.after, null)} and ${dayWithYear(death.by, null)}, ${yearLabel(calendarYear(death.after, calendar))}–${yearLabel(calendarYear(death.by, calendar))})`
                    : ` (by ${dayWithYear(death.by, null)}, at your first upload)`
                  : '';
              sums.push(`died ${shown.diedBy ? 'by ' : ''}${yearLabel(shown.died)}${when}`);
            }
            if (dead && shown.ageAtDeath !== undefined) sums.push(`aged ${shown.ageAtDeath}`);
            return (
              <>
                <div className={dead ? 'edpair' : undefined}>
                  <div>
                    <label htmlFor="edYearBorn">Year born</label>
                    <input
                      id="edYearBorn"
                      value={yearBornText}
                      inputMode="text"
                      placeholder={fromSave.born !== undefined ? `${yearLabel(fromSave.born)} (your save)` : 'e.g. 1282'}
                      autoComplete="off"
                      aria-invalid={yearBornTyped === null || undefined}
                      aria-describedby="edYearsHint"
                      onChange={(e) => setYearBornText(e.target.value)}
                    />
                  </div>
                  {dead && (
                    <div>
                      <label htmlFor="edYearDied">Year died</label>
                      <input
                        id="edYearDied"
                        value={yearDiedText}
                        placeholder={fromSave.died !== undefined ? `${yearLabel(fromSave.died)} (your save)` : 'e.g. 1299'}
                        autoComplete="off"
                        aria-invalid={yearDiedTyped === null || undefined}
                        aria-describedby="edYearsHint"
                        onChange={(e) => setYearDiedText(e.target.value)}
                      />
                    </div>
                  )}
                </div>
                <div id="edYearsHint" className={yearBad ? 'edhint edhint--error' : 'edhint'} role={yearBad ? 'alert' : undefined}>
                  {yearBad
                    ? 'Type a year like 1282, or 45 BCE.'
                    : sums.length
                      ? `${sums.join(', ')}. ${shown.bornTyped || shown.diedTyped ? 'Typed years come before your save’s.' : 'Type a year to set it yourself.'}`
                      : 'Your save doesn’t date them: type the years you know.'}
                </div>
              </>
            );
          })()}
          {!isPet && (() => {
            const fromGame = gameDeathOf(n, gameNames.names);
            // Deceased, a ghost (playable ones too), or one the save says died: their ghost trait names the death.
            if (!hasDied(state) && !fromGame) return null;
            const own = deathCause.trim();
            // The game's cause is said as it is; a box to write in opens only when asked for, or holds your words.
            const writing = !fromGame || causeOpen || own !== '';
            if (!writing) {
              const icon = gameDeathIconOf(n, gameNames.names);
              return (
                <>
                  <label id="edDeathLabel">How they died</label>
                  <div className="edcause" aria-labelledby="edDeathLabel">
                    <span className="edcause__text">
                      {icon && <GameIcon id={icon} size={16} className="edcause__icon" />}
                      <span>{fromGame}</span>
                    </span>
                    <button type="button" className="edlink" onClick={() => setCauseOpen(true)}>
                      Write your own
                    </button>
                  </div>
                </>
              );
            }
            return (
              <>
                <label htmlFor="edDeathCause">How they died</label>
                <input
                  id="edDeathCause"
                  value={deathCause}
                  placeholder={fromGame ?? 'e.g. Childbirth, the plague, a duel'}
                  autoComplete="off"
                  autoFocus={causeOpen && own === ''}
                  aria-describedby="edDeathHint"
                  onChange={(e) => setDeathCause(e.target.value)}
                />
                <div id="edDeathHint" className={fromGame ? 'edhint edhint--row' : 'edhint'}>
                  {fromGame ? (
                    <>
                      <span>{own ? `Your words, over the game’s: ${fromGame}.` : `Leave it empty for the game’s: ${fromGame}.`}</span>
                      <button
                        type="button"
                        className="edlink edlink--quiet"
                        onClick={() => {
                          setDeathCause('');
                          setCauseOpen(false);
                        }}
                      >
                        Use the game’s
                      </button>
                    </>
                  ) : (
                    'Your words: your save doesn’t say how, or a mod decided it.'
                  )}
                </div>
              </>
            );
          })()}
          {!isPet && !PARKED.photos && onPhoto && onRemovePhoto && (
            <SimPhoto url={photoUrl} name={cardName(n)} onPick={onPhoto} onRemove={onRemovePhoto} />
          )}
          {!isPet && (
            <SimTitles
              titles={titles}
              onChange={setTitles}
              calendar={calendar}
              gender={gender}
              nobles={!saveGame || !saveGame.gamesMissing?.includes(ROYALTY_AND_LEGACY)}
              nameOf={(id) => {
                const x = nodes.find((m) => m.id === id);
                return x ? cardName(x) : undefined;
              }}
            />
          )}
          {!isPet && !PARKED.markers && <SimMarkers defs={markerDefs} counts={markerCounts} picked={markerIds} onPick={setMarkerIds} onDefs={onSetMarkers} onEdit={onEditLabels} />}
          {!isPet &&
            (bio || bioOpen ? (
              <>
                <label htmlFor="edBio">Bio</label>
                <textarea
                  id="edBio"
                  className="edbio"
                  rows={3}
                  value={bio}
                  autoFocus={bioOpen && !bio}
                  placeholder="Their story, quirks, fun facts. Kept on your board only."
                  onChange={(e) => setBio(e.target.value)}
                />
              </>
            ) : (
              <button type="button" className="edlink edlink--bio" onClick={() => setBioOpen(true)}>
                Add a bio
              </button>
            ))}
          {planned && (
            <>
              <button
                type="button"
                className="movebtn linkbtn"
                aria-expanded={linkOpen}
                aria-controls="edLink"
                onClick={() => setLinkOpen(!linkOpen)}
              >
                ↔ This is a sim from my save…
              </button>
              {linkOpen && (
                <div id="edLink">
                  <label htmlFor="edLinkQuery">Who fills {cardName(n)}?</label>
                  <input
                    id="edLinkQuery"
                    type="search"
                    value={linkQuery}
                    placeholder="Type a name"
                    autoComplete="off"
                    onChange={(e) => setLinkQuery(e.target.value)}
                  />
                  {linkChoices.length ? (
                    <ul className="simcards">
                      {linkChoices.map(({ sim: x, likely }) => (
                        <li key={x.id}>
                          <button type="button" className={simCardClass(x)} onClick={() => onLinkPlanned(x.id)}>
                            <SimCard sim={x} dynasties={names} risks={risks} extra={likely ? ['likely'] : []} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="edhint">
                      {linkQuery.trim() ? 'No sim from your save by that name.' : 'Type the name the game gave them.'}
                    </div>
                  )}
                  <div className="edhint">
                    Their name, gender, age and parents come from your save; this planned sim's
                    other links move to their card. Unlink in their Family tab if it's the wrong one.
                  </div>
                </div>
              )}
            </>
          )}
          {/* Reference, rarely needed: folded under the essentials. */}
          <details className="eddetails" open={detailsOpen} onToggle={(e) => setDetailsOpen(e.currentTarget.open)}>
            <summary>{isPet ? 'Details: game pack, Sim ID' : 'Details: born, days alive, game pack, Sim ID'}</summary>
            {!isPet && (
              <>
                <label id="edLifeLabel">Age from your save</label>
                {life ? (
                  <LifeFacts v={life} {...(hasDied(state) ? { died: { ...(n.diedAt !== undefined ? { at: n.diedAt } : {}), gone } } : {})} />
                ) : (
                  <div className="ro ro--muted" aria-labelledby="edLifeLabel">
                    {noLifeNote}
                  </div>
                )}
              </>
            )}
            <label id="edOriginLabel">Where they come from</label>
            <dl className="ro edfacts" aria-labelledby="edOriginLabel">
              <div className="edlife__row">
                <dt>Game pack</dt>
                <dd className="edfacts__pack">
                  {n.pack && packIconUrl(n.pack) && <img src={packIconUrl(n.pack)} alt="" width={18} height={18} />}
                  {n.pack || '—'}
                </dd>
              </div>
              <div className="edlife__row">
                <dt>Household</dt>
                <dd>{n.ohh || '—'}</dd>
              </div>
              <div className="edlife__row">
                <dt>World</dt>
                <dd>
                  {n.oworld || '—'}
                  {mid !== '—' ? ` · ${mid}` : ''}
                </dd>
              </div>
            </dl>
            <label id="edSimIdLabel" htmlFor={n.saveSimId ? 'edSimId' : undefined}>
              Sim ID
            </label>
            {/* The game's own id for the sim: shown, never edited. */}
            {n.saveSimId ? (
              <div className="idrow">
                <input
                  id="edSimId"
                  ref={idRef}
                  className="ro ro--id"
                  readOnly
                  value={n.saveSimId}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button type="button" className="copybtn" onClick={copySimId}>
                  {copied ? 'Copied ✓' : 'Copy ID'}
                </button>
                <span className="sr-only" role="status">
                  {copied ? 'Sim ID copied' : ''}
                </span>
              </div>
            ) : (
              <div className="ro ro--muted" aria-labelledby="edSimIdLabel" aria-disabled="true">
                {noSimIdNote(n, boardHasSave)}
              </div>
            )}
          </details>
        </div>

        {!isPet && (
          <div role="tabpanel" id="edPanel-life" aria-labelledby="edTab-life" hidden={tab !== 'life'}>
            <SimLife
              n={n}
              names={gameNames.names}
              failed={gameNames.failed}
              saveGame={saveGame}
              planned={planned}
              boardHasAbout={boardHasAbout}
              gone={gone}
            />
          </div>
        )}
        {isPet && (
          <div role="tabpanel" id="edPanel-family" aria-labelledby="edTab-family" hidden={tab !== 'family'}>
            <PetFamily
              pet={n}
              nodes={nodes}
              edges={edges}
              onLinkParent={(p) => onLinkParent(p, n.id)}
              onDeleteLink={onDeleteLink}
              onPlanYoung={onPlanYoung}
            />
          </div>
        )}
        {!isPet && (
          <>
          <div role="tabpanel" id="edPanel-family" aria-labelledby="edTab-family" hidden={tab !== 'family'}>
            {(myIssues.length > 0 || n.plannedAs) && (
              <section className="edplan" aria-labelledby="edPlanHead">
                <div className="edlabel">
                  <span className="edlabel__text" id="edPlanHead">
                    Your plan
                  </span>
                </div>
                {myIssues.map((c) => (
                  <div key={c.edgeId} className="edplan__issue">
                    <p>
                      <b>⚠ Off plan.</b> {conflictText(c, planName)}
                    </p>
                    <div className="edplan__actions">
                      <button type="button" className="edplan__go" onClick={() => onResolvePlan(c.edgeId, 'follow')}>
                        Follow the game
                      </button>
                      <button type="button" onClick={() => onResolvePlan(c.edgeId, 'keep')}>
                        Keep my plan
                      </button>
                      <button type="button" onClick={() => onResolvePlan(c.edgeId, 'drop')}>
                        Drop it
                      </button>
                    </div>
                  </div>
                ))}
                {n.plannedAs && (
                  <div className="edplan__was">
                    <span>
                      Planned as <b>{n.plannedAs.label}</b>
                    </span>
                    <button type="button" className="edlink" onClick={onUnlinkPlanned}>
                      Unlink
                    </button>
                  </div>
                )}
              </section>
            )}
            <section aria-labelledby="edLinksHead">
              <div className="edlabel">
                <span className="edlabel__text" id="edLinksHead">
                  Links
                </span>
                {/* The same finder as the ♥ beside their card. */}
                {onPlanPartner && n.state !== DECEASED_STATE && (
                  <button type="button" className="edlink edlabel__action" onClick={onPlanPartner}>
                    ♥ Plan a partner
                  </button>
                )}
              </div>
              {links.length === 0 && <p className="edhint">No family links on the board yet.</p>}
              {links.length > 0 && (
                <ul className="edlinks">
                  {links.map((l) => (
                    <li key={l.id} className={l.ended ? 'edlinks__row--ended' : undefined}>
                      <span className="edlinks__text">
                        {l.text}
                        {(() => {
                          // When the story saw the couple begin, on the board's calendar.
                          if (!calendar || !unions || l.planned) return null;
                          const e = edges.find((x) => x.id === l.id);
                          if (!e || (e.type !== 'marriage' && e.type !== 'romance')) return null;
                          const u = unions.get(pairKey(e.a, e.b));
                          if (!u) return null;
                          return ` · ${u.type === 'marriage' ? 'm.' : 'since'} ${yearLabel(calendarYear(u.by, calendar))}`;
                        })()}
                        {l.planned && <span className="edlinks__tag">planned</span>}
                      </span>
                      {l.declare && onDeclareParent && (
                        <button
                          type="button"
                          className="edlinks__declare"
                          aria-pressed={l.declare.on}
                          title="The parent the game declared at birth for a secret child: family and dynasty, but not blood. The partner finder doesn't count this link as blood."
                          onClick={() => onDeclareParent(l.id, !l.declare!.on)}
                        >
                          Declared
                        </button>
                      )}
                      {/* A link to take off: a quiet bin. A couple the game has: plan its end, said in words. */}
                      {l.removal === 'remove' ? (
                        <button
                          type="button"
                          className="edlinks__bin"
                          aria-label={`Remove link: ${l.text}`}
                          title="Take this link off the board. Undo takes it back."
                          onClick={() => onDeleteLink(l.id)}
                        >
                          <Trash aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="edlinks__end"
                          aria-label={`${removalLabel(l.removal)}: ${l.text}`}
                          title="The game has this couple, so this plans its end. Use the bin then to take the link off."
                          onClick={() => onDeleteLink(l.id)}
                        >
                          {removalLabel(l.removal)}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {bloodline && (
              <section aria-labelledby="edBloodHead">
                <div className="edlabel">
                  <span className="edlabel__text" id="edBloodHead">
                    Bloodline
                  </span>
                </div>
                <p className="edblood">
                  <span>{bloodline.text}</span>
                  <button
                    type="button"
                    className={bloodline.lit ? 'edlink edlink--quiet' : 'edlink'}
                    aria-pressed={bloodline.lit}
                    onClick={bloodline.onToggle}
                  >
                    {bloodline.lit ? 'Clear the highlight' : 'Light up'}
                  </button>
                </p>
              </section>
            )}
            {showDynasty && (
              <section aria-labelledby="edDynHead">
                <div className="edlabel">
                  <span className="edlabel__text" id="edDynHead">
                    Dynasty
                  </span>
                </div>
                {/* One card until it is changed (user, Nov 29): its crest and name, then their place in it,
                    their generation and who heads it, on one quiet line. */}
                <div className="eddyn">
                  {target && <Crest crest={crestOf?.(target.key)} size={30} title={`The ${targetPhrase} crest`} />}
                  <div className="eddyn__sum">
                    <span className="eddyn__top">
                      <span className="eddyn__what">{dynWhat}</span>
                      {dynPlanned && <span className="eddyn__planned">Planned</span>}
                    </span>
                    {dynMore && <span className="eddyn__more">{dynMore.place}</span>}
                    {dynMore?.lead && <span className="eddyn__more">{dynMore.lead}</span>}
                  </div>
                  <button
                    type="button"
                    className={dynOpen ? 'edlink edlink--quiet' : 'edlink'}
                    aria-expanded={dynOpen}
                    aria-controls="edDynEdit"
                    onClick={() => setDynOpen(!dynOpen)}
                  >
                    {dynOpen ? 'Hide' : 'Change'}
                  </button>
                </div>
                {dynOpen && (
                  <div id="edDynEdit" className="eddyn__edit">
                  <div className="edlabel">
                    <label htmlFor="edDynastyPick">Which dynasty</label>
                    {renamable && (
                      <button
                        type="button"
                        className="edlink edlabel__action"
                        aria-expanded={renameOpen}
                        aria-controls="edDynastyRename"
                        onClick={() => {
                          setRenameTo(renamable);
                          setRenameOpen(!renameOpen);
                        }}
                      >
                        Rename
                      </button>
                    )}
                  </div>
                  {/* Create leads, as "Create a new household…" leads the household
                      list; typing a name no dynasty has offers to create it. */}
                  <SearchSelect
                    id="edDynastyPick"
                    value={dynastyChoice}
                    display={dynastyDisplay}
                    groups={dynastyGroups}
                    searchLabel="Search dynasties"
                    create={{
                      value: NEW_DYNASTY,
                      label: (q, taken) =>
                        taken
                          ? `➕ Start a separate “${titleCase(q)}” dynasty`
                          : q
                            ? `➕ Create the “${titleCase(q)}” dynasty`
                            : '➕ Create a new dynasty…',
                      taken: (q) => dynastiesNamed(nodes, q).length > 0,
                      takenMeta: 'One by this name is listed above: pick it to join it.',
                    }}
                    onChange={(v, q) => {
                      setDynastyChoice(v);
                      setRenameOpen(false);
                      if (v === NEW_DYNASTY && q) setNewDynasty(titleCase(q));
                      // A new dynasty starts with the sim who starts it as its head, as in the game.
                      if (v === NEW_DYNASTY) {
                        setDynastyRole('head');
                        setHeirAfter('');
                      }
                    }}
                    emptyText={(q) => `No dynasty on the board matches “${q}”.`}
                    describedBy="edDynastyHint"
                    onOpenChange={setDynastyMenuOpen}
                  />
                  {/* Applied at once, not on Save: it changes every member's card. */}
                  {renameOpen && renamable && (
                    <div id="edDynastyRename" className="edrename">
                      <label htmlFor="edDynastyRenameTo">
                        New name for the {dynastyPhrase(names.get(dynastyChoice) ?? { name: renamable })}
                      </label>
                      <input
                        id="edDynastyRenameTo"
                        value={renameTo}
                        autoFocus
                        autoComplete="off"
                        spellCheck={false}
                        aria-describedby="edDynastyRenameHint"
                        onChange={(e) => setRenameTo(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                            e.preventDefault();
                            doRename();
                          } else if (e.key === 'Escape') {
                            // Closes the form only, not the editor.
                            e.stopPropagation();
                            setRenameOpen(false);
                          }
                        }}
                      />
                      <div
                        id="edDynastyRenameHint"
                        className={renameTwins.length ? 'edhint edhint--warn' : 'edhint'}
                        role="status"
                      >
                        {renameTwins.length
                          ? `There’s already a ${takenName} dynasty. You can still use the name: to tell them apart, this one will show as ${renameAs}.`
                          : `Renames it on ${renameCount === 1 ? 'its 1 sim' : `all ${renameCount} of its sims`} right away. Use the name it will have in the game, so a save can match it.`}
                      </div>
                      <div className="edrename__actions">
                        <button type="button" className="movego" disabled={!canRename} onClick={doRename}>
                          Rename
                        </button>
                        <button type="button" className="edlink" onClick={() => setRenameOpen(false)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                  {dynastyChoice === NEW_DYNASTY && (
                    <>
                      <label htmlFor="edDynastyNew">Name of the new dynasty</label>
                      <input
                        id="edDynastyNew"
                        value={newDynasty}
                        autoComplete="off"
                        aria-describedby={newTwins.length ? 'edDynastyTwin' : undefined}
                        onChange={(e) => setNewDynasty(e.target.value)}
                      />
                      {/* Warned, not blocked: unrelated families share names in the game too. */}
                      {newTwins.length > 0 && target && (
                        <div id="edDynastyTwin" className="edtwin" role="status">
                          <p>
                            {(() => {
                              if (newTwins.length > 1) return `There are already ${newTwins.length} ${target.dynasty} dynasties.`;
                              const row = dynastyRows.get(newTwins[0]!);
                              const c = row?.members.length ?? 0;
                              const head = row?.head && byId[row.head.id] ? cardName(byId[row.head.id]!) : '';
                              return `There’s already a ${row?.name ?? target.dynasty} dynasty: ${c} ${c === 1 ? 'sim' : 'sims'}, ${head ? `headed by ${head}` : 'no head yet'}.`;
                            })()}{' '}
                            Saving starts a separate one, shown as{' '}
                            <b>{dynastyLabelText(previewNames.get(target.key) ?? { name: target.dynasty })}</b> so you can tell
                            them apart.
                          </p>
                          <div className="edtwin__actions">
                            {newTwins.map((k) => (
                              <button key={k} type="button" className="edlink" onClick={() => setDynastyChoice(k)}>
                                Join {dynastyLabelText(previewNames.get(k) ?? { name: target.dynasty })} instead
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                  {target && (
                    <>
                      <label htmlFor="edDynasty">Role in the dynasty</label>
                      <select
                        id="edDynasty"
                        value={after ? `after:${after}` : dynastyRole}
                        aria-describedby="edDynastyHint"
                        onChange={(e) => {
                          const v = e.target.value;
                          // "after:<id>": heir once that sim is head, with no role till then.
                          if (v.startsWith('after:')) {
                            setDynastyRole('');
                            setHeirAfter(v.slice('after:'.length));
                          } else {
                            setDynastyRole(v as DynastyRole | '');
                            setHeirAfter('');
                          }
                        }}
                      >
                        <option value="">Member, no role</option>
                        {(['head', 'heir'] as const).map((r) => (
                          <option key={r} value={r}>
                            {DYNASTY_ROLES[r].mark} {DYNASTY_ROLES[r].noun}
                          </option>
                        ))}
                        {[...afterChoices, ...(after && !afterChoices.includes(after) ? [after] : [])].map((id) => (
                          <option key={id} value={`after:${id}`}>
                            {DYNASTY_ROLES.heir.mark} Heir after {lineName(id)}
                          </option>
                        ))}
                        <option value="outcast">
                          {DYNASTY_ROLES.outcast.mark} {DYNASTY_ROLES.outcast.noun}
                        </option>
                      </select>
                    </>
                  )}
                  {dynastyHint() && (
                    <div id="edDynastyHint" className={roleHolder?.dynastyPlan || afterHolder ? 'edhint edhint--warn' : 'edhint'}>
                      {dynastyHint()}
                    </div>
                  )}
                  {/* One click for the whole family below a head: on Save, with the rest. */}
                  {kinPreview && (
                    <>
                      <label className="edcheck edkin">
                        <input type="checkbox" checked={withKin} onChange={(e) => setWithKin(e.target.checked)} aria-describedby="edKinHint" />
                        <span>
                          {kinPreview.joined
                            ? `Also put their ${kinPreview.joined === 1 ? 'descendant' : `${kinPreview.joined} descendants`} in the dynasty`
                            : 'Name their heirs down the line'}
                        </span>
                      </label>
                      <div id="edKinHint" className="edhint">
                        {[
                          kinPreview.line.length
                            ? `The eldest down the line as heirs: ${kinPreview.line.map((x) => cardName(x)).join(', then ')}.`
                            : '',
                          kinPreview.elsewhere
                            ? `${kinPreview.elsewhere === 1 ? 'One in another dynasty stays' : `${kinPreview.elsewhere} in other dynasties stay`} there, with their children.`
                            : '',
                          'All a plan until a save has it.',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      </div>
                    </>
                  )}
                  {succession.length > 0 && (
                    <>
                      <div className="edlabel">
                        <span className="edlabel__text" id="edLineLabel">
                          Line of succession
                        </span>
                      </div>
                      <ol className="ro edline" aria-labelledby="edLineLabel">
                        {succession.map((p, i) => {
                          const prev = succession[i - 1];
                          const what =
                            p.place === 'head'
                              ? 'Head'
                              : p.place === 'heir'
                                ? 'Heir'
                                : `Heir after ${prev ? byId[prev.id]?.first.trim() || lineName(prev.id) : ''}`;
                          return (
                            <li
                              key={p.id}
                              className={p.id === n.id ? 'edline__row edline__row--me' : 'edline__row'}
                              aria-current={p.id === n.id ? 'true' : undefined}
                              title={p.planned ? 'Planned: not in your save yet' : undefined}
                            >
                              <span className={p.planned ? 'edline__mark edline__mark--planned' : 'edline__mark'} aria-hidden>
                                {DYNASTY_ROLES[p.place === 'head' ? 'head' : 'heir'].mark}
                              </span>
                              <span className="edline__name">
                                {p.id !== n.id ? lineName(p.id) : first.trim() ? `${first.trim()} ${sur.trim()}` : cardName(n)}
                              </span>
                              <span className="edline__what">
                                {what}
                                {p.planned && <span className="sr-only"> (planned)</span>}
                              </span>
                            </li>
                          );
                        })}
                      </ol>
                    </>
                  )}
                    {genInCard && genBlock}
                  </div>
                )}
              </section>
            )}
            {gen && !genInCard && genBlock}
            {!gen && familyGen && (
              <>
                <div className="edlabel">
                  <span className="edlabel__text">Generation</span>
                  <TipButton
                    open={!!tips.gen}
                    onToggle={() => toggleTip('gen')}
                    controls="edGenFamilyHint"
                    about="how generations are counted"
                  />
                </div>
                <div className="ro edgen" id="edGen">
                  Gen {familyGen.gen}
                  {familyGen.gen > 1 ? ` from ${nameOf(familyGen.rootId)}` : ''}
                  {familyGen.planned && <span className="edgen__planned"> · through a planned link</span>}
                </div>
                <div id="edGenFamilyHint" className="edhint" hidden={!tips.gen}>
                  {familyGen.gen > 1
                    ? `Gen 1 is ${nameOf(familyGen.rootId)}, their oldest known ancestor on the board. `
                    : 'Gen 1: the board knows none of their parents. '}
                  Each child is one more, counting the deceased and family-tree relatives. In a dynasty, the count
                  follows the dynasty’s first head instead, and you can pick its Gen 1.
                </div>
              </>
            )}
          </div>
          </>
        )}

      </div>

      {dirty && (
        <div className="ed__foot">
          <button type="button" className="edcancel" title="Close without saving (Esc)" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="edsave"
            disabled={surMissing}
            title={surMissing ? 'Enter a last name to save' : undefined}
            onClick={save}
          >
            Save
          </button>
        </div>
      )}
    </div>
  );
}
