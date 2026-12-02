export const COL = {
  blood: '#3f4756',
  marriage: '#3f4756',
  romance: '#e0365f',
  custom: '#2b7de0',
} as const;

/** Each link's glyph, for the connection log and link labels. */
export const LINK_MARK = {
  marriage: '⚭',
  romance: '❤',
  divorced: '\u26AE',
  parent: '┳',
  sibling: '⊓',
  // Dots, as the board draws an other link (OTHER_LINK_WIDTH).
  custom: '⋯',
} as const;

export const LINK_LABEL = {
  marriage: 'married',
  romance: 'partners',
  divorced: 'divorced',
  parent: 'child',
  sibling: 'sibling',
  custom: 'linked',
} as const;

export const OCC: Record<string, string> = {
  Vampire: '🧛',
  Spellcaster: '✨',
  Werewolf: '🐺',
  Mermaid: '🧜',
  Alien: '👽',
  Ghost: '👻',
  Servo: '🤖',
  PlantSim: '🌱',
  Skeleton: '💀',
  Fairy: '🧚',
  'Imaginary Friend': '🧸',
  Deceased: '🪦',
};

export const LIFE_STATES = [
  'Sim',
  'Deceased',
  'Vampire',
  'Spellcaster',
  'Werewolf',
  'Mermaid',
  'Fairy',
  'Alien',
  'Ghost',
  'Servo',
  'PlantSim',
  'Skeleton',
  'Imaginary Friend',
] as const;

/** Editor / age-up use this life state for a sim who has died. */
export const DECEASED_STATE: (typeof LIFE_STATES)[number] = 'Deceased';

/** A ghost: a sim who died and still plays, in a household or out of their urn. */
export const GHOST_STATE: (typeof LIFE_STATES)[number] = 'Ghost';

/**
 * Whether a sim has died: deceased, or a ghost the game lets the player
 * play. Both have a death, its year and how it came.
 */
export function hasDied(state: string | undefined): boolean {
  return state === DECEASED_STATE || state === GHOST_STATE;
}

export const AGES_H = [
  'Infant',
  'Toddler',
  'Child',
  'Teen',
  'Young Adult',
  'Adult',
  'Elder',
] as const;

/** Age options for the sim editor. */
export const AGES = [
  'Infant',
  'Toddler',
  'Child',
  'Teen',
  'Young Adult',
  'Adult',
  'Elder',
] as const;

/**
 * Square board tile. Each sim card occupies 1 row × 2 columns
 * (`CARD_H` × `CARD_MIN_W`).
 */
export const TILE = 100;
export const TAG_TILES_X = 2;
export const TAG_TILES_Y = 1;
/** Snap step — same as TILE so cards land on the tile grid. */
export const GRID = TILE;
/**
 * One tile row above the cards for the name pill and Age up stacked
 * under it. Auto-layout reserves the same band (`LAYOUT.hhHeader`).
 */
export const HH_TAG_BAND = TILE;
/** Readable pill height so 12px type fits with padding. */
export const HH_TAG_PILL_H = 32;
/** Padding inside the chrome tile so pills are not drawn on the dashed stroke. */
export const HH_TAG_INSET = 8;
/** Gap between the name pill and Age up stacked under it. */
export const HH_TAG_STACK_GAP = 6;
/** Drawn world-name pill height. The band above households is {@link WORLD_TITLE_BAND}. */
export const WORLD_TAG_PILL_H = 26;
/** Band a world frame keeps above its households for the name pill (LAYOUT.worldTitle). */
export const WORLD_TITLE_BAND = 32;
/** World-name type size at zoom 1 (and when zoomed in). */
export const WORLD_TAG_FONT = 14;
/**
 * Board zoom at/above which world labels use world-space size 1
 * (pill height = {@link WORLD_TAG_PILL_H} screen px at 100% zoom).
 */
export const WORLD_TAG_NORMAL_ZOOM = 1;
/**
 * Cap on world-space growth when zoomed out.
 * With {@link WORLD_TAG_MIN_SCREEN_PX}, ~22px-tall chips down to ~5% zoom.
 */
export const WORLD_TAG_ZOOM_OUT_MAX = 16;
/**
 * Target painted world-chip height on screen while zoomed out.
 * Legible + grabbable, but not so large that labels occlude the trees
 * (cartography: labels serve content; they must not become the map).
 */
export const WORLD_TAG_MIN_SCREEN_PX = 22;
/**
 * Extra hit padding around the painted chip, in screen pixels.
 * Keep small: large pads / full-width strips steal neighboring worlds.
 */
