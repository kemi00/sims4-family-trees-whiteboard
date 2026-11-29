import {
  GROWN_UP,
  TICKS_PER_DAY,
  daysFromBirth,
  daysUntilStage,
  everyoneAges,
  lifeView,
  paceOf,
  stageAfterDays,
  wholeDaysText,
} from './lifeClock.ts';
import { cardName, conflictText, isPlannedSim, type PlanConflict } from './plan.ts';
import { changesWorld, movesHousehold } from './householdMove.ts';
import { isUnhousedGid } from './unhoused.ts';
import { edgeSourceOf, fold, joinNotes, theHousehold, uKey } from './utils.ts';
import { ADDED_HOUSEHOLD, DECEASED_STATE } from './constants.ts';
import { dynastyKey, dynastyNames, dynastyPhrase } from './generations.ts';
import { catchUpText, planWindow, type PlanWindow } from './matchClock.ts';
import { aStage, agingClock, type AgingClock } from './forecast.ts';
import type { Edge, Group, HouseholdMove, PairStatus, SaveGameInfo, SimNode } from '../types/whiteboard.ts';
import { heirAfterReady } from './succession.ts';

/**
 * Your plan, household by household: what you can do today, what waits
 * and on whom, and what the game did instead. It reads only what the board
 * keeps (violet links, planned sims, ages from the last save import), so
 * the household brief, the badges on household tags and Up next always
 * agree. With only the active household aging, a household you aren't
 * playing can't change, so "waiting on the Dreamers" stays true until you
 * play them or import a newer save.
 */

const STAGES = ['Infant', 'Toddler', 'Child', 'Teen', 'Young Adult', 'Adult', 'Elder'];
const stageAt = (age: string) => STAGES.indexOf(age);

export type PlanState = 'ready' | 'waiting' | 'offPlan';

/**
 * What moves a wait along: playing the household (only the active one
 * ages), time (their household ages anyway), an age-up by hand (their
 * household never ages), or finding a sim the game doesn't have yet.
 */
export type WaitMove = 'play' | 'time' | 'ageUp' | 'find';

export type PlanWait = {
  /** The sim it waits on. */
  sim: string;
  /** notHead: an heir planned after them waits for them to be head. */
  why: 'notBorn' | 'tooYoung' | 'notInGame' | 'notHead';
  /** Their life stage now, for one too young. */
  now?: string;
  /** The stage the plan needs them at. */
  stage: string;
  /**
   * The household to play: where they live in the game (gameHomes), or for
   * a baby not born yet, where its parents live in the plan.
   */
  gid: string;
  move: WaitMove;
  /** Days to `stage` on the save's lifespan, from birth for a baby not born yet; null when unknown. */
  days: number | null;
};

export type PlanItem = {
  /** Stable key: `couple:<edge>`, `end:<edge>`, `baby:<parents>`, `find:<sim>`, `role:<sim>`, `heir:<sim>`, `move:<move>`, `off:<edge>`. */
  id: string;
  kind: 'couple' | 'baby' | 'find' | 'role' | 'move' | 'offPlan';
  state: PlanState;
  /** "Marry Lysander Capp and Spare Munch". */
  text: string;
  /** Who it is about, for highlighting. */
  sims: string[];
  /** Every household with a sim in it. */
  gids: string[];
  /** Why it is waiting; empty when ready. */
  waits: PlanWait[];
  /** A caution that doesn't block it. */
  note?: string;
  /**
   * For a couple or a baby: whether the two will both be grown up while one
   * who can carry a baby is still not an Elder (the matchmaking clock).
   */
  window?: PlanWindow;
  /** Your note on the link or move behind it: why you planned it. */
  yourNote?: string;
  /** A whole household moving in with another: the households (its money goes along). */
  joins?: { from: string; to: string };
  /** Waiting on one of two to grow up: where the other will be in life by then. */
  then?: PlanThen;
  /** The same, drawn: both of them on one track of days, when they age on the same days. */
  track?: PlanTrack;
  /** One sim moving between households: from where, to where (world, when it changes). */
  moving?: { sim: string; from?: MovePlace; to: MovePlace };
};

export type MovePlace = { gid: string; hh: string; world?: string };

/** A sim's life stages on a plan's track, in days from today. */
export type TrackLane = { sim: string; segs: { stage: string; from: number; to: number }[] };

/**
 * Two sims' lives side by side on the days ahead (user, Nov 29): when the
 * plan can happen, and when the one who could carry turns Elder.
 */
export type PlanTrack = {
  /** Days the track shows, from today. */
  days: number;
  lanes: TrackLane[];
  /** The day the one waited on reaches the stage the plan needs. */
  ready: number;
  /** The day the one who could carry turns Elder: the end of the window for babies. */
  elder?: { sim: string; day: number };
};

/**
 * Where the other of two will be in life once the one a plan waits on is
 * grown (user, Nov 29): "When Alexander Goth is a Young Adult, Beatrice
 * Capp will be an Adult, 17 days from Elder."
 */
export type PlanThen = {
  /** The one the plan waits on, and the stage it waits for. */
  waiter: string;
  stage: string;
  /** The other one, and the household they age in. */
  sim: string;
  gid: string;
  /**
   * along: they age on the same days as the one waited on; apart: only on
   * days you play their own household; still: their household isn't aging.
   */
  clock: 'along' | 'apart' | 'still';
  /** Their stage now, and after as many days of aging as the wait. */
  now: string;
  at: string;
  /** Aging along: the days from then to their next stage; none for an elder. */
  next?: { stage: string; days: number };
};

/** `{ yourNote }` to spread into an item, or nothing. */
const noted = (note: string | undefined): { yourNote?: string } => (note ? { yourNote: note } : {});

const uniq = <T,>(xs: T[]): T[] => [...new Set(xs)];

