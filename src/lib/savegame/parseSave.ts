import deathTraitsData from '../../data/deathTraits.json' with { type: 'json' };
import nobleTitlesData from '../../data/nobleTitles.json' with { type: 'json' };
import { TREE_NAMES } from '../../data/treeNames.ts';
import { homeWorld } from '../realm.ts';
import { AGES_H, NON_BINARY } from '../constants.ts';
import { RESIDENTIAL_RENTAL_VENUE, worldOfLotHashes } from '../places.ts';
import type { DynastyRole, DynastyStanding, PairTag, SaveLotZone, SaveReadInfo, SaveWorldRecord, SimAbout, SimPronouns } from '../../types/whiteboard.ts';
import { readDbpf, SAVE_GAME_DATA_TYPE } from './dbpf.ts';
import { decodeFields, firstBytes, packedVarints, utf8, type ProtoField } from './protobuf.ts';
import { refpackDecompress } from './refpack.ts';

export type SaveRelType = 'parent' | 'marriage' | 'romance' | 'divorced';

export type ParsedSaveSim = {
  saveSimId: string;
  householdId: string;
  first: string;
  last: string;
  household: string;
  age: string;
  /**
   * The sim's gender as the game speaks of them: from their pronouns when
   * the player set some (she Female, he Male, any other Non-Binary), else
   * from the game's own two-value gender.
   */
  gender: string;
  /** The pronouns the player set in Create a Sim; absent for the game's default. */
  pronouns?: SimPronouns;
  species?: string;
  /** World name string from the save lot, if present. */
  world?: string;
  /**
   * Their household's home lot or exact unit. Zones have distinct IDs
   * even when they share a building hash.
   */
  lot?: { hash: number; name?: string; zone?: string };
  /** The sim's household has no home lot ("Currently Not in World"). */
  unhoused?: true;
  /**
   * The game generated this sim while the player played (a walk-by, an
   * NPC, a townie for a role): its creation source is one of the game's
   * sim filters. Premade sims, sims made in Create a Sim and babies have
   * no such source.
   */
  generated?: true;
  /** The dynasty the sim belongs to (Royalty & Legacy), by name. */
  dynasty?: string;
  /** The game's id for that dynasty, as a decimal string. */
  dynastyId?: string;
  /** Head, heir or outcast of that dynasty; plain members have none. */
  dynastyRole?: DynastyRole;
  /**
   * Game ticks since the sim's birth. It runs on the game clock whatever the
   * aging settings, and a cake does not move it. The game back-dates a
   * premade by the Normal length of the stages before its own.
   */
  aliveTicks?: number;
  /**
   * Days into the current life stage, counted in days of the save's lifespan.
   * Only moves while the sim ages; a lifespan change rescales it.
   */
  stageDays?: number;
  /** In the first part of infancy (the game's own age for it). */
  newborn?: true;
  /** Born during play: the game's creation source says pregnancy. */
  bornInPlay?: true;
  /** Work, school, traits, skills and aspiration, as the game's ids (SimAbout). */
  about?: SimAbout;
  /**
   * Their death, when they died in play: the game's death record (SimData
   * 30.7: 1 the death type, 2 the tick). Read 2026-11-28 when Bella Goth died
   * of a broken heart: type 95 at Day 2, 5:38 AM, the time her Died milestone
   * also has. It is 0 for the living and for premade ghosts, who were made
   * dead. Where they are now says what they became: one the player keeps
   * plays on as a ghost in their household; one let go to roam, or put in an
   * urn, goes to a household of their own with no home lot (`unhoused`).
   */
  death?: { tick: number; type: number };
  /**
   * The ghost trait among their traits that says how they died (one of
   * src/data/deathTraits.json): every sim who died has one, premade ghosts
   * too (Consort Capp, Old Age), though only a death in play has `death`.
   */
  deathTrait?: string;
  /** Fame stars (Get Famous): 1 to 5, from the fame statistic's points. */
  fame?: number;
  /**
   * Expecting a baby: the save's pregnancy record (SimData 30.8: 2 the two
   * parents, carrier first, as fixed64; 6 the other parent) and how far along
   * (the game's commodity_Pregnancy, 0 to 100). Read 2026-11-28 in Slot 10,
   * where Jesminder Bheeda (by Arun) and Bernice Robles (by Ian) were at 53 and
   * 28. It rises a point every sim hour (the game's PREGNANCY_RATE), whether
   * or not their household is played, and labour comes at 100.
   */
  pregnancy?: { progress: number; with?: string };
};

/** The game's pregnancy commodity: 0 to 100, labour at 100. */
const PREGNANCY_COMMODITY = '16640';

/** The traits that tell a death (scripts/build-game-names.ts). */
const DEATH_TRAITS: ReadonlySet<string> = new Set(deathTraitsData.ids);

/** The Game Options the board reads from a save. */
export type GameOptionName = 'lifespan' | 'seasonDays' | 'playedAging' | 'unplayedAging';

/** Played-household aging in Game Options: No, Yes, or Only Active Household. */
export type SavePlayedAging = 'No' | 'Yes' | 'Active';

/** The save's clock and the Game Options that decide how sims age. */
export type ParsedGameInfo = {
  /** Game ticks: 90,000 a sim hour. */
  clock: number;
  lifespan?: 'Short' | 'Normal' | 'Long';
  /** Days in a season (Seasons): 7, 14 or 28. */
  seasonDays?: number;
  /**
   * The season when the game saved, and the tick it began: gameplay field
   * 16, the Seasons pack's calendar (1, the game's season number: 0 Summer,
   * 1 Fall, 2 Winter, 3 Spring; 2, its start). A save without Seasons has
   * none, and only counts days.
   */
  season?: { now: 'Spring' | 'Summer' | 'Fall' | 'Winter'; since: number };
  playedAging?: SavePlayedAging;
  unplayedAging?: boolean;
  /** The options the save doesn't keep (a new game's, never changed): filled with the game's defaults. */
  optionDefaults?: GameOptionName[];
  /** Household the player was in when the game saved. */
  activeHouseholdId?: string;
  /** Households the player has played. */
  playedHouseholds: string[];
  /** Each household's name and funds (§), by its id. */
  households?: Record<string, { name: string; funds: number }>;
};

export type ParsedSaveRel = {
  a: string;
  b: string;
  type: SaveRelType;
  /** Secret parent (parent rels) or secret lovers (romance rels). */
  secret?: true;
  /** An adoptive parent: in the family bits, not the family tree. */
  adopted?: true;
};

/**
 * Someone in the game's family tree who is not a sim in the save: a premade's
 * parent the game never made (Felix Hoffman's), or an ancestor the game has
 * since culled. The tree keeps their gender and, for the dead, how they died,
 * but their name only as a key into the game's own text, which the file does
 * not hold; TREE_NAMES has the names behind the keys it has seen.
 */
export type ParsedTreeRelative = {
  treeId: string;
  gender: string;
  /** The tree records how they died, or inferTreeDeaths works it out. */
  deceased?: true;
  /** How the tree says they died: the id of the ghost trait for it (old age, fire…). */
  deathTrait?: string;
  /** No death in the tree: worked out from their children (inferTreeDeaths). */
  deathInferred?: true;
  /** Key of their full name in the game's text, as a decimal uint32. */
  nameKey?: string;
  /** Their full name ("Cordelia Thebe II"), when TREE_NAMES knows the key. */
  name?: string;
  /**
   * Their royal title, as the tree keeps it (node field 10: 1 the title's
   * text key, 3 the realm's, 4 the rank): "Queen" of "Ondarion", rank 10.
   * Read 2026-11-28 from Slot 10, where eight Royalty & Legacy ancestors have
   * one. The words come from nobleTitles.json (scripts/build-noble-titles.ts).
   */
  title?: { title: string; realm?: string; rank?: number };
};

/** Relationship status between two save sims; only pairs with a known status. */
export type ParsedSavePair = {
  a: string;
  b: string;
  tags: PairTag[];
};

