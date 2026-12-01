import { CARD_H, CARD_MIN_W, hasDied } from './constants.ts';
import type { Edge, SimNode } from '../types/whiteboard.ts';

/**
 * Which sims are Gen 1: the oldest ancestors on the board, family-tree names
 * too ('known', "Oldest in the tree"); or the oldest sims who had a life in
 * the game, living or passed away, with the names only the family tree
 * keeps above them, before Gen 1 ('sims', "Oldest sims"; see hadLife).
 */
export type GenMode = 'known' | 'sims';

/**
 * A sim who had a life in the game, living or passed away: the save has
 * them as a sim (their id, traits, aspiration, life stage), or they live on
 * the board (a planned sim, a premade on a board with no save yet). A name
 * only the game's family tree keeps (Cordelia Thebe II, "Unknown Behr"), and
 * one passed away the board has no life for (lore typed in, the starter
 * board's late townies), is not: they stand above the sims, before Gen 1.
 * A cause of death is no sign either way: the family tree keeps that too.
 */
export function hadLife(n: Pick<SimNode, 'treeId' | 'saveSimId' | 'state'>): boolean {
  return !n.treeId && (!!n.saveSimId || !hasDied(n.state));
}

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
 * parents count. In 'sims' mode only parents who had a life in the game do
 * (hadLife): Bella and Mortimer Goth, passed away, are Gen 1 and their
 * daughter Cassandra Gen 2, while Mortimer's mother Cornelia, a name only in
 * the family tree, gets a row above, numbered 0, -1 and so on by her own
 * known generation.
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

  // Sims mode. Family-tree names with a sim below them: those are ancestors, before Gen 1.
  const children = new Map<string, string[]>();
  for (const [c, ps] of parents) for (const p of ps) children.set(p, [...(children.get(p) ?? []), c]);
  const isSim = (id: string) => {
    const n = byId.get(id);
    return !!n && hadLife(n);
  };
  const simBelow = new Map<string, boolean>();
  const hasSimBelow = (id: string, seen = new Set<string>()): boolean => {
    const hit = simBelow.get(id);
    if (hit !== undefined) return hit;
    if (seen.has(id)) return false;
    seen.add(id);
    const r = (children.get(id) ?? []).some((c) => ids.has(c) && (isSim(c) || hasSimBelow(c, seen)));
    simBelow.set(id, r);
    return r;
  };
  const simAbove = new Map<string, boolean>();
  const hasSimAbove = (id: string, seen = new Set<string>()): boolean => {
    const hit = simAbove.get(id);
    if (hit !== undefined) return hit;
    if (seen.has(id)) return false;
    seen.add(id);
    const r = (parents.get(id) ?? []).some((p) => ids.has(p) && (isSim(p) || hasSimAbove(p, seen)));
    simAbove.set(id, r);
    return r;
  };
  // Before Gen 1: family-tree names with a sim below them and none above, and family-tree
  // names whose parents all sit before Gen 1 (a great-uncle). A name between two sims (a
  // sim's parent the save forgot, their own parent a sim) is counted from their parents.
  const before = new Set(nodes.filter((n) => !hadLife(n) && hasSimBelow(n.id) && !hasSimAbove(n.id)).map((n) => n.id));
  for (let grew = true; grew; ) {
    grew = false;
    for (const n of nodes) {
      if (before.has(n.id) || hadLife(n)) continue;
      const ps = (parents.get(n.id) ?? []).filter((p) => ids.has(p));
      if (ps.length && ps.every((p) => before.has(p))) {
        before.add(n.id);
        grew = true;
      }
    }
  }
  const fromSims = new Map<string, number>();
  const gl = (id: string, seen = new Set<string>()): number => {
    const hit = fromSims.get(id);
    if (hit !== undefined) return hit;
    if (seen.has(id)) return 1;
    seen.add(id);
    const ps = (parents.get(id) ?? []).filter((p) => ids.has(p) && !before.has(p));
    const g = ps.length ? 1 + Math.max(...ps.map((p) => gl(p, seen))) : 1;
    fromSims.set(id, g);
    return g;
  };
  // Each ancestor right above their highest child: a family-tree parent of a Gen 1 sim is Before Gen 1,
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
    // A family-tree parent of a Gen 3 sim (their partner a sim) sits in Gen 2, beside that partner.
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
/**
 * Room between two partners side by side, wider than between other cards:
 * their ring and its arrows stand in it (a ring needs UNION_MIN_GAP, 46px,
 * with the arrowheads either side; COL_GAP's 40px squeezed them).
 */
