import { useId, type CSSProperties, type ReactNode } from 'react';
import {
  AGES_H,
  DECEASED_STATE,
  DYNASTY_ROLES,
  GENDERS,
  HI_AGE_UNSET,
  HI_DESCENDANTS,
  HI_DYNASTY,
  HI_DYNASTY_CHIPS,
  HI_IN_GAME,
  HI_IN_WORLD,
  HI_MARRIED,
  HI_NO_CHILDREN,
  HI_NO_DYNASTY,
  HI_NO_SIBLINGS,
  HI_NO_WORLD,
  HI_NOT_BORN,
  HI_PLANNED,
  HI_ROMANCE,
  HI_SIBLINGS,
  HOUSEHOLD_LIMIT,
  NEW_SIM_GENDERS,
  NOT_IN_WORLD,
  SPECIES,
  SPECIES_H,
  hiDynastyChip,
  hiHouseholdRange,
  hiLabelChip,
  householdChipRange,
  type HiDynastyRole,
} from '../lib/constants.ts';
import { highlightActive, highlightSummary } from '../lib/highlight.ts';
import { markerColor } from '../lib/markers.ts';
import { isUnhousedGid } from '../lib/unhoused.ts';
import { dynastyStanding, hasLifeStage, isPet, type HighlightSets } from '../lib/utils.ts';
import type { SimNode } from '../types/whiteboard.ts';

/** The dynasty chips: the card's mark, then the game's word. */
const ROLE_CHIP: Record<HiDynastyRole, { text: string; title: string }> = {
  head: { text: `${DYNASTY_ROLES.head.mark} Head`, title: 'Heads of a dynasty' },
  heir: { text: `${DYNASTY_ROLES.heir.mark} Heir`, title: 'Current and planned heirs, including heirs after another sim' },
  member: { text: 'Member', title: 'In a dynasty, but not its head, heir or outcast' },
  outcast: { text: `${DYNASTY_ROLES.outcast.mark} Outcast`, title: 'Outcasts of a dynasty' },
};

type Props = {
  nodes: SimNode[];
  /** What the chips ask about each sim: partners, descendants, siblings, not born yet, household sizes. */
  sets: HighlightSets;
  hiAges: Set<string>;
  hiSingle: boolean;
  packVis: (n: SimNode) => boolean;
  onToggle: (age: string) => void;
  onToggleSingle: () => void;
  /** The household size range, one at a time (hiHouseholdRange), or null for any size. */
  onSetRange: (key: string | null) => void;
  /** The household limit the board warns past (the game's 8, a mod's number), or null for none. */
  limit?: number | null;
  /** Household size counts pets (sets.householdCountsPets) or sims only: the switch in its row. */
  onCountPets?: (on: boolean) => void;
  onClear: () => void;
  /** Opens the Labels panel, to rename a label or change its symbol. */
  onEditLabels?: () => void;
  /** Shows who the highlight picks, as a list beside the board. */
  onList?: () => void;
};