export type ParsedSave = {
  sims: ParsedSaveSim[];
  rels: ParsedSaveRel[];
  /** Household id → world of its home lot. Households without one are left out. */
  householdWorld?: Record<string, string>;
  /** World name strings present in the save (installed worlds), from the file. */
  worlds?: string[];
  lotZones?: SaveLotZone[];
  /** Counts and world records, with no names, for the problem report. */
  read?: SaveReadInfo;
  /** Friendship and romance statuses from the save's relationship records. */
  pairs?: ParsedSavePair[];
  /** Family-tree people with no sim; `rels` link them like sims. */
  relatives?: ParsedTreeRelative[];
  /**
   * The save keeps dynasties (Royalty & Legacy), so a sim without one has
   * none in the game. Older saves leave this out and say nothing either way.
   */
  dynasties?: true;
  /** Each dynasty's prestige, perk points and perks, by dynasty id (parseDynastyStanding). */
  dynastyStanding?: Record<string, DynastyStanding>;
  /** The game clock and aging options; absent when the save has no clock. */
  game?: ParsedGameInfo;
};

/**
 * SimInfo protobuf field numbers as stored in Save Game Data. Field 2 is the
 * zone (lot) the sim was on when the game saved, not its home: a sim visiting
 * a neighbour or out at a park carries that lot's id there.
 */
const SIM = {
  id: 1,
  householdId: 4,
  first: 5,
  last: 6,
  gender: 7,
  age: 8,
  householdName: 22,
  /** A float: days into the current life stage, in days of the save's lifespan. */
  stageDays: 13,
  /**
   * Gameplay data. Field 16 is the ticks since birth; field 17 names the
   * creation source ("filter: …" when generated, "pregnancy" when born in play).
   */
  creation: 47,
  species: 60,
  /**
   * The sim's trackers. 10 → 1: every trait id, packed. 12 → 1: each job,
   * school or club now (1 career, 2 track, 3 level in the track from 0,
   * 4 the level shown); 12 → 2 is the history. 13 → 1: each skill (1 id,
   * 2 points). Checked on 2026-11-21 in Slot 10 against the game (Mortimer
   * Goth: Writer level 3, Writing level 5, Outgoing, Bookworm, Creative).
   */
  trackers: 30,
  /** The aspiration track being followed. */
  aspiration: 34,
  /**
   * Pronouns set in Create a Sim: one entry (field 1) per case, each with
   * the case (1) and the word (2). Cases 1 to 5 are subject, object,
   * possessive, independent possessive and reflexive: they, them, their,
   * theirs, themself. Checked on 2026-11-11 in a real save, where 90 sims
   * have them (Dani Davila they/them, Esther Gomes xie/xem) and the rest
   * have none and use the game's default for their gender.
   */
  pronouns: 69,
} as const;

const PRONOUN_CASES = ['subject', 'object', 'possessive', 'independent', 'reflexive'] as const;

/** A sim's pronouns from their SimInfo field 69, or undefined with none set. */
function parsePronouns(bytes: Uint8Array): SimPronouns | undefined {
  const out: Partial<SimPronouns> = {};
  for (const entry of decodeFields(bytes)) {
    if (entry.field !== 1 || !entry.bytes) continue;
    const fields = decodeFields(entry.bytes);
    const kase = fields.find((f) => f.field === 1 && f.wire === 0)?.int;
    const word = (utf8(fields.find((f) => f.field === 2 && f.bytes)?.bytes ?? null) ?? '').trim();
    const key = kase === undefined ? undefined : PRONOUN_CASES[Number(kase) - 1];
    if (key && word) out[key] = word;
  }
  if (!out.subject) return undefined;
  return {
    subject: out.subject,
    object: out.object ?? out.subject,
    possessive: out.possessive ?? out.object ?? out.subject,
    independent: out.independent ?? out.possessive ?? out.subject,
    reflexive: out.reflexive ?? `${out.object ?? out.subject}self`,
  };
}

/**
 * A sim's gender as their pronouns say it: she is Female, he is Male, and
 * any other (they, xie, ze) is Non-Binary. Without pronouns, the game's
 * own gender stands.
 */
export function genderFromPronouns(pronouns: SimPronouns | undefined, gameGender: string): string {
  const subject = pronouns?.subject.toLocaleLowerCase();
  if (!subject) return gameGender;
  if (subject === 'she') return 'Female';
  if (subject === 'he') return 'Male';
  return NON_BINARY;
}

/** Household records (Save Game Data field 5). Field 31 is 1 once played; 5 is its funds (§). */
const HOUSEHOLD = {
  id: 2,
  name: 3,
  homeZone: 4,
  funds: 5,
  played: 31,
} as const;

/**
 * Game Options live in Save Game Data field 3 → 14 → 2. Checked on
 * 2026-11-06/07 by changing one option at a time in a real save: 3 is Sim
 * Lifespan, 8 Auto Age (Played Households), 9 Auto Age (Unplayed
 * Households), 12 Season Length. Played aging 0 (No) is inferred; 1 and 2
 * were seen.
 */
const OPTION = { lifespan: 3, playedAging: 8, unplayedAging: 9, seasonLength: 12 } as const;
const LIFESPANS: Record<number, ParsedGameInfo['lifespan']> = { 0: 'Short', 1: 'Normal', 2: 'Long' };
const SEASON_DAYS: Record<number, number> = { 0: 7, 1: 14, 2: 28 };
/** What a game plays by while its save keeps no options: Game Options › Gameplay and Environment, untouched. */
const GAME_DEFAULTS = { lifespan: 'Normal', seasonDays: 7, playedAging: 'Yes', unplayedAging: true } as const;
/** The game's season numbers (SeasonType). */
const SEASONS: Record<number, 'Spring' | 'Summer' | 'Fall' | 'Winter'> = { 0: 'Summer', 1: 'Fall', 2: 'Winter', 3: 'Spring' };
const PLAYED_AGING: Record<number, SavePlayedAging> = { 0: 'No', 1: 'Yes', 2: 'Active' };

/**
 * Family-tree node fields: 1 id, 2 and 3 first and last name (sims only),
 * 4 edges, 5 the key of the full name in the game's text (its field 1; for
 * those who are no sim), 6 the portrait's resource key, 7 the ghost trait of
 * how they died (the same ids living ghosts carry), 8 gender, 10 a royal
 * title (title, realm and rank).
 */
const TREE_NODE = {
  id: 1,
  edge: 4,
  name: 5,
  deathTrait: 7,
  gender: 8,
  title: 10,
} as const;

const NOBLE_WORDS: Record<string, string> = nobleTitlesData.words;

/** A tree node's royal title (field 10), in words: undefined when the game's text for it is unknown. */
function treeTitle(rec: ProtoField[]): ParsedTreeRelative['title'] {
  const raw = rec.find((f) => f.field === TREE_NODE.title && f.bytes)?.bytes;
  if (!raw) return undefined;
  const fs = decodeFields(raw);
  const int = (n: number) => fs.find((f) => f.field === n && f.wire === 0)?.int;
  const title = NOBLE_WORDS[idStr(int(1) ?? 0n)];
  if (!title) return undefined;
  const realm = NOBLE_WORDS[idStr(int(3) ?? 0n)];
  const rank = Number(int(4) ?? 0n);
  return { title, ...(realm ? { realm } : {}), ...(rank > 0 ? { rank } : {}) };
}

/** Family-tree node / edge types from the persistent graph. */
const TREE = {
  relParent: 1n,
  relChild: 2n,
  relMarriage: 4n,
  relRomance: 16n,
} as const;

/**
 * Relationship bit tuning ids (RelationshipBit instance ids, the same in
 * every game version). Checked against the game's own tuning names:
 * romantic-Married, romantic-Engaged, romantic-Significant_Other,
 * romantic-SecretLover (Royalty & Legacy), romantic-Divorced,
 * romantic-Broken_Up / Despised_Ex / Frustrated_Ex, friendship-bff /
 * good_friends / friend / disliked / despised / nemesis, SpecialBits_Enemy,
 * and relationshipBit_SecretChild (Royalty & Legacy, one-way: held by the
 * parent about the child).
 */
