import { CARD_H, CARD_MIN_W, hasDied } from './constants.ts';
import type { Edge, SimNode } from '../types/whiteboard.ts';

/**
 * Which sims are Gen 1: the oldest known ancestors on the board, living or
 * passed away ('known'); or the oldest living sims, with the ancestors who
 * passed away above them, before Gen 1 ('living').
 */
export type GenMode = 'known' | 'living';

/**
 * A generation row as drawn: its number (0 and below are before Gen 1), its
 * words, where it sits, how many sims it holds, where it ends, and the rule
 * over it (dashed between generations, solid over the grids after them).
 */
export type GenRow = { gen: number; label: string; kind: 'gen' | 'alone' | 'pets'; y: number; h: number; count: number; x2: number; rule: 'none' | 'dash' | 'solid' };

/**
 * The column the rows' names stand in by generation, on the screen's left
 * edge: the cards start after it and pass under it as the board pans.
 */
export function genRailWidth(stageWidth: number): number {
  return stageWidth < 640 ? 110 : 132;
}

/** Whether the column shows at zoom `k`: the rows have room for a line of words (else it hides, the cards too small to name). */
export function genRailShown(k: number): boolean {
  return (CARD_H + GEN_ROW_GAP / 2) * k >= 18;
}

/** A row's name in the column, line by line, and in one short line for when the rows are close. */
export function genRailLines(row: Pick<GenRow, 'gen' | 'kind'>): { lines: string[]; short: string } {
  if (row.kind === 'pets') return { lines: ['Pets'], short: 'Pets' };
  // Sims with no relative on the board: each a family of one, Gen 1 by their own line.
  if (row.kind === 'alone') return { lines: ['Gen 1,', 'families of one'], short: 'Families of one' };
  if (row.gen >= 1) return { lines: [`Gen ${row.gen}`], short: `Gen ${row.gen}` };
  if (row.gen === 0) return { lines: ['Before Gen 1'], short: 'Before Gen 1' };
  return { lines: [`${1 - row.gen} generations`, 'before Gen 1'], short: `${1 - row.gen} before Gen 1` };
}

/** Each sim's parents on the board: birth, adoptive, declared and secret parents alike. */
function parentsMap(edges: readonly Edge[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const e of edges) if (e.type === 'parent') out.set(e.b, [...(out.get(e.b) ?? []), e.a]);
  return out;
}

/**
 * Generations by the user's rule: one more than the higher of a sim's
 * parents' (Gen 3 and Gen 1 parents: Gen 4), Gen 1 for a sim with no parents
 * on the board (a spouse who married in too, by their own line). Adoptive
 * parents count. In 'living' mode only living parents do: a living sim whose
 * parents passed away is Gen 1, and the passed-away ancestors get rows above,
 * numbered 0, -1, … by their own known generation.
 */
export function generations(nodes: readonly SimNode[], edges: readonly Edge[], mode: GenMode): Map<string, number> {
  const parents = parentsMap(edges);
  const ids = new Set(nodes.map((n) => n.id));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const memo = new Map<string, number>();
  const known = (id: string, seen = new Set<string>()): number => {
    const hit = memo.get(id);
    if (hit !== undefined) return hit;
    if (seen.has(id)) return 1;
    seen.add(id);
    const ps = (parents.get(id) ?? []).filter((p) => ids.has(p));
    const g = ps.length ? 1 + Math.max(...ps.map((p) => known(p, seen))) : 1;
    memo.set(id, g);
    return g;
  };
  const out = new Map<string, number>();
  for (const n of nodes) out.set(n.id, known(n.id));
  if (mode === 'known') return out;

  // Living mode. Who has a living descendant: those are ancestors, before Gen 1.
  const children = new Map<string, string[]>();
  for (const [c, ps] of parents) for (const p of ps) children.set(p, [...(children.get(p) ?? []), c]);
  const alive = (id: string) => {
    const n = byId.get(id);
    return !!n && !hasDied(n.state);
  };
  const livingBelow = new Map<string, boolean>();
  const hasLivingBelow = (id: string, seen = new Set<string>()): boolean => {
    const hit = livingBelow.get(id);
    if (hit !== undefined) return hit;
    if (seen.has(id)) return false;
    seen.add(id);
    const r = (children.get(id) ?? []).some((c) => ids.has(c) && (alive(c) || hasLivingBelow(c, seen)));
    livingBelow.set(id, r);
    return r;
  };
  const livingAbove = new Map<string, boolean>();
  const hasLivingAbove = (id: string, seen = new Set<string>()): boolean => {
    const hit = livingAbove.get(id);
    if (hit !== undefined) return hit;
    if (seen.has(id)) return false;
    seen.add(id);
    const r = (parents.get(id) ?? []).some((p) => ids.has(p) && (alive(p) || hasLivingAbove(p, seen)));
    livingAbove.set(id, r);
    return r;
  };
  // Before Gen 1: the passed away with a living descendant and no living ancestor, and the
  // passed away whose parents all sit before Gen 1 (a great-uncle). A late son of living
  // elders is counted from his parents, like the living: never above them.
  const before = new Set(nodes.filter((n) => hasDied(n.state) && hasLivingBelow(n.id) && !hasLivingAbove(n.id)).map((n) => n.id));
  for (let grew = true; grew; ) {
    grew = false;
    for (const n of nodes) {
      if (before.has(n.id) || !hasDied(n.state)) continue;
      const ps = (parents.get(n.id) ?? []).filter((p) => ids.has(p));
      if (ps.length && ps.every((p) => before.has(p))) {
        before.add(n.id);
        grew = true;
      }
    }
  }
  const living = new Map<string, number>();
  const gl = (id: string, seen = new Set<string>()): number => {
    const hit = living.get(id);
    if (hit !== undefined) return hit;
    if (seen.has(id)) return 1;
    seen.add(id);
    const ps = (parents.get(id) ?? []).filter((p) => ids.has(p) && !before.has(p));
    const g = ps.length ? 1 + Math.max(...ps.map((p) => gl(p, seen))) : 1;
    living.set(id, g);
    return g;
  };
  // Each ancestor right above their highest child: a passed-away parent of a Gen 1 sim is Before Gen 1,
  // their parent a row further up. A branch with no children sits a row under its parents.
  const above = new Map<string, number>();
  const rowOf = (id: string, seen: Set<string>): number => (before.has(id) ? rowBefore(id, seen) : gl(id));
  const rowBefore = (id: string, seen = new Set<string>()): number => {
    const hit = above.get(id);
    if (hit !== undefined) return hit;
    if (seen.has(id)) return 0;
    seen.add(id);
    // Childless branches (a great-uncle) follow their parents: they never place them.
    const hasKids = (c: string) => (children.get(c) ?? []).some((k) => ids.has(k));
    const kids = (children.get(id) ?? []).filter((c) => ids.has(c) && (!before.has(c) || hasKids(c)));
    let r: number;
    // A late parent of a Gen 3 sim (their partner living) sits in Gen 2, beside that partner.
    if (kids.length) r = Math.min(...kids.map((c) => rowOf(c, seen))) - 1;
    else {
      const ps = (parents.get(id) ?? []).filter((p) => before.has(p));
      r = ps.length ? Math.max(...ps.map((p) => rowBefore(p, seen))) + 1 : 0;
    }
    above.set(id, r);
    return r;
  };
  const result = new Map<string, number>();
  for (const n of nodes) result.set(n.id, before.has(n.id) ? rowBefore(n.id) : gl(n.id));
  return result;
}

