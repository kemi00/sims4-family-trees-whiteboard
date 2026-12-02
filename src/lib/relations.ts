import { kinText } from './partners.ts';
import { cardName } from './plan.ts';
import type { Edge, SimNode } from '../types/whiteboard.ts';

/**
 * What a relative's tab shows before the word: a dot for family the game
 * counts as family, a ring for a spouse, and so on (RelationTab).
 * - game: family in the game (the game's own list: parents, children,
 *   siblings and half-siblings, grandparents, grandchildren, aunts, uncles,
 *   nieces, nephews, first cousins);
 * - board: family on the board only (step-family, in-laws,
 *   great-grandparents and further, great-aunts, further cousins, co-parents);
 * - married, partner, ex: the couple's own link.
 */
export type RelationMark = 'game' | 'board' | 'married' | 'partner' | 'ex';

/** What a sim is to the picked sim. */
export type Relation = {
  /** The tab's words: the closest tie, or two ("Half-sister · first cousin"). */
  label: string;
  /** How the closest tie is marked. */
  mark: RelationMark;
  /** The closest tie is secret: a secret parent or child, or secret lovers. */
  secret: boolean;
  /**
   * The tip: what they are, then the family path that makes it so when it
   * takes more than one step ("Agnes is Cassandra’s great-aunt.\nMortimer is
   * Cassandra’s father, Cornelia is Mortimer’s mother, Agnes is Cornelia’s sister.").
   */
  how: string;
};

/** One way two sims are family, ranked closest first. */
type Tie = {
  word: string;
  rank: number;
  mark: RelationMark;
  secret?: boolean;
  /** The tip's word, when it says more than the tab: "adopted son", "secret father". */
  tip?: string;
  /** The word names who they are family through ("Mortimer’s aunt"), so the tip doesn't say whose. */
  named?: true;
};

/** Siblings with no parent on the board stand under one of these, so their children are nieces and cousins too. */
const STAND_IN = '\u0000siblings:';

/** Generations up and down (from the picked sim, from the relative) that the game counts as family. */
const GAME_FAMILY = new Set(['1,0', '0,1', '1,1', '2,0', '0,2', '2,1', '1,2', '2,2']);

const COUPLE_RANK: Record<string, number> = { marriage: 0, romance: 1, divorced: 2 };

type Couple = { other: string; type: 'marriage' | 'romance' | 'divorced'; secret: boolean };

const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
};

const g = (n: SimNode | undefined, female: string, male: string, other: string) =>
  n?.gender === 'Female' ? female : n?.gender === 'Male' ? male : other;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "a", "a and b", "a, b and c". */
const and = (words: string[]) => (words.length > 2 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words.join(' and '));

/** A sim's name in a sentence: their first name, or the card's name for an unnamed planned baby. */
const nameOf = (n: SimNode | undefined) => (n ? n.first.trim() || cardName(n) : '');

/**
 * What every sim on the board is to the sim `id`, for the tabs the
 * generation view hangs on each relative's card while one sim is picked.
 * Sims who aren't family get no entry.
 *
 * Blood ties are counted from each closest shared ancestor, so a sim can be
 * two things at once (a half-brother and a first cousin, when a father had
 * children with two sisters), and siblings who share one of their two
 * parents are half-siblings. Then the couple's own link (wife, partner,
 * ex-husband), step-family through a marriage (stepmother, stepdaughter,
 * stepbrother), co-parents, and in-laws: the game's own words for a
 * spouse's parents and siblings and a child's or sibling's spouse, and the
 * partner's name for the rest ("Mortimer’s aunt", "Cornelia’s husband"),
 * which says the path too. Words follow the relative's gender, and are
 * neutral when it isn't Female or Male ("parent", "sibling", "parent’s
 * sibling"). Adopted children get the same words; the tip says adopted.
 */