const REL_BIT = {
  married: 15822n,
  engaged: 15816n,
  partners: 15825n,
  secretLover: 491011n,
  divorced: 15815n,
  brokenUp: 15811n,
  despisedEx: 15814n,
  frustratedEx: 15817n,
  bff: 15794n,
  goodFriends: 15799n,
  friend: 15797n,
  disliked: 15802n,
  despised: 15796n,
  nemesis: 15801n,
  enemy: 26560n,
  secretChild: 487507n,
  /** romantic_Target_CheatedWith_Actor: an affair, read from tuning 2026-11-28 (no save had one yet). */
  cheatedWith: 37265n,
  /** Betrayed by Cheating, Furious about Cheating: the sentiments of one who found out. */
  betrayedLong: 246536n,
  betrayedShort: 246622n,
} as const;

/**
 * One-way family bits: a parent holds `child` about each child, and the child
 * holds `parent` about them. Read off a save, where they match every parent
 * link the family tree has between sims in it. The tree leaves adoption out
 * (Marilla Cuthbert, who adopted Anne, is no parent of hers there), but these
 * bits have it.
 */
const FAMILY_BIT = {
  child: 8805n,
  parent: 8809n,
  /**
   * Adoption, beside the family bits: an adoptive parent holds
   * `adoptedChild` about the child, the child `adoptiveParent` about them.
   * Birth parents never have them. Read off the Nov 9 Slot 8 save: Marilla
   * Cuthbert and Anne, Crispin Black and Ollie Mark, Kristopher Volkov and
   * Jacob Volkov and Rory Oaklow. The tree lists all but Marilla.
   */
  adoptedChild: 310897n,
  adoptiveParent: 310896n,
} as const;

/** Bits that map to a tag, strongest first within each kind. */
const TAG_RULES: { kind: string; tag: PairTag; bits: bigint[] }[] = [
  { kind: 'romance', tag: 'married', bits: [REL_BIT.married] },
  { kind: 'romance', tag: 'engaged', bits: [REL_BIT.engaged] },
  { kind: 'romance', tag: 'partners', bits: [REL_BIT.partners] },
  { kind: 'romance', tag: 'secretLovers', bits: [REL_BIT.secretLover] },
  { kind: 'past', tag: 'divorced', bits: [REL_BIT.divorced] },
  {
    kind: 'past',
    tag: 'exes',
    bits: [REL_BIT.brokenUp, REL_BIT.despisedEx, REL_BIT.frustratedEx],
  },
  { kind: 'friend', tag: 'bestFriends', bits: [REL_BIT.bff] },
  { kind: 'friend', tag: 'goodFriends', bits: [REL_BIT.goodFriends] },
  { kind: 'friend', tag: 'friends', bits: [REL_BIT.friend] },
  { kind: 'foe', tag: 'enemies', bits: [REL_BIT.nemesis, REL_BIT.enemy] },
  { kind: 'foe', tag: 'despised', bits: [REL_BIT.despised] },
  { kind: 'foe', tag: 'disliked', bits: [REL_BIT.disliked] },
  { kind: 'affair', tag: 'affair', bits: [REL_BIT.cheatedWith] },
  { kind: 'betrayal', tag: 'betrayed', bits: [REL_BIT.betrayedLong, REL_BIT.betrayedShort] },
];

/** Strongest tag of each kind present in `bits`. */
export function pairTagsFromBits(bits: ReadonlySet<bigint>): PairTag[] {
  const kinds = new Set<string>();
  const out: PairTag[] = [];
  for (const rule of TAG_RULES) {
    if (kinds.has(rule.kind) || !rule.bits.some((b) => bits.has(b))) continue;
    kinds.add(rule.kind);
    out.push(rule.tag);
  }
  return out;
}

/** Age bit flags on SimInfo.age. */
const AGE_BITS: { bit: number; age: (typeof AGES_H)[number] }[] = [
  { bit: 128, age: 'Infant' },
  { bit: 2, age: 'Toddler' },
  { bit: 4, age: 'Child' },
  { bit: 8, age: 'Teen' },
  { bit: 16, age: 'Young Adult' },
  { bit: 32, age: 'Adult' },
  { bit: 64, age: 'Elder' },
];

/** SimInfo.age of a newborn, the first day of infancy on Normal. */
const NEWBORN_BIT = 1n;

const GENDER_MALE = 4096n;
const GENDER_FEMALE = 8192n;

/**
 * SimInfo.species, the game's Species enum (1 is human). Small dogs have a
 * value of their own; the board calls them dogs. Checked against a save:
 * Rosie the French Bulldog is 4, every horse 6. Horses used to be read at 4,
 * so they came in as humans and Rosie as a horse.
 */
const SPECIES: Record<number, string> = {
  2: 'Dog',
  3: 'Cat',
  4: 'Dog',
  6: 'Horse',
};

function idStr(n: bigint): string {
  return n.toString(10);
}

function mapAge(bits: bigint): string {
  const n = Number(bits);
  if (!Number.isFinite(n) || n === 0) return '';
  let found = '';
  for (const { bit, age } of AGE_BITS) {
    if (n & bit) found = age;
  }
  return found;
}

function mapGender(bits: bigint): string {
  if (bits === GENDER_MALE) return 'Male';
  if (bits === GENDER_FEMALE) return 'Female';
  return '';
}

/**
 * A premade household the player never renamed keeps its template's internal
 * id as its name in the save ("premadeHouseholdTemplate_EP14_MysteriousRancher");
 * the game shows a translated name from its own files instead. Turn the id
 * into words: drop the prefix and a leading pack code, split the rest at
 * underscores and capitals ("Mysterious Rancher", "Wolf Town Greg"). Any
 * other name comes back unchanged.
 */
export function readableHouseholdName(name: string): string {
  const m = /^premadeHouseholdTemplate_(.+)$/i.exec(name.trim());
  if (!m) return name;
  const parts = m[1]!.split('_').filter(Boolean);
  if (parts.length > 1 && /^(EP|GP|SP|FP|BG|PP)\d+$/i.test(parts[0]!)) parts.shift();
  const words = parts
    .join(' ')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .trim();
  return words || name;
}

function parseSimBlob(blob: Uint8Array): ParsedSaveSim | null {
  const fields = decodeFields(blob);
  let saveSimId = '';
  let householdId = '';
  let first = '';
  let last = '';
  let household = '';
  let age = '';
  let gender = '';
  let pronouns: SimPronouns | undefined;
  let species: string | undefined;
  let generated = false;
  let newborn = false;
  let bornInPlay = false;
  let aliveTicks: number | undefined;
  let stageDays: number | undefined;
  let about: SimAbout = {};
  let death: ParsedSaveSim['death'];
  let pregnancy: ParsedSaveSim['pregnancy'];
  let fame: number | undefined;
  for (const f of fields) {
    if (f.field === SIM.id && (f.wire === 0 || f.wire === 1) && f.int > 0n) {
      saveSimId = idStr(f.int);
    } else if (f.field === SIM.householdId && (f.wire === 0 || f.wire === 1)) {
      householdId = idStr(f.int);
    } else if (f.field === SIM.first && f.bytes) {
      // Trimmed: the game keeps stray spaces ("Crispin Black " in a save).
      first = (utf8(f.bytes) ?? '').trim();
    } else if (f.field === SIM.last && f.bytes) {
      last = (utf8(f.bytes) ?? '').trim();
    } else if (f.field === SIM.householdName && f.bytes) {
      household = readableHouseholdName(utf8(f.bytes) ?? '');
    } else if (f.field === SIM.gender && f.wire === 0) {
      gender = mapGender(f.int);
    } else if (f.field === SIM.age && f.wire === 0) {
      // A newborn has an age of its own (1); the board counts it an infant.
      newborn = f.int === NEWBORN_BIT;
      age = newborn ? 'Infant' : mapAge(f.int);
    } else if (f.field === SIM.stageDays && f.wire === 5) {
      const days = float32(f.int);
      if (Number.isFinite(days) && days >= 0) stageDays = days;
    } else if (f.field === SIM.pronouns && f.bytes) {
      pronouns = parsePronouns(f.bytes) ?? pronouns;
    } else if (f.field === SIM.species && f.wire === 0) {
      species = SPECIES[Number(f.int)];
    } else if (f.field === SIM.trackers && f.bytes) {
      about = { ...about, ...parseTrackers(f.bytes) };
      death = parseDeath(f.bytes) ?? death;
      pregnancy = parsePregnancy(f.bytes, saveSimIdOf(fields)) ?? pregnancy;
      fame = parseFame(f.bytes) ?? fame;
    } else if (f.field === SIM.aspiration && f.wire === 0 && f.int > 0n) {
      about = { ...about, aspiration: idStr(f.int) };
    } else if (f.field === SIM.creation && f.bytes) {
      const play = decodeFields(f.bytes);
      const text = utf8(play.find((g) => g.field === 17 && g.bytes)?.bytes ?? null) ?? '';
      generated = /^filter:/.test(text);
      bornInPlay = text === 'pregnancy';
      const alive = play.find((g) => g.field === 16 && g.wire === 0)?.int;
      if (alive !== undefined && alive < BigInt(Number.MAX_SAFE_INTEGER)) aliveTicks = Number(alive);
    }
  }
  if (!saveSimId || (!first && !last)) return null;
  return {
    saveSimId,
    householdId,
    first,
    last,
    household,
    age,
    gender: genderFromPronouns(pronouns, gender),
    ...(pronouns ? { pronouns } : {}),
    species,
    ...(generated ? { generated: true as const } : {}),
    ...(aliveTicks !== undefined ? { aliveTicks } : {}),
    ...(stageDays !== undefined ? { stageDays } : {}),
    ...(newborn ? { newborn: true as const } : {}),
    ...(bornInPlay ? { bornInPlay: true as const } : {}),
    ...(Object.keys(about).length ? { about } : {}),
    ...(death ? { death } : {}),
    ...(pregnancy ? { pregnancy } : {}),
    ...(fame ? { fame } : {}),
    ...(() => {
      const deathTrait = about.traits?.find((t) => DEATH_TRAITS.has(t));
      return deathTrait ? { deathTrait } : {};
    })(),
  };
}