/** A row's words: "Gen 3", "Before Gen 1", "2 generations before Gen 1". */
export function genLabel(gen: number): string {
  if (gen >= 1) return `Gen ${gen}`;
  return gen === 0 ? 'Before Gen 1' : `${1 - gen} generations before Gen 1`;
}

/** Room between cards in a row, and between rows (lines run there). */
const COL_GAP = 40;
export const GEN_ROW_GAP = 150;
/** Room between two families side by side. */
const FAMILY_GAP = 200;
/** Room between two trees of one family (joined by a marriage between them): in columns. */
const TREE_GAP = 0.5;
/** Extra room between cousins, and between half-siblings, in columns. */
const COUSIN_GAP = 0.25;
/** Room above a grid (sims with no family, pets): a solid rule and its name. */
const GRID_GAP = 120;
/** Room between lines of a grid: no lines run there. */
const GRID_ROW_GAP = 60;
/** Cards on one line of a grid. */
const GRID_PER_LINE = 20;
/** Edges that make a family: parents, partners (past ones too) and siblings. */
const FAMILY_TIES = new Set(['parent', 'marriage', 'romance', 'divorced', 'sibling']);

const AGE_ORDER = ['Elder', 'Adult', 'Young Adult', 'Teen', 'Child', 'Toddler', 'Infant'];

/** A card and the room after it: the tree counts in these columns. */
const STEP_X = CARD_MIN_W + COL_GAP;
/** A card's share of its column. */
const CW = CARD_MIN_W / STEP_X;
const EPS = 1e-6;

/** Families: sims joined by parents, partners or siblings, each a list of ids. */
function familiesOf(sims: readonly SimNode[], edges: readonly Edge[]): string[][] {
  const up = new Map(sims.map((n) => [n.id, n.id]));
  const root = (id: string): string => {
    let r = id;
    while (up.get(r) !== r) r = up.get(r)!;
    up.set(id, r);
    return r;
  };
  for (const e of edges) {
    if (!FAMILY_TIES.has(e.type) || !up.has(e.a) || !up.has(e.b)) continue;
    up.set(root(e.a), root(e.b));
  }
  const out = new Map<string, string[]>();
  for (const n of sims) out.set(root(n.id), [...(out.get(root(n.id)) ?? []), n.id]);
  return [...out.values()];
}

/**
 * How the tree's own lines join the cards, for the view to draw: partners
 * side by side, each family's parents and children (a chip stands in for a
 * child who stands elsewhere), siblings with no parents on the board, and
 * sims who stand with their partner away from their parents. `drawn`: the
 * links these lines show; the rest are drawn the board's usual way.
 */
export type GenLinks = {
  couples: { a: string; b: string; edgeIds: string[] }[];
  families: { parents: string[]; kids: string[]; ghosts: GenGhost[] }[];
  siblings: { kids: string[]; edgeIds: string[] }[];
  guests: { sim: string; parents: string[]; edgeIds: string[] }[];
  drawn: Set<string>;
};
/** A chip where a child would stand, naming them: they stand elsewhere (`x`, `y`: the place's top left). */
export type GenGhost = { target: string; edgeIds: string[]; x: number; y: number };

/** The columns a part of the tree fills in each row, where its sims stand, and the lines that run down through rows. */
type Span = [number, number];
type Run = { x: number; from: number; to: number };
type Shape = { rows: Map<number, Span[]>; col: Map<string, number>; ghosts: { key: string; col: number }[]; runs: Run[] };

const emptyShape = (): Shape => ({ rows: new Map(), col: new Map(), ghosts: [], runs: [] });
function fill(s: Shape, row: number, l: number, r: number): void {
  const a = s.rows.get(row);
  if (a) a.push([l, r]);
  else s.rows.set(row, [[l, r]]);
}
function moved(s: Shape, dx: number): Shape {
  if (!dx) return s;
  return {
    rows: new Map([...s.rows].map(([r, a]) => [r, a.map(([l, rr]): Span => [l + dx, rr + dx])])),
    col: new Map([...s.col].map(([id, c]) => [id, c + dx])),
    ghosts: s.ghosts.map((g) => ({ ...g, col: g.col + dx })),
    runs: s.runs.map((v) => ({ ...v, x: v.x + dx })),
  };
}
function mergeInto(a: Shape, b: Shape): void {
  for (const [r, sp] of b.rows) for (const [l, rr] of sp) fill(a, r, l, rr);
  for (const [id, c] of b.col) a.col.set(id, c);
  a.ghosts.push(...b.ghosts);
  a.runs.push(...b.runs);
}
const rowMin = (s: Shape, r: number) => Math.min(...s.rows.get(r)!.map((x) => x[0]));
const rowMax = (s: Shape, r: number) => Math.max(...s.rows.get(r)!.map((x) => x[1]));
const allMin = (s: Shape) => Math.min(...[...s.rows.keys()].map((r) => rowMin(s, r)));
const allMax = (s: Shape) => Math.max(...[...s.rows.keys()].map((r) => rowMax(s, r)));
/** Whether `a` moved by `dx` takes a column `b` fills, in any row. */
function overlaps(a: Shape, b: Shape, dx: number): boolean {
  for (const [r, sa] of a.rows) {
    const sb = b.rows.get(r);
    if (!sb) continue;
    for (const [l1, r1] of sa) for (const [l2, r2] of sb) if (l1 + dx < r2 - EPS && l2 < r1 + dx - EPS) return true;
  }
  return false;
}