export const PARTNER_GAP = 100;
/** From one partner's column to the next's, in columns. */
const PARTNER_STEP = 1 + (PARTNER_GAP - COL_GAP) / STEP_X;
/**
 * Partners in different rows meet at their cards' sides, never at a card's
 * foot (user, Dec 1): the line leaves the upper one's side, runs down
 * CROSS_RISE out from it, and on into the lower one's side, their ring
 * midway along that stretch (PARTNER_GAP − CROSS_RISE, 80px). They stand
 * PARTNER_STEP apart like partners in one row: wider moved whole families
 * about and crossed more lines.
 */
export const CROSS_RISE = 20;
/**
 * Where the line between partners in different rows runs down, in columns:
 * CROSS_RISE out from the upper one's side facing the lower one.
 */
function riseAt(upperOff: number, lowerOff: number): number {
  return lowerOff > upperOff ? upperOff + CW + CROSS_RISE / STEP_X : upperOff - CROSS_RISE / STEP_X;
}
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
 * side by side, each family's parents and children, and siblings with no
 * parents on the board. `drawn`: the links these lines show; the rest are
 * drawn the board's usual way.
 */
export type GenLinks = {
  couples: { a: string; b: string; edgeIds: string[] }[];
  families: { parents: string[]; kids: string[] }[];
  siblings: { kids: string[]; edgeIds: string[] }[];
  drawn: Set<string>;
};

/** The columns a part of the tree fills in each row, where its sims stand, and the lines that run down through rows. */
type Span = [number, number];
type Run = { x: number; from: number; to: number };
/**
 * `grafts`: the places kept for sims whose parents' family stands over them
 * in this part (see layUnit). `cost`: the crossings its lines could not
 * avoid, to choose between ways of laying it out.
 */
type Shape = { rows: Map<number, Span[]>; col: Map<string, number>; ghosts: { key: string; col: number }[]; runs: Run[]; grafts: string[]; cost: number };