/** "Elsa", "Elsa and Joaquin", "Elsa, Joaquin and 2 more". */
function listText(names: string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

/** Each sim's moves no save has shown done yet, oldest first. */
function pendingMoves(moves: HouseholdMove[] | undefined): Map<string, HouseholdMove[]> {
  const out = new Map<string, HouseholdMove[]>();
  for (const m of moves ?? []) if (!m.done) out.set(m.simId, [...(out.get(m.simId) ?? []), m]);
  for (const list of out.values()) list.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  return out;
}

/**
 * Where sims live in the game when the board has them somewhere else: the
 * household they were in before the moves planned since. A save marks a
 * sim's moves done together, so the pending ones are one chain: Elsa
 * Bjergsen, moved on the board from Bjergsen to Bro and then to Le Chien,
 * is still in Bjergsen. Planned sims aren't in the game, so they have none.
 */
export function gameHomes(nodes: SimNode[], moves: HouseholdMove[] | undefined): Map<string, string> {
  const out = new Map<string, string>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const [id, list] of pendingMoves(moves)) {
    const n = byId.get(id);
    const first = list[0]!;
    const last = list[list.length - 1]!;
    if (!n || isPlannedSim(n) || n.gid !== last.toGid || first.fromHh === ADDED_HOUSEHOLD || first.fromGid === n.gid) continue;
    out.set(id, first.fromGid);
  }
  return out;
}

/**
 * Households on the board the game doesn't have yet: no sim lives in them
 * there, because everyone the board puts in them still has to move in (Le
 * Chien, until Elsa and Joaquin do). Each maps to those sims. A household
 * of planned sims alone isn't one: finding or creating them makes it.
 */
export function householdsNotInGame(nodes: SimNode[], moves: HouseholdMove[] | undefined): Map<string, string[]> {
  const home = gameHomes(nodes, moves);
  const real = nodes.filter((n) => !isPlannedSim(n) && n.state !== DECEASED_STATE && !isUnhousedGid(n.gid));
  const inGame = new Set(real.map((n) => home.get(n.id) ?? n.gid));
  const out = new Map<string, string[]>();
  for (const n of real) if (!inGame.has(n.gid)) out.set(n.gid, [...(out.get(n.gid) ?? []), n.id]);
  return out;
}

/** "Heir Romeo", "Heir Romeo and Spare Romeo", "3 babies". */
function babiesText(kids: SimNode[]): string {
  if (kids.length > 2) return `${kids.length} babies`;
  return kids.map(cardName).join(' and ');
}

/** What a sim's wait is counted from: where they age, and the plan's babies. */
export type WaitContext = {
  saveGame: SaveGameInfo | null | undefined;
  /** A planned sim with parents on the board: a child not born or adopted yet. */
  plannedChild: (n: SimNode) => boolean;
  /** The household the game has them in, which a move planned on the board hasn't changed yet. */
  gameGid: (n: SimNode) => string;
  /** Where a planned baby is born: where its parents live in the plan. */
  birthGid: (n: SimNode) => string;
};

/** The context householdPlans counts waits in, for anywhere else that says when. */
export function waitContext(
  nodes: readonly SimNode[],
  edges: readonly Edge[],
  saveGame: SaveGameInfo | null | undefined,
  moves?: HouseholdMove[],
): WaitContext {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parentsOf = new Map<string, string[]>();
  for (const e of edges) if (e.type === 'parent') parentsOf.set(e.b, [...(parentsOf.get(e.b) ?? []), e.a]);
  const home = gameHomes([...nodes], moves);
  /**
   * Where a planned baby is born: where its parents live in the plan, not
   * the household it is planned to live in later (Planned (2) Romeo, born
   * to the Romeos in Bro to marry into Le Chien). Parents apart on the
   * board: where most of them are, else where the baby is planned.
   */
  const birthGid = (kid: SimNode): string => {
    const gids = (parentsOf.get(kid.id) ?? []).map((id) => byId.get(id)?.gid).filter((g): g is string => !!g);
    if (!gids.length) return kid.gid;
    const count = (g: string) => gids.filter((x) => x === g).length;
    const most = Math.max(...gids.map(count));
    const top = gids.filter((g) => count(g) === most);
    return top.includes(kid.gid) ? kid.gid : top[0]!;
  };
  return {
    saveGame,
    plannedChild: (n) => isPlannedSim(n) && (parentsOf.get(n.id)?.length ?? 0) > 0,
    gameGid: (n) => home.get(n.id) ?? n.gid,
    birthGid,
  };
}

/**
 * What moves a wait along: time when their household ages anyway, an
 * age-up by hand when it never does, playing it otherwise.
 */
function moveOf(gid: string, life: SimNode['life'], saveGame: SaveGameInfo | null | undefined): WaitMove {
  if (life && !life.frozen) return 'time';
  if (!life && saveGame && everyoneAges(saveGame)) return 'time';
  if (life?.frozen === 'played' || isUnhousedGid(gid)) return 'ageUp';
  return 'play';
}

/**
 * What `n` still needs before reaching `stage`, or null when nothing:
 * growing up (how long, and what moves it along), a birth first for a
 * baby not born yet, or being found for a planned sim the game lacks.
 */
export function stageWait(n: SimNode, stage: string, ctx: WaitContext): PlanWait | null {
  const lifespan = paceOf(ctx.saveGame);
  if (isPlannedSim(n)) {
    return ctx.plannedChild(n)
      ? { sim: n.id, why: 'notBorn', stage, gid: ctx.birthGid(n), move: 'play', days: daysFromBirth(stage, lifespan) }
      : { sim: n.id, why: 'notInGame', stage, gid: n.gid, move: 'find', days: null };
  }
  const at = stageAt(n.age);
  if (at < 0 || at >= stageAt(stage)) return null;
  const life = n.life && n.life.stage === n.age ? n.life : undefined;
  const days = life ? daysUntilStage(life.stage, life.stageDays, stage, lifespan, life.newborn) : null;
  const gid = ctx.gameGid(n);
  return { sim: n.id, why: 'tooYoung', now: n.age, stage, gid, move: moveOf(gid, life, ctx.saveGame), days };
}

/**
 * How long until a wait is over, as it ends a sentence: "in 10 days of
 * playing the Goth household", "in 10 days", or what has to happen first.
 * Null for a wait that isn't about time (a sim to find, a head to wait for).
 */
function inTime(w: PlanWait, hhOf: (gid: string) => string): string | null {
  const hh = hhOf(w.gid);
  // The plan panel says which household to play for the birth (waitText).
  if (w.why === 'notBorn') return w.days === null ? 'after the birth' : `about ${wholeDaysText(w.days)} after the birth`;
  if (w.why !== 'tooYoung') return null;
  if (w.move === 'ageUp') return `once you age them up in the game: ${hh} isn’t aging`;
  if (w.move === 'time') return w.days === null ? 'in time' : `in ${wholeDaysText(w.days)}`;
  return w.days === null ? `once you play ${hh}` : `in ${wholeDaysText(w.days)} of playing ${hh}`;
}