/** The sim's own id, wherever it sits among their fields. */
function saveSimIdOf(fields: ProtoField[]): string {
  const f = fields.find((x) => x.field === SIM.id && (x.wire === 0 || x.wire === 1) && x.int > 0n);
  return f ? idStr(f.int) : '';
}

/**
 * A pregnancy from a sim's trackers (SIM.trackers → 8, and the pregnancy
 * commodity in → 2): how far along, and the other parent. None for a sim
 * not expecting, whose record keeps no parents.
 */
function parsePregnancy(trackers: Uint8Array, self: string): ParsedSaveSim['pregnancy'] | undefined {
  const fields = decodeFields(trackers);
  const box = fields.find((f) => f.field === 8 && f.bytes)?.bytes;
  if (!box) return undefined;
  const record = decodeFields(box);
  const parents = record.find((f) => f.field === 2 && f.bytes)?.bytes;
  if (!parents || parents.length < 8) return undefined;
  const ids: string[] = [];
  const view = new DataView(parents.buffer, parents.byteOffset, parents.byteLength);
  for (let i = 0; i + 8 <= parents.length; i += 8) ids.push(view.getBigUint64(i, true).toString());
  const other = record.find((f) => f.field === 6 && (f.wire === 1 || f.wire === 0) && f.int > 0n);
  const withId = other ? idStr(other.int) : ids.find((id) => id !== self && id !== '0');
  let progress = 0;
  const commodities = fields.find((f) => f.field === 2 && f.bytes)?.bytes;
  for (const entry of commodities ? decodeFields(commodities) : []) {
    if (entry.field !== 1 || !entry.bytes) continue;
    const e = decodeFields(entry.bytes);
    if (idStr(e.find((x) => x.field === 1)?.int ?? 0n) !== PREGNANCY_COMMODITY) continue;
    const value = e.find((x) => x.field === 2 && x.wire === 5);
    if (value) progress = float32(value.int);
  }
  if (!Number.isFinite(progress)) progress = 0;
  return { progress: Math.min(100, Math.max(0, progress)), ...(withId ? { with: withId } : {}) };
}

/** Fame points where each star begins (Get Famous): 1 Notable Newcomer to 5 Global Superstar. */
const FAME_STARS = [162, 837, 1917, 3334, 5021];
/** The fame ranked statistic (statistic_Fame), among a sim's ranked statistics (SIM.trackers → 21). */
const FAME_STAT = '188229';

/** Fame stars from a sim's ranked statistics: 0 to 5, or none without fame. Read 2026-11-28: Judith Ward 5,021 points, five stars. */
function parseFame(trackers: Uint8Array): number | undefined {
  const box = decodeFields(trackers).find((f) => f.field === 21 && f.bytes)?.bytes;
  if (!box) return undefined;
  for (const entry of decodeFields(box)) {
    if (!entry.bytes) continue;
    const e = decodeFields(entry.bytes);
    if (idStr(e.find((x) => x.field === 1 && x.wire === 0)?.int ?? 0n) !== FAME_STAT) continue;
    const value = e.find((x) => x.field === 2 && x.wire === 5);
    const points = value ? float32(value.int) : 0;
    const stars = FAME_STARS.filter((t) => points >= t).length;
    return stars || undefined;
  }
  return undefined;
}

/** A death in play from a sim's trackers (SIM.trackers → 7): its tick and type, or none. */
function parseDeath(trackers: Uint8Array): ParsedSaveSim['death'] | undefined {
  const box = decodeFields(trackers).find((f) => f.field === 7 && f.bytes)?.bytes;
  if (!box) return undefined;
  const fields = decodeFields(box);
  const type = fields.find((f) => f.field === 1 && f.wire === 0)?.int ?? 0n;
  const tick = fields.find((f) => f.field === 2 && f.wire === 0)?.int ?? 0n;
  if (type === 0n && tick === 0n) return undefined;
  if (tick >= BigInt(Number.MAX_SAFE_INTEGER)) return undefined;
  return { tick: Number(tick), type: Number(type) };
}

/** Traits, jobs and skills from a sim's trackers (SIM.trackers). */
function parseTrackers(bytes: Uint8Array): SimAbout {
  const out: SimAbout = {};
  const fields = decodeFields(bytes);
  const traitBox = fields.find((f) => f.field === 10 && f.bytes)?.bytes;
  // A packed list: one length-delimited field whose bytes are the ids, one varint after another.
  const traitBytes = traitBox ? decodeFields(traitBox).find((f) => f.field === 1 && f.bytes)?.bytes : undefined;
  if (traitBytes) {
    const ids = packedVarints(traitBytes).filter((v) => v > 0n).map(idStr);
    if (ids.length) out.traits = ids;
  }
  const careers = fields.find((f) => f.field === 12 && f.bytes)?.bytes;
  if (careers) {
    const jobs: NonNullable<SimAbout['jobs']> = [];
    for (const c of decodeFields(careers)) {
      if (c.field !== 1 || !c.bytes) continue;
      const f = decodeFields(c.bytes);
      const track = f.find((x) => x.field === 2 && x.wire === 0)?.int;
      if (!track) continue;
      const at = Number(f.find((x) => x.field === 3 && x.wire === 0)?.int ?? 0n);
      const level = Number(f.find((x) => x.field === 4 && x.wire === 0)?.int ?? BigInt(at + 1));
      jobs.push({ track: idStr(track), at, level });
    }
    if (jobs.length) out.jobs = jobs;
  }
  const skillBox = fields.find((f) => f.field === 13 && f.bytes)?.bytes;
  if (skillBox) {
    const skills: NonNullable<SimAbout['skills']> = [];
    for (const s of decodeFields(skillBox)) {
      if (s.field !== 1 || !s.bytes) continue;
      const f = decodeFields(s.bytes);
      const id = f.find((x) => x.field === 1 && x.wire === 0)?.int;
      const pts = f.find((x) => x.field === 2 && x.wire === 5)?.int;
      if (!id || pts === undefined) continue;
      const points = float32(pts);
      if (Number.isFinite(points)) skills.push({ id: idStr(id), points: Math.round(points * 100) / 100 });
    }
    if (skills.length) out.skills = skills;
  }
  return out;
}

/** A protobuf fixed32 read as the float it holds. */
function float32(bits: bigint): number {
  const view = new DataView(new ArrayBuffer(4));
  view.setUint32(0, Number(bits & 0xffffffffn), true);
  return view.getFloat32(0, true);
}