type Member = { id: string; off: number; row: number };
type Unit = { anchor: string; members: Member[] };
/** A child under their parents, or a chip for one who stands elsewhere. */
type Entry = { kid?: string; ghost?: string; who: string; row: number };
type Group = { parents: string[]; low: number; entries: Entry[] };
type GhostSpec = { target: string; edgeIds: string[]; parents: string[]; row: number };

/** Partners and co-parents, strongest tie first: what makes two sims stand side by side. */
type Tie = { other: string; rank: number; edges: Edge[]; shared: number };
const TIE_RANK: Record<string, number> = { marriage: 0, romance: 1, divorced: 2 };
/** Two sims with a child and no partner link on the board. */
const COPARENT_RANK = 3;

/**
 * Where the line between two partners side by side starts its children's
 * stem, in columns from the left: between their cards in one row; else on
 * the line from the lower one's side to under the upper one.
 */
function ringAt(a: Member, b: Member): number {
  const [l, r] = a.off < b.off ? [a, b] : [b, a];
  if (l.row === r.row) return l.off + (1 + CW) / 2;
  const [lo, upper] = l.row > r.row ? [l, r] : [r, l];
  const from = lo.off < upper.off ? lo.off + CW : lo.off;
  return (from + upper.off + CW / 2) / 2;
}

/**
 * The tree: every family laid out together, parents centred over their
 * children, each couple side by side. A sim who married in keeps their own
 * row (Gen 1 by their own line): they stand in the column next to their
 * partner, and the place beside their partner stays free for the line
 * between them. Each family's descendants take their own columns, so no line
 * crosses another or runs behind a card. Columns: a card's left edge.
 */