/**
 * A wait on a sim's card, when picking them for a plan: "Young Adult in 10
 * days of playing the Goth household", "Not born yet: Young Adult about 24
 * days after the birth". Null when it isn't about time.
 */
export function whenLine(w: PlanWait | null, hhOf: (gid: string) => string): string | null {
  if (!w) return null;
  const t = inTime(w, hhOf);
  if (!t) return null;
  return w.why === 'notBorn' ? `Not born yet: ${w.stage} ${t}` : `${w.stage} ${t}`;
}

/**
 * When a plan for these sims can happen, as a sentence after "Planned":
 * "Ready when Cassandra is a Young Adult: in 10 days of playing the Goth
 * household." Empty when nothing waits on time.
 */
export function readyWhen(waits: { name: string; w: PlanWait | null }[], hhOf: (gid: string) => string): string {
  const timed = waits
    .map((x) => ({ name: x.name, w: x.w, t: x.w ? inTime(x.w, hhOf) : null }))
    .filter((x): x is { name: string; w: PlanWait; t: string } => !!x.w && !!x.t);
  if (!timed.length) return '';
  const stage = timed[0]!.w.stage;
  if (timed.length === 1) {
    const x = timed[0]!;
    return x.w.why === 'notBorn'
      ? `Ready when ${x.name} is born and a ${stage}: ${x.t}.`
      : `Ready when ${x.name} is a ${stage}: ${x.t}.`;
  }
  const names = `${timed.slice(0, -1).map((x) => x.name).join(', ')} and ${timed[timed.length - 1]!.name}`;
  return `Ready when ${names} are ${stage}s: ${timed.map((x) => `${x.name} ${x.t}`).join(', ')}.`;
}

/**
 * Where `p` will be in life when `w`, the wait on `waiter`, is over, or
 * undefined when the board can't tell: no save facts for them, or no
 * count of days for the wait. Counted on the days that age each of them,
 * as the matchmaking clock is.
 */
function partnerThen(
  waiter: SimNode,
  p: SimNode,
  w: PlanWait,
  game: SaveGameInfo,
  homeOf: (n: SimNode) => string,
): PlanThen | undefined {
  const life = p.life && !p.species && p.life.stage === p.age ? p.life : null;
  if (!life || w.days === null) return undefined;
  const gid = homeOf(p);
  const theirs = agingClock({ ...p, gid }, game);
  const its = agingClock({ ...waiter, gid: homeOf(waiter) }, game);
  if (theirs === 'unknown') return undefined;
  const pace = paceOf(game);
  /** Days aged since the save's facts, for one who ages every day: the clock ran on. */
  const since = (n: SimNode, c: AgingClock) => (c === 'always' && n.life ? Math.max(0, (game.clock - n.life.at) / TICKS_PER_DAY) : 0);
  const wait = Math.max(0, w.days - since(waiter, its));
  const base = since(p, theirs);
  const after = (d: number) => stageAfterDays(life.stage, life.stageDays, base + d, pace, life.newborn);
  const now = after(0);
  const out = { waiter: waiter.id, stage: w.stage, sim: p.id, gid, now };
  if (theirs === 'never') return { ...out, clock: 'still', at: now };
  const own = (c: AgingClock) => c === 'played' || c === 'paused';
  const along = theirs === 'always' || (own(theirs) && own(its) && homeOf(waiter) === gid);
  const at = after(wait);
  if (!along) return { ...out, clock: 'apart', at };
  const nextStage = stageAt(at) >= 0 ? STAGES[stageAt(at) + 1] : undefined;
  const to = nextStage ? daysUntilStage(life.stage, life.stageDays, nextStage, pace, life.newborn) : null;
  return {
    ...out,
    clock: 'along',
    at,
    ...(nextStage && to !== null ? { next: { stage: nextStage, days: Math.max(0, to - base - wait) } } : {}),
  };
}

/** Days aged since the save's facts, for one who ages every day: the clock ran on. */
function sinceFacts(n: SimNode, game: SaveGameInfo, homeOf: (n: SimNode) => string): number {
  const c = agingClock({ ...n, gid: homeOf(n) }, game);
  return c === 'always' && n.life ? Math.max(0, (game.clock - n.life.at) / TICKS_PER_DAY) : 0;
}

/** `n`'s life stages from today up to `days` on, or null without save facts for them. */
function trackLane(n: SimNode, days: number, game: SaveGameInfo, homeOf: (n: SimNode) => string): TrackLane | null {
  const life = n.life && !n.species && n.life.stage === n.age ? n.life : null;
  if (!life) return null;
  const pace = paceOf(game);
  const since = sinceFacts(n, game, homeOf);
  const start = stageAfterDays(life.stage, life.stageDays, since, pace, life.newborn);
  let at = stageAt(start === 'Newborn' ? 'Infant' : start);
  if (at < 0) return null;
  const segs: TrackLane['segs'] = [];
  let from = 0;
  while (at < STAGES.length && from < days) {
    const next = STAGES[at + 1];
    const reach = next ? daysUntilStage(life.stage, life.stageDays, next, pace, life.newborn) : null;
    const to = reach === null ? days : Math.min(days, Math.max(from, reach - since));
    if (to > from) segs.push({ stage: STAGES[at]!, from, to });
    if (reach === null || to >= days) break;
    from = to;
    at += 1;
  }
  return { sim: n.id, segs };
}

/**
 * The track for two waiting on one of them, `waiter`, to reach `w.stage`,
 * when they age on the same days; null when the board can't draw it.
 */
function planTrack(
  waiter: SimNode,
  other: SimNode,
  w: PlanWait,
  window: PlanWindow | null | undefined,
  game: SaveGameInfo,
  homeOf: (n: SimNode) => string,
  /** Who the plan names first: their lane goes on top. */
  first: string,
): PlanTrack | null {
  if (w.days === null) return null;
  const ready = Math.max(0, w.days - sinceFacts(waiter, game, homeOf));
  const closes = window && !window.elders ? window.closes : undefined;
  const elder = closes && (closes.id === waiter.id || closes.id === other.id) ? { sim: closes.id, day: closes.days } : undefined;
  const end = Math.max(ready, elder?.day ?? 0);
  const days = end + Math.max(2, end * 0.15);
  // In the order the plan names them.
  const lanes = (first === waiter.id ? [waiter, other] : [other, waiter]).map((n) => trackLane(n, days, game, homeOf));
  if (lanes.some((l) => !l?.segs.length)) return null;
  return { days, lanes: lanes as TrackLane[], ready, ...(elder ? { elder } : {}) };
}