/**
 * The save's clock (slot → gameplay field 1), the active household (slot
 * field 11), played households and the aging options. Absent with no clock.
 */
function parseGameInfo(saveGame: Uint8Array): ParsedGameInfo | undefined {
  const slot = firstBytes(saveGame, 2);
  const gameplay = slot ? firstBytes(slot, 8) : null;
  const clockField = gameplay
    ? decodeFields(gameplay).find((f) => f.field === 1 && f.wire === 0)
    : undefined;
  if (!slot || !clockField) return undefined;
  const info: ParsedGameInfo = { clock: Number(clockField.int), playedHouseholds: [] };
  const seasonRec = gameplay ? firstBytes(gameplay, 16) : null;
  if (seasonRec) {
    const sf = decodeFields(seasonRec);
    const now = SEASONS[Number(sf.find((f) => f.field === 1 && f.wire === 0)?.int ?? 0n)];
    const since = Number(sf.find((f) => f.field === 2 && f.wire === 0)?.int ?? 0n);
    if (now) info.season = { now, since };
  }
  const active = idField(decodeFields(slot), 11);
  if (active) info.activeHouseholdId = active;
  for (const rec of decodeFields(saveGame)) {
    if (rec.field === 5 && rec.bytes) {
      const fields = decodeFields(rec.bytes);
      const played = fields.some((f) => f.field === HOUSEHOLD.played && f.wire === 0 && f.int === 1n);
      const id = idField(fields, HOUSEHOLD.id);
      if (played && id) info.playedHouseholds.push(id);
      // The household's money, as Manage Households shows it.
      const funds = fields.find((f) => f.field === HOUSEHOLD.funds && f.wire === 0);
      if (id && funds) {
        const name = readableHouseholdName(utf8(fields.find((f) => f.field === HOUSEHOLD.name)?.bytes ?? null) ?? '');
        (info.households ??= {})[id] = { name, funds: Number(funds.int) };
      }
    }
  }
  const account = firstBytes(saveGame, 3);
  const options = account ? firstBytes(account, 14) : null;
  const record = options ? firstBytes(options, 2) : null;
  if (record) {
    const value = (n: number) => {
      const f = decodeFields(record).find((x) => x.field === n && x.wire === 0);
      return f === undefined ? undefined : Number(f.int);
    };
    const lifespan = LIFESPANS[value(OPTION.lifespan) ?? -1];
    if (lifespan) info.lifespan = lifespan;
    const seasonDays = SEASON_DAYS[value(OPTION.seasonLength) ?? -1];
    if (seasonDays) info.seasonDays = seasonDays;
    const playedAging = PLAYED_AGING[value(OPTION.playedAging) ?? -1];
    if (playedAging) info.playedAging = playedAging;
    const unplayed = value(OPTION.unplayedAging);
    if (unplayed === 0 || unplayed === 1) info.unplayedAging = unplayed === 1;
  }
  // A new game stores its options only once one is changed in Game Options: until then it plays by its
  // defaults (read off a fresh game's Game Options, 2026-11-28). Season Length only with Seasons.
  const defaulted: GameOptionName[] = [];
  if (!info.lifespan) {
    info.lifespan = GAME_DEFAULTS.lifespan;
    defaulted.push('lifespan');
  }
  if (!info.seasonDays && info.season) {
    info.seasonDays = GAME_DEFAULTS.seasonDays;
    defaulted.push('seasonDays');
  }
  if (!info.playedAging) {
    info.playedAging = GAME_DEFAULTS.playedAging;
    defaulted.push('playedAging');
  }
  if (info.unplayedAging === undefined) {
    info.unplayedAging = GAME_DEFAULTS.unplayedAging;
    defaulted.push('unplayedAging');
  }
  if (defaulted.length) info.optionDefaults = defaulted;
  return info;
}

/** Tree nodes that are no sim in the save, with their gender and death. */
function parseTreeRelatives(graph: Uint8Array, simIds: ReadonlySet<string>): ParsedTreeRelative[] {
  const out: ParsedTreeRelative[] = [];
  for (const node of decodeFields(graph)) {
    if (node.field !== 1 || !node.bytes) continue;
    const rec = decodeFields(node.bytes);
    const id = rec.find((f) => f.field === TREE_NODE.id && f.wire === 0)?.int;
    if (!id || simIds.has(idStr(id))) continue;
    const gender = rec.find((f) => f.field === TREE_NODE.gender && f.wire === 0)?.int;
    const deathField = rec.find((f) => f.field === TREE_NODE.deathTrait && f.wire === 0 && f.int > 0n);
    const died = !!deathField;
    const nameRef = rec.find((f) => f.field === TREE_NODE.name && f.bytes)?.bytes;
    const key = nameRef ? decodeFields(nameRef).find((f) => f.field === 1)?.int : undefined;
    const nameKey = key ? idStr(key) : undefined;
    const name = nameKey ? TREE_NAMES[nameKey] : undefined;
    const title = treeTitle(rec);
    out.push({
      treeId: idStr(id),
      gender: gender === undefined ? '' : mapGender(gender),
      ...(died ? { deceased: true as const, deathTrait: idStr(deathField!.int!) } : {}),
      ...(nameKey ? { nameKey } : {}),
      ...(name ? { name } : {}),
      ...(title ? { title } : {}),
    });
  }
  return out;
}

/**
 * Deaths the family tree leaves out. A relative with no sim in the save is
 * not in the game world, and the tree records how most of them died, but not
 * all: the ancestors the game itself calls Unknown carry no death (the
 * Darongs' and the Altos' great-grandmothers). One is taken as dead when a
 * child of theirs is an elder, or when they had children and every one is
 * dead, as recorded or worked out here, so it climbs the tree. The absent
 * fathers of young premades (Felix Hoffman's, the Behrs') keep no death:
 * they may well be alive.
 */
export function inferTreeDeaths(
  relatives: ParsedTreeRelative[],
  rels: ParsedSaveRel[],
  sims: Pick<ParsedSaveSim, 'saveSimId' | 'age'>[],
): ParsedTreeRelative[] {
  const isRelative = new Set(relatives.map((r) => r.treeId));
  const ageOf = new Map(sims.map((s) => [s.saveSimId, s.age]));
  const kids = new Map<string, string[]>();
  for (const r of rels) {
    if (r.type !== 'parent' || !isRelative.has(r.a)) continue;
    kids.set(r.a, [...(kids.get(r.a) ?? []), r.b]);
  }
  const dead = new Set(relatives.filter((r) => r.deceased).map((r) => r.treeId));
  const inferred = new Set<string>();
  for (let changed = true; changed; ) {
    changed = false;
    for (const r of relatives) {
      const list = kids.get(r.treeId);
      if (dead.has(r.treeId) || !list?.length) continue;
      if (!list.some((k) => ageOf.get(k) === 'Elder') && !list.every((k) => dead.has(k))) continue;
      dead.add(r.treeId);
      inferred.add(r.treeId);
      changed = true;
    }
  }
  if (!inferred.size) return relatives;
  return relatives.map((r) =>
    inferred.has(r.treeId) ? { ...r, deceased: true as const, deathInferred: true as const } : r,
  );
}

function parseTreeRels(graph: Uint8Array): ParsedSaveRel[] {
  const rels: ParsedSaveRel[] = [];
  const seen = new Set<string>();
  const push = (a: string, b: string, type: SaveRelType) => {
    if (!a || !b || a === b) return;
    const key = type === 'parent' ? `p:${a}>${b}` : `${type}:${[a, b].sort().join('|')}`;
    if (seen.has(key)) return;
    seen.add(key);
    rels.push({ a, b, type });
  };
  for (const node of decodeFields(graph)) {
    if (node.field !== 1 || !node.bytes) continue;
    const rec = decodeFields(node.bytes);
    let self = '';
    for (const f of rec) {
      if (f.field === 1 && f.wire === 0 && f.int > 0n) self = idStr(f.int);
    }
    for (const f of rec) {
      if (f.field !== 4 || !f.bytes) continue;
      const edge = decodeFields(f.bytes);
      let a = '';
      let b = '';
      let kind = 0n;
      for (const e of edge) {
        if (e.field === 1 && e.wire === 0) a = idStr(e.int);
        if (e.field === 2 && e.wire === 0) b = idStr(e.int);
        if (e.field === 3 && e.wire === 0) kind = e.int;
      }
      const from = a || self;
      if (kind === TREE.relParent) push(from, b, 'parent');
      else if (kind === TREE.relMarriage) push(from, b, 'marriage');
      else if (kind === TREE.relRomance) push(from, b, 'romance');
    }
  }
  return rels;
}