export function relationsFrom(id: string, nodes: readonly SimNode[], edges: readonly Edge[]): Map<string, Relation> {
  const out = new Map<string, Relation>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const me = byId.get(id);
  if (!me) return out;

  const parents = new Map<string, string[]>();
  const children = new Map<string, string[]>();
  const parentLink = new Map<string, Edge>();
  const couples = new Map<string, Couple[]>();
  for (const e of edges) {
    if (e.a === e.b) continue;
    if (e.type === 'parent') {
      push(parents, e.b, e.a);
      push(children, e.a, e.b);
      parentLink.set(`${e.a}>${e.b}`, e);
    } else if (e.type === 'marriage' || e.type === 'romance' || e.type === 'divorced') {
      // A couple's strongest link speaks for it: married over dating over divorced.
      for (const [x, y] of [
        [e.a, e.b],
        [e.b, e.a],
      ] as const) {
        const list = couples.get(x) ?? [];
        const had = list.find((c) => c.other === y);
        if (!had) list.push({ other: y, type: e.type, secret: !!e.secret });
        else if (COUPLE_RANK[e.type]! < COUPLE_RANK[had.type]!) Object.assign(had, { type: e.type, secret: !!e.secret });
        couples.set(x, list);
      }
    }
  }
  const real = (x: string) => parents.get(x) ?? [];
  // Siblings linked on their own stand under a shared stand-in, one per group of them.
  const root = new Map<string, string>();
  const find = (x: string): string => {
    const r = root.get(x);
    if (r === undefined || r === x) return x;
    const top = find(r);
    root.set(x, top);
    return top;
  };
  const sibs = new Map<string, string[]>();
  for (const e of edges) {
    if (e.type !== 'sibling' || e.a === e.b) continue;
    push(sibs, e.a, e.b);
    push(sibs, e.b, e.a);
    const [ra, rb] = [find(e.a), find(e.b)];
    if (ra !== rb) root.set(ra, rb);
  }
  const up = new Map<string, string[]>();
  for (const [c, ps] of parents) up.set(c, [...ps]);
  const down = new Map<string, string[]>();
  for (const [p, cs] of children) down.set(p, [...cs]);
  for (const x of sibs.keys()) {
    const s = `${STAND_IN}${find(x)}`;
    push(up, x, s);
    push(down, s, x);
  }

  /** Every sim who shares an ancestor with `from` (themselves included), by the closest shared ancestors. */
  const bloodOf = (from: string) => {
    const mine = new Map<string, number>([[from, 0]]);
    for (let level = [from], d = 1; level.length; d++) {
      const next: string[] = [];
      for (const x of level)
        for (const p of up.get(x) ?? [])
          if (!mine.has(p)) {
            mine.set(p, d);
            next.push(p);
          }
      level = next;
    }
    const below = new Map<string, Map<string, number>>();
    const found = new Map<string, { a: string; u: number; d: number }[]>();
    for (const [a, u] of mine) {
      const desc = new Map<string, number>([[a, 0]]);
      for (let level = [a], d = 1; level.length; d++) {
        const next: string[] = [];
        for (const x of level)
          for (const c of down.get(x) ?? [])
            if (!desc.has(c)) {
              desc.set(c, d);
              next.push(c);
            }
        level = next;
      }
      below.set(a, desc);
      for (const [x, d] of desc) if (x !== from && !x.startsWith(STAND_IN)) push(found, x, { a, u, d });
    }
    // Only the closest shared ancestors: none of the others descends from them.
    const ties = new Map<string, { a: string; u: number; d: number }[]>();
    for (const [x, all] of found) {
      ties.set(
        x,
        all.filter((t) => !all.some((o) => o.a !== t.a && below.get(t.a)!.has(o.a))),
      );
    }
    return ties;
  };

  const sharedParents = (x: string, y: string) => real(x).filter((p) => real(y).includes(p));
  const isHalf = (x: string, y: string) => real(x).length >= 2 && real(y).length >= 2 && sharedParents(x, y).length === 1;
  const word = (k: { u: number; d: number }, x: string, from: string) => {
    const n = byId.get(x);
    if (k.u === 1 && k.d === 1 && isHalf(from, x)) return g(n, 'half-sister', 'half-brother', 'half-sibling');
    return kinText({ up: k.u, down: k.d }, n?.gender ?? '');
  };
  const closest = (list: { u: number; d: number }[]) =>
    [...list].sort((p, q) => Math.min(p.u, p.d) - Math.min(q.u, q.d) || p.u + p.d - (q.u + q.d))[0];
  const spouseWord = (n: SimNode | undefined) => g(n, 'wife', 'husband', 'spouse');

  const ties = new Map<string, Tie[]>();
  const add = (x: string, t: Tie) => {
    if (x === id || !byId.has(x)) return;
    const list = ties.get(x) ?? [];
    if (!list.some((o) => o.word === t.word)) list.push(t);
    ties.set(x, list);
  };

  // The couple's own link.
  for (const c of couples.get(id) ?? []) {
    const n = byId.get(c.other);
    if (c.type === 'marriage') add(c.other, { word: spouseWord(n), rank: 0, mark: 'married' });
    else if (c.type === 'romance')
      add(c.other, { word: 'partner', rank: 0, mark: 'partner', secret: c.secret, ...(c.secret ? { tip: 'secret lover' } : {}) });
    else add(c.other, { word: g(n, 'ex-wife', 'ex-husband', 'ex'), rank: 0, mark: 'ex' });
  }

  // Blood, from each closest shared ancestor.
  const blood = bloodOf(id);
  for (const [x, list] of blood) {
    for (const k of list) {
      const w = word(k, x, id);
      const direct = k.u === 1 && k.d === 0 ? parentLink.get(`${x}>${id}`) : k.u === 0 && k.d === 1 ? parentLink.get(`${id}>${x}`) : undefined;
      const tip = direct?.adopted ? `${k.u ? 'adoptive' : 'adopted'} ${w}` : direct?.secret ? `secret ${w}` : undefined;
      add(x, {
        word: w,
        rank: 10 + Math.min(k.u, k.d) * 10 + k.u + k.d,
        mark: GAME_FAMILY.has(`${k.u},${k.d}`) ? 'game' : 'board',
        ...(direct?.secret ? { secret: true } : {}),
        ...(tip ? { tip } : {}),
      });
    }
  }

  // Step-family, through a marriage: a parent's spouse, a spouse's child, a step-parent's child.
  const mine = real(id);
  for (const p of mine) {
    for (const c of couples.get(p) ?? []) {
      if (c.type !== 'marriage' || mine.includes(c.other)) continue;
      add(c.other, { word: g(byId.get(c.other), 'stepmother', 'stepfather', 'step-parent'), rank: 500, mark: 'board' });
      for (const s of children.get(c.other) ?? []) {
        if (sharedParents(id, s).length) continue;
        add(s, { word: g(byId.get(s), 'stepsister', 'stepbrother', 'step-sibling'), rank: 520, mark: 'board' });
      }
    }
  }
  for (const c of couples.get(id) ?? []) {
    if (c.type !== 'marriage') continue;
    for (const s of children.get(c.other) ?? []) {
      if (real(s).includes(id)) continue;
      add(s, { word: g(byId.get(s), 'stepdaughter', 'stepson', 'step-child'), rank: 510, mark: 'board' });
    }
  }

  // In-laws, for those with no tie yet: a partner's family, and a relative's partner or ex.
  for (const c of couples.get(id) ?? []) {
    if (c.type === 'divorced') continue;
    const partner = byId.get(c.other);
    for (const [x, list] of bloodOf(c.other)) {
      if (ties.has(x) || x === id) continue;
      const k = closest(list)!;
      const n = byId.get(x);
      const w =
        c.type === 'marriage' && k.u === 1 && k.d === 0
          ? g(n, 'mother-in-law', 'father-in-law', 'parent-in-law')
          : c.type === 'marriage' && k.u === 1 && k.d === 1
            ? g(n, 'sister-in-law', 'brother-in-law', 'sibling-in-law')
            : `${nameOf(partner)}’s ${word(k, x, c.other)}`;
      const named = w.startsWith(`${nameOf(partner)}’s `);
      add(x, { word: w, rank: 1000 + Math.min(k.u, k.d) * 10 + k.u + k.d, mark: 'board', ...(named ? { named } : {}) });
    }
  }
  for (const x of byId.keys()) {
    if (ties.has(x) || x === id) continue;
    let best: Tie | null = null;
    for (const c of couples.get(x) ?? []) {
      const list = blood.get(c.other);
      if (!list) continue;
      const k = closest(list)!;
      const n = byId.get(x);
      const w =
        c.type === 'marriage' && k.u === 0 && k.d === 1
          ? g(n, 'daughter-in-law', 'son-in-law', 'child-in-law')
          : c.type === 'marriage' && k.u === 1 && k.d === 1
            ? g(n, 'sister-in-law', 'brother-in-law', 'sibling-in-law')
            : `${nameOf(byId.get(c.other))}’s ${c.type === 'marriage' ? spouseWord(n) : c.type === 'romance' ? 'partner' : g(n, 'ex-wife', 'ex-husband', 'ex')}`;
      const named = w.startsWith(`${nameOf(byId.get(c.other))}’s `);
      const t: Tie = { word: w, rank: 1000 + Math.min(k.u, k.d) * 10 + k.u + k.d, mark: 'board', ...(named ? { named } : {}) };
      if (!best || t.rank < best.rank) best = t;
    }
    if (best) add(x, best);
  }

  // Co-parents: a child together, and no couple link.
  for (const c of children.get(id) ?? []) {
    for (const p of real(c)) {
      if (p === id || (couples.get(id) ?? []).some((k) => k.other === p)) continue;
      add(p, { word: 'co-parent', rank: 2000, mark: 'board' });
    }
  }

  if (!ties.size) return out;
  const path = familyPaths(id, byId, { parents, children, couples, sibs });
  for (const [x, list] of ties) {
    list.sort((p, q) => p.rank - q.rank);
    const first = list[0]!;
    const them = byId.get(x);
    const own = list.filter((t) => !t.named).map((t) => t.tip ?? t.word);
    const said = [...(own.length ? [`${nameOf(me)}’s ${and(own)}`] : []), ...list.filter((t) => t.named).map((t) => t.word)];
    const sentence = `${nameOf(them)} is ${and(said)}.${
      list.some((t) => t.secret && t.mark !== 'partner') ? ' The game’s family tree doesn’t show it.' : ''
    }`;
    const steps = path(x);
    out.set(x, {
      label: cap(list.slice(0, 2).map((t) => t.word).join(' · ')),
      mark: first.mark,
      secret: !!first.secret,
      how: steps.length > 1 ? `${sentence}\n${steps.join(', ')}.` : sentence,
    });
  }
  return out;
}