/**
 * The other of two in a sentence: "When Alexander Goth is a Young Adult,
 * Beatrice Capp will be an Adult, 17 days from Elder."
 */
export function thenText(t: PlanThen, nameOf: (id: string) => string, hhOf: (gid: string) => string): string {
  const when = `When ${nameOf(t.waiter)} is ${aStage(t.stage)}, ${nameOf(t.sim)}`;
  if (t.clock === 'still') return `${when} will still be ${aStage(t.now)}: ${hhOf(t.gid)} isn’t aging.`;
  if (t.clock === 'apart') {
    return t.at === t.now
      ? `${when} will still be ${aStage(t.now)}.`
      : `${when} will be ${aStage(t.at)} if you play ${hhOf(t.gid)} as long, or still ${aStage(t.now)} if not.`;
  }
  const next = t.next ? `, ${wholeDaysText(t.next.days)} from ${t.next.stage}` : '';
  return `${when} will ${t.at === t.now ? 'still ' : ''}be ${aStage(t.at)}${next}.`;
}

/**
 * Every plan item on the board. `conflicts` are planConflicts(nodes,
 * edges), which the board works out anyway; their links and planned
 * children show only as off plan.
 */
export function householdPlans(opts: {
  nodes: SimNode[];
  edges: Edge[];
  conflicts: PlanConflict[];
  pairStatus?: PairStatus[];
  saveGame?: SaveGameInfo | null;
  /** Household moves made on the board; those no save has shown done are plans. */
  moves?: HouseholdMove[];
}): PlanItem[] {
  const { nodes, edges, conflicts, saveGame } = opts;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const name = (id: string) => {
    const n = byId.get(id);
    return n ? cardName(n) : id;
  };
  const tags = new Map((opts.pairStatus ?? []).map((p) => [uKey(p.a, p.b), p.tags]));
  const parentsOf = new Map<string, string[]>();
  for (const e of edges) if (e.type === 'parent') parentsOf.set(e.b, [...(parentsOf.get(e.b) ?? []), e.a]);
  const offLinks = new Set(conflicts.map((c) => c.edgeId));
  const edgeById = new Map(edges.map((e) => [e.id, e]));
  const offKids = new Set(conflicts.flatMap((c) => c.children));
  const living = (n: SimNode) => n.state !== DECEASED_STATE;
  const ctx = waitContext(nodes, edges, saveGame, opts.moves);
  const { plannedChild, gameGid, birthGid } = ctx;
  /** Where a sim ages for the matchmaking clock: a planned baby where it is born. */
  const homeOf = (n: SimNode) => (isPlannedSim(n) ? birthGid(n) : gameGid(n));

  /** What `n` still needs before reaching `stage`; null when nothing. */
  const waitOn = (n: SimNode, stage: string): PlanWait | null => stageWait(n, stage, ctx);

  /**
   * Two waiting on one of them to grow up: where the other will be by
   * then, and both on one track of days when they age on the same days.
   */
  const thenOf = (pair: SimNode[], waits: PlanWait[], window?: PlanWindow | null): { then?: PlanThen; track?: PlanTrack } => {
    const w = waits.length === 1 ? waits[0]! : null;
    if (pair.length !== 2 || !w || w.why !== 'tooYoung' || w.move === 'ageUp' || !saveGame) return {};
    const waiter = pair.find((p) => p.id === w.sim);
    const other = pair.find((p) => p.id !== w.sim);
    if (!waiter || !other || isPlannedSim(other)) return {};
    const then = partnerThen(waiter, other, w, saveGame, homeOf);
    if (!then) return {};
    const track = then.clock === 'along' ? planTrack(waiter, other, w, window, saveGame, homeOf, pair[0]!.id) : null;
    return { then, ...(track ? { track } : {}) };
  };

  const items: PlanItem[] = [];
  const inCouple = new Set<string>();

  for (const e of edges) {
    if ((e.type !== 'marriage' && e.type !== 'romance') || edgeSourceOf(e) !== 'planned' || offLinks.has(e.id)) continue;
    const a = byId.get(e.a);
    const b = byId.get(e.b);
    if (!a || !b || a.species || b.species || !living(a) || !living(b)) continue;
    // Two teens can date; anyone else waits to be a young adult.
    const young = (n: SimNode) => !isPlannedSim(n) && stageAt(n.age) >= 0 && stageAt(n.age) < stageAt(GROWN_UP);
    const stage = e.type === 'romance' && young(a) && young(b) ? 'Teen' : GROWN_UP;
    const waits = [waitOn(a, stage), waitOn(b, stage)].filter((w): w is PlanWait => !!w);
    const find = waits.filter((w) => w.move === 'find');
    const [A, B] = [cardName(a), cardName(b)];
    let text: string;
    if (find.length === 2) text = `Find or create ${A} and ${B}`;
    else if (find.length === 1) {
      const other = find[0]!.sim === a.id ? B : A;
      text = `Find or create ${name(find[0]!.sim)} ${e.type === 'marriage' ? 'to marry' : 'for'} ${other}`;
    } else if (e.type === 'marriage') {
      text = tags.get(uKey(a.id, b.id))?.includes('engaged') ? `${A} and ${B} are engaged: the wedding is next` : `Marry ${A} and ${B}`;
    } else text = e.secret ? `Make ${A} and ${B} secret lovers` : `Get ${A} and ${B} together`;
    inCouple.add(a.id).add(b.id);
    const window = find.length ? null : planWindow([a, b], saveGame, homeOf);
    items.push({
      id: `couple:${e.id}`,
      kind: 'couple',
      state: waits.some((w) => w.move !== 'find') ? 'waiting' : 'ready',
      text,
      sims: [a.id, b.id],
      gids: uniq([a.gid, b.gid]),
      waits,
      ...(window ? { window } : {}),
      ...thenOf([a, b], waits, window),
      ...noted(e.note),
    });
  }

  /** A planned child coming by adoption: planned as one, or every parent link to them adopted. */
  const adoptedKid = (n: SimNode) => {
    if (n.arrives) return n.arrives === 'adopted';
    const links = edges.filter((e) => e.type === 'parent' && e.b === n.id);
    return links.length > 0 && links.every((e) => e.adopted);
  };
  const litters = new Map<string, { parents: string[]; kids: SimNode[]; adopted: boolean }>();
  for (const n of nodes) {
    if (!plannedChild(n) || offKids.has(n.id)) continue;
    const parents = uniq(parentsOf.get(n.id) ?? []).sort();
    const adopted = adoptedKid(n);
    // Born and adopted children of the same parents are two plans.
    const key = adopted ? `${parents.join('|')}|adopted` : parents.join('|');
    litters.set(key, { parents, kids: [...(litters.get(key)?.kids ?? []), n], adopted });
  }
  for (const [key, { parents: ids, kids, adopted }] of litters) {
    const parents = ids.map((id) => byId.get(id)).filter((p): p is SimNode => !!p);
    if (!parents.length) continue;
    const who = parents.map(cardName).join(' ＋ ');
    const kidIds = new Set(kids.map((k) => k.id));
    // The notes on the links to the babies: on a child, both parents' links share one.
    const babyNotes = edges.filter((e) => e.type === 'parent' && kidIds.has(e.b) && ids.includes(e.a)).map((e) => e.note);
    const base = {
      id: `baby:${key}`,
      kind: 'baby' as const,
      sims: [...parents.map((p) => p.id), ...kids.map((k) => k.id)],
      gids: uniq([...kids.map((k) => k.gid), ...parents.map((p) => p.gid)]),
      ...noted(joinNotes(...babyNotes)),
    };
    const dead = parents.find((p) => !living(p));
    if (dead) {
      items.push({ ...base, state: 'offPlan', text: `${cardName(dead)} has passed away, so ${babiesText(kids)} can’t come`, waits: [] });
      continue;
    }
    const waits = parents.map((p) => waitOn(p, GROWN_UP)).filter((w): w is PlanWait => !!w);
    if (adopted) {
      // Adopting waits only for the adopters to grow up: no clock to Elder, elders adopt too.
      const names = parents.map(cardName);
      const by = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]!;
      items.push({
        ...base,
        state: waits.length ? 'waiting' : 'ready',
        text: `${by} ${parents.length > 1 ? 'adopt' : 'adopts'} ${babiesText(kids)}`,
        waits,
        ...thenOf(parents, waits),
      });
      continue;
    }
    const findParent = parents.some((p) => isPlannedSim(p) && !plannedChild(p));
    const window = findParent ? null : planWindow(parents, saveGame, homeOf);
    items.push({
      ...base,
      state: waits.length ? 'waiting' : 'ready',
      text: `${who}: ${babiesText(kids)}`,
      waits,
      ...(window ? { window } : {}),
      ...thenOf(parents, waits, window),
    });
  }

  for (const n of nodes) {
    if (!isPlannedSim(n) || plannedChild(n) || inCouple.has(n.id) || !living(n)) continue;
    items.push({
      id: `find:${n.id}`,
      kind: 'find',
      state: 'ready',
      text: `Find or create ${cardName(n)}`,
      sims: [n.id],
      gids: [n.gid],
      waits: [],
    });
  }

  // A dynasty or role planned on the board: done in the game's dynasty
  // panel once the sim is in the game.
  const gameMember = new Set(
    nodes.filter((x) => x.dynasty && x.dynastyPlan !== 'member').map((x) => dynastyKey(x)!),
  );
  // Two of one name are told apart by their founder: "the Scott dynasty (Travis’s line)".
  const dynastyName = dynastyNames(nodes);
  for (const n of nodes) {
    if (!n.dynastyPlan || n.species || !living(n)) continue;
    const name = cardName(n);
    const key = dynastyKey(n) ?? '';
    const known = dynastyName.get(key);
    const the = known ? `the ${dynastyPhrase(known)}` : n.dynasty ? `the ${n.dynasty} dynasty` : 'a dynasty';
    // A head of a dynasty the game doesn't have yet: they start it.
    const starts = n.dynastyPlan === 'member' && n.dynastyRole === 'head' && !gameMember.has(key);
    let text: string;
    if (n.dynastyPlan === 'none') text = `Take ${name} out of ${the}`;
    else if (starts) {
      text = `Start ${the} with ${name} as its head`;
    } else if (n.dynastyRole === 'outcast') text = `Declare ${name} an outcast of ${the}`;
    else if (n.dynastyRole) text = `Make ${name} ${n.dynastyRole} of ${the}`;
    else if (n.dynastyPlan === 'member') text = `Bring ${name} into ${the}`;
    else text = `Leave ${name} without a role in ${the}`;
    const waits: PlanWait[] = [];
    // In the game only a young adult or older can start a dynasty: a teen
    // waits to grow up, and a planned baby to be born and then grow up.
    const tooYoung = starts ? waitOn(n, GROWN_UP) : null;
    if (tooYoung) waits.push(tooYoung);
    else if (isPlannedSim(n)) {
      waits.push(
        plannedChild(n)
          ? { sim: n.id, why: 'notBorn', stage: '', gid: birthGid(n), move: 'play', days: null }
          : { sim: n.id, why: 'notInGame', stage: '', gid: n.gid, move: 'find', days: null },
      );
    }
    items.push({
      id: `role:${n.id}`,
      kind: 'role',
      state: waits.length ? 'waiting' : 'ready',
      text,
      sims: [n.id],
      gids: [n.gid],
      waits,
      ...(tooYoung
        ? { note: 'In the game, only a young adult or older can start a dynasty.' }
        : n.dynastyPlan === 'member' && n.dynastyRole && !isPlannedSim(n) && gameMember.has(key)
          ? { note: `Not in ${the} in your save yet.` }
          : {}),
    });
  }

  // An heir planned after another: made heir in the game once that sim is
  // head. A save that shows them head turns it into a planned heir, above.
  for (const n of nodes) {
    if (!n.heirAfter || n.species || !living(n) || n.dynastyPlan === 'none') continue;
    const before = byId.get(n.heirAfter);
    if (!before) continue;
    const known = dynastyName.get(dynastyKey(n) ?? '');
    const the = known ? `the ${dynastyPhrase(known)}` : n.dynasty ? `the ${n.dynasty} dynasty` : 'their dynasty';
    const waits: PlanWait[] = [];
    if (!heirAfterReady(n, before)) {
      waits.push({ sim: before.id, why: 'notHead', stage: '', gid: before.gid, move: 'play', days: null });
    }
    if (isPlannedSim(n)) {
      waits.push(
        plannedChild(n)
          ? { sim: n.id, why: 'notBorn', stage: '', gid: birthGid(n), move: 'play', days: null }
          : { sim: n.id, why: 'notInGame', stage: '', gid: n.gid, move: 'find', days: null },
      );
    }
    items.push({
      id: `heir:${n.id}`,
      kind: 'role',
      state: waits.length ? 'waiting' : 'ready',
      text: `Make ${cardName(n)} heir of ${the}`,
      sims: [n.id],
      gids: [n.gid],
      waits,
    });
  }

  // A sim moved to another household on the board, which no save shows yet.
  // Their moves are a story (into the Dreamer household, then back to
  // Darong), so what's to do is its next step, from where the game has them;
  // the rest follow once a save shows it done. A planned sim only lives
  // there in the plan: born or found, it will. A household that changes
  // worlds, its sims together, is one move in the game, and one line.
  const households = new Map<string, { step: HouseholdMove; sims: string[]; notes: (string | undefined)[]; then: string | undefined; joins: boolean }>();
  const pending = pendingMoves(opts.moves);
  /**
   * Every living sim the game has in `fromGid` moves on to `toGid` next:
   * the whole household moves, to a new home or in with another, one step
   * in the game (and its money goes along). Two or more of them, so one sim
   * isn't a household.
   */
  const joinsWhole = (step: HouseholdMove): boolean => {
    if (step.fromHh === ADDED_HOUSEHOLD) return false;
    const members = nodes.filter((n) => living(n) && !isPlannedSim(n) && gameGid(n) === step.fromGid);
    return members.length >= 2 && members.every((n) => pending.get(n.id)?.[0]?.toGid === step.toGid);
  };
  for (const [id, list] of pending) {
    const n = byId.get(id);
    const step = list[0]!;
    const last = list[list.length - 1]!;
    if (!n || isPlannedSim(n) || !living(n) || n.gid !== last.toGid) continue;
    const next = list[1];
    const then = next
      ? `Then to the ${next.toHh} household${list.length > 2 ? `, and ${list.length - 2} more ${list.length === 3 ? 'move' : 'moves'}` : ''}.`
      : undefined;
    const joins = !movesHousehold(step) && joinsWhole(step);
    if (movesHousehold(step) || joins) {
      // The same move in the game, whenever it was planned for each of them.
      const key = `${step.fromGid}|${step.toGid}`;
      const h = households.get(key);
      if (h) {
        h.sims.push(n.id);
        h.notes.push(step.note);
      } else households.set(key, { step, sims: [n.id], notes: [step.note], then, joins });
      continue;
    }
    const worlds = changesWorld(step);
    const from =
      step.fromHh && step.fromHh !== ADDED_HOUSEHOLD
        ? ` from ${step.fromHh}${worlds ? ` (${step.fromWorld})` : ''}`
        : '';
    items.push({
      id: `move:${step.id}`,
      kind: 'move',
      state: 'ready',
      text: `Move ${cardName(n)}${from} to the ${step.toHh} household${worlds ? ` (${step.toWorld})` : ''}`,
      moving: {
        sim: n.id,
        ...(from ? { from: { gid: step.fromGid, hh: step.fromHh, ...(worlds ? { world: step.fromWorld } : {}) } } : {}),
        to: { gid: step.toGid, hh: step.toHh, ...(worlds ? { world: step.toWorld } : {}) },
      },
      sims: [n.id],
      gids: uniq([step.toGid, ...(from ? [step.fromGid] : [])]),
      waits: [],
      ...(then ? { note: then } : {}),
      ...noted(step.note),
    });
  }
  for (const { step, sims, notes, then, joins } of households.values()) {
    const worlds = changesWorld(step);
    items.push({
      id: `move:${step.id}`,
      kind: 'move',
      state: 'ready',
      text: !joins
        ? `Move the ${step.toHh} household from ${step.fromWorld} to ${step.toWorld}`
        : fold(step.fromHh) === fold(step.toHh)
          ? `Move the ${step.fromHh} household to its new home${step.toNb && step.toNb !== '-' ? ` in ${step.toNb}` : ''}${worlds ? ` (${step.toWorld})` : ''}`
          : `Move the ${step.fromHh} household in with the ${step.toHh} household${worlds ? ` (${step.toWorld})` : ''}`,
      ...(joins && fold(step.fromHh) !== fold(step.toHh) ? { joins: { from: step.fromGid, to: step.toGid } } : {}),
      sims,
      gids: uniq([step.toGid, step.fromGid]),
      waits: [],
      ...(then ? { note: then } : {}),
      ...noted(joinNotes(...notes)),
    });
  }

  // A planned divorce or breakup: to do in the game, once the couple is one.
  for (const e of edges) {
    if (!e.ending || (e.type !== 'marriage' && e.type !== 'romance')) continue;
    const a = byId.get(e.a);
    const b = byId.get(e.b);
    if (!a || !b || !living(a) || !living(b)) continue;
    const [A, B] = [cardName(a), cardName(b)];
    const first = edgeSourceOf(e) === 'planned';
    items.push({
      id: `end:${e.id}`,
      kind: 'couple',
      state: first ? 'waiting' : 'ready',
      text: e.type === 'marriage' ? `Divorce ${A} and ${B}` : `Break up ${A} and ${B}`,
      sims: [a.id, b.id],
      gids: uniq([a.gid, b.gid]),
      waits: [],
      ...(first ? { note: e.type === 'marriage' ? 'Once they marry, as your plan has it first.' : 'Once they get together, as your plan has it first.' } : {}),
      ...noted(e.ending.note),
    });
  }

  for (const c of conflicts) {
    const sims = uniq([c.a, c.b, ...c.children]).filter((id) => byId.has(id));
    items.push({
      id: `off:${c.edgeId}`,
      kind: 'offPlan',
      state: 'offPlan',
      text: conflictText(c, name),
      sims,
      gids: uniq(sims.map((id) => byId.get(id)!.gid)),
      waits: [],
      // Why you planned it helps decide whether to keep it.
      ...noted(edgeById.get(c.edgeId)?.note),
    });
  }
  return items;
}