/** Varints of a repeated field, packed (bytes) or one per field. */
function varints(fields: { field: number; wire: number; int: bigint; bytes: Uint8Array | null }[], n: number): bigint[] {
  const out: bigint[] = [];
  for (const f of fields) {
    if (f.field !== n) continue;
    if (f.wire === 0) {
      out.push(f.int);
      continue;
    }
    if (!f.bytes) continue;
    let x = 0n;
    let shift = 0n;
    for (const byte of f.bytes) {
      x |= BigInt(byte & 0x7f) << shift;
      if (byte & 0x80) {
        shift += 7n;
      } else {
        out.push(x);
        x = 0n;
        shift = 0n;
      }
    }
  }
  return out;
}

/**
 * Relationship records: slot field 2 → gameplay field 8 → field 13, one
 * repeated field 1 per sim pair. Each has the two sim ids (1, 2), the
 * shared data (3, whose field 1 lists the shared relationship bits) and
 * each side's one-way data (4 for a about b, 5 for b about a; field 1 again
 * lists bits). Shared bits give the pair's status; the one-way secret-child
 * bit, held by the parent, gives secret parents the family tree leaves out.
 */
function parseRelationships(rels: Uint8Array): {
  pairs: ParsedSavePair[];
  secretParents: { parent: string; child: string }[];
  /** Parents by the family bits (see FAMILY_BIT), adoptive ones included. */
  familyParents: { parent: string; child: string }[];
  /** Adoptive parents, by the adoption bits: `parent>child`. */
  adoptive: Set<string>;
} {
  const pairs: ParsedSavePair[] = [];
  const secretParents: { parent: string; child: string }[] = [];
  const familyParents: { parent: string; child: string }[] = [];
  const adoptive = new Set<string>();
  for (const rec of decodeFields(rels)) {
    if (rec.field !== 1 || !rec.bytes) continue;
    const fs = decodeFields(rec.bytes);
    const a = fs.find((f) => f.field === 1 && f.wire === 0)?.int;
    const b = fs.find((f) => f.field === 2 && f.wire === 0)?.int;
    if (!a || !b || a === b) continue;
    const bitsOf = (n: number) => {
      const part = fs.find((f) => f.field === n)?.bytes;
      return new Set(part ? varints(decodeFields(part), 1) : []);
    };
    const tags = pairTagsFromBits(bitsOf(3));
    if (tags.length) pairs.push({ a: idStr(a), b: idStr(b), tags });
    if (bitsOf(4).has(REL_BIT.secretChild)) {
      secretParents.push({ parent: idStr(a), child: idStr(b) });
    }
    if (bitsOf(5).has(REL_BIT.secretChild)) {
      secretParents.push({ parent: idStr(b), child: idStr(a) });
    }
    const aAboutB = bitsOf(4);
    const bAboutA = bitsOf(5);
    if (aAboutB.has(FAMILY_BIT.child) || bAboutA.has(FAMILY_BIT.parent)) {
      familyParents.push({ parent: idStr(a), child: idStr(b) });
    }
    if (bAboutA.has(FAMILY_BIT.child) || aAboutB.has(FAMILY_BIT.parent)) {
      familyParents.push({ parent: idStr(b), child: idStr(a) });
    }
    if (aAboutB.has(FAMILY_BIT.adoptedChild) || bAboutA.has(FAMILY_BIT.adoptiveParent)) {
      adoptive.add(`${idStr(a)}>${idStr(b)}`);
    }
    if (bAboutA.has(FAMILY_BIT.adoptedChild) || aAboutB.has(FAMILY_BIT.adoptiveParent)) {
      adoptive.add(`${idStr(b)}>${idStr(a)}`);
    }
  }
  return { pairs, secretParents, familyParents, adoptive };
}

/** The couple link a romantic status calls for (see withStatusCouples). */
const STATUS_COUPLE: [PairTag, SaveRelType][] = [
  ['married', 'marriage'],
  ['engaged', 'romance'],
  ['partners', 'romance'],
  ['divorced', 'divorced'],
];

/**
 * Couple links the relationship statuses have and the tree does not. The
 * family tree records marriages and partners, but not engagements: Darrel
 * Charm and Emilia Ernest, engaged when a game starts, had no link at all.
 * A pair the tree already links keeps its link.
 */
function withStatusCouples(rels: ParsedSaveRel[], pairs: ParsedSavePair[]): ParsedSaveRel[] {
  const linked = new Set(
    rels.filter((r) => r.type !== 'parent').map((r) => [r.a, r.b].sort().join('|')),
  );
  const out = [...rels];
  for (const p of pairs) {
    const key = [p.a, p.b].sort().join('|');
    if (linked.has(key)) continue;
    const type = STATUS_COUPLE.find(([tag]) => p.tags.includes(tag))?.[1];
    if (!type) continue;
    linked.add(key);
    out.push({ a: p.a, b: p.b, type });
  }
  return out;
}

/**
 * Adoptions: parent links the family bits have and the tree does not, and
 * every parent link the adoption bits mark (`adoptive`, `parent>child`),
 * which the tree may list as an ordinary parent.
 */
function withAdoptions(
  rels: ParsedSaveRel[],
  familyParents: { parent: string; child: string }[],
  adoptive: ReadonlySet<string> = new Set(),
): ParsedSaveRel[] {
  const known = new Set(rels.filter((r) => r.type === 'parent').map((r) => `${r.a}>${r.b}`));
  const out = rels.map((r) =>
    r.type === 'parent' && adoptive.has(`${r.a}>${r.b}`) ? { ...r, adopted: true as const } : r,
  );
  for (const { parent, child } of familyParents) {
    const key = `${parent}>${child}`;
    if (known.has(key)) continue;
    known.add(key);
    out.push({ a: parent, b: child, type: 'parent', adopted: true });
  }
  return out;
}

function idField(fields: ReturnType<typeof decodeFields>, n: number): string {
  const f = fields.find((x) => x.field === n && (x.wire === 0 || x.wire === 1));
  return f && f.int > 0n ? idStr(f.int) : '';
}

/**
 * Each world's id in a save (field 4 of its world record), with the name the
 * game gives it in English. The id is the game's own and the same in every
 * save, while the name (field 3) is written in the game's language, and
 * some world records have none. Read from two separate games (Slot 6 and
 * Slot 8). Worlds missing here are known by their lots, or by name.
 */
const SAVE_WORLD_NAMES: Readonly<Record<number, string>> = {
  8086: 'Willow Creek',
  15740: 'Oasis Springs',
  47880: 'Sylvan Glade',
  47902: 'Forgotten Grotto',
  65983: 'Granite Falls',
  72179: 'Office Site',
  72479: 'Office Site',
  72480: 'Magnolia Promenade',
  88224: 'Office Site',
  93517: 'Newcrest',
  99995: 'Windenburg',
  117425: 'San Myshuno',
  146196: 'Forgotten Hollow',
  160112: 'Brindleton Bay',
  176583: 'Selvadorada',
  197663: 'Del Sol Valley',
  208768: 'StrangerVille',
  216823: 'Sulani',
  221598: 'Britechester',
  222656: 'Glimmerbrook',
  230656: 'The Magic Realm',
  235805: 'Evergreen Harbor',
  246370: 'Mt. Komorebi',
  263602: 'Henford-on-Bagley',
  287506: 'Tartosa',
  290968: 'Copperdale',
  310555: 'Moonwood Mill',
  326726: 'San Sequoia',
  329915: 'Chestnut Ridge',
  359471: 'Tomarang',
  395690: 'Ciudad Enamorada',
  415482: 'Ravenwood',
  417419: 'Nordhaven',
  455807: 'Innisgreen',
  474272: 'Gibbi Point',
  487001: 'Ondarion',
};