const emptyShape = (): Shape => ({ rows: new Map(), col: new Map(), ghosts: [], runs: [], grafts: [], cost: 0 });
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
    grafts: [...s.grafts],
    cost: s.cost,
  };
}
function mergeInto(a: Shape, b: Shape): void {
  for (const [r, sp] of b.rows) for (const [l, rr] of sp) fill(a, r, l, rr);
  for (const [id, c] of b.col) a.col.set(id, c);
  a.ghosts.push(...b.ghosts);
  a.runs.push(...b.runs);
  a.grafts.push(...b.grafts);
  a.cost += b.cost;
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
 * stem, in columns from the left: between their cards in one row; else
 * midway along the stretch into the lower one's side (see CROSS_RISE).
 */
function ringAt(a: Member, b: Member): number {
  const [l, r] = a.off < b.off ? [a, b] : [b, a];
  // Midway between the left card's right edge and the right card's left edge.
  if (l.row === r.row) return (l.off + CW + r.off) / 2;
  const [lo, upper] = l.row > r.row ? [l, r] : [r, l];
  const side = lo.off < upper.off ? lo.off + CW : lo.off;
  return (side + riseAt(upper.off, lo.off)) / 2;
}

/**
 * The tree: every family laid out together, parents centred over their
 * children, each couple side by side. A sim who married in keeps their own
 * row (Gen 1 by their own line): they stand in the column next to their
 * partner, and the place beside their partner stays free for the line
 * between them. Each family's descendants take their own columns, so no line
 * crosses another or runs behind a card. Columns: a card's left edge.
 */
/** Two partners as one key, whichever comes first. */
const coupleKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function layTrees(
  sims: readonly SimNode[],
  edges: readonly Edge[],
  gen: Map<string, number>,
  /** Couples (coupleKey) who stand with the other partner's family this time (see generationLayout). */
  swap: ReadonlySet<string> = new Set(),
  /** Co-parents (coupleKey) who don't join each other's line this time, each standing with their own family (see generationLayout). */
  apart: ReadonlySet<string> = new Set(),
): {
  shapes: { shape: Shape; size: number; ids: string[] }[];
  links: Omit<GenLinks, 'families'> & { groups: Group[]; fromBadge: Set<string> };
  ghosts: Map<string, GhostSpec>;
  /** Places kept for a sim whose parents' family now stands over them: their line drops straight in. */
  grafted: Set<string>;
  /**
   * Each sim who stands with their partner's family, both with parents on
   * the board, and the couple (coupleKey): standing with the other family
   * may bring them nearer their parents (see generationLayout).
   */
  guests: { id: string; key: string }[];
  /**
   * Co-parents with a family of their own who joined a host's line beside
   * another partner (`host`): their family stands over them there, and may
   * push the children of anyone in that line (`line`) away (see
   * generationLayout).
   */
  coparents: { id: string; host: string; key: string; line: string[] }[];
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
  const hostFor = (a: string, b: string): string => {
    const h = hostOf(a, b);
    return swap.has(coupleKey(a, b)) ? (h === a ? b : a) : h;
  };
  const attach = new Map<string, string>();
  const anchorOfNow = (id: string) => {
    let x = id;
    for (let n = 0; attach.has(x) && n < 10000; n++) x = attach.get(x)!;
    return x;
  };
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
    } else if (hasPar(p) && mutual && hostFor(s, p) === p && !reaches(p, s)) attach.set(s, p);
  }
  // Two parents of a child who would still stand apart (a secret father, married to someone else):
  // the one who stands alone, no partner beside them yet, joins the other, so the child hangs from
  // the line between them. Their own parents then stand over them (the grafting below).
  const hasSats = (x: string) => [...attach.values()].includes(x);
  const coparents: { id: string; host: string; key: string }[] = [];
  for (const kid of order) {
    const pp = ps(kid);
    if (pp.length !== 2) continue;
    const [a, b] = pp as [string, string];
    if (anchorOfNow(a) === anchorOfNow(b)) continue;
    const free = (x: string) => !attach.has(x) && !hasSats(x);
    const guest = free(a) && free(b) ? (hostFor(a, b) === a ? b : a) : free(a) && top(a) === b ? a : free(b) && top(b) === a ? b : free(a) ? a : free(b) ? b : null;
    if (!guest) continue;
    const host = guest === a ? b : a;
    // Kept apart this time (see generationLayout): they stand with their own family, and the child
    // hangs from the couple's badge, drawn the usual way.
    if (apart.has(coupleKey(guest, host))) continue;
    if (reaches(host, guest)) continue;
    attach.set(guest, host);
    // A parent with a family of their own, joining a host who stands with a partner already: their
    // family will stand over them inside the host's line, maybe in the very rows the host's
    // children stand in (Tybalt Capp's, over him beside Judith Ward, beside Thorne Bailey).
    if (hasPar(guest) && !free(host)) coparents.push({ id: guest, host, key: coupleKey(guest, host) });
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
      let next = at + dir * PARTNER_STEP;
      for (const t of sats.get(s) ?? []) next = chain(t, next, dir);
      return next;
    };
    put(a, 0);
    let right = PARTNER_STEP;
    let left = -PARTNER_STEP;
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
  /** A sim who stands with their partner's family: the places their parents keep for them. */
  const guestGhosts = new Map<string, string[]>();
  /** Whom each child stands under. */
  const homeOf = new Map<string, string[]>();
  /**
   * Children of two partners who don't stand side by side (Planned (2) Capp,
   * of Mortimer and Beatrice, his secret lover): one line from the couple's
   * badge, drawn the usual way like their partner line, never one from each
   * parent's card (user, Nov 29). They still stand under one of them.
   */
  const fromBadge = new Set<string>();
  for (const kid of order) {
    const pp = ps(kid);
    if (!pp.length) continue;
    const sets = split(kid, pp);
    if (attach.has(kid)) {
      for (const s of sets) addGhost(kid, s);
      guestGhosts.set(kid, sets.map((s) => `ghost:${kid}:${s.join('|')}`));
      continue;
    }
    if (pp.length === 2 && sets.length === 2 && (tieMap.get(pp[0]!)?.get(pp[1]!)?.edges.length ?? 0) > 0) fromBadge.add(kid);
    groupFor(sets[0]!).entries.push({ kid, who: kid, row: gen.get(kid)! });
    homeOf.set(kid, sets[0]!);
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

  // The tree each unit is part of: its top unit, up through the parents each anchor stands under.
  const rootOf = (u: Unit): Unit => {
    let a = u.anchor;
    for (let n = 0; homeOf.has(a) && n < 10000; n++) a = unitOf.get(homeOf.get(a)![0]!)!.anchor;
    return unitOf.get(a)!;
  };
  // Which tree stands over which sim who married in: their parents' tree, into the tree they stand in,
  // never one tree inside itself or two inside each other.
  const embedOf = new Map<string, Unit>();
  const into = new Map<Unit, Unit[]>();
  const holds = (a: Unit, b: Unit, seen = new Set<Unit>()): boolean => {
    if (a === b) return true;
    if (seen.has(a)) return false;
    seen.add(a);
    return (into.get(a) ?? []).some((x) => holds(x, b, seen));
  };
  const claimed = new Set<Unit>();
  for (const [sim, keys] of guestGhosts) {
    for (const key of keys) {
      const theirs = rootOf(unitOf.get(ghosts.get(key)!.parents[0]!)!);
      const host = rootOf(unitOf.get(sim)!);
      if (theirs === host || claimed.has(theirs) || holds(theirs, host)) continue;
      claimed.add(theirs);
      embedOf.set(key, theirs);
      into.set(host, [...(into.get(host) ?? []), theirs]);
    }
  }
  // A family standing over a sim who married in turns toward their partner at every level, not only
  // at the sim's own place: each branch on the way down to them stands on the partner's side, the
  // other branches (an aunt's family, say) outward. Else those would stand between the couple and
  // the partner's parents and pull the couple away from them.
  const pathSide = new Map<string, number>();
  for (const [key, tree] of embedOf) {
    const g = ghosts.get(key)!;
    const dir = awaySide({ ghost: key, who: g.target, row: g.row });
    let a = unitOf.get(g.parents[0]!)!.anchor;
    for (let n = 0; homeOf.has(a) && unitOf.get(a) !== tree && n < 10000; n++) {
      if (!pathSide.has(a)) pathSide.set(a, dir);
      a = unitOf.get(homeOf.get(a)![0]!)!.anchor;
    }
  }
  const sideOf = (e: Entry) => awaySide(e) || (e.kid ? (pathSide.get(e.kid) ?? 0) : 0);
  for (const list of groupsOf.values()) {
    for (const g of list) g.entries.sort((a, b) => sideOf(a) - sideOf(b) || ageRank(a.who) - ageRank(b.who) || boardOrder(a.who, b.who));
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
    // A partner in another row: the column their line runs down beside the upper one stays free, in
    // every row it passes, and so does the stretch into the lower one's side (see CROSS_RISE).
    const g = CROSS_RISE / STEP_X;
    for (let i = 0; i + 1 < u.members.length; i++) {
      const a = u.members[i]!;
      const b = u.members[i + 1]!;
      if (a.row === b.row || !adjacent(a.id, b.id)) continue;
      const [upper, lower] = a.row < b.row ? [a, b] : [b, a];
      const uo = offOf.get(upper.id)!;
      const lo = offOf.get(lower.id)!;
      const x = riseAt(uo, lo);
      for (let r = upper.row; r < lower.row; r++) fill(own, r, x - g, x + g);
      if (lo > uo) fill(own, lower.row, x - g, lo);
      else fill(own, lower.row, lo + 1, x + g);
      own.runs.push({ x, from: upper.row, to: lower.row });
    }
    // A sim who married in: their parents' family stands over them, its place for them on them; where
    // that takes a place the couple has, it moves out (away from the partner, where their siblings
    // stand), their parents' bar reaching over to them through empty room.
    for (const m of u.members) {
      const partner = attach.get(m.id);
      for (const key of guestGhosts.get(m.id) ?? []) {
        const tree = embedOf.get(key);
        const spec = ghosts.get(key)!;
        if (!tree || !partner || laying.has(tree) || spec.row !== m.row) continue;
        const theirs = layUnit(tree);
        const ghost = theirs.ghosts.find((x) => x.key === key);
        if (!ghost) continue;
        const rest: Shape = {
          ...theirs,
          rows: new Map([...theirs.rows].map(([r, sp]) => [r, r === spec.row ? sp.filter(([l, rr]) => Math.abs(l - ghost.col) > EPS || Math.abs(rr - ghost.col - 1) > EPS) : sp])),
          ghosts: theirs.ghosts.filter((x) => x.key !== key),
        };
        const c = offOf.get(m.id)!;
        const outward = c < offOf.get(partner)! ? -1 : 1;
        const low = Math.max(...spec.parents.map((p) => gen.get(p)!));
        const reach = Math.ceil((allMax(rest) - allMin(rest) + u.members.length + 4) / 0.25);
        for (let k = 0; k <= reach; k++) {
          const e = k * 0.25 * outward;
          const bridge = emptyShape();
          fill(bridge, low, Math.min(c, c + e), Math.max(c, c + e) + 1);
          if (overlaps(rest, own, c - ghost.col + e) || overlaps(bridge, own, 0)) continue;
          mergeInto(own, moved(rest, c - ghost.col + e));
          mergeInto(own, bridge);
          own.runs.push({ x: c + CW / 2, from: low, to: m.row });
          own.grafts.push(key);
          break;
        }
      }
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
      // The branch down to a sim who married in stands on their partner's side (pathSide), even if it turns round.
      type Way = (typeof ways)[number];
      const toward = (w: Way | null, end: number) => {
        const want = w?.k.entry.kid ? (pathSide.get(w.k.entry.kid) ?? 0) : 0;
        return want === end ? 20 : want === -end ? -20 : 0;
      };
      let pick: [Way | null, Way | null] = [null, null];
      let best = -Infinity;
      for (const r of [null, ...ways.filter((w) => w.side === 1)]) {
        for (const l of [null, ...ways.filter((w) => w.side === -1 && w.k !== r?.k)]) {
          const score = ((r ? 1 : 0) + (l ? 1 : 0)) * 100 - ((r?.turned ? 1 : 0) + (l?.turned ? 1 : 0)) * 10 + (r ? 1 : 0) + toward(r, 1) + toward(l, -1);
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
        // Anything of the children's families in the parents' own row has lines down through the bar's gap.
        for (const [a] of frame.rows.get(g.low) ?? []) if (a + CW > l + EPS && a < r - EPS) c += 1;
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
    out.cost += least;
    laidUnits.set(`${u.anchor}:${flip}`, out);
    return out;
  };

  // Trees: from each sim with no parents on the board. Siblings with none stand together.
  const roots = [...new Set(unitOf.values())].filter((u) => (!hasPar(u.anchor) || !ps(u.anchor).some((p) => unitOf.has(p))) && !claimed.has(u));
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
    if (list.length === 1) {
      // A tree either way round (its top couple turned): the one whose lines cross least.
      const asIs = layUnit(list[0]!);
      const turned = layUnit(list[0]!, true);
      shape = turned.cost < asIs.cost ? turned : asIs;
    }
    else {
      const virtual: Group = { parents: [], low: 0, entries: [] };
      shape = pack(list.map((u) => ({ shape: layUnit(u), entry: { kid: u.anchor, who: u.anchor, row: gen.get(u.anchor)! }, group: virtual }))).frame;
      const kids = new Set(list.map((u) => u.anchor));
      siblings.push({ kids: [...kids], edgeIds: sibEdges.filter((e) => kids.has(e.a) && kids.has(e.b)).map((e) => e.id) });
    }
    shapes.push({ shape, size: shape.col.size, ids: [...shape.col.keys()] });
  }
  // A family that could not stand over the sim it was meant to: a tree of its own after all.
  const standOver = new Set(shapes.flatMap((t) => t.shape.grafts));
  const placed = new Set(shapes.flatMap((t) => t.ids));
  for (const tree of claimed) {
    if ([...embedOf].some(([key, t]) => t === tree && standOver.has(key)) || placed.has(tree.anchor)) continue;
    const shape = layUnit(tree);
    for (const id of shape.col.keys()) placed.add(id);
    shapes.push({ shape, size: shape.col.size, ids: [...shape.col.keys()] });
  }
  // Anyone a loop in the data left out (a sim their own ancestor): a tree of their own.
  for (const u of new Set(unitOf.values())) {
    if (placed.has(u.anchor)) continue;
    const shape = layUnit(u);
    for (const id of shape.col.keys()) placed.add(id);
    shapes.push({ shape, size: shape.col.size, ids: [...shape.col.keys()] });
  }

  const grafted = new Set(shapes.flatMap((t) => t.shape.grafts));
  const drawn = new Set<string>();
  for (const c of couples) for (const id of c.edgeIds) drawn.add(id);
  for (const g of groupBy.values()) for (const e of g.entries) {
    // A child of partners apart hangs from their badge, drawn the usual way.
    if (fromBadge.has(e.who)) continue;
    // A place kept for a child whose parents' family could not stand over them: the usual drawing joins them.
    if (e.kid) for (const id of edgesTo(e.kid, g.parents)) drawn.add(id);
    else if (grafted.has(e.ghost!)) for (const id of ghosts.get(e.ghost!)!.edgeIds) drawn.add(id);
  }
  for (const s of siblings) for (const id of s.edgeIds) drawn.add(id);
  const guests = [...guestGhosts.keys()].filter((sim) => hasPar(attach.get(sim)!)).map((id) => ({ id, key: coupleKey(id, attach.get(id)!) }));
  // Each co-parent with the line of partners they joined.
  const joined = coparents.map((c) => ({ ...c, line: (unitOf.get(c.host)?.members ?? []).map((m) => m.id) }));
  return { shapes, links: { couples, siblings, drawn, groups: [...groupBy.values()], fromBadge }, ghosts, grafted, guests, coparents: joined };
}

/**
 * The board laid out by generation: one row per generation, top to bottom,
 * each family as a tree (see layTrees), the families side by side, biggest
 * first. Sims with no family on the board come after, in a grid, and pets
 * last. With `only`, just those sims are laid out (one family), counted as
 * the whole board counts them. Only positions change: the board's own
 * arrangement is untouched, and sims left out keep their places.
 */
/** At most this many couples tried with the other family, to keep a change quick on a big board. */
const MAX_SWAP_TRIES = 8;
/** How far from their parents, in cards, a partner who married in stands before the other way is tried. */
const FAR_GUEST = 2;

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

  /** The trees laid out, and each sim's column: with `swap`, those couples stand with the other partner's family. */
  const arrange = (swap: ReadonlySet<string>, apart: ReadonlySet<string> = new Set()) => {
    const { shapes, links, ghosts, grafted, guests, coparents } = layTrees(inTrees, edges, gen, swap, apart);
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
    let cursor = 0;
    placedTrees.forEach(({ i, first }, k) => {
      const s = shapes[i]!.shape;
      if (k) cursor += first ? FAMILY_GAP / STEP_X : TREE_GAP;
      const dx = cursor - allMin(s);
      for (const [id, c] of s.col) col.set(id, c + dx);
      cursor = allMax(s) + dx - COL_GAP / STEP_X;
    });
    return { links, ghosts, grafted, guests, coparents, col, cursor, swap, apart };
  };
  // A couple stands with the family their children are named for, the other partner's family over
  // that partner. When that family is big, or stands inside another already, it can't stand right
  // over them, and that partner's line runs far, across others: Celeste Capp's from her father
  // Tybalt to her husband Enzo Alto, under his small family. Each partner standing that far from
  // their parents (furthest first) is tried the other way round, the couple standing with their
  // family and the other family over their partner; kept when the children stand nearer their
  // parents for it.
  const parentCols = new Map<string, string[]>();
  for (const e of edges) if (e.type === 'parent') parentCols.set(e.b, [...(parentCols.get(e.b) ?? []), e.a]);
  const off = (col: ReadonlyMap<string, number>, id: string): number => {
    const cs = (parentCols.get(id) ?? []).flatMap((p) => (col.has(p) ? [col.get(p)!] : []));
    return cs.length && col.has(id) ? Math.abs(col.get(id)! - cs.reduce((a, b) => a + b, 0) / cs.length) : 0;
  };
  const spread = (col: ReadonlyMap<string, number>): number => {
    let sum = 0;
    for (const id of parentCols.keys()) sum += off(col, id);
    return sum;
  };
  let best = arrange(new Set());
  const far = best.guests
    .map((g) => ({ ...g, d: off(best.col, g.id) }))
    .filter((g) => g.d > FAR_GUEST)
    .sort((a, b) => b.d - a.d || a.key.localeCompare(b.key))
    .slice(0, MAX_SWAP_TRIES);
  if (far.length) {
    let least = spread(best.col);
    const swap = new Set<string>();
    for (const g of far) {
      const next = arrange(new Set([...swap, g.key]));
      const s = spread(next.col);
      // A card's width nearer at least, so a tie keeps the family the children are named for.
      if (s > least - 1) continue;
      best = next;
      least = s;
      swap.add(g.key);
    }
  }
  // A co-parent whose family stands over them inside another's line can push that line's children
  // far from their parents: Tybalt Capp's family, over him beside Judith Ward, took the row her and
  // Thorne Bailey's children stand in, and they stood past it, 3,000px away. Where anyone in the
  // line has a child that far (Orange Bailey-Moon, Thorne's son with his wife), the co-parent is
  // tried standing with their own family instead (the child then hanging from the couple's
  // badge), kept when the children stand nearer their parents for it. Where their family stands
  // clear of the line's children (a secret lover's mother over her), nothing is that far and they
  // stay beside each other.
  const kidsOf = new Map<string, string[]>();
  for (const [kid, ps] of parentCols) for (const p of ps) kidsOf.set(p, [...(kidsOf.get(p) ?? []), kid]);
  const strayed = (col: ReadonlyMap<string, number>, ids: readonly string[]) =>
    ids.some((p) => (kidsOf.get(p) ?? []).some((k) => off(col, k) > FAR_GUEST));
  const loose = best.coparents.filter((c) => strayed(best.col, [c.id, ...c.line])).slice(0, MAX_SWAP_TRIES);
  if (loose.length) {
    let least = spread(best.col);
    const apart = new Set<string>();
    for (const c of loose) {
      const next = arrange(best.swap, new Set([...apart, c.key]));
      const s = spread(next.col);
      if (s > least - 1) continue;
      best = next;
      least = s;
      apart.add(c.key);
    }
  }
  const { links, ghosts, grafted, col, cursor } = best;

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

  /**
   * A child who stands elsewhere (with their partner's family) and whose
   * parents' family could not stand over them still hangs from their
   * parents' couple, when they stand in the row right under them: the
   * family's bar reaches over to them, one line, never a second one routed
   * from each parent's card. Further down, a drop would cross the rows
   * between, and the usual line joins them.
   */
  const rowUnder = (parents: readonly string[], kid: string): boolean => {
    const low = Math.max(...parents.map((p) => yOf.get(gen.get(p)!) ?? -Infinity));
    return yOf.get(gen.get(kid)!) === low + stepY;
  };
  const families: GenLinks['families'] = links.groups
    .filter((g) => g.entries.length)
    .map((g) => ({
      parents: g.parents,
      kids: g.entries.flatMap((e) => {
        // Its line comes from the couple's badge, drawn the usual way.
        if (links.fromBadge.has(e.who)) return [];
        if (e.kid) return col.has(e.kid) ? [e.kid] : [];
        const ghost = ghosts.get(e.ghost!)!;
        if (!col.has(ghost.target)) return [];
        if (grafted.has(e.ghost!)) return [ghost.target];
        if (!rowUnder(g.parents, ghost.target)) return [];
        for (const id of ghost.edgeIds) links.drawn.add(id);
        return [ghost.target];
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
  const { groups: _groups, fromBadge: _badge, ...rest } = links;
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