/** The items a household's sims are in. */
export function itemsFor(items: PlanItem[], gid: string): PlanItem[] {
  return items.filter((i) => i.gids.includes(gid));
}

export type PlanTally = {
  ready: number;
  waiting: number;
  offPlan: number;
  /** Couples and babies whose window for babies is closing (the matchmaking clock). */
  closing?: number;
};

/** How many items of each state every household has, for the badges on their tags. */
export function planTallies(items: PlanItem[]): Map<string, PlanTally> {
  const out = new Map<string, PlanTally>();
  for (const i of items) {
    for (const gid of i.gids) {
      const t = out.get(gid) ?? { ready: 0, waiting: 0, offPlan: 0 };
      t[i.state] += 1;
      if (i.window?.state === 'closing') t.closing = (t.closing ?? 0) + 1;
      out.set(gid, t);
    }
  }
  return out;
}

/**
 * The badge on a household's tag: a window for babies closing first (the
 * matchmaking clock: play soon), then how many things are ready, else how
 * many went off plan, else that something waits; none when nothing is
 * pending, so a big board stays quiet. `title` has the whole count.
 */
export function planBadge(
  t: PlanTally | undefined,
): { text: string; tone: 'closing' | 'ready' | 'offPlan' | 'waiting'; title: string } | null {
  if (!t || !(t.ready + t.waiting + t.offPlan)) return null;
  const title = [
    t.closing && `${t.closing === 1 ? '1 window for babies' : `${t.closing} windows for babies`} closing`,
    t.ready && `${t.ready} ready`,
    t.waiting && `${t.waiting} waiting`,
    t.offPlan && `${t.offPlan} off plan`,
  ]
    .filter(Boolean)
    .join(', ');
  if (t.closing) return { text: `⏳ ${t.closing} closing`, tone: 'closing', title };
  if (t.ready) return { text: `${t.ready} ready`, tone: 'ready', title };
  if (t.offPlan) return { text: `${t.offPlan} off plan`, tone: 'offPlan', title };
  return { text: 'waiting', tone: 'waiting', title };
}