/**
 * A save's world, by the name the board knows it by: first its id, then
 * the lots the game puts in it, and only then the name the save stores.
 * A game in another language stores "Willow Creek" in that language, so
 * the name alone would leave every household in no world.
 */
export function saveWorldName(
  id: number,
  stored: string,
  lotHashes: Iterable<number>,
): { name: string; by: SaveWorldRecord['by'] } {
  const known = SAVE_WORLD_NAMES[id];
  if (known) return { name: known, by: 'id' };
  const byLots = worldOfLotHashes(lotHashes);
  if (byLots) return { name: byLots, by: 'lots' };
  return { name: stored.trim(), by: 'name' };
}

/**
 * Where each household lives. Lot records sit under SaveGameData field 4
 * (world): field 4 is the world's id, field 3 its name in the game's
 * language, each nested field 5 a lot with its zone id (2), its id (5) and
 * owner (4, whose field 3 is the household id). Household records (field 5)
 * name their home zone. A household with no home lot (an unhoused townie)
 * is left out. The world is named by saveWorldName.
 */
function parseWorldIndex(saveGame: Uint8Array): {
  householdWorld: Record<string, string>;
  householdName: Record<string, string>;
  /** Household id → its home lot's id and name (field 5 and 3 of the lot). */
  householdLot: Record<string, NonNullable<ParsedSaveSim['lot']>>;
  /** Households the save lists with no home lot. */
  unhoused: Set<string>;
  worlds: string[];
  lotZones: SaveLotZone[];
  /** Counts and each world record, with no names, for the problem report. */
  read: Omit<SaveReadInfo, 'sims'>;
} {
  const zoneWorld = new Map<string, string>();
  const zoneLot = new Map<string, NonNullable<ParsedSaveSim['lot']>>();
  const ownerWorld = new Map<string, string>();
  const zoneDetails = new Map<string, ReturnType<typeof decodeFields>>();
  const lotZones: SaveLotZone[] = [];
  const homeZone = new Map<string, string>();
  const householdName: Record<string, string> = {};
  const listed = new Set<string>();
  const worlds = new Set<string>();
  const records: (SaveWorldRecord & { zones: Set<string> })[] = [];
  for (const rec of decodeFields(saveGame)) {
    if (!rec.bytes) continue;
    // ZoneData also exists for empty units. The world record often only
    // stores the name when a household is on the lot.
    if (rec.field === 7) {
      const fields = decodeFields(rec.bytes);
      const zone = idField(fields, 1);
      if (zone) zoneDetails.set(zone, fields);
      continue;
    }
    if (rec.field === 5) {
      const fields = decodeFields(rec.bytes);
      const id = idField(fields, HOUSEHOLD.id);
      if (!id) continue;
      listed.add(id);
      const home = idField(fields, HOUSEHOLD.homeZone);
      if (home) homeZone.set(id, home);
      const name = utf8(fields.find((f) => f.field === HOUSEHOLD.name && f.bytes)?.bytes ?? null);
      if (name) householdName[id] = readableHouseholdName(name);
      continue;
    }
    if (rec.field !== 4) continue;
    const fields = decodeFields(rec.bytes);
    let stored = '';
    let id = 0;
    for (const f of fields) {
      if (f.field === 3 && f.bytes) stored = utf8(f.bytes) ?? '';
      if (f.field === 4 && !f.bytes) id = Number(f.int);
    }
    const lots = fields.filter((f) => f.field === 5 && f.bytes).map((f) => decodeFields(f.bytes!));
    const lotHashes = lots.flatMap((lot) => {
      const hash = lot.find((x) => x.field === 5 && !x.bytes)?.int;
      return hash ? [Number(hash)] : [];
    });
    const found = saveWorldName(id, stored, lotHashes);
    // A region inside another world (the Magic Realm, in Glimmerbrook) is that world.
    const world = homeWorld(found.name);
    const record = { id, stored: stored.trim(), world, by: found.by, lots: lots.length, homes: 0, zones: new Set<string>() };
    records.push(record);
    if (!world) continue;
    worlds.add(world);
    for (const lot of lots) {
      const zone = idField(lot, 2);
      if (zone) record.zones.add(zone);
      if (zone) zoneWorld.set(zone, world);
      const hash = lot.find((x) => x.field === 5 && !x.bytes)?.int;
      if (zone && hash) {
        const name = utf8(lot.find((x) => x.field === 3 && x.bytes)?.bytes ?? null)?.trim();
        zoneLot.set(zone, { hash: Number(hash), zone, ...(name ? { name } : {}) });
        const venue = lot.find((x) => x.field === 7 && !x.bytes)?.int;
        if (venue) lotZones.push({ world, hash: Number(hash), zone, venue: Number(venue), ...(name ? { name } : {}) });
      }
      const owner = lot.find((x) => x.field === 4 && x.bytes)?.bytes;
      const household = owner ? idField(decodeFields(owner), 3) : '';
      if (household) ownerWorld.set(household, world);
    }
  }
  const householdWorld: Record<string, string> = {};
  const householdLot: Record<string, NonNullable<ParsedSaveSim['lot']>> = {};
  for (const [id, world] of ownerWorld) householdWorld[id] = world;
  for (const [id, zone] of homeZone) {
    const world = zoneWorld.get(zone);
    if (world) householdWorld[id] = world;
    const lot = zoneLot.get(zone);
    if (lot) householdLot[id] = lot;
  }
  const occupied = new Set(homeZone.values());
  for (const lot of lotZones) {
    const details = zoneDetails.get(lot.zone);
    if (details) {
      const name = utf8(details.find((f) => f.field === 2)?.bytes ?? null)?.trim();
      if (name) lot.name = name;
      const number = (field: number) => Number(details.find((f) => f.field === field && f.wire === 0)?.int ?? -1n);
      const listing = number(18);
      // Rental listing IDs start at 300 for the shared zone, then 301
      // for the first unit. The original lot's zone can become Unit 1.
      if (lot.venue === RESIDENTIAL_RENTAL_VENUE && listing >= 300) lot.unit = listing - 300;
      const beds = number(16);
      const baths = number(17);
      if (beds >= 0) lot.beds = beds;
      if (baths >= 0) lot.baths = baths;
    }
    if (occupied.has(lot.zone)) lot.occupied = true;
  }
  const unhoused = new Set([...listed].filter((id) => !homeZone.has(id) && !ownerWorld.has(id)));
  for (const zone of homeZone.values()) {
    const record = records.find((r) => r.zones.has(zone));
    if (record) record.homes += 1;
  }
  return {
    householdWorld,
    householdName,
    householdLot,
    unhoused,
    worlds: [...worlds].sort((a, b) => a.localeCompare(b)),
    lotZones,
    read: {
      households: listed.size,
      unhoused: unhoused.size,
      worlds: records.map(({ zones: _zones, ...r }) => r),
    },
  };
}

/**
 * Dynasties (Royalty & Legacy) are gameplay field 60: one record (1) per
 * dynasty with its id (1), its name (2), its head's sim id (4) and its heir's (5, 0 when
 * there is none), and each member (6) as a sim id (1) and a flag (6) the
 * game sets on outcasts. A member's field 4 is the order they joined, not a
 * rank: Marilla Cuthbert heads her dynasty as its third. Read from a save
 * with 34 dynasties on 2026-11-06, where the flag was on Virgilio Capp and
 * Johnny Zest (in the Landgraabs') alone. An outcast is never the heir.
 */
type DynastyPlace = { dynasty: string; dynastyId: string; role?: DynastyRole };

/** The dynasty record's tracker (field 12, its id in 12.1) of its perk points (12.2) and perks (12.3). */
const PERK_TRACKER = 294913n;

/** A float a field stores (wire 5), or undefined. */
function floatField(fields: ReturnType<typeof decodeFields>, n: number): number | undefined {
  const f = fields.find((x) => x.field === n && x.wire === 5);
  if (!f) return undefined;
  const v = new DataView(new Uint32Array([Number(f.int)]).buffer).getFloat32(0, true);
  return Number.isFinite(v) ? v : undefined;
}