function layTrees(
  sims: readonly SimNode[],
  edges: readonly Edge[],
  gen: Map<string, number>,
): {
  shapes: { shape: Shape; size: number; ids: string[] }[];
  links: Omit<GenLinks, 'families'> & { groups: Group[] };
  ghosts: Map<string, GhostSpec>;
  /** Places kept for a sim whose parents' family now stands over them: their line drops straight in. */
  grafted: Set<string>;
} {
  const byId = new Map(sims.map((n) => [n.id, n]));
  const ids = new Set(byId.keys());
  const parents = new Map<string, string[]>();
  const kidsOf = new Map<string, string[]>();
  const parentEdge = new Map<string, Edge>();
  for (const e of edges) {
    if (e.type !== 'parent' || !ids.has(e.a) || !ids.has(e.b) || e.a === e.b) continue;
    if ((parents.get(e.b) ?? []).includes(e.a)) continue;
    parents.set(e.b, [...(parents.get(e.b) ?? []), e.a]);
    kidsOf.set(e.a, [...(kidsOf.get(e.a) ?? []), e.b]);
    parentEdge.set(`${e.a}>${e.b}`, e);
  }
  const ps = (id: string) => parents.get(id) ?? [];
  const hasPar = (id: string) => ps(id).length > 0;
  const edgesTo = (kid: string, from: readonly string[]) =>
    from.flatMap((p) => (parentEdge.has(`${p}>${kid}`) ? [parentEdge.get(`${p}>${kid}`)!.id] : []));
  const ageRank = (id: string) => AGE_ORDER.indexOf(byId.get(id)!.age);
  const boardOrder = (a: string, b: string) => byId.get(a)!.x - byId.get(b)!.x || byId.get(a)!.y - byId.get(b)!.y || (a < b ? -1 : a > b ? 1 : 0);

  // Ties: partner links, and co-parents with none.
  const tieMap = new Map<string, Map<string, Tie>>();
  const tie = (a: string, b: string, rank: number, e?: Edge) => {
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      const m = tieMap.get(x) ?? new Map<string, Tie>();
      tieMap.set(x, m);
      const t = m.get(y) ?? { other: y, rank, edges: [], shared: 0 };
      t.rank = Math.min(t.rank, rank);
      if (e) t.edges.push(e);
      m.set(y, t);
    }
  };
  for (const e of edges) {
    if (!(e.type in TIE_RANK) || !ids.has(e.a) || !ids.has(e.b) || e.a === e.b) continue;
    tie(e.a, e.b, TIE_RANK[e.type]!, e);
  }
  for (const [, pp] of parents) {
    for (let i = 0; i < pp.length; i++) for (let j = i + 1; j < pp.length; j++) tie(pp[i]!, pp[j]!, COPARENT_RANK);
  }
  for (const [a, m] of tieMap) for (const t of m.values()) t.shared = (kidsOf.get(a) ?? []).filter((k) => ps(k).includes(t.other)).length;
  const ties = new Map<string, Tie[]>();
  for (const [a, m] of tieMap) ties.set(a, [...m.values()].sort((x, y) => x.rank - y.rank || y.shared - x.shared || boardOrder(x.other, y.other)));
  const top = (id: string) => ties.get(id)?.[0]?.other;

  // Of two partners, who the couple stands with: the one whose name their children carry; then the longer line.
  const ancestors = (id: string, seen = new Set<string>()): number => {
    for (const p of ps(id)) if (!seen.has(p)) {
      seen.add(p);
      ancestors(p, seen);
    }
    return seen.size;
  };
  const hostOf = (a: string, b: string): string => {
    const shared = (kidsOf.get(a) ?? []).filter((k) => ps(k).includes(b));
    const named = (x: string) => shared.filter((k) => byId.get(k)!.sur === byId.get(x)!.sur).length;
    if (named(a) !== named(b)) return named(a) > named(b) ? a : b;
    const da = ancestors(a);
    const db = ancestors(b);
    if (da !== db) return da > db ? a : b;
    if (ageRank(a) !== ageRank(b)) return ageRank(a) < ageRank(b) ? a : b;
    return a < b ? a : b;
  };

  // Who stands beside whom: a sim with no parents on the board beside their partner; of two
  // partners who both have parents here, the one who joins the other's family (a guest).
  const attach = new Map<string, string>();
  const reaches = (from: string, to: string) => {
    for (let x: string | undefined = from, n = 0; x !== undefined && n < 10000; x = attach.get(x), n++) if (x === to) return true;
    return false;
  };
  const order = [...sims].sort((a, b) => gen.get(a.id)! - gen.get(b.id)! || boardOrder(a.id, b.id)).map((n) => n.id);
  for (const s of order) {
    const p = top(s);
    if (!p) continue;
    const mutual = top(p) === s;
    if (!hasPar(s)) {
      if (hasPar(p) || !mutual || hostOf(s, p) === p) if (!reaches(p, s)) attach.set(s, p);
    } else if (hasPar(p) && mutual && hostOf(s, p) === p && !reaches(p, s)) attach.set(s, p);
  }
  const sats = new Map<string, string[]>();
  for (const [s, p] of attach) sats.set(p, [...(sats.get(p) ?? []), s]);
  for (const [p, list] of sats) {
    const rank = (s: string) => ties.get(p)!.findIndex((t) => t.other === s);
    list.sort((a, b) => rank(a) - rank(b));
  }

  // Units: a sim and the partners who stand beside them, the first on the right, the next on the left.
  const unitOf = new Map<string, Unit>();
  const memberOf = new Map<string, Member>();
  const anchorOf = (id: string) => {
    let x = id;
    for (let n = 0; attach.has(x) && n < 10000; n++) x = attach.get(x)!;
    return x;
  };
  for (const id of order) {
    const a = anchorOf(id);
    if (unitOf.has(a)) continue;
    const members: Member[] = [];
    const put = (m: string, off: number) => members.push({ id: m, off, row: gen.get(m)! });
    const chain = (s: string, at: number, dir: number): number => {
      put(s, at);
      let next = at + dir;
      for (const t of sats.get(s) ?? []) next = chain(t, next, dir);
      return next;
    };
    put(a, 0);
    let right = 1;
    let left = -1;
    (sats.get(a) ?? []).forEach((s, i) => {
      if (i % 2 === 0) right = chain(s, right, 1);
      else left = chain(s, left, -1);
    });
    const min = Math.min(...members.map((m) => m.off));
    for (const m of members) m.off -= min;
    members.sort((x, y) => x.off - y.off);
    const unit: Unit = { anchor: a, members };
    for (const m of members) {
      unitOf.set(m.id, unit);
      memberOf.set(m.id, m);
    }
  }

  // Partners side by side, with the links between them.
  const couples: GenLinks['couples'] = [];
  const side = new Set<string>();
  for (const u of new Set(unitOf.values())) {
    for (let i = 0; i + 1 < u.members.length; i++) {
      const a = u.members[i]!.id;
      const b = u.members[i + 1]!.id;
      const t = tieMap.get(a)?.get(b);
      if (!t) continue;
      couples.push({ a, b, edgeIds: t.edges.map((e) => e.id) });
      side.add(`${a}|${b}`).add(`${b}|${a}`);
    }
  }
  const adjacent = (a: string, b: string) => side.has(`${a}|${b}`);

  // Each child's place: under the two of their parents who stand side by side, else under one of
  // them (the one whose name they carry). Every other parent gets a chip for them.
  const groupBy = new Map<string, Group>();
  const ghosts = new Map<string, GhostSpec>();
  const groupFor = (parentIds: string[]): Group => {
    const sorted = [...parentIds].sort((x, y) => memberOf.get(x)!.off - memberOf.get(y)!.off);
    const key = sorted.join('|');
    let g = groupBy.get(key);
    if (!g) {
      g = { parents: sorted, low: Math.max(...sorted.map((p) => memberOf.get(p)!.row)), entries: [] };
      groupBy.set(key, g);
    }
    return g;
  };
  const split = (kid: string, from: string[]): string[][] => {
    const out: string[][] = [];
    const rest = new Set(from);
    for (const a of from) {
      if (!rest.has(a)) continue;
      const b = from.find((x) => x !== a && rest.has(x) && adjacent(a, x));
      if (!b) continue;
      rest.delete(a);
      rest.delete(b);
      out.push([a, b]);
    }
    const singles = [...rest].sort((x, y) => {
      const sx = byId.get(x)!.sur === byId.get(kid)!.sur ? 0 : 1;
      const sy = byId.get(y)!.sur === byId.get(kid)!.sur ? 0 : 1;
      const ax = parentEdge.get(`${x}>${kid}`)?.adopted ? 1 : 0;
      const ay = parentEdge.get(`${y}>${kid}`)?.adopted ? 1 : 0;
      return sx - sy || ax - ay || boardOrder(x, y);
    });
    return [...out, ...singles.map((p) => [p])];
  };
  // A chip only points elsewhere: it stands in the row right under the parents (the child's own row when that row is empty).
  const rowsInUse = new Set(sims.map((n) => gen.get(n.id)!));
  const addGhost = (kid: string, from: string[]) => {
    const key = `ghost:${kid}:${from.join('|')}`;
    const under = Math.max(...from.map((p) => gen.get(p)!)) + 1;
    const row = rowsInUse.has(under) && under <= gen.get(kid)! ? under : gen.get(kid)!;
    ghosts.set(key, { target: kid, edgeIds: edgesTo(kid, from), parents: from, row });
    groupFor(from).entries.push({ ghost: key, who: kid, row });
  };
  const guests: GenLinks['guests'] = [];
  /** A sim who stands with their partner's family: the places their parents keep for them. */
  const guestGhosts = new Map<string, string[]>();
  for (const kid of order) {
    const pp = ps(kid);
    if (!pp.length) continue;
    const sets = split(kid, pp);
    if (attach.has(kid)) {
      for (const s of sets) addGhost(kid, s);
      guestGhosts.set(kid, sets.map((s) => `ghost:${kid}:${s.join('|')}`));
      guests.push({ sim: kid, parents: pp, edgeIds: edgesTo(kid, pp) });
      continue;
    }
    groupFor(sets[0]!).entries.push({ kid, who: kid, row: gen.get(kid)! });
    for (const s of sets.slice(1)) addGhost(kid, s);
  }
  const groupsOf = new Map<Unit, Group[]>();
  for (const g of groupBy.values()) {
    const u = unitOf.get(g.parents[0]!)!;
    groupsOf.set(u, [...(groupsOf.get(u) ?? []), g]);
  }
  // The place kept for a sim who stands with their partner goes on the side away from that partner,
  // so their parents' family can stand over them with the siblings outward (see the grafting below).
  const awaySide = (e: Entry): number => {
    if (!e.ghost || !guestGhosts.get(e.who)?.includes(e.ghost)) return 0;
    const partner = attach.get(e.who);
    return partner && memberOf.get(e.who)!.off < memberOf.get(partner)!.off ? 1 : -1;
  };
  for (const list of groupsOf.values()) {
    for (const g of list) g.entries.sort((a, b) => awaySide(a) - awaySide(b) || ageRank(a.who) - ageRank(b.who) || boardOrder(a.who, b.who));
  }

  // Laying a unit and everyone below it.
  const laying = new Set<Unit>();
  const ghostShape = (key: string, row: number): Shape => {
    const s = emptyShape();
    fill(s, row, 0, 1);
    s.ghosts.push({ key, col: 0 });
    return s;
  };
  const center = (s: Shape, e: Entry) => (e.kid ? s.col.get(e.kid)! : s.ghosts.find((g) => g.key === e.ghost)!.col) + CW / 2;
  /** Children side by side, in order: each as far left as the rows already filled allow. */
  const pack = (items: { shape: Shape; entry: Entry; group: Group | null }[]): { frame: Shape; at: { entry: Entry; group: Group | null; c: number }[] } => {
    const frame = emptyShape();
    const at: { entry: Entry; group: Group | null; c: number }[] = [];
    let prev: { c: number; group: Group | null } | null = null;
    for (const it of items) {
      let dx = 0;
      if (prev) {
        const c0 = center(it.shape, it.entry);
        dx = prev.c + 1 - c0;
        let shared = false;
        for (const r of it.shape.rows.keys()) {
          if (!frame.rows.has(r)) continue;
          shared = true;
          const sib = r === it.entry.row && it.group === prev.group;
          dx = Math.max(dx, rowMax(frame, r) + (sib ? 0 : COUSIN_GAP) - rowMin(it.shape, r));
        }
        if (!shared) dx = Math.max(dx, allMax(frame) + COUSIN_GAP - allMin(it.shape));
      }
      const s = moved(it.shape, dx);
      mergeInto(frame, s);
      const c = center(s, it.entry);
      at.push({ entry: it.entry, group: it.group, c });
      prev = { c, group: it.group };
    }
    return { frame, at };
  };
  /**
   * Which side of a child the lines that rise through their parents' bar
   * run (a partner standing in the parents' row or above, theirs or a
   * descendant's): 1 right, -1 left, 0 both, null none. Such a child stands
   * at an end of their siblings, those lines on the outer side, so the bar
   * crosses nothing.
   */
  const riseSide = (shape: Shape, entry: Entry, g: Group): number | null => {
    const runs = shape.runs.filter((v) => v.from <= g.low && v.to >= g.low + 1);
    if (!runs.length) return null;
    const c = center(shape, entry);
    return runs.every((v) => v.x > c) ? 1 : runs.every((v) => v.x < c) ? -1 : 0;
  };
  const laidUnits = new Map<string, Shape>();
  const layUnit = (u: Unit, flip = false): Shape => {
    const memo = laidUnits.get(`${u.anchor}:${flip}`);
    if (memo) return memo;
    const maxOff = u.members[u.members.length - 1]!.off;
    const offOf = new Map(u.members.map((m) => [m.id, flip ? maxOff - m.off : m.off]));
    const own = emptyShape();
    for (const m of u.members) {
      const o = offOf.get(m.id)!;
      fill(own, m.row, o, o + 1);
      own.col.set(m.id, o);
    }
    // A partner in another row: the place under (or over) them, beside their partner, stays free for the line.
    for (let i = 0; i + 1 < u.members.length; i++) {
      const a = u.members[i]!;
      const b = u.members[i + 1]!;
      if (a.row === b.row || !adjacent(a.id, b.id)) continue;
      const [upper, lower] = a.row < b.row ? [a, b] : [b, a];
      const uo = offOf.get(upper.id)!;
      for (let r = upper.row + 1; r <= lower.row; r++) fill(own, r, uo, uo + 1);
      own.runs.push({ x: uo + CW / 2, from: upper.row, to: lower.row });
    }
    const ringOf = new Map<Group, number>();
    for (const g of groupsOf.get(u) ?? []) {
      const ms = g.parents.map((p) => ({ ...memberOf.get(p)!, off: offOf.get(p)! }));
      ringOf.set(g, ms.length === 2 ? ringAt(ms[0]!, ms[1]!) : ms[0]!.off + CW / 2);
    }
    const groups = [...ringOf.keys()].sort((a, b) => ringOf.get(a)! - ringOf.get(b)!);
    if (laying.has(u) || !groups.some((g) => g.entries.length)) {
      laidUnits.set(`${u.anchor}:${flip}`, own);
      return own;
    }
    laying.add(u);
    const items = groups.flatMap((g) => {
      const kids = g.entries.map((entry) => {
        const ku = entry.kid && unitOf.get(entry.kid)!.anchor === entry.kid ? unitOf.get(entry.kid)! : null;
        const shape = ku ? layUnit(ku) : ghostShape(entry.ghost ?? `lost:${entry.kid}`, entry.row);
        return { entry, group: g, shape, ku };
      });
      // The ways each such child can stand: as arranged, or turned round (their partners on the other side).
      type Kid = (typeof kids)[number];
      const ways = kids.flatMap((k) => {
        const side = riseSide(k.shape, k.entry, g);
        if (side === null) return [];
        const out: { k: Kid; shape: Shape; side: number; turned: boolean }[] = [{ k, shape: k.shape, side, turned: false }];
        if (k.ku) {
          const turned = layUnit(k.ku, true);
          out.push({ k, shape: turned, side: riseSide(turned, k.entry, g) ?? 0, turned: true });
        }
        return out;
      });
      // One at each end, their rising lines outward: as many as can be, turning as few round as can be, the right end first.
      type Way = (typeof ways)[number];
      let pick: [Way | null, Way | null] = [null, null];
      let best = 0;
      for (const r of [null, ...ways.filter((w) => w.side === 1)]) {
        for (const l of [null, ...ways.filter((w) => w.side === -1 && w.k !== r?.k)]) {
          const score = ((r ? 1 : 0) + (l ? 1 : 0)) * 100 - ((r?.turned ? 1 : 0) + (l?.turned ? 1 : 0)) * 10 + (r ? 1 : 0);
          if (score > best) {
            best = score;
            pick = [r, l];
          }
        }
      }
      for (const w of pick) if (w) w.k.shape = w.shape;
      const right = pick[0]?.k;
      const left = pick[1]?.k;
      return [...(left ? [left] : []), ...kids.filter((k) => k !== left && k !== right), ...(right ? [right] : [])];
    });
    laying.delete(u);
    const { frame, at } = pack(items);
    const kidC = new Map<Group, number[]>();
    for (const a of at) kidC.set(a.group!, [...(kidC.get(a.group!) ?? []), a.c]);
    const used = groups.filter((g) => kidC.has(g));
    const mid = (g: Group) => {
      const cs = kidC.get(g)!;
      return (Math.min(...cs) + Math.max(...cs)) / 2;
    };
    const ideal = used.reduce((s, g) => s + mid(g) - ringOf.get(g)!, 0) / used.length;
    const bar = (g: Group, t: number): Span => {
      const cs = kidC.get(g)!;
      return [Math.min(ringOf.get(g)! + t, ...cs), Math.max(ringOf.get(g)! + t, ...cs)];
    };
    /**
     * What a place for the parents costs: two families' bars sharing a
     * stretch (their children's order broken) costs most; a bar crossing a
     * line that rises from a row below (a partner's, or a drop to a
     * grandchild) costs one each. Most families cost nothing.
     */
    const cost = (t: number) => {
      let c = 0;
      for (let i = 0; i + 1 < used.length; i++) {
        const g = used[i]!;
        const h = used[i + 1]!;
        if (!(ringOf.get(h)! + t > Math.max(...kidC.get(g)!) + EPS && ringOf.get(g)! + t < Math.min(...kidC.get(h)!) - EPS)) c += 10;
      }
      for (const g of used) {
        const [l, r] = bar(g, t);
        for (const v of frame.runs) if (v.from <= g.low && v.to >= g.low + 1 && v.x > l + EPS && v.x < r - EPS) c += 1;
      }
      return c;
    };
    // The nearest place to centred over the children that costs least.
    const reach = Math.ceil((allMax(frame) - allMin(frame) + u.members.length + 4) / 0.25);
    let t = ideal;
    let least = Infinity;
    for (let k = 0; k <= 2 * reach && least > 0; k++) {
      const cand = ideal + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.25;
      if (overlaps(own, frame, cand)) continue;
      const c = cost(cand);
      if (c < least) {
        least = c;
        t = cand;
      }
    }
    const out = frame;
    mergeInto(out, moved(own, t));
    for (const g of used) {
      const [l, r] = bar(g, t);
      fill(out, g.low, l - CW / 2, r - CW / 2 + 1);
    }
    // A child more than a row below: their drop keeps a free place in the rows between.
    for (const a of at) {
      const low = a.group!.low;
      if (a.entry.row <= low + 1) continue;
      for (let r = low + 1; r < a.entry.row; r++) fill(out, r, a.c - CW / 2, a.c - CW / 2 + 1);
      out.runs.push({ x: a.c, from: low, to: a.entry.row });
    }
    laidUnits.set(`${u.anchor}:${flip}`, out);
    return out;
  };

  // Trees: from each sim with no parents on the board. Siblings with none stand together.
  const roots = [...new Set(unitOf.values())].filter((u) => !hasPar(u.anchor) || !ps(u.anchor).some((p) => unitOf.has(p)));
  const rootSet = new Set(roots.map((u) => u.anchor));
  const sibUp = new Map(roots.map((u) => [u.anchor, u.anchor]));
  const sibRoot = (id: string): string => {
    let r = id;
    while (sibUp.get(r) !== r) r = sibUp.get(r)!;
    return r;
  };
  const sibEdges: Edge[] = [];
  for (const e of edges) {
    if (e.type !== 'sibling' || !rootSet.has(e.a) || !rootSet.has(e.b)) continue;
    sibUp.set(sibRoot(e.a), sibRoot(e.b));
    sibEdges.push(e);
  }
  const sibGroups = new Map<string, Unit[]>();
  for (const u of roots) sibGroups.set(sibRoot(u.anchor), [...(sibGroups.get(sibRoot(u.anchor)) ?? []), u]);
  const siblings: GenLinks['siblings'] = [];
  const shapes: { shape: Shape; size: number; ids: string[] }[] = [];
  for (const list of sibGroups.values()) {
    list.sort((a, b) => ageRank(a.anchor) - ageRank(b.anchor) || boardOrder(a.anchor, b.anchor));
    let shape: Shape;
    if (list.length === 1) shape = layUnit(list[0]!);
    else {
      const virtual: Group = { parents: [], low: 0, entries: [] };
      shape = pack(list.map((u) => ({ shape: layUnit(u), entry: { kid: u.anchor, who: u.anchor, row: gen.get(u.anchor)! }, group: virtual }))).frame;
      const kids = new Set(list.map((u) => u.anchor));
      siblings.push({ kids: [...kids], edgeIds: sibEdges.filter((e) => kids.has(e.a) && kids.has(e.b)).map((e) => e.id) });
    }
    shapes.push({ shape, size: shape.col.size, ids: [...shape.col.keys()] });
  }
  // Anyone a loop in the data left out (a sim their own ancestor): a tree of their own.
  const placed = new Set(shapes.flatMap((s) => s.ids));
  for (const u of new Set(unitOf.values())) {
    if (placed.has(u.anchor)) continue;
    const shape = layUnit(u);
    for (const id of shape.col.keys()) placed.add(id);
    shapes.push({ shape, size: shape.col.size, ids: [...shape.col.keys()] });
  }

  // A sim who stands with their partner's family: their parents' family stands right over them, its
  // place for them on them, wherever that takes nothing another line or card already has. Their line
  // then drops straight in, with no chip. Where it would, the chips stay.
  const grafted = new Set<string>();
  for (const [sim, keys] of guestGhosts) {
    for (const key of keys) {
      const hi = shapes.findIndex((t) => t.shape.col.has(sim));
      const pi = shapes.findIndex((t) => t.shape.ghosts.some((x) => x.key === key));
      if (hi < 0 || pi < 0 || hi === pi || ghosts.get(key)!.row !== gen.get(sim)) continue;
      const host = shapes[hi]!.shape;
      const theirs = shapes[pi]!.shape;
      const at = theirs.ghosts.find((x) => x.key === key)!.col;
      const row = ghosts.get(key)!.row;
      const rest: Shape = {
        ...theirs,
        rows: new Map([...theirs.rows].map(([r, sp]) => [r, r === row ? sp.filter(([l, rr]) => Math.abs(l - at) > EPS || Math.abs(rr - at - 1) > EPS) : sp])),
        ghosts: theirs.ghosts.filter((x) => x.key !== key),
      };
      const dx = host.col.get(sim)! - at;
      if (overlaps(rest, host, dx)) continue;
      mergeInto(host, moved(rest, dx));
      shapes[hi] = { shape: host, size: host.col.size, ids: [...host.col.keys()] };
      shapes.splice(pi, 1);
      grafted.add(key);
    }
  }
  // Their chip names only the parents whose family could not stand over them.
  const chipped = guests.flatMap((g) => {
    const left = (guestGhosts.get(g.sim) ?? []).filter((k) => !grafted.has(k)).flatMap((k) => ghosts.get(k)!.parents);
    return left.length ? [{ sim: g.sim, parents: left, edgeIds: edgesTo(g.sim, left) }] : [];
  });

  const drawn = new Set<string>();
  for (const c of couples) for (const id of c.edgeIds) drawn.add(id);
  for (const g of groupBy.values()) for (const e of g.entries) {
    if (e.kid) for (const id of edgesTo(e.kid, g.parents)) drawn.add(id);
    else for (const id of ghosts.get(e.ghost!)!.edgeIds) drawn.add(id);
  }
  for (const s of siblings) for (const id of s.edgeIds) drawn.add(id);
  return { shapes, links: { couples, siblings, guests: chipped, drawn, groups: [...groupBy.values()] }, ghosts, grafted };
}