/** Filters › Highlight: light up sims by life stage, gender, family or dynasty role. */
export function AgesPanel({
  nodes,
  sets,
  hiAges,
  hiSingle,
  packVis,
  onToggle,
  onToggleSingle,
  onSetRange,
  limit = HOUSEHOLD_LIMIT,
  onCountPets,
  onClear,
  onEditLabels,
  onList,
}: Props) {
  // Counts follow what the board shows: hidden games and play types are left
  // out, as on the board. So are the deceased, whom the chips never pick.
  const living = nodes.filter((n) => packVis(n) && n.state !== DECEASED_STATE);
  const sims = living.filter((n) => !isPet(n));
  const pets = living.filter(isPet);
  const cntAge = (a: string) => sims.filter((n) => n.age === a).length;
  const cntSpecies = (s: string) =>
    pets.filter((n) => n.species === s).length;
  const { partnered, married = new Set<string>(), descendants = new Set<string>(), siblings = new Set<string>(), unborn = new Set<string>(), planned = new Set<string>() } = sets;
  const cnt = (ok: (n: SimNode) => boolean) => sims.filter(ok).length;
  const cntGender = (g: string) => cnt((n) => n.gender === g);
  // Every sim in one life stage chip: its own, Not born yet, or Age not set (isHighlightMatch).
  const notBorn = (n: SimNode) => !hasLifeStage(n) && unborn.has(n.id);
  const cntUnborn = cnt(notBorn);
  const cntUnset = cnt((n) => !hasLifeStage(n) && !notBorn(n));
  const cntPlanned = cnt((n) => planned.has(n.id));
  const noWorld = (n: SimNode) => n.world === NOT_IN_WORLD;
  const cntNoWorld = cnt(noWorld);
  // Household sizes: everyone at home, sims and pets, planned ones too, as the
  // game's limit counts them; or sims only, when the switch leaves pets out.
  const countsPets = sets.householdCountsPets !== false;
  const petsAtHome = pets.some((n) => !isUnhousedGid(n.gid));
  const homeSizes = new Map<string, number>();
  for (const n of sims) {
    if (isUnhousedGid(n.gid)) continue;
    const size = sets.householdSizes?.get(n.gid);
    if (size) homeSizes.set(n.gid, size);
  }
  const biggest = Math.max(limit ?? HOUSEHOLD_LIMIT, ...homeSizes.values());
  const rangeKey = [...hiAges].find((h) => householdChipRange(h) !== null) ?? null;
  const range = rangeKey ? householdChipRange(rangeKey)! : null;
  const fullKey = hiHouseholdRange(limit ?? HOUSEHOLD_LIMIT, null);
  const inRange = (size: number, r: { min: number; max: number | null }) => size >= r.min && (r.max === null || size <= r.max);
  /** Sims and households a range picks. */
  const reach = (r: { min: number; max: number | null }) => {
    const homes = [...homeSizes].filter(([, size]) => inRange(size, r));
    const gids = new Set(homes.map(([gid]) => gid));
    return { homes: homes.length, sims: sims.filter((n) => gids.has(n.gid)).length };
  };
  const shownRange = range ?? { min: 1, max: null };
  const lo = shownRange.min;
  const hi = shownRange.max ?? biggest;
  /** A new range from the steppers: "or more" when the top reaches the biggest household. */
  const setRange = (min: number, max: number) => {
    const a = Math.max(1, Math.min(min, max));
    const b = Math.max(a, max);
    onSetRange(a <= 1 && b >= biggest ? null : hiHouseholdRange(a, b >= biggest ? null : b));
  };
  const picked = range ? reach(range) : null;
  const rowId = useId();
  type Chip = { key: string; text: ReactNode; title?: string; count: number; on: boolean; toggle: () => void; data?: Record<string, string> };
  /** One choice: its name and its count, light; an empty one dims but stays where it is. */
  const chipButton = (c: Chip) => (
    <button
      key={c.key}
      type="button"
      className={c.on ? 'on' : c.count === 0 ? 'zero' : ''}
      aria-pressed={c.on}
      title={c.title}
      onClick={c.toggle}
      {...c.data}
    >
      {c.text} <span className="agechips__n">{c.count}</span>
    </button>
  );
  /** One question, its name in the left column and its choices beside it: picks in a row add up, rows narrow each other. */
  const rowOf = (key: string, label: string, body: ReactNode, title?: string) => (
    <div className="hlrow" role="group" aria-labelledby={`${rowId}-${key}`} key={key}>
      <span className="hlrow__label" id={`${rowId}-${key}`} title={title}>
        {label}
      </span>
      {body}
    </div>
  );
  const row = (key: string, label: string, chips: Chip[], title?: string) =>
    rowOf(key, label, <div className="agechips">{chips.map(chipButton)}</div>, title);
  /** One end of the household range: fewer, the number, more. */
  const stepper = (label: string, value: number, shown: string, set: (v: number) => void, min: number, max: number) => (
    <span className="hlstep" role="group" aria-label={label}>
      <button type="button" aria-label={`${label}: one fewer`} onClick={() => set(Math.max(min, value - 1))}>
        −
      </button>
      <output aria-live="polite">{shown}</output>
      <button type="button" aria-label={`${label}: one more`} onClick={() => set(Math.min(max, value + 1))}>
        +
      </button>
    </span>
  );
  const chip = (key: string, text: string, title: string, ok: (n: SimNode) => boolean): Chip => ({
    key,
    text,
    title,
    count: cnt(ok),
    on: hiAges.has(key),
    toggle: () => onToggle(key),
  });
  const cntRole = (r: HiDynastyRole) => sims.filter((n) => dynastyStanding(n) === r).length;
  // Dynasty chips once a shown sim is in one, or a chip is still on.
  const dynasties =
    sims.some((n) => dynastyStanding(n)) || [...hiAges].some((h) => HI_DYNASTY_CHIPS.has(h));
  // Female, Male and Non-Binary always; Variable, from the roster, only when a sim has it.
  const genders = GENDERS.filter(
    (g) =>
      (NEW_SIM_GENDERS as readonly string[]).includes(g) ||
      cntGender(g) > 0 ||
      hiAges.has(g),
  );
  // The board's labels any sim carries (the living shown ones counted), or one still on.
  const carried = new Set(nodes.flatMap((n) => n.markers ?? []));
  const labels = (sets.labels ?? []).filter((d) => carried.has(d.id) || hiAges.has(hiLabelChip(d.id)));
  const active = highlightActive(hiAges, hiSingle);
  const summary = highlightSummary({ nodes, shown: packVis, hi: hiAges, hiSingle, ...sets });
  const toggleKey = (key: string) => () => onToggle(key);

  return (
    <>
      <div className="hlsum" role="status" aria-live="polite">
        <span>
          {active ? (
            <>
              <b>{summary.count}</b> {summary.phrase}
              <span className="hlsum__of"> of {summary.living} living on the board</span>
            </>
          ) : (
            <>
              <b>{sims.length}</b> sims
              {pets.length > 0 && (
                <>
                  {' '}
                  · <b>{pets.length}</b> pets
                </>
              )}{' '}
              living on the board
            </>
          )}
        </span>
        {active && (
          <span className="hlsum__acts">
            {onList && (
              <button type="button" className="hlsum__list" onClick={onList}>
                List
              </button>
            )}
            <button type="button" className="hlsum__clear" onClick={onClear}>
              Clear
            </button>
          </span>
        )}
      </div>
      <p className="hlhint">
        Picks in a row add up. Rows narrow each other{pets.length > 0 ? '; pets add to the sims you pick' : ''}.
      </p>
      <div className="hlrows">
        {row('age', 'Life stage', [
          ...AGES_H.map((a) => ({ key: a, text: a, count: cntAge(a), on: hiAges.has(a), toggle: toggleKey(a), data: { 'data-age': a } })),
          {
            key: HI_NOT_BORN,
            text: 'Not born yet',
            title: 'Planned babies: on the board, not born in your game yet',
            count: cntUnborn,
            on: hiAges.has(HI_NOT_BORN),
            toggle: toggleKey(HI_NOT_BORN),
          },
          // Only when someone has no life stage: a planned sim with none chosen, or an unknown.
          ...(cntUnset > 0 || hiAges.has(HI_AGE_UNSET)
            ? [
                {
                  key: HI_AGE_UNSET,
                  text: 'Age not set',
                  title: 'Living sims whose life stage the board doesn’t have: planned with none chosen, or unknown. Choose one in their editor.',
                  count: cntUnset,
                  on: hiAges.has(HI_AGE_UNSET),
                  toggle: toggleKey(HI_AGE_UNSET),
                },
              ]
            : []),
        ])}
        {labels.length > 0 &&
          rowOf(
            'labels',
            'Labels',
            <div className="hlrow__body">
              <div className="agechips">
                {labels
                  .map((d) => {
              const key = hiLabelChip(d.id);
              return {
                key,
                text: (
                  <>
                    <span className="hlmark" style={{ '--mark': markerColor(d.mark) } as CSSProperties} aria-hidden="true">
                      {d.mark}
                    </span>
                    {d.label}
                  </>
                ),
                title: `Sims you labelled ${d.label}`,
                count: cnt((n) => !!n.markers?.includes(d.id)),
                on: hiAges.has(key),
                toggle: toggleKey(key),
                data: { 'data-label': d.id },
              };
                  })
                  .map(chipButton)}
              </div>
              {onEditLabels && (
                <button type="button" className="edlink" onClick={onEditLabels}>
                  Edit labels
                </button>
              )}
            </div>,
            'Your own labels, on the board only',
          )}
        {(cntPlanned > 0 || hiAges.has(HI_IN_GAME) || hiAges.has(HI_PLANNED)) &&
          row(
            'game',
            'In your game',
            [
              chip(HI_IN_GAME, 'Yes', 'Sims your save brought', (n) => !planned.has(n.id)),
              chip(HI_PLANNED, 'Not yet', 'Planned on the board, not in your game yet: babies not born yet and sims to come', (n) => planned.has(n.id)),
            ],
            'Sims your save brought, or planned ones not in your game yet',
          )}
        {(cntNoWorld > 0 || hiAges.has(HI_IN_WORLD) || hiAges.has(HI_NO_WORLD)) &&
          row(
            'world',
            'World',
            [
              chip(HI_IN_WORLD, 'In a world', 'Living in one of the worlds, with a home or still needing one', (n) => !noWorld(n)),
              chip(HI_NO_WORLD, 'Not in any world', 'In the board’s Not in any world column: no world yet', noWorld),
            ],
            'Living in one of the worlds, or in Not in any world',
          )}
        {row(
          'gender',
          'Gender',
          genders.map((g) => ({ key: g, text: g, count: cntGender(g), on: hiAges.has(g), toggle: toggleKey(g), data: { 'data-gender': g } })),
        )}
        {row('partner', 'Partner', [
          {
            key: 'single',
            text: 'Single',
            title: 'No partner: not married or in a romance. The widowed are single.',
            count: cnt((n) => !partnered.has(n.id)),
            on: hiSingle,
            toggle: onToggleSingle,
          },
          chip(HI_ROMANCE, 'In a romance', 'In a romance with a living sim, not married', (n) => partnered.has(n.id) && !married.has(n.id)),
          chip(HI_MARRIED, 'Married', 'Married to a living sim', (n) => married.has(n.id)),
        ])}
        {row(
          'descendants',
          'Descendants',
          [
            chip(HI_DESCENDANTS, 'Some', 'A living child, grandchild or further down on the board, planned babies counted', (n) => descendants.has(n.id)),
            chip(HI_NO_CHILDREN, 'None', 'No living child, grandchild or further down on the board, planned babies counted', (n) => !descendants.has(n.id)),
          ],
          'Children, grandchildren and further down, living on the board',
        )}
        {row(
          'siblings',
          'Siblings',
          [
            chip(HI_SIBLINGS, 'Some', 'A living sibling on the board; half-siblings, adoptive siblings and planned babies count', (n) => siblings.has(n.id)),
            chip(HI_NO_SIBLINGS, 'None', 'No living sibling known on the board; half-siblings, adoptive siblings and planned babies count', (n) => !siblings.has(n.id)),
          ],
          'Living siblings on the board, half and adoptive ones too',
        )}
        {homeSizes.size > 0 &&
          rowOf(
            'home',
            'Household size',
            <div className="hlrange">
              <div className="hlrange__line">
                {stepper('Fewest at home', lo, String(lo), (v) => setRange(v, hi), 1, biggest)}
                <span className="hlrange__to">to</span>
                {/* The top at the biggest household is no top at all: "8+". */}
                {stepper('Most at home', hi, shownRange.max === null ? `${hi}+` : String(hi), (v) => setRange(lo, v), 1, biggest)}
              </div>
              {onCountPets && (petsAtHome || !countsPets) && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={countsPets}
                  className="hlrange__pets"
                  data-tip={countsPets ? 'Pets count toward the size, as they do toward the game’s household limit' : 'Only sims count toward the size'}
                  onClick={() => onCountPets(!countsPets)}
                >
                  <span className="switch" aria-hidden="true" />
                  Count pets
                </button>
              )}
              <div className="agechips">
                {/* Full is the game's limit, which counts pets: only while they count here too. */}
                {limit !== null &&
                  countsPets &&
                  chipButton({
                    key: fullKey,
                    text: `Full: ${limit} or more`,
                    title: `Households at the household limit of ${limit} sims and pets, or past it with plans`,
                    count: reach({ min: limit, max: null }).homes,
                    on: rangeKey === fullKey,
                    toggle: () => onSetRange(rangeKey === fullKey ? null : fullKey),
                  })}
                {range && (
                  <button type="button" onClick={() => onSetRange(null)}>
                    Any size
                  </button>
                )}
              </div>
              <p className="hlrange__note">
                {picked
                  ? `${picked.sims === 1 ? '1 sim' : `${picked.sims} sims`} in ${picked.homes === 1 ? '1 household' : `${picked.homes} households`}. `
                  : ''}
                {!countsPets
                  ? 'Sims at home, planned ones too. Pets are not counted.'
                  : limit === null
                    ? 'Sims and pets at home, planned ones too.'
                    : `Sims and pets at home, planned ones too, as the game counts toward the household limit of ${limit}.`}
              </p>
            </div>,
            countsPets ? 'How many sims and pets live in their household, planned ones too' : 'How many sims live in their household, planned ones too',
          )}
        {dynasties &&
          row(
            'dynasty',
            'Dynasty',
            [
              ...HI_DYNASTY.map((r) => {
                const key = hiDynastyChip(r);
                return { key, text: ROLE_CHIP[r].text, title: ROLE_CHIP[r].title, count: cntRole(r), on: hiAges.has(key), toggle: toggleKey(key), data: { 'data-role': r } };
              }),
              chip(HI_NO_DYNASTY, 'None', 'In no dynasty', (n) => !dynastyStanding(n)),
            ],
          )}
        {pets.length > 0 &&
          row(
            'pets',
            'Pets',
            SPECIES_H.map((sp) => ({
              key: sp,
              text: `${SPECIES[sp]} ${sp}`,
              count: cntSpecies(sp),
              on: hiAges.has(sp),
              toggle: toggleKey(sp),
              data: { 'data-species': sp },
            })),
            'Pets add to the sims you pick, as “plus cats”',
          )}
      </div>
    </>
  );
}