/**
 * Each dynasty's standing, by dynasty id, with its crest (fields 11 and 3,
 * read 2026-11-28: the Goths' red shield and rose) and description (10).
 * Its prestige is the record's field
 * 13, a float: the points the game shows as Prestige Level 0 to 10 (32,100
 * for a dynasty cheated to the top, exactly 16,100 for one set to Level 7).
 * One of field 12's trackers (id 294913) holds the perk points left to
 * spend in 12.2 and lists the active Dynasty Perks in 12.3: on 2026-11-20
 * the Thebes had 0 perk points and 19 entries after spending 525 points,
 * and the game showed "Active Perks: 19 / 31, Perk Points: 0". Boards
 * before then called the perk points prestige.
 */
function parseDynastyStanding(gameplay: Uint8Array | null): Record<string, DynastyStanding> | null {
  const list = gameplay ? firstBytes(gameplay, 60) : null;
  if (!list) return null;
  const out: Record<string, DynastyStanding> = {};
  for (const rec of decodeFields(list)) {
    if (rec.field !== 1 || !rec.bytes) continue;
    const fields = decodeFields(rec.bytes);
    const id = idField(fields, 1);
    if (!id) continue;
    const standing: DynastyStanding = {};
    const prestige = floatField(fields, 13);
    if (prestige !== undefined) standing.prestige = prestige;
    // The crest: field 11 the shield, field 3 the emblem, each a picture key {1 type, 2 group, 3 instance}.
    const picture = (n: number) => {
      const key = fields.find((x) => x.field === n && x.bytes)?.bytes;
      const inst = key ? decodeFields(key).find((x) => x.field === 3 && x.wire === 0)?.int : undefined;
      return inst ? inst.toString() : undefined;
    };
    const shield = picture(11);
    const emblem = picture(3);
    if (shield || emblem) standing.crest = { ...(shield ? { shield } : {}), ...(emblem ? { emblem } : {}) };
    const description = utf8(fields.find((x) => x.field === 10 && x.bytes)?.bytes ?? null)?.trim();
    if (description) standing.description = description;
    for (const f of fields) {
      if (f.field !== 12 || !f.bytes) continue;
      const t = decodeFields(f.bytes);
      if (t.find((x) => x.field === 1 && x.wire === 0)?.int !== PERK_TRACKER) continue;
      const v = t.find((x) => x.field === 2 && x.wire === 0)?.int;
      // A value left out is the format's 0.
      standing.perkPoints = v === undefined ? 0 : Number(v);
      standing.perks = t.filter((x) => x.field === 3 && x.bytes).length;
    }
    if (Object.keys(standing).length) out[id] = standing;
  }
  return out;
}

function parseDynasties(gameplay: Uint8Array | null): Map<string, DynastyPlace> | null {
  const list = gameplay ? firstBytes(gameplay, 60) : null;
  if (!list) return null;
  const out = new Map<string, DynastyPlace>();
  for (const rec of decodeFields(list)) {
    if (rec.field !== 1 || !rec.bytes) continue;
    const fields = decodeFields(rec.bytes);
    const dynastyId = idField(fields, 1);
    const dynasty = (utf8(fields.find((f) => f.field === 2 && f.bytes)?.bytes ?? null) ?? '').trim();
    const head = idField(fields, 4);
    const heir = idField(fields, 5);
    for (const m of fields) {
      if (m.field !== 6 || !m.bytes) continue;
      const member = decodeFields(m.bytes);
      const id = idField(member, 1);
      if (!id) continue;
      const outcast = member.some((f) => f.field === 6 && f.wire === 0 && f.int === 1n);
      const role: DynastyRole | undefined =
        id === head ? 'head' : id === heir ? 'heir' : outcast ? 'outcast' : undefined;
      out.set(id, role ? { dynasty, dynastyId, role } : { dynasty, dynastyId });
    }
  }
  return out;
}

function gameplayData(saveGame: Uint8Array): Uint8Array | null {
  const slot = firstBytes(saveGame, 2);
  return slot ? firstBytes(slot, 8) : null;
}

function familyTreeGraph(gameplay: Uint8Array | null): Uint8Array | null {
  const tree = gameplay ? firstBytes(gameplay, 62) : null;
  return tree ? firstBytes(tree, 1) : null;
}

/**
 * Add secret parents and secret lovers to the family-tree rels. A secret
 * parent the tree already lists (a revealed secret is dropped by the game,
 * but be safe) is marked secret rather than added twice.
 */
function withSecrets(
  rels: ParsedSaveRel[],
  pairs: ParsedSavePair[],
  secretParents: { parent: string; child: string }[],
): ParsedSaveRel[] {
  const out = rels.map((r) => ({ ...r }));
  for (const { parent, child } of secretParents) {
    const known = out.find((r) => r.type === 'parent' && r.a === parent && r.b === child);
    if (known) known.secret = true;
    else out.push({ a: parent, b: child, type: 'parent', secret: true });
  }
  for (const p of pairs) {
    if (!p.tags.includes('secretLovers')) continue;
    const same = (r: ParsedSaveRel) =>
      r.type !== 'parent' && ((r.a === p.a && r.b === p.b) || (r.a === p.b && r.b === p.a));
    const known = out.find(same);
    if (known?.type === 'romance') known.secret = true;
    else if (!known) out.push({ a: p.a, b: p.b, type: 'romance', secret: true });
  }
  return out;
}

export function parseSaveGame(buf: Uint8Array): ParsedSave {
  const resources = readDbpf(buf);
  const sgd = resources.find((r) => r.type === SAVE_GAME_DATA_TYPE);
  if (!sgd) throw new Error('No Save Game Data in this file');
  const data = refpackDecompress(sgd.bytes);
  const sims: ParsedSaveSim[] = [];
  const seen = new Set<string>();
  for (const f of decodeFields(data)) {
    if (f.field !== 6 || !f.bytes) continue;
    const sim = parseSimBlob(f.bytes);
    if (!sim || seen.has(sim.saveSimId)) continue;
    seen.add(sim.saveSimId);
    sims.push(sim);
  }
  if (!sims.length) throw new Error('No sims found in this save');
  const { householdWorld, householdName, householdLot, unhoused, worlds, lotZones, read } = parseWorldIndex(data);
  for (const sim of sims) {
    const world = householdWorld[sim.householdId];
    if (world) sim.world = world;
    const lot = householdLot[sim.householdId];
    if (lot) sim.lot = lot;
    if (unhoused.has(sim.householdId)) sim.unhoused = true;
    // The household record's name is the game's; a sim's copy can be blank.
    const name = householdName[sim.householdId];
    if (name) sim.household = name;
  }
  const gameplay = gameplayData(data);
  const graph = familyTreeGraph(gameplay);
  const treeRels = graph ? parseTreeRels(graph) : [];
  const treeRelatives = graph ? parseTreeRelatives(graph, seen) : [];
  const relData = gameplay ? firstBytes(gameplay, 13) : null;
  const { pairs, secretParents, familyParents, adoptive } = relData
    ? parseRelationships(relData)
    : { pairs: [], secretParents: [], familyParents: [], adoptive: new Set<string>() };
  const rels = withSecrets(
    withStatusCouples(withAdoptions(treeRels, familyParents, adoptive), pairs),
    pairs,
    secretParents,
  );
  const relatives = inferTreeDeaths(treeRelatives, rels, sims);
  const dynasties = parseDynasties(gameplay);
  if (dynasties) {
    for (const sim of sims) {
      const d = dynasties.get(sim.saveSimId);
      if (!d) continue;
      if (d.dynasty) sim.dynasty = d.dynasty;
      if (d.dynastyId) sim.dynastyId = d.dynastyId;
      if (d.role) sim.dynastyRole = d.role;
    }
  }
  const game = parseGameInfo(data);
  const dynastyStanding = parseDynastyStanding(gameplay);
  return {
    sims,
    rels,
    householdWorld,
    worlds,
    ...(lotZones.length ? { lotZones } : {}),
    read: { sims: sims.length, ...read },
    pairs,
    relatives,
    ...(dynasties ? { dynasties: true as const } : {}),
    ...(dynastyStanding && Object.keys(dynastyStanding).length ? { dynastyStanding } : {}),
    ...(game ? { game } : {}),
  };
}