/**
 * Items of other households that playing `gid` helps along: a sim living
 * there in the game grows up, or a baby planned to its parents there is
 * born (Heir Dreamer, to marry Spare Munch).
 */
export function unblockedBy(items: PlanItem[], gid: string): PlanItem[] {
  return items.filter(
    (i) =>
      i.state === 'waiting' &&
      i.gids.some((g) => g !== gid) &&
      i.waits.some((w) => w.gid === gid && w.move === 'play'),
  );
}

/** "the Munch household". A household everyone moved out of on the board is named from its key. */
export function householdName(gid: string, groups: Group[], nodes: SimNode[]): string {
  const hh = groups.find((g) => g.gid === gid)?.hh ?? nodes.find((n) => n.gid === gid)?.hh ?? gid.split('||')[1] ?? '';
  if (isUnhousedGid(gid)) return 'the unhoused sims';
  // The board's box for sims with no home yet is no household: "the (added) household" said nothing.
  if (gid.endsWith(`||${ADDED_HOUSEHOLD}`)) return 'the sims who need a home';
  return hh ? theHousehold(hh) : 'their household';
}

/**
 * A wait in words: "Lucas Munch is a Child: Young Adult in 17 days of
 * playing the Munch household"; "Heir Dreamer isn’t born yet: play the
 * Dreamer household for the birth, then about 24 days to Young Adult".
 */