/**
 * The board laid out by generation: one row per generation, top to bottom,
 * each family as a tree (see layTrees), the families side by side, biggest
 * first. Sims with no family on the board come after, in a grid, and pets
 * last. With `only`, just those sims are laid out (one family), counted as
 * the whole board counts them. Only positions change: the board's own
 * arrangement is untouched, and sims left out keep their places.
 */
export function generationLayout(
  nodes: readonly SimNode[],
  edges: readonly Edge[],
  mode: GenMode,
  only?: ReadonlySet<string>,
): { nodes: SimNode[]; rows: GenRow[]; links: GenLinks } {
  const sims = nodes.filter((n) => !n.species);
  const laid = only ? sims.filter((n) => only.has(n.id)) : sims;
  const pets = only ? [] : nodes.filter((n) => n.species);
  const byId = new Map(sims.map((n) => [n.id, n]));
  const gen = generations(sims, edges, mode);
  const stepY = CARD_H + GEN_ROW_GAP;
  const fams = familiesOf(laid, edges);
  const famOf = new Map<string, number>();
  fams.forEach((f, i) => f.forEach((id) => famOf.set(id, i)));
  const inTrees = laid.filter((n) => only || fams[famOf.get(n.id)!]!.length > 1);
  const alone = only ? [] : fams.filter((f) => f.length === 1).map((f) => byId.get(f[0]!)!);

  const { shapes, links, ghosts, grafted } = layTrees(inTrees, edges, gen);
  // Families biggest first; within one, the biggest tree, then each tree beside the ones it is joined to.
  const famSize = (i: number) => fams[i]!.length;
  const treeOf = new Map<string, number>();
  shapes.forEach((s, i) => s.ids.forEach((id) => treeOf.set(id, i)));
  const joins = (i: number, j: number) =>
    edges.filter((e) => FAMILY_TIES.has(e.type) && ((treeOf.get(e.a) === i && treeOf.get(e.b) === j) || (treeOf.get(e.a) === j && treeOf.get(e.b) === i))).length;
  const byFam = new Map<number, number[]>();
  shapes.forEach((s, i) => {
    const f = famOf.get(s.ids[0]!)!;
    byFam.set(f, [...(byFam.get(f) ?? []), i]);
  });
  const famOrder = [...byFam.keys()].sort((a, b) => famSize(b) - famSize(a) || Math.min(...byFam.get(a)!) - Math.min(...byFam.get(b)!));
  const placedTrees: { i: number; first: boolean }[] = [];
  for (const f of famOrder) {
    const rest = [...byFam.get(f)!].sort((a, b) => shapes[b]!.size - shapes[a]!.size || a - b);
    const done: number[] = [];
    while (rest.length) {
      let pick = 0;
      if (done.length) {
        let best = -1;
        rest.forEach((t, k) => {
          const n = done.reduce((s, d) => s + joins(t, d), 0);
          if (n > best) {
            best = n;
            pick = k;
          }
        });
      }
      const t = rest.splice(pick, 1)[0]!;
      placedTrees.push({ i: t, first: !done.length });
      done.push(t);
    }
  }
  const col = new Map<string, number>();
  const ghostCol = new Map<string, number>();
  let cursor = 0;
  placedTrees.forEach(({ i, first }, k) => {
    const s = shapes[i]!.shape;
    if (k) cursor += first ? FAMILY_GAP / STEP_X : TREE_GAP;
    const dx = cursor - allMin(s);
    for (const [id, c] of s.col) col.set(id, c + dx);
    for (const g of s.ghosts) ghostCol.set(g.key, g.col + dx);
    cursor = allMax(s) + dx - COL_GAP / STEP_X;
  });

  const placed: SimNode[] = [];
  const rows: GenRow[] = [];
  const bands = [...new Set([...col.keys()].map((id) => gen.get(id)!))].sort((a, b) => a - b);
  const yOf = new Map(bands.map((g, i) => [g, i * stepY]));
  const count = new Map<number, number>();
  for (const [id, c] of col) {
    const g = gen.get(id)!;
    count.set(g, (count.get(g) ?? 0) + 1);
    placed.push({ ...byId.get(id)!, x: Math.round(c * STEP_X), y: yOf.get(g)!, ox: 0, oy: 0 });
  }
  const right = Math.round(cursor * STEP_X) + 80;
  bands.forEach((g, i) => rows.push({ gen: g, label: genLabel(g), kind: 'gen', y: yOf.get(g)!, h: CARD_H, count: count.get(g) ?? 0, x2: right, rule: i ? 'dash' : 'none' }));
  let top = bands.length * stepY;

  // A chip for each child who stands elsewhere, in the place they would take under these parents.
  const families: GenLinks['families'] = links.groups
    .filter((g) => g.entries.length)
    .map((g) => ({
      parents: g.parents,
      kids: g.entries.flatMap((e) =>
        e.kid && col.has(e.kid) ? [e.kid] : e.ghost && grafted.has(e.ghost) && col.has(ghosts.get(e.ghost)!.target) ? [ghosts.get(e.ghost)!.target] : [],
      ),
      ghosts: g.entries.flatMap((e): GenGhost[] => {
        if (!e.ghost || !ghostCol.has(e.ghost)) return [];
        const spec = ghosts.get(e.ghost)!;
        return [{ target: spec.target, edgeIds: spec.edgeIds, x: Math.round(ghostCol.get(e.ghost)! * STEP_X), y: yOf.get(spec.row) ?? 0 }];
      }),
    }));

  // A grid for the rest: sims with no family on the board, then pets.
  const grid = (list: readonly SimNode[], g: number, label: string, kind: GenRow['kind']) => {
    if (!list.length) return;
    top += GRID_GAP;
    const lineH = CARD_H + GRID_ROW_GAP;
    list
      .slice()
      .sort((a, b) => a.x - b.x || a.y - b.y)
      .forEach((n, i) => placed.push({ ...n, x: (i % GRID_PER_LINE) * STEP_X, y: top + Math.floor(i / GRID_PER_LINE) * lineH, ox: 0, oy: 0 }));
    const lines = Math.ceil(list.length / GRID_PER_LINE);
    rows.push({ gen: g, label, kind, y: top, h: lines * lineH - GRID_ROW_GAP, count: list.length, x2: Math.min(list.length, GRID_PER_LINE) * STEP_X - COL_GAP + 80, rule: rows.length ? 'solid' : 'none' });
    top += lines * lineH - GRID_ROW_GAP + GEN_ROW_GAP;
  };
  // With no parents, children or partners on the board, each is a family of one: Gen 1 in both counts.
  grid(alone, 1, 'Gen 1, families of one', 'alone');
  grid(pets, Infinity, 'Pets', 'pets');
  // Sims left out (another family) keep their board places; the view hides them.
  if (only) for (const n of nodes) if (!only.has(n.id) || n.species) placed.push(n);
  const { groups: _groups, ...rest } = links;
  return { nodes: placed, rows, links: { ...rest, families } };
}