export const WORLD_TAG_HIT_PAD_SCREEN_PX = 10;
/**
 * Bumped when packing rules change under saved ox/oy. Boards saved under an
 * older epoch back to {@link OLDEST_PINNABLE_EPOCH} are pinned in place on
 * load; unstamped ones are re-packed.
 */
export const LAYOUT_EPOCH = 11;
/**
 * Oldest epoch whose packing rules are still implemented. Boards saved under
 * it or later are pinned to where they were on screen, not re-packed.
 * 1: original tile packing. 2: households moved out from under a
 * neighbour's long name tag. 3: Unhoused sims in families. 4: Other renamed
 * Not in any world. 5: worlds in columns by household count. 6: households
 * start at the top of their slot, so the one under them never overlaps.
 * 7: rows built household first: couples level, children right under their
 * parents, no empty rows, and linked households lined up by moving whole.
 * 8: a household's animals in a lane of their own at its right, and a row of
 * children in the order of their parents above.
 * 9: a world's households packed by their whole boxes, name tags included,
 * into the gaps they leave.
 * 10: room under each world's households for its Free lots box, and a place
 * in the columns for a world with lots but no household yet.
 */
export const OLDEST_PINNABLE_EPOCH = 1;
export const ALIGN_TH = 13;
/** Extra stickiness so snap targets do not flip while dragging. */
export const SNAP_HYST = 10;

/** Card geometry — 2 tiles wide, 1 tile tall. */
export const CARD_MIN_W = TILE * TAG_TILES_X;
export const CARD_H = TILE * TAG_TILES_Y;
export const CARD_TEXT_X = 16;
export const CARD_PAD_X = 14;
/** Approximate character width at the 10.5px detail font size. */
export const CARD_DETAIL_CH = 5.35;

export const SPECIES: Record<string, string> = {
  Cat: '🐱',
  Dog: '🐕',
  Horse: '🐴',
};

/** Pet species for the highlight panel — order matches SPECIES. */
export const SPECIES_H = ['Cat', 'Dog', 'Horse'] as const;

/** Gender values from the premade sims spreadsheet. */
export const GENDERS = [
  'Female',
  'Male',
  'Non-Binary',
  'Variable',
] as const;

/** Dynasty roles in the game's words, with the mark each card shows. */
export const DYNASTY_ROLES = {
  head: { mark: '👑', label: 'Dynasty head', noun: 'Head' },
  heir: { mark: '⚜️', label: 'Dynasty heir', noun: 'Heir' },
  outcast: { mark: '🥀', label: 'Dynasty outcast', noun: 'Outcast' },
} as const;

/**
 * Highlight chips for family and dynasty roles. They share the set with the
 * age, gender and pet chips, so they persist and undo with them; the prefix
 * keeps them from clashing with a value a sim can have.
 */
export const HI_NO_CHILDREN = 'family:no-children';
export const HI_NO_SIBLINGS = 'family:no-siblings';
/** The other side of each family pair: married, in a romance (Single is its own toggle), with descendants, with siblings. */
export const HI_MARRIED = 'family:married';
export const HI_ROMANCE = 'family:romance';
export const HI_DESCENDANTS = 'family:descendants';
export const HI_SIBLINGS = 'family:siblings';
/** Every family chip in the set: each pair narrows the others, its own two sides add up. */
export const HI_FAMILY_CHIPS: ReadonlySet<string> = new Set([HI_MARRIED, HI_ROMANCE, HI_DESCENDANTS, HI_NO_CHILDREN, HI_SIBLINGS, HI_NO_SIBLINGS]);
/** A household size chip of one size, `n` at home (boards from before the range kept these). */
export const hiHouseholdChip = (n: number): string => `household:${n}`;
/** The household size range: from `min` to `max` at home, or `min` and more with null. */
export const hiHouseholdRange = (min: number, max: number | null): string => `household:${min}-${max ?? ''}`;
/** The sizes a household size key picks, from `min` to `max` (null: no top), or null for another chip. */
export const householdChipRange = (h: string): { min: number; max: number | null } | null => {
  const one = /^household:(\d+)$/.exec(h);
  if (one) return { min: Number(one[1]), max: Number(one[1]) };
  const m = /^household:(\d+)-(\d*)$/.exec(h);
  if (!m) return null;
  const min = Number(m[1]);
  const max = m[2] ? Number(m[2]) : null;
  return max !== null && max < min ? { min: max, max: min } : { min, max };
};
/** The game's limit on sims and pets in one household (mods can raise it). */
export const HOUSEHOLD_LIMIT = 8;
/** A life stage chip before Infant: planned babies, not born yet. */
export const HI_NOT_BORN = 'life:not-born';
/** A life stage chip for living sims whose life stage the board doesn't have: planned with none chosen, or unknown. */
export const HI_AGE_UNSET = 'life:age-unset';
/** In your game: the sims a save brought; planned, not in your game yet. */
export const HI_IN_GAME = 'game:in';
export const HI_PLANNED = 'game:planned';
export const HI_GAME_CHIPS: ReadonlySet<string> = new Set([HI_IN_GAME, HI_PLANNED]);
/** Where they live: in one of the worlds, or in the board's Not in any world. */
export const HI_IN_WORLD = 'world:in';
export const HI_NO_WORLD = 'world:none';
export const HI_WORLD_CHIPS: ReadonlySet<string> = new Set([HI_IN_WORLD, HI_NO_WORLD]);
/** A dynasty role chip, head to outcast; `member` is a member with no role. */
export const HI_DYNASTY = ['head', 'heir', 'member', 'outcast'] as const;
export type HiDynastyRole = (typeof HI_DYNASTY)[number];
export const hiDynastyChip = (role: HiDynastyRole): string => `dynasty:${role}`;
/** In no dynasty at all. */
export const HI_NO_DYNASTY = 'dynasty:none';
export const HI_DYNASTY_CHIPS: ReadonlySet<string> = new Set([...HI_DYNASTY.map(hiDynastyChip), HI_NO_DYNASTY]);
/** A label chip (one of the board's own labels, SimMarker), by the label's id. */
export const hiLabelChip = (id: string): string => `label:${id}`;
/** The label a chip picks, or null for any other chip. */
export const labelOfChip = (key: string): string | null => (key.startsWith('label:') ? key.slice(6) : null);