/**
 * The family path from `id` to each relative, one step at a time, for the
 * tip: "Mortimer is Cassandra’s father, Cornelia is Mortimer’s mother".
 * Steps go to a parent, a sibling, a partner, then a child, so the shortest
 * path keeps to the family's own line where it can.
 */
function familyPaths(
  id: string,
  byId: ReadonlyMap<string, SimNode>,
  links: {
    parents: ReadonlyMap<string, string[]>;
    children: ReadonlyMap<string, string[]>;
    couples: ReadonlyMap<string, Couple[]>;
    /** Siblings linked on their own. */
    sibs: ReadonlyMap<string, string[]>;
  },
): (x: string) => string[] {
  const { parents, children, couples, sibs } = links;
  const real = (x: string) => parents.get(x) ?? [];
  const prev = new Map<string, [string, string]>();
  const seen = new Set([id]);
  const siblingsOf = (x: string) => {
    const out = new Set<string>(sibs.get(x) ?? []);
    for (const p of real(x)) for (const c of children.get(p) ?? []) if (c !== x) out.add(c);
    return out;
  };
  for (let level = [id]; level.length; ) {
    const next: string[] = [];
    for (const x of level) {
      const steps: [string, string][] = [];
      for (const p of parents.get(x) ?? []) steps.push([p, 'parent']);
      for (const s of siblingsOf(x)) steps.push([s, 'sibling']);
      for (const c of couples.get(x) ?? []) steps.push([c.other, c.type]);
      for (const c of children.get(x) ?? []) steps.push([c, 'child']);
      for (const [y, how] of steps) {
        if (seen.has(y) || !byId.has(y)) continue;
        seen.add(y);
        prev.set(y, [x, how]);
        next.push(y);
      }
    }
    level = next;
  }
  const said = (from: string, to: string, how: string) => {
    const n = byId.get(to);
    const half = how === 'sibling' && real(from).length >= 2 && real(to).length >= 2 && real(from).filter((p) => real(to).includes(p)).length === 1;
    const w =
      how === 'parent'
        ? g(n, 'mother', 'father', 'parent')
        : how === 'child'
          ? g(n, 'daughter', 'son', 'child')
          : how === 'sibling'
            ? (half ? 'half-' : '') + g(n, 'sister', 'brother', 'sibling')
            : how === 'marriage'
              ? g(n, 'wife', 'husband', 'spouse')
              : how === 'romance'
                ? 'partner'
                : g(n, 'ex-wife', 'ex-husband', 'ex');
    return `${nameOf(n)} is ${nameOf(byId.get(from))}’s ${w}`;
  };
  return (x) => {
    const steps: string[] = [];
    for (let at = x, step = prev.get(at); step; at = step[0], step = prev.get(at)) steps.unshift(said(step[0], at, step[1]));
    return steps;
  };
}