export function waitText(w: PlanWait, nameOf: (id: string) => string, hhOf: (gid: string) => string): string {
  const who = nameOf(w.sim);
  const hh = hhOf(w.gid);
  if (w.why === 'notInGame') return `${who} isn’t in your game yet: find or create them`;
  if (w.why === 'notHead') return `${who} isn’t head yet`;
  if (w.why === 'notBorn') {
    const then = w.days === null ? '' : `, then about ${wholeDaysText(w.days)} to ${w.stage}`;
    return `${who} isn’t born yet: play ${hh} for the birth${then}`;
  }
  const is = `${who} is ${/^[AEIOU]/.test(w.now ?? '') ? 'an' : 'a'} ${w.now}`;
  if (w.move === 'ageUp') return `${is}: ${hh} isn’t aging, so age them up in the game`;
  const when = w.days === null ? `until ${w.stage}` : `${w.stage} in ${wholeDaysText(w.days)}`;
  if (w.move === 'time') return `${is}: ${when}`;
  return w.days === null ? `${is}: play ${hh} ${when}` : `${is}: ${when} of playing ${hh}`;
}

export type ElderTime = { id: string; elderDays: number; oldAgeIn: number; frozen?: boolean };

/** A household's living elders with ages from the save, nearest to old age first. */
export function eldersOf(nodes: SimNode[], gid: string, saveGame?: SaveGameInfo | null): ElderTime[] {
  const out: ElderTime[] = [];
  for (const n of nodes) {
    if (n.gid !== gid || n.age !== 'Elder' || n.state === DECEASED_STATE) continue;
    const v = lifeView(n, saveGame);
    if (!v || v.elderDays === undefined) continue;
    out.push({ id: n.id, elderDays: v.elderDays, oldAgeIn: v.oldAgeIn ?? 0, ...(v.frozen ? { frozen: true } : {}) });
  }
  return out.sort((a, b) => a.oldAgeIn - b.oldAgeIn);
}

/** Days before old age can come under which an elder with a plan left moves a household up. */
export const ELDER_RUSH_DAYS = 3;

export type UpNextRow = {
  gid: string;
  /** Its ready items; waiting ones it moves along by being played. */
  ready: PlanItem[];
  ownWaits: PlanItem[];
  /** Other households' items that playing it helps along. */
  unblocks: PlanItem[];
  /** An elder in one of its plans running low on days. */
  elder?: { id: string; oldAgeIn: number };
  /**
   * A plan whose window for babies is closing, where playing this household
   * grows up the one still too young (the matchmaking clock).
   */
  closing?: { item: PlanItem; window: PlanWindow };
  /** The oldest dynasty generation among its sims in a plan. */
  gen?: number;
  /** Imports since it was the active household: 0 for the last one; undefined when the board never saw it played. */
  playedAgo?: number;
  /** The sims to move in before it is in the game (householdsNotInGame); it can't be played until then. */
  notInGame?: string[];
  /** Skipped for now: kept at the end. */
  skipped: boolean;
};

/**
 * Households worth playing next, in a suggested order, for when you'd
 * rather be handed a plan: only those where playing does something
 * (something ready, or a wait that playing them moves along). The order,
 * rule by rule:
 *
 * 1. a plan whose window for babies is closing, where playing here grows
 *    up the one still too young (the matchmaking clock), the soonest first;
 * 2. plays that help other households' plans along, the most first;
 * 3. an elder with a plan left and few days before old age can come;
 * 4. the most ready;
 * 5. the oldest generation;
 * 6. the household played longest ago (never seen played counts as longest);
 *
 * then by name. A household the game doesn't have yet can't be played, so
 * it follows the others; skipped households go to the end. It only suggests.
 */