/** The gender of a sim whose pronouns are neither she nor he. */
export const NON_BINARY = 'Non-Binary';

/** Genders assigned when the user adds a sim. */
export const NEW_SIM_GENDERS = ['Female', 'Male', 'Non-Binary'] as const;

/** Gender chips in the highlight panel. They share the set with age and pet chips; no age or species is spelled the same. */
export const GENDER_CHIPS: ReadonlySet<string> = new Set(GENDERS);

/** Playability values from the premade sims spreadsheet. */
export const PLAYABILITY = [
  'Resident',
  'Townie',
  'NPC',
  'Tenant',
  'CAS Default',
  'Scenario',
  'Legacy',
  'Game Library',
  'Event NPC',
  'Special',
] as const;

/** User-made link colour (id starts with "u"). */
export const UEDIT = '#7c3aed';

/** A plan your game went against: the ⚠ on cards and couple badges. */
export const OFF_PLAN = '#b45309';

/**
 * Family links inside one household are strong solid lines, a household's
 * own tree; links between households are thin and dashed, so they recede
 * and the eye can still follow each tree. Selected links keep their dash.
 * The legend draws its samples with the same widths.
 */
export const LINK_STROKE = 2.3;
export const LINK_STROKE_ACROSS = 1.3;

/**
 * An other link (one you drew with Connect, not family) is round dots, so
 * a dash only ever means two households: violet dashes were both a planned
 * family link between households and an other link. The legend draws its
 * sample with the same width.
 */
export const OTHER_LINK_WIDTH = 2.8;
/** Dots in proportion to the stroke, as linkDash keeps dashes. */
export function otherLinkDots(width: number): string {
  return `0.1 ${(width * 2.4).toFixed(2)}`;
}

/**
 * Dashes in proportion to the stroke. A selected link is drawn a fixed
 * screen width, so zoomed out it grew wider than fixed dashes were long and
 * they turned into a comb of ticks; scaled to the width they keep their shape.
 */
export function linkDash(width: number): string {
  return `${width * 3.8} ${width * 3}`;
}

export const RGAP = 16;
export const BAND = 170;
export const STUB = 26;
export const MINDROP = 46;

/**
 * Offset from the union pill center (`ry`) down to the exit point where the
 * parent→child trunk begins (pill bottom). The mandatory bottom stem below
 * that exit is {@link STUB}, same length as the child top stem.
 */
export const PILL_DROP = 12;
/** Arrowhead on a line: tip to base, and half its width at the base. */
export const ARROW_LEN = 9;
export const ARROW_HALF_W = 4.5;
/** Relationship pill height (rings / heart / divorce capsule). */
export const PILL_H = 24;
/** Half-width of the widest relationship pill (the ⚮ capsule is 38 wide). */
export const PILL_HALF_W = 19;
export const PILL_W = {
  marriage: 36,
  romance: 36,
  divorced: 38,
  /** Heart + padlock; no wider than divorced, so union spacing is unchanged. */
  secret: 38,
} as const;
/** Breathing room between a pill edge and the tag edge it sits next to. */
export const PILL_CLEAR = 4;
/**
 * Smallest horizontal gap between two tags that still lets the pill sit
 * between them. Below this the union connector wraps around the outside.
 */