/**
 * A sim's family tree: everyone of their blood (their ancestors, the
 * siblings linked to any of them, and everyone descended from those, adopted
 * children too), and who married in: the partners, exes and co-parents of
 * those relatives. A married-in sim's own parents aren't in it: they belong
 * to another family's tree.
 */
export function familyTreeOf(id: string, edges: readonly Edge[]): Set<string> {
  const parents = parentsMap(edges);
  const children = new Map<string, string[]>();
  const siblings = new Map<string, string[]>();
  const partners = new Map<string, string[]>();
  const link = (m: Map<string, string[]>, a: string, b: string) => m.set(a, [...(m.get(a) ?? []), b]);
  for (const e of edges) {
    if (e.type === 'parent') link(children, e.a, e.b);
    else if (e.type === 'sibling') {
      link(siblings, e.a, e.b);
      link(siblings, e.b, e.a);
    } else if (e.type === 'marriage' || e.type === 'romance' || e.type === 'divorced') {
      link(partners, e.a, e.b);
      link(partners, e.b, e.a);
    }
  }
  const tops = new Set([id]);
  for (const t of tops) for (const p of parents.get(t) ?? []) tops.add(p);
  for (const t of [...tops]) for (const s of siblings.get(t) ?? []) tops.add(s);
  const blood = new Set(tops);
  for (const b of blood) for (const c of children.get(b) ?? []) blood.add(c);
  const out = new Set(blood);
  for (const b of blood) {
    for (const p of partners.get(b) ?? []) out.add(p);
    for (const c of children.get(b) ?? []) for (const p of parents.get(c) ?? []) out.add(p);
  }
  return out;
}