export function upNext(opts: {
  items: PlanItem[];
  nodes: SimNode[];
  groups: Group[];
  saveGame?: SaveGameInfo | null;
  /** Each sim's dynasty generation (dynastyGenerations). */
  generations?: ReadonlyMap<string, { gen?: number }>;
  skipped?: ReadonlySet<string>;
  /** householdsNotInGame. */
  notInGame?: ReadonlyMap<string, string[]>;
}): UpNextRow[] {
  const { items, nodes, groups, saveGame, generations, skipped, notInGame } = opts;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const fold = (s: string) => s.trim().toLowerCase();
  const played = [saveGame?.activeHousehold, ...(saveGame?.playedBefore ?? [])].map((h) => fold(h ?? ''));
  const hhOf = (gid: string) => groups.find((g) => g.gid === gid)?.hh ?? nodes.find((n) => n.gid === gid)?.hh ?? '';
  const gids = uniq(items.flatMap((i) => i.gids)).filter((gid) => !isUnhousedGid(gid));
  const rows: UpNextRow[] = [];
  for (const gid of gids) {
    const mine = itemsFor(items, gid);
    const ready = mine.filter((i) => i.state === 'ready');
    const ownWaits = mine.filter(
      (i) => i.state === 'waiting' && i.waits.some((w) => w.gid === gid && (w.move === 'play' || w.move === 'time')),
    );
    const unblocks = unblockedBy(items, gid);
    if (!ready.length && !ownWaits.length && !unblocks.length) continue;
    // Playing here grows up the one a closing window waits on: the most urgent first.
    const closing = [...ownWaits, ...unblocks]
      .filter((i) => i.window?.state === 'closing' && i.window.opens?.gid === gid && !i.window.opens.unborn)
      .sort((x, y) => x.window!.closes!.days - y.window!.closes!.days)[0];
    const planSims = uniq([...ready, ...ownWaits].flatMap((i) => i.sims)).filter((id) => byId.get(id)?.gid === gid);
    const elder = eldersOf(nodes, gid, saveGame).find((e) => planSims.includes(e.id) && e.oldAgeIn <= ELDER_RUSH_DAYS);
    const gens = planSims.map((id) => generations?.get(id)?.gen).filter((g): g is number => g !== undefined);
    const at = played.indexOf(fold(hhOf(gid)));
    const away = notInGame?.get(gid);
    rows.push({
      gid,
      ready,
      ownWaits,
      unblocks,
      ...(elder ? { elder: { id: elder.id, oldAgeIn: elder.oldAgeIn } } : {}),
      ...(closing ? { closing: { item: closing, window: closing.window! } } : {}),
      ...(gens.length ? { gen: Math.min(...gens) } : {}),
      ...(at >= 0 ? { playedAgo: at } : {}),
      ...(away ? { notInGame: away } : {}),
      skipped: !!skipped?.has(gid),
    });
  }
  const key = (r: UpNextRow): (number | string)[] => [
    r.skipped ? 1 : 0,
    r.notInGame ? 1 : 0,
    r.closing ? r.closing.window.closes!.days : Infinity,
    -r.unblocks.length,
    r.elder ? r.elder.oldAgeIn : Infinity,
    -r.ready.length,
    r.gen ?? Infinity,
    -(r.playedAgo ?? Infinity),
    hhOf(r.gid).toLowerCase(),
  ];
  return rows.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] === kb[i]) continue;
      return ka[i]! < kb[i]! ? -1 : 1;
    }
    return 0;
  });
}

/**
 * Why a household is where it is in Up next, in a line, saying what
 * playing it does: "Helps the Munch household: Heir Dreamer is born here",
 * "Matthew Cuthbert is an elder with a plan left: old age in 2+ days",
 * "Ready: Marry Beatrice Capp and Dirk Dreamer", "Not in your game yet:
 * move Elsa Bjergsen and Joaquin Le Chien in first".
 */
export function upNextReason(
  r: UpNextRow,
  nameOf: (id: string) => string,
  hhOf: (gid: string) => string,
): string {
  if (r.notInGame) return `Not in your game yet: move ${listText(r.notInGame.map(nameOf))} in first`;
  const catchUp = r.closing ? catchUpText(r.closing.window, nameOf, hhOf) : null;
  if (catchUp) return catchUp;
  if (r.unblocks.length) {
    const others = uniq(r.unblocks.flatMap((i) => i.gids)).filter((g) => g !== r.gid);
    const whom = others.length > 2 ? `${others.length} other households` : others.map(hhOf).join(' and ');
    // What happens here: the first plan's sims born or growing up in it.
    const here = r.unblocks[0]!.waits.filter((w) => w.gid === r.gid && w.move === 'play');
    const born = here.filter((w) => w.why === 'notBorn').map((w) => nameOf(w.sim));
    const grow = here.filter((w) => w.why === 'tooYoung').map((w) => nameOf(w.sim));
    const what = [
      born.length ? `${listText(born)} ${born.length > 1 ? 'are' : 'is'} born here` : '',
      grow.length ? `${listText(grow)} grow${grow.length > 1 ? '' : 's'} up here` : '',
    ]
      .filter(Boolean)
      .join(' and ');
    const more = r.unblocks.length - 1;
    return `Helps ${whom}: ${what}${more ? ` (and ${more} more ${more === 1 ? 'plan' : 'plans'})` : ''}`;
  }
  if (r.elder) {
    const soon = r.elder.oldAgeIn ? `old age in ${Math.max(1, Math.floor(r.elder.oldAgeIn))}+ days at the earliest` : 'old age could come any day';
    return `${nameOf(r.elder.id)} is an elder with a plan left: ${soon}`;
  }
  if (r.ready.length) {
    const more = r.ready.length > 1 ? ` (and ${r.ready.length - 1} more)` : '';
    return `Ready: ${r.ready[0]!.text}${more}`;
  }
  const own = r.ownWaits[0]!;
  const w = own.waits.find((x) => x.gid === r.gid) ?? own.waits[0]!;
  return `Helps its own plan along: ${waitText(w, nameOf, hhOf)}`;
}