export const UNION_MIN_GAP = (PILL_HALF_W + PILL_CLEAR) * 2;

/** Placeholder household name for a sim created with Add Sim, before they join a house. */
export const ADDED_HOUSEHOLD = '(added)';
/** How the board names that box on its tag: a decision still to make, never a block. */
export const NEEDS_HOME_LABEL = '⚠ Needs a home';

/**
 * The board's place for sims with no home lot — the game's "Currently Not
 * in World" — and for anyone else whose world is not on the board.
 */
export const NOT_IN_WORLD = 'Not in any world';
/** What Not in any world is, in a few words: beside its tag and in the worlds list. */
export const NOT_IN_WORLD_SHORT = 'No home lot yet';
/** What Not in any world is, said in full: its tips and the key. */
export const NOT_IN_WORLD_EXPLAINED =
  'Sims with no home lot: households your game hasn’t placed in a house yet, and townies. They join a world when they move in somewhere.';
/** Earlier names of {@link NOT_IN_WORLD}, renamed when a board loads. */
export const LEGACY_NOT_IN_WORLD = ['Other', 'Other / Townie'] as const;

/**
 * The box each world keeps for its unhoused sims — sims whose household has
 * no home lot in the save. They are not a family, so they share one box per
 * world instead of a box each (see isUnhousedGid).
 */
export const UNHOUSED_HH = 'Unhoused sims';

/** Phone chrome / bottom sheets. Keep the CSS `@media` in App.css in sync. */
export const CHROME_COMPACT_MAX_PX = 640;

/** Filter / log panels become full-width bottom sheets at or below this width. */
export const CHROME_PANEL_SHEET_MAX_PX = 900;

/** Inset from the viewport edge when clamping floating chrome. */
export const CHROME_EDGE_PAD_PX = 6;

/** Gap between a toolbar control and the dropdown that belongs to it. */
export const CHROME_DROPDOWN_GAP_PX = 6;

/** Zoom used when framing a single sim (search, newly added card). */
export const FOCUS_SIM_K = 1.1;

/** Board zoom clamp — used by wheel zoom, buttons, and the minimap. */
export const ZOOM_MIN = 0.06;
export const ZOOM_MAX = 4;

/**
 * Below this zoom, board labels are not drawn at all: card text, household
 * and lot labels, in both arrangements (by household and by generation). The
 * user asked for card text from 25% (Nov 29): a 13px sim name is then about
 * 3.3 CSS pixels tall, 6.5 device pixels on a high-density (Retina) screen,
 * enough to tell names apart; 10.5px detail lines are smaller. Further out it
 * is an unreadable smudge everywhere. SVG `<text>` needs per-element font
 * shaping and dominates layout cost (~60% of it on the full board), so
 * dropping the labels at fit-all zoom is both faster and cleaner to look at.
 * Hit targets and dashed boxes stay, so nothing about interaction changes.
 */
export const LABEL_MIN_K = 0.25;
/** The most babies one ＋ plans at once (a count of new babies). */
export const MAX_BABIES = 8;
/** Zoomed out past the cards' words, a relative's tab is its mark alone, at least this many screen px across. */
export const RELATION_MARK_MIN_PX = 14;

/** Padding inside the minimap so world blobs are not flush to the chrome. */
export const MINIMAP_PAD = 8;
/** Smallest viewport rectangle on the minimap, so a tight zoom stays visible. */
export const MINIMAP_VIEW_MIN = 10;

/** Screen pixels before a pointer counts as a drag instead of a tap. */
export const DRAG_SLOP_PX = 10;

/** Coarse-pointer hold on a card opens the editor. */
export const LONG_PRESS_MS = 450;

/** How long a flash status (layer toggle, etc.) stays on screen. */
export const STATUS_FLASH_MS = 2800;

/** Transparent hit stroke in screen pixels, converted to world space by `/ k`. */
export const EDGE_HIT_SCREEN_PX = 16;
/** Selected-link stroke thickness in screen pixels (`/ k` → world). */
export const EDGE_SEL_SCREEN_PX = 5;
/**
 * A picked couple's badge (and its ＋) is never shorter than this on screen:
 * zoomed out, it stays as easy to see and tap as its bold line.
 */
export const SEL_BADGE_MIN_SCREEN_PX = 28;

/**
 * The board's message while Select is on, kept to a line: a touch screen
 * taps, a mouse clicks or drags a box and holds Space to move around. The
 * selection bar says the rest once sims are picked.
 */
export function selectModeTip(): string {
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return touch ? 'Select is on: tap sims to pick them' : 'Select is on: click sims or drag a box around them. Hold Space to move around.';
}
