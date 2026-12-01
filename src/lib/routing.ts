import {
  ARROW_LEN,
  BAND,
  CARD_H,
  HH_TAG_BAND,
  HH_TAG_INSET,
  HH_TAG_PILL_H,
  HH_TAG_STACK_GAP,
  MINDROP,
  PILL_DROP,
  PILL_H,
  PILL_W,
  RGAP,
  STUB,
  TILE,
  UNION_MIN_GAP,
} from './constants.ts';
import { bucketNodes } from './nodeIndex.ts';
import { householdChrome, type HouseholdChrome } from './tiles.ts';
import {
  buildRects,
  ptsClear,
  segClear,
  unionGeom,
  worldFrame,
} from './geometry.ts';
import { isUserE, simplify, uKey } from './utils.ts';
import type {
  Arrow,
  BloodPath,
  BloodVert,
  CustomRender,
  Edge,
  EdgeRenderData,
  Group,
  Point,
  Rect,
  SecretMark,
  ShowToggles,
  SimNode,
  UnionRender,
} from '../types/whiteboard.ts';

/** Binary min-heap for A* open set (keyed by priority). */
export class MinHeap {
  private p: number[] = [];
  private v: number[] = [];

  size(): number {
    return this.v.length;
  }

  push(pri: number, val: number): void {
    const p = this.p;
    const v = this.v;
    p.push(pri);
    v.push(val);
    let i = v.length - 1;
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (p[par]! <= p[i]!) break;
      const tp = p[par]!;
      p[par] = p[i]!;
      p[i] = tp;
      const tv = v[par]!;
      v[par] = v[i]!;
      v[i] = tv;
      i = par;
    }
  }

  pop(): number {
    const p = this.p;
    const v = this.v;
    const top = v[0]!;
    const lastP = p.pop()!;
    const lastV = v.pop()!;
    if (v.length) {
      p[0] = lastP;
      v[0] = lastV;
      let i = 0;
      const n = v.length;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < n && p[l]! < p[m]!) m = l;
        if (r < n && p[r]! < p[m]!) m = r;
        if (m === i) break;
        const tp = p[m]!;
        p[m] = p[i]!;
        p[i] = tp;
        const tv = v[m]!;
        v[m] = v[i]!;
        v[i] = tv;
        i = m;
      }
    }
    return top;
  }
}

export interface RoutingContext {
  rects: Rect[];
  rbands: Record<number, Rect[]>;
  fastRoute: boolean;
  /**
   * When set, grows to cover every area an obstacle query looks at, so a
   * cached route knows which obstacle moves could change it.
   */
  probe?: Box;
  /**
   * Lines and badges drawn apart from this routing (by generation, the
   * tree's own), by band: a partner line's pill never sits on one.
   */
  marks?: Record<number, Rect[]>;
  /**
   * Each world's box, everything in it inside (RGAP round its frame): a line
   * too long for the grid search goes round whole worlds (frameRoute).
   */
  frames?: Rect[];
}

type Box = { l: number; t: number; r: number; b: number };

function seeArea(ctx: RoutingContext, l: number, t: number, r: number, b: number): void {
  const p = ctx.probe;
  if (!p) return;
  if (l < p.l) p.l = l;
  if (t < p.t) p.t = t;
  if (r > p.r) p.r = r;
  if (b > p.b) p.b = b;
}

function clearSeg(
  ctx: RoutingContext,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  ex: Set<string>,
): boolean {
  seeArea(ctx, Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2));
  return segClear(x1, y1, x2, y2, ctx.rbands, ex);
}

function clearPts(ctx: RoutingContext, pts: Point[], ex: Set<string>): boolean {
  for (const [x, y] of pts) seeArea(ctx, x, y, x, y);
  return ptsClear(pts, ctx.rbands, ex);
}

/**
 * Largest search grid A* takes on. Long lines between worlds cross a few
 * hundred cards; a cap that left them out sent them straight through.
 */
const ASTAR_MAX_GRID = 160000;

function astar(
  p0: Point,
  p1: Point,
  ex: Set<string>,
  ctx: RoutingContext,
  clr = 1,
): Point[] | null {
  const { rects: RECTS } = ctx;
  let minx = Math.min(p0[0], p1[0]) - 40;
  let maxx = Math.max(p0[0], p1[0]) + 40;
  let miny = Math.min(p0[1], p1[1]) - 40;
  let maxy = Math.max(p0[1], p1[1]) + 40;
  for (let pass = 0; pass < 4; pass++) {
    let grew = false;
    for (const r of RECTS) {
      // A line can always be crossed, so the way never has to go round its end: a partner's line
      // across the board grew the box past ASTAR_MAX_GRID, and a 70px drop found no way (user, Dec 1).
      if (ex.has(r.id) || r.line) continue;
      if (r.r >= minx && r.l <= maxx && r.b >= miny && r.t <= maxy) {
        if (r.l - clr - 12 < minx) {
          minx = r.l - clr - 12;
          grew = true;
        }
        if (r.r + clr + 12 > maxx) {
          maxx = r.r + clr + 12;
          grew = true;
        }
        if (r.t - clr - 12 < miny) {
          miny = r.t - clr - 12;
          grew = true;
        }
        if (r.b + clr + 12 > maxy) {
          maxy = r.b + clr + 12;
          grew = true;
        }
      }
    }
    if (!grew) break;
  }
  // Every obstacle that can change this search touches the final box.
  seeArea(ctx, minx, miny, maxx, maxy);
  const xs = new Set<number>([p0[0], p1[0]]);
  const ys = new Set<number>([p0[1], p1[1]]);
  const near: Rect[] = [];
  for (const r of RECTS) {
    if (ex.has(r.id)) continue;
    if (r.r < minx || r.l > maxx || r.b < miny || r.t > maxy) continue;
    near.push(r);
    [r.l - clr, r.r + clr].forEach((v) => {
      if (v >= minx && v <= maxx) xs.add(v);
    });
    [r.t - clr, r.b + clr].forEach((v) => {
      if (v >= miny && v <= maxy) ys.add(v);
    });
  }
  if (xs.size * ys.size > ASTAR_MAX_GRID) return null;
  const X = [...xs].sort((a, b) => a - b);
  const Y = [...ys].sort((a, b) => a - b);
  const NX = X.length;
  const NY = Y.length;
  const N = NX * NY;
  const xi = new Map(X.map((v, i) => [v, i] as const));
  const yi = new Map(Y.map((v, i) => [v, i] as const));
  // Which grid steps run through an obstacle, worked out once per search
  // instead of testing every nearby rect on every step. Same rule as
  // segHit: a step is blocked when it crosses a rect's open interior.
  // blockH[i * NY + j]: (i, j) → (i + 1, j); blockV[i * NY + j]: (i, j) → (i, j + 1).
  const blockH = new Uint8Array(N);
  const blockV = new Uint8Array(N);
  /** First index whose value is > v (strict) or >= v. */
  const bound = (A: number[], v: number, strict: boolean): number => {
    let lo = 0;
    let hi = A.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (strict ? A[mid]! <= v : A[mid]! < v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  for (const r of near) {
    // Horizontal steps: row strictly inside (t, b), span overlapping (l, r).
    // A partner line blocks only steps along it, not across.
    const j0 = bound(Y, r.t, true);
    const j1 = r.line === 'v' ? j0 : bound(Y, r.b, false);
    const i0 = Math.max(0, bound(X, r.l, true) - 1);
    const i1 = Math.min(NX - 2, bound(X, r.r, false) - 1);
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i <= i1; i++) blockH[i * NY + j] = 1;
    }
    if (r.line === 'h') continue;
    // Vertical steps: column strictly inside (l, r), span overlapping (t, b).
    const c0 = bound(X, r.l, true);
    const c1 = bound(X, r.r, false);
    const k0 = Math.max(0, bound(Y, r.t, true) - 1);
    const k1 = Math.min(NY - 2, bound(Y, r.b, false) - 1);
    for (let i = c0; i < c1; i++) {
      for (let j = k0; j <= k1; j++) blockV[i * NY + j] = 1;
    }
  }
  const s = xi.get(p0[0])! * NY + yi.get(p0[1])!;
  const gg = xi.get(p1[0])! * NY + yi.get(p1[1])!;
  const TURN = 26;
  const gc = new Float64Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const dir = new Uint8Array(N);
  const done = new Uint8Array(N);
  gc[s] = 0;
  const open = new MinHeap();
  open.push(0, s);
  const relax = (cur: number, k: number, step: number, md: number, nx: number, ny: number) => {
    const turn = dir[cur] && dir[cur] !== md ? TURN : 0;
    const ng = gc[cur]! + step + turn;
    if (ng < gc[k]!) {
      gc[k] = ng;
      came[k] = cur;
      dir[k] = md;
      open.push(ng + Math.abs(nx - p1[0]) + Math.abs(ny - p1[1]), k);
    }
  };
  while (open.size()) {
    const cur = open.pop();
    if (cur === gg) break;
    if (done[cur]) continue;
    done[cur] = 1;
    const i = (cur / NY) | 0;
    const j = cur % NY;
    const cx = X[i]!;
    const cy = Y[j]!;
    // Same neighbour order as before: left, right, up, down.
    if (i > 0 && !blockH[cur - NY]) relax(cur, cur - NY, cx - X[i - 1]!, 1, X[i - 1]!, cy);
    if (i < NX - 1 && !blockH[cur]) relax(cur, cur + NY, X[i + 1]! - cx, 1, X[i + 1]!, cy);
    if (j > 0 && !blockV[cur - 1]) relax(cur, cur - 1, cy - Y[j - 1]!, 2, cx, Y[j - 1]!);
    if (j < NY - 1 && !blockV[cur]) relax(cur, cur + 1, Y[j + 1]! - cy, 2, cx, Y[j + 1]!);
  }
  if (came[gg] === -1 && s !== gg) return null;
  const path: Point[] = [];
  let c = gg;
  while (c !== -1) {
    const i = (c / NY) | 0;
    const j = c % NY;
    path.push([X[i]!, Y[j]!]);
    if (c === s) break;
    c = came[c]!;
  }
  path.reverse();
  return simplify(path);
}

export function orthPath(
  p0: Point,
  p1: Point,
  exIds: string[] | undefined,
  ctx: RoutingContext,
): Point[] {
  const ex = new Set(exIds ?? []);
  const { fastRoute } = ctx;
  const tries: Point[][] = [
    [p0, [p1[0], p0[1]], p1],
    [p0, [p0[0], p1[1]], p1],
    [p0, [(p0[0] + p1[0]) / 2, p0[1]], [(p0[0] + p1[0]) / 2, p1[1]], p1],
    [p0, [p0[0], (p0[1] + p1[1]) / 2], [p1[0], (p0[1] + p1[1]) / 2], p1],
  ];
  for (const t of tries) {
    if (clearPts(ctx, t, ex)) return simplify(t);
  }
  if (fastRoute) return simplify(tries[0]!);
  return (
    astar(p0, p1, ex, ctx, 10) ||
    astar(p0, p1, ex, ctx, 1) ||
    frameRoute(p0, p1, ex, ctx) ||
    simplify(tries[0]!)
  );
}

/**
 * A line the grid search can't take, too long for its grid (one world's
 * sims to another's across the board, user Dec 1: Kristopher Volkov's to
 * Rory Oaklow ran straight behind seven cards): searched again with every
 * world it neither leaves nor enters as one box, so it runs in the gaps
 * between worlds and goes round the cards only in its own two. Null when
 * that finds no way clear of every card either.
 */
function frameRoute(p0: Point, p1: Point, ex: Set<string>, ctx: RoutingContext): Point[] | null {
  const frames = ctx.frames;
  if (!frames?.length) return null;
  const within = (f: Rect, x: number, y: number) => x > f.l && x < f.r && y > f.t && y < f.b;
  const ends = new Set(frames.filter((f) => within(f, p0[0], p0[1]) || within(f, p1[0], p1[1])));
  const shut = frames.filter((f) => !ends.has(f));
  const rects = [
    ...shut,
    // What stands in a world it goes round is in that world's box.
    ...ctx.rects.filter((r) => !shut.some((f) => r.l >= f.l && r.r <= f.r && r.t >= f.t && r.b <= f.b)),
  ];
  const sub: RoutingContext = { rects, rbands: {}, fastRoute: false, ...(ctx.probe ? { probe: ctx.probe } : {}) };
  const path = astar(p0, p1, ex, sub, 10) || astar(p0, p1, ex, sub, 1);
  return path && clearPts(ctx, path, ex) ? path : null;
}

/** How near a card the last search before giving up may run. */
const TIGHT = 4;

/** The context with cards and tags kept only TIGHT off, not RGAP (see tightPath). */
function tightCtx(ctx: RoutingContext): RoutingContext {
  const near = (r: Rect): Rect =>
    r.line || (r.id.startsWith('__') && !r.id.startsWith('__t_') && !r.id.startsWith('__w_'))
      ? r
      : { ...r, l: r.l + RGAP - TIGHT, t: r.t + RGAP - TIGHT, r: r.r - RGAP + TIGHT, b: r.b - RGAP + TIGHT };
  const rects = ctx.rects.map(near);
  const rbands: Record<number, Rect[]> = {};
  for (const r of rects) for (let bb = Math.floor(r.t / BAND); bb <= Math.floor(r.b / BAND); bb++) (rbands[bb] = rbands[bb] || []).push(r);
  return { rects, rbands, fastRoute: false, ...(ctx.probe ? { probe: ctx.probe } : {}), ...(ctx.frames ? { frames: ctx.frames } : {}) };
}

/**
 * The last way round before a line gives up and runs straight behind cards
 * (user, Dec 1: sims dragged close under their parents, or a stranger
 * between them): the usual search keeps RGAP off every card and tag, and
 * where they stand nearer than that it finds no way out. Searched again
 * keeping only TIGHT off them, which still never touches a card. Null when
 * that finds nothing either.
 */
function tightPath(p0: Point, p1: Point, exIds: string[], ctx: RoutingContext): Point[] | null {
  if (ctx.fastRoute) return null;
  const sub = tightCtx(ctx);
  // A line may leave from within another's margin, or a pill's, where it starts or ends.
  const at = (q: Point) => sub.rects.filter((r) => (r.line || r.id.startsWith('__m_p_')) && q[0] >= r.l && q[0] <= r.r && q[1] >= r.t && q[1] <= r.b).map((r) => r.id);
  const ex = new Set([...exIds, ...at(p0), ...at(p1)]);
  if (!clearPts(sub, [p0, p0], ex) || !clearPts(sub, [p1, p1], ex)) return null;
  const path = astar(p0, p1, ex, sub, 1);
  return path && clearPts(sub, path, ex) ? path : null;
}

/**
 * Child sits low enough to hang from a fork under the parents: its top-stem
 * junction is at or below the lowest point the fork may start (past the
 * parents' card bottoms). A child level with a parent is routed from the side
 * instead; forking under the parents would leave its top stem in mid-air.
 */
function childBelowFork(ay: number, child: SimNode, tagsBottom?: number): boolean {
  return childStemJunctionY(child.y) >= unionStemJunctionY(ay, tagsBottom) - 0.5;
}

/** Y where the horizontal fork must meet before the mandatory top stem. */
export function childStemJunctionY(childTop: number): number {
  return childTop - STUB;
}

/**
 * Y where a horizontal fork may begin below a union/parent anchor.
 *
 * Always at least {@link STUB} below the pill/parent exit. When parent tag
 * bottoms are known, the fork must also clear those bottoms by {@link STUB}
 * so the bus sits in the gap below the cards (not flush with their edges).
 */
export function unionStemJunctionY(exitY: number, tagsBottom?: number): number {
  const belowExit = exitY + STUB;
  if (tagsBottom == null) return belowExit;
  return Math.max(belowExit, tagsBottom + STUB);
}

/** How far in from a card's corner a parent line drops when it leaves the centre. */
export const CORNER_DROP_IN = 36;
/** A card above a child counts as over it when the gap between them is at most this. */
const OVER_GAP = TILE * 1.5;

/**
 * The card right over `child`: across its top centre and close above it, so
 * a line dropping into that centre seems to come down from it. Null when
 * nothing is.
 */
export function cardOver(child: SimNode, cards: readonly SimNode[]): SimNode | null {
  const cx = child.x + child.w / 2;
  let best: SimNode | null = null;
  for (const n of cards) {
    if (n.id === child.id) continue;
    const bottom = n.y + n.h;
    if (bottom > child.y + 0.5 || child.y - bottom > OVER_GAP) continue;
    if (cx < n.x || cx > n.x + n.w) continue;
    if (!best || bottom > best.y + best.h) best = n;
  }
  return best;
}

/**
 * `pts`, a parent line ending in `child`'s top centre, dropping in instead
 * by the corner it arrives from (user, Nov 29): under a card that isn't
 * the child's parent, a drop into the centre lines up under that card and
 * reads as its child. Null when it stays in the centre: a line arriving
 * straight down, one already arriving near that corner, or no clear way.
 */
export function cornerDrop(pts: Point[], child: SimNode, ctx: RoutingContext): Point[] | null {
  const n = pts.length;
  if (n < 3) return null;
  const cx = child.x + child.w / 2;
  const tip = pts[n - 1]!;
  const turn = pts[n - 2]!;
  const from = pts[n - 3]!;
  if (Math.abs(tip[0] - cx) > 0.5 || Math.abs(tip[1] - child.y) > 0.5) return null;
  // The last stretch is a drop, after a run across.
  if (Math.abs(turn[0] - cx) > 0.5 || turn[1] >= tip[1] - 0.5) return null;
  if (Math.abs(from[1] - turn[1]) > 0.5 || Math.abs(from[0] - cx) < 0.5) return null;
  const side = Math.sign(from[0] - cx);
  const x = cx + side * (child.w / 2 - CORNER_DROP_IN);
  if (Math.abs(from[0] - cx) <= Math.abs(x - cx) + 0.5) return null;
  if (!clearSeg(ctx, x, turn[1], x, child.y, new Set([child.id, ownTag(child)]))) return null;
  return [...pts.slice(0, n - 2), [x, turn[1]], [x, child.y]];
}

/**
 * Guarantee the path ends with a vertical stem into the child's top center.
 * Any horizontal fork must meet at or above {@link childStemJunctionY}
 * (never along the card top or through the card body).
 *
 * The final stem segment is never run through {@link simplify}, so a
 * colinear approach cannot erase the junction point.
 */
export function ensureChildTopStem(pts: Point[], child: SimNode): Point[] {
  const cx = child.x + child.w / 2;
  const top = child.y;
  const jy = childStemJunctionY(top);

  let body = pts.slice();
  // Drop trailing points on the stem column from the junction down through
  // the card top — we re-attach a clean stem. Keep approach points that sit
  // strictly above the junction (smaller y).
  while (body.length) {
    const last = body[body.length - 1]!;
    if (Math.abs(last[0] - cx) < 0.5 && last[1] >= jy - 0.5) {
      body.pop();
      continue;
    }
    break;
  }

  if (!body.length) {
    return [
      [cx, jy],
      [cx, top],
    ];
  }

  const last = body[body.length - 1]!;

  // Approach already below the ideal junction (tight under a union stem):
  // keep the horizontal at that height and drop to the top — do not climb
  // back up to jy (that would invent a sideways fork above the union stem).
  if (last[1] > jy + 0.5) {
    const bridge: Point[] = [];
    if (Math.abs(last[0] - cx) > 0.5) bridge.push([cx, last[1]]);
    const prefix = simplify([...body, ...bridge]);
    const end = prefix[prefix.length - 1]!;
    const withCx =
      Math.abs(end[0] - cx) < 0.5
        ? prefix
        : [...prefix, [cx, end[1]] as Point];
    return [...withCx, [cx, top]];
  }

  const meetY = Math.min(last[1], jy);
  const bridge: Point[] = [];
  if (Math.abs(last[1] - meetY) > 0.5) bridge.push([last[0], meetY]);
  let tip = bridge.length ? bridge[bridge.length - 1]! : last;
  if (Math.abs(tip[0] - cx) > 0.5) {
    bridge.push([cx, meetY]);
    tip = bridge[bridge.length - 1]!;
  }
  if (Math.abs(tip[0] - cx) > 0.5 || Math.abs(tip[1] - jy) > 0.5) {
    bridge.push([cx, jy]);
  }

  const prefix = simplify([...body, ...bridge, [cx, jy]]);
  const end = prefix[prefix.length - 1]!;
  const withJunction =
    Math.abs(end[0] - cx) < 0.5 && Math.abs(end[1] - jy) < 0.5
      ? prefix
      : [...prefix, [cx, jy] as Point];
  return [...withJunction, [cx, top]];
}

/** True if an orthogonal polyline crosses the open interior of the card. */
function crossesCard(pts: Point[], card: SimNode): boolean {
  const L = card.x + 1;
  const R = card.x + card.w - 1;
  const T = card.y + 1;
  const B = card.y + card.h - 1;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    if (Math.abs(a[0] - b[0]) < 0.5) {
      const x = a[0];
      if (x > L && x < R) {
        const y1 = Math.min(a[1], b[1]);
        const y2 = Math.max(a[1], b[1]);
        if (y1 < B && y2 > T) return true;
      }
    } else if (Math.abs(a[1] - b[1]) < 0.5) {
      const y = a[1];
      if (y > T && y < B) {
        const x1 = Math.min(a[0], b[0]);
        const x2 = Math.max(a[0], b[0]);
        if (x1 < R && x2 > L) return true;
      }
    }
  }
  return false;
}

/**
 * The child's own household tag. A child in the top row sits right under
 * it, so the line's last stretch into the child may cross it; nothing else
 * may.
 */
function ownTag(child: SimNode): string {
  return `__t_${child.gid}`;
}

/** How far a channel route looks for a clear lane past each end. */
const CHANNEL_REACH = 240;
/** How many open columns a channel route tries, nearest the straight way first. */
const CHANNEL_COLUMNS = 60;

/**
 * A long line the grid search can't take (too many cards in its box): down
 * to a clear lane under the start, across to a clear column, along it to a
 * clear lane by the end, across, and on to the end. Columns are tried by how
 * little they add to the way, nearest the start first; lanes from each end
 * outward. Only the first stretch, leaving the parents, may touch `exStart`;
 * only the last two, into the child, may touch `exEnd`.
 */
function channelRoute(
  ax: number,
  y0: number,
  cx: number,
  jy: number,
  ctx: RoutingContext,
  exStart: string[] = [],
  exEnd: string[] = [],
): Point[] | null {
  const none = new Set<string>();
  const start = new Set(exStart);
  const end = new Set(exEnd);
  const lo = Math.min(y0, jy) - CHANNEL_REACH;
  const hi = Math.max(y0, jy) + CHANNEL_REACH;
  const cols = new Set<number>([ax, cx]);
  for (const r of ctx.rects) {
    if (r.b < lo || r.t > hi) continue;
    cols.add(r.l - 8);
    cols.add(r.r + 8);
  }
  const ranked = [...cols].sort(
    (a, b) =>
      Math.abs(a - ax) + Math.abs(a - cx) - (Math.abs(b - ax) + Math.abs(b - cx)) ||
      Math.abs(a - ax) - Math.abs(b - ax),
  );
  const down = jy >= y0;
  // The stretch of column every choice of lanes runs along: a column blocked
  // there is no use, whatever the lanes.
  const [ia, ib] = down ? [y0 + CHANNEL_REACH, jy - CHANNEL_REACH] : [jy, y0];
  let tried = 0;
  for (const x of ranked) {
    if (tried >= CHANNEL_COLUMNS) break;
    if (ia < ib && !clearSeg(ctx, x, ia, x, ib, none)) continue;
    tried++;
    let y1: number | null = null;
    for (let y = y0; y <= y0 + CHANNEL_REACH; y += 8) {
      if (clearSeg(ctx, ax, y0, ax, y, start) && clearSeg(ctx, ax, y, x, y, none)) {
        y1 = y;
        break;
      }
    }
    if (y1 == null) continue;
    let y2: number | null = null;
    for (let y = jy; y >= jy - CHANNEL_REACH; y -= 8) {
      if (down && y < y1) break;
      if (clearSeg(ctx, x, y, cx, y, end) && clearSeg(ctx, cx, y, cx, jy, end)) {
        y2 = y;
        break;
      }
    }
    if (y2 == null || !clearSeg(ctx, x, y1, x, y2, none)) continue;
    return simplify([
      [ax, y0],
      [ax, y1],
      [x, y1],
      [x, y2],
      [cx, y2],
      [cx, jy],
    ]);
  }
  return null;
}

/**
 * Reach the stem junction above the child without crossing the child's card
 * or the cards the line starts from. The line leaves under its parents, so
 * climbing back up through them would come out on their top, along the
 * line their own parents hang them from: a child level with its mother
 * would read as her sibling.
 */
function routeToChildStemJunction(
  ax: number,
  ay: number,
  child: SimNode,
  from: SimNode[],
  ctx: RoutingContext,
): Point[] {
  const cx = child.x + child.w / 2;
  const jy = childStemJunctionY(child.y);
  // Nothing but the child's household tag may be touched: the parents and
  // their partner line are obstacles once the line has left them, and the
  // stem junction sits clear of the child's own card.
  const ex = new Set([ownTag(child)]);
  const cards = [child, ...from];

  const wingX =
    cx >= ax
      ? Math.max(ax, ...cards.map((n) => n.x + n.w)) + STUB
      : Math.min(ax, ...cards.map((n) => n.x)) - STUB;
  // The child's side facing the parent, when the parent is clear of it.
  const nearX =
    ax > child.x + child.w ? child.x + child.w + STUB : ax < child.x ? child.x - STUB : null;

  // Cheapest first; the routed path (possibly an A* search) is only built
  // when none of the simple shapes is clear.
  const candidates: (() => Point[])[] = [
    // Climb on the parent column to junction height, then across.
    () => [
      [ax, ay],
      [ax, jy],
      [cx, jy],
    ],
    // Across at anchor height only when that height is already above the card.
    () => [
      [ax, ay],
      [cx, ay],
      [cx, jy],
    ],
    // Up the child's near side, then in at junction height: from a parent
    // off to one side, this keeps clear of the cards past the child.
    ...(nearX === null
      ? []
      : [
          (): Point[] => [
            [ax, ay],
            [nearX, ay],
            [nearX, jy],
            [cx, jy],
          ],
        ]),
    // Wing around the far side of the child, then in at junction height.
    () => [
      [ax, ay],
      [wingX, ay],
      [wingX, jy],
      [cx, jy],
    ],
    () => orthPath([ax, ay], [cx, jy], [ownTag(child)], ctx),
  ];

  for (const make of candidates) {
    const cand = make();
    if (cards.some((n) => crossesCard(cand, n))) continue;
    if (!clearPts(ctx, cand, ex)) continue;
    return simplify(cand);
  }
  const channel = channelRoute(ax, ay, cx, jy, ctx, [], [ownTag(child)]);
  if (channel && !cards.some((n) => crossesCard(channel, n))) return channel;
  const tight = tightPath([ax, ay], [cx, child.y - TIGHT * 2], [child.id, ownTag(child)], ctx);
  if (tight && !cards.some((n) => crossesCard(tight, n))) return tight;

  // Last resort: always wing around (may overlap other obstacles).
  return simplify([
    [ax, ay],
    [wingX, ay],
    [wingX, jy],
    [cx, jy],
  ]);
}

/** Group children by household so buses don't span unrelated distant cards. */
function clusterKidsByHousehold(kids: SimNode[]): SimNode[][] {
  const byGid = new Map<string, SimNode[]>();
  for (const n of kids) {
    if (!byGid.has(n.gid)) byGid.set(n.gid, []);
    byGid.get(n.gid)!.push(n);
  }
  return [...byGid.values()];
}

/** Parent-edge ids for one or more children (stable, deduped). */
function edgeIdsForKids(
  kids: SimNode[],
  pEB: Record<string, string[]>,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const n of kids) {
    for (const id of pEB[n.id] || []) {
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** Pedigree fork: trunk ↓, per-household bus, drops into child tops. */
function drawPedigreeFork(
  ax: number,
  ay: number,
  belowK: SimNode[],
  pEB: Record<string, string[]>,
  exBase: string[],
  ctx: RoutingContext,
  blood: BloodPath[],
  tagsBottom: number,
): void {
  if (!belowK.length) return;
  const stemEnd = unionStemJunctionY(ay, tagsBottom);
  // Prefer a clear lane near the children (short top stems), but never fork
  // above the floor that clears the parent tags.
  const bus = laneBus(ax, ay, belowK, exBase, ctx, tagsBottom);
  if (bus == null) {
    // No one lane clears every child: rather than cut through the cards in
    // the way, each child gets its own way down.
    for (const n of belowK) {
      blood.push({ ids: pEB[n.id] || [], pts: belowRoute(ax, ay, n, exBase, ctx, tagsBottom) });
    }
    return;
  }
  const forkY = Math.max(stemEnd, bus);

  // Shared trunk must carry every child's parent-edge ids — otherwise only
  // the short top stem is clickable / highlightable.
  blood.push({
    ids: edgeIdsForKids(belowK, pEB),
    pts: [
      [ax, ay],
      [ax, forkY],
    ],
  });

  for (const cluster of clusterKidsByHousehold(belowK)) {
    if (cluster.length === 1) {
      const n = cluster[0]!;
      const cx = n.x + n.w / 2;
      const approach: Point[] =
        Math.abs(cx - ax) > 0.5
          ? [
              [ax, forkY],
              [cx, forkY],
            ]
          : [[cx, forkY]];
      blood.push({
        ids: pEB[n.id] || [],
        pts: ensureChildTopStem(approach, n),
      });
      continue;
    }

    const cxs = cluster.map((n) => n.x + n.w / 2);
    const minx = Math.min(...cxs);
    const maxx = Math.max(...cxs);
    // One straight bus from the trunk across every kid. Building it from
    // pieces that doubled back let simplify() drop the far end, which left
    // the outermost kid's stem hanging in the air.
    const busL = Math.min(ax, minx);
    const busR = Math.max(ax, maxx);
    if (busR - busL > 0.5) {
      blood.push({
        ids: edgeIdsForKids(cluster, pEB),
        pts: [
          [busL, forkY],
          [busR, forkY],
        ],
      });
    }

    for (const n of cluster) {
      const cx = n.x + n.w / 2;
      blood.push({
        ids: pEB[n.id] || [],
        pts: ensureChildTopStem([[cx, forkY]], n),
      });
    }
  }
}

/** How far past the pair a partner line looks for a clear lane. */
const UNION_LANE_REACH = 240;

/** A partner line and where its pill sits. */
export type UnionPath = { pts: Point[]; rx: number; ry: number };

/** Middle of the longest flat run: where a routed line's pill sits. */
function pillSpot(pts: Point[]): Point {
  let best: Point = pts[Math.floor(pts.length / 2)]!;
  let len = -1;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const run = Math.abs(b[0] - a[0]);
    if (Math.abs(a[1] - b[1]) < 0.5 && run > len) {
      len = run;
      best = [(a[0] + b[0]) / 2, a[1]];
    }
  }
  return best;
}

/**
 * Room beside a card's side at height `y` before the next obstacle, out to
 * the right (`dir` 1) or left (-1): from the side to that card's own edge.
 */
function roomBeside(ctx: RoutingContext, x: number, y: number, dir: 1 | -1, ex: Set<string>): number {
  let room = Infinity;
  for (const r of ctx.rbands[Math.floor(y / BAND)] ?? []) {
    if (ex.has(r.id) || r.line || r.id.startsWith('__g_') || y <= r.t || y >= r.b) continue;
    const d = dir === 1 ? r.l + RGAP - x : x - (r.r - RGAP);
    if (d >= 0 && d < room) room = d;
  }
  return room;
}

/**
 * A partner line kept off every other card. The usual shape
 * ({@link unionGeom}) when nothing is in its way; else a lane under the
 * pair, so their children still hang below the pill; else one over them;
 * else a path routed round the cards. The usual shape stays when nothing
 * clear is found.
 *
 * `kids`: the couple has children to hang from the pill, so the pill only
 * goes where their stem can drop clear of every card (see childRoute):
 * under the pair, or a path routed by way of the gap under them.
 */
export function unionRoute(a: SimNode, b: SimNode, ctx: RoutingContext, kids = false): UnionPath {
  const g = unionGeom(a, b);
  const usual: Point[] = g.pts.split(' ').map((s) => s.split(',').map(Number) as Point);
  const pair = new Set([a.id, b.id]);
  if (clearPts(ctx, usual, pair)) return { pts: usual, rx: g.rx, ry: g.ry };

  const L = a.x <= b.x ? a : b;
  const R = L === a ? b : a;
  const clear = (pts: Point[]): boolean =>
    clearPts(ctx, pts, pair) && !crossesCard(pts, L) && !crossesCard(pts, R);
  const bottom = Math.max(L.y + L.h, R.y + R.h);
  /** The children's stem from a pill here, down past both cards' feet, runs behind no card. */
  const stemClear = (px: number, py: number): boolean => {
    if (!kids) return true;
    const stem: Point[] = [
      [px, py + PILL_DROP],
      [px, unionStemJunctionY(py + PILL_DROP, bottom)],
    ];
    return clearPts(ctx, stem, pair) && !crossesCard(stem, L) && !crossesCard(stem, R);
  };
  const half = PILL_W.romance / 2 + 4;
  /** No line or badge drawn apart (ctx.marks) under a pill here. */
  const unmarked = (px: number, py: number): boolean => {
    if (!ctx.marks) return true;
    const t = py - PILL_H / 2 - 4;
    const b = py + PILL_H / 2 + 4;
    seeArea(ctx, px - half, t, px + half, b);
    for (let bb = Math.floor(t / BAND); bb <= Math.floor(b / BAND); bb++) {
      for (const r of ctx.marks[bb] ?? []) if (r.l < px + half && r.r > px - half && r.t < b && r.b > t) return false;
    }
    return true;
  };
  const spotOk = (px: number, py: number): boolean => unmarked(px, py) && stemClear(px, py);
  /** Where a pill on a routed line sits: the middle of its longest flat run, or the nearest place on a run it can (spotOk). */
  const pillOn = (pts: Point[]): Point | null => {
    const spot = pillSpot(pts);
    if (spotOk(spot[0], spot[1])) return spot;
    const runs: [number, number, number][] = [];
    for (let i = 1; i < pts.length; i++) {
      const [p, q] = [pts[i - 1]!, pts[i]!];
      if (Math.abs(p[1] - q[1]) < 0.5) runs.push([Math.min(p[0], q[0]), Math.max(p[0], q[0]), p[1]]);
    }
    runs.sort((u, v) => v[1] - v[0] - (u[1] - u[0]));
    for (const [l, r, y] of runs) {
      const m = (l + r) / 2;
      for (let d = 0; m - d >= l + half || m + d <= r - half; d += 4) {
        for (const x of [m - d, m + d]) if (x >= l + half && x <= r - half && spotOk(x, y)) return [x, y];
      }
    }
    return null;
  };
  // Out of the facing sides, as usual, one stub clear of each card. Where the
  // next card stands nearer than that (by generation cards stand 40px apart),
  // the line turns halfway to it instead.
  const sx = L.x + L.w;
  const sy = L.y + L.h / 2;
  const ex = R.x;
  const ey = R.y + R.h / 2;
  const fit = (room: number) => Math.min(STUB, Math.max(1, Math.floor(room / 2)));
  const stubs: [number, number][] = [[STUB, STUB]];
  const fitted: [number, number] = [fit(roomBeside(ctx, sx, sy, 1, pair)), fit(roomBeside(ctx, ex, ey, -1, pair))];
  if (fitted[0] < STUB || fitted[1] < STUB) stubs.push(fitted);
  /** A route whose pill its children can't drop from: kept in case nothing better turns up. */
  let fallback = null as UnionPath | null;
  const take = (pts: Point[], spot: Point | null): UnionPath | null => {
    if (spot && spotOk(spot[0], spot[1])) return { pts, rx: spot[0], ry: spot[1] };
    if (!fallback) {
      const [px, py] = spot ?? pillSpot(pts);
      fallback = { pts, rx: px, ry: py };
    }
    return null;
  };
  for (const [sl, sr] of stubs) {
    const lx = sx + sl;
    const rx = ex - sr;
    if (rx - lx < UNION_MIN_GAP) continue;
    const lane = (y: number): Point[] => [
      [sx, sy],
      [lx, sy],
      [lx, y],
      [rx, y],
      [rx, ey],
      [ex, ey],
    ];
    const under = bottom + RGAP;
    const underLane = (): UnionPath | null => {
      for (let y = under; y <= under + UNION_LANE_REACH; y += 8) {
        if (!clear(lane(y))) continue;
        const pts = simplify(lane(y));
        const got = take(pts, pillOn(pts));
        if (got) return got;
      }
      return null;
    };
    const overLane = (): UnionPath | null => {
      const over = Math.min(L.y, R.y) - RGAP;
      for (let y = over; y >= over - UNION_LANE_REACH; y -= 8) {
        if (!clear(lane(y))) continue;
        const pts = simplify(lane(y));
        return take(pts, pillOn(pts));
      }
      return null;
    };
    const routedRound = (): UnionPath | null => {
      const pts = simplify([[sx, sy], ...orthPath([lx, sy], [rx, ey], [], ctx), [ex, ey]]);
      return clear(pts) ? take(pts, pillOn(pts)) : null;
    };
    // By way of the gap under the pair: the pill there, the line routed to it from each side.
    const viaUnder = (): UnionPath | null => {
      const wx = (lx + rx) / 2;
      for (let y = under + 1; y <= under + UNION_LANE_REACH; y += 8) {
        if (!clearPts(ctx, [[wx, y], [wx, y]], pair) || !stemClear(wx, y)) continue;
        const via = simplify([[sx, sy], ...orthPath([lx, sy], [wx, y], [], ctx), ...orthPath([wx, y], [rx, ey], [], ctx), [ex, ey]]);
        return clear(via) ? take(via, spotOk(wx, y) ? [wx, y] : pillOn(via)) : null;
      }
      return null;
    };
    // By generation (the tree's lines drawn apart, ctx.marks) rows stand close: a couple with children
    // has its pill under the pair before over them, so their stem drops past neither row.
    const low = kids && !!ctx.marks;
    for (const way of low ? [underLane, viaUnder, routedRound, overLane] : kids ? [underLane, overLane, routedRound, viaUnder] : [underLane, overLane, routedRound]) {
      const got = way();
      if (got) return got;
    }
  }
  if (!fallback && ctx.marks) {
    // Nothing clear of the lines drawn apart: over one of their badges, rather than behind a card.
    const apart = (r: Rect) => r.id.startsWith('__g_');
    const rbands: Record<number, Rect[]> = {};
    for (const [k, rs] of Object.entries(ctx.rbands)) rbands[Number(k)] = rs.filter((r) => !apart(r));
    return unionRoute(a, b, { rects: ctx.rects.filter((r) => !apart(r)), rbands, fastRoute: ctx.fastRoute, ...(ctx.probe ? { probe: ctx.probe } : {}) }, kids);
  }
  if (fallback) return fallback;
  // Cards nearer than the usual search keeps off: out of each side by TIGHT, round them that close.
  const tight = tightPath([sx + TIGHT * 2, sy], [ex - TIGHT * 2, ey], [a.id, b.id], ctx);
  if (tight && clear(tight)) {
    const pts = simplify([[sx, sy], ...tight, [ex, ey]]);
    const spot = pillOn(pts) ?? pillSpot(pts);
    return { pts, rx: spot[0], ry: spot[1] };
  }
  return { pts: usual, rx: g.rx, ry: g.ry };
}

/** Unit step along the longer axis from `a` to `b`. */
function stepDir(a: Point, b: Point): Point {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
}

/** Arrowhead at a line's end, pointing the way its last stretch runs. */
export function endArrow(pts: Point[]): Arrow | null {
  const tip = pts[pts.length - 1];
  for (let i = pts.length - 2; tip && i >= 0; i--) {
    const from = pts[i]!;
    if (Math.abs(from[0] - tip[0]) + Math.abs(from[1] - tip[1]) > 0.5) {
      return { tip, dir: stepDir(from, tip) };
    }
  }
  return null;
}

/** Arrowhead leaving `at` (its base) along `dir`. */
export function leaveArrow(at: Point, dir: Point): Arrow {
  return { tip: [at[0] + dir[0] * ARROW_LEN, at[1] + dir[1] * ARROW_LEN], dir };
}

/**
 * Arrowheads on one family's lines: into each child's card; out of the
 * couple's pill (`fromPill`), on the line with the most children; and where
 * a line leaves another down the trunk, pointing the way it turns.
 */
function familyArrows(
  out: BloodPath[],
  ax: number,
  ay: number,
  kids: SimNode[],
  fromPill: boolean,
): BloodPath[] {
  const tops = new Set(kids.map((n) => `${n.x + n.w / 2},${n.y}`));
  const res = out.map((p) => ({ ...p, arrows: [...(p.arrows ?? [])] }));
  for (const p of res) {
    const last = p.pts[p.pts.length - 1]!;
    if (!tops.has(`${last[0]},${last[1]}`)) continue;
    const a = endArrow(p.pts);
    if (a) p.arrows.push(a);
  }
  const fromAnchor = res.filter(
    (p) => Math.abs(p.pts[0]![0] - ax) < 0.5 && Math.abs(p.pts[0]![1] - ay) < 0.5,
  );
  // How far down the anchor's column a line runs before it turns.
  const reach = (p: BloodPath): number => {
    const [a, b] = p.pts;
    return b && Math.abs(a![0] - b[0]) < 0.5 ? b[1] : ay;
  };
  if (fromPill && fromAnchor.length) {
    const trunk = fromAnchor.reduce((m, p) => (p.ids.length > m.ids.length ? p : m));
    trunk.arrows.push(leaveArrow([ax, ay], [0, 1]));
  }
  for (const p of fromAnchor) {
    const y1 = reach(p);
    const turn = p.pts[2];
    if (!turn || y1 <= ay + 0.5) continue;
    if (!fromAnchor.some((q) => q !== p && reach(q) >= y1 - 0.5)) continue;
    p.arrows.push(leaveArrow([ax, y1], stepDir([ax, y1], turn)));
  }
  return res.map((p) => (p.arrows.length ? p : { ids: p.ids, pts: p.pts, ...(p.cross ? { cross: p.cross } : {}) }));
}

/**
 * Arrowhead where a custom link enters `b`'s card: the line runs centre to
 * centre, under both cards.
 */
function customArrow(pts: Point[], b: SimNode): Arrow | null {
  const inside = (p: Point) => p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h;
  for (let i = pts.length - 1; i > 0; i--) {
    const a = pts[i - 1]!;
    const c = pts[i]!;
    if (inside(a) || !inside(c)) continue;
    const dir = stepDir(a, c);
    const tip: Point =
      dir[0] === 0
        ? [a[0], a[1] < b.y ? b.y : b.y + b.h]
        : [a[0] < b.x ? b.x : b.x + b.w, a[1]];
    return { tip, dir };
  }
  return null;
}

/** Height of the co-parent join: one stub below the lower parent's card. */
function coParentJoinY(p0: SimNode, p1: SimNode): number {
  return Math.max(p0.y + p0.h, p1.y + p1.h) + STUB;
}

/**
 * Two parents with no partner link between them have no union pill for the
 * child to hang from. Drop a stem from each parent's bottom and join them in
 * the gap below the lower card, so the line visibly starts on both parents.
 * Returns each parent's leg and the point the children's trunk hangs from.
 */
export function coParentJoin(
  p0: SimNode,
  p1: SimNode,
  ctx: RoutingContext,
): { legs: Point[][]; ax: number; ay: number } {
  const ax = (p0.x + p0.w / 2 + p1.x + p1.w / 2) / 2;
  const ay = coParentJoinY(p0, p1);
  // One leg per parent. Joined into a single polyline, the two legs could
  // double back at the join, and simplify() would drop part of one.
  const leg = (p: SimNode): Point[] => {
    const cx = p.x + p.w / 2;
    const bottom = p.y + p.h;
    return simplify([[cx, bottom], ...orthPath([cx, bottom + STUB], [ax, ay], [p.id], ctx)]);
  };
  return { legs: [leg(p0), leg(p1)], ax, ay };
}

/** Pedigree T: trunk → horizontal bus at stem junction → mandatory stem. */
function pedigreeDrop(
  ax: number,
  ay: number,
  child: SimNode,
  tagsBottom?: number,
  forkY?: number,
): Point[] {
  const cx = child.x + child.w / 2;
  const jy = childStemJunctionY(child.y);
  const stemEnd = unionStemJunctionY(ay, tagsBottom);
  // Prefer the child junction when there is room below the union stem;
  // otherwise hold the horizontal at the union stem end.
  const preferred = forkY != null ? Math.min(forkY, jy) : jy;
  const bus = Math.max(stemEnd, preferred);
  return ensureChildTopStem(
    [
      [ax, ay],
      [ax, bus],
      [cx, bus],
    ],
    child,
  );
}

/**
 * One child below its parents, kept off every other card: the T at the
 * first clear lane (from just above the child up to under the parents);
 * else a path routed round the cards in the way; else the plain T.
 * `exIds`: the parents and their partner line, which the trunk leaves.
 */
function belowRoute(
  ax: number,
  ay: number,
  child: SimNode,
  exIds: string[],
  ctx: RoutingContext,
  tagsBottom?: number,
): Point[] {
  const lane = laneBus(ax, ay, [child], exIds, ctx, tagsBottom);
  if (lane != null) return pedigreeDrop(ax, ay, child, tagsBottom, lane);
  const stemEnd = unionStemJunctionY(ay, tagsBottom);
  // The stem junction sits clear of the child's own card, so the child is
  // an obstacle too: the way round never runs through it.
  const cx = child.x + child.w / 2;
  const jy = childStemJunctionY(child.y);
  const around = orthPath([ax, stemEnd], [cx, jy], [ownTag(child)], ctx);
  if (clearPts(ctx, around, new Set([ownTag(child)]))) {
    return ensureChildTopStem([[ax, ay], ...around], child);
  }
  const channel = channelRoute(ax, stemEnd, cx, jy, ctx, exIds, [ownTag(child)]);
  if (channel) return ensureChildTopStem([[ax, ay], ...channel], child);
  const tight = tightPath([ax, ay + TIGHT * 2], [cx, child.y - TIGHT * 2], [...exIds, child.id, ownTag(child)], ctx);
  if (tight) return ensureChildTopStem(simplify([[ax, ay], ...tight]), child);
  return pedigreeDrop(ax, ay, child, tagsBottom);
}

/**
 * One parent line from its anchor under the parents (`from`, their cards)
 * into the child's top. `partnerLine`: the obstacle ids of the parents'
 * own partner line and pill, which the line leaves from.
 */
export function childRoute(
  ax: number,
  ay: number,
  child: SimNode,
  from: SimNode[],
  ctx: RoutingContext,
  tagsBottom?: number,
  partnerLine: string[] = [],
): Point[] {
  if (childBelowFork(ay, child, tagsBottom)) {
    return belowRoute(ax, ay, child, [...from.map((n) => n.id), ...partnerLine], ctx, tagsBottom);
  }

  // Beside or above the union: mandatory bottom stem (past parent tags),
  // then route to the child stem junction, then top stem.
  const stemEnd = unionStemJunctionY(ay, tagsBottom);
  const approach = routeToChildStemJunction(
    ax,
    stemEnd,
    child,
    from,
    ctx,
  );
  return ensureChildTopStem([[ax, ay], ...approach], child);
}

export function laneBus(
  ax: number,
  ay: number,
  kidNodes: SimNode[],
  exIds: string[],
  ctx: RoutingContext,
  tagsBottom?: number,
): number | null {
  const ex = new Set([...exIds, ...kidNodes.map((n) => n.id)]);
  // A child in the top row sits right under its household tag: the bus and
  // drops run along its foot, as they always have.
  const exEnd = new Set([...ex, ...kidNodes.map(ownTag)]);
  const cxs = kidNodes.map((n) => n.x + n.w / 2);
  const minx = Math.min(ax, ...cxs);
  const maxx = Math.max(ax, ...cxs);
  const minTop = Math.min(...kidNodes.map((n) => n.y));
  const topLimit = childStemJunctionY(minTop);
  const stemEnd = unionStemJunctionY(ay, tagsBottom);
  // Search from the child stem junction upward, but never above the
  // floor that clears parent tag bottoms.
  for (let lane = topLimit; lane >= stemEnd; lane -= 8) {
    if (!clearSeg(ctx, ax, ay, ax, lane, ex)) continue;
    if (!clearSeg(ctx, minx, lane, maxx, lane, exEnd)) continue;
    let ok = true;
    for (const n of kidNodes) {
      const cx = n.x + n.w / 2;
      // Drop only needs a clear path to the stem junction, not through the card: nor through a
      // brother's or sister's, standing in the way (user, Dec 1: one dragged right under the other).
      const own = new Set([...exIds, n.id, ownTag(n), ...kidNodes.filter((k) => k.y >= n.y).map(ownTag)]);
      if (!clearSeg(ctx, cx, lane, cx, childStemJunctionY(n.y), own)) {
        ok = false;
        break;
      }
    }
    if (ok) return lane;
  }
  return null;
}

/** PARENT link geometry (legacy helper; childRoute is used in production). */
export function routeParent(p: SimNode, c: SimNode): string {
  const pcx = p.x + p.w / 2;
  const ccx = c.x + c.w / 2;
  if (c.y > p.y + p.h + 8) {
    const my = (p.y + p.h + c.y) / 2;
    return `${pcx},${p.y + p.h} ${pcx},${my} ${ccx},${my} ${ccx},${c.y}`;
  }
  const goR = ccx >= pcx;
  const sx = goR ? p.x + p.w : p.x;
  const sy = p.y + p.h / 2;
  const ex = goR ? c.x : c.x + c.w;
  const ey = c.y + c.h / 2;
  const mx = (sx + ex) / 2;
  return `${sx},${sy} ${mx},${sy} ${mx},${ey} ${ex},${ey}`;
}

export function bloodVerts(polys: BloodPath[]): BloodVert[] {
  const V: BloodVert[] = [];
  polys.forEach((p, pi) => {
    for (let i = 1; i < p.pts.length; i++) {
      const a = p.pts[i - 1]!;
      const b = p.pts[i]!;
      if (Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) > 1) {
        V.push({
          x: a[0],
          y1: Math.min(a[1], b[1]),
          y2: Math.max(a[1], b[1]),
          pi,
        });
      }
    }
  });
  return V;
}

export function hopD(pts: Point[], verts: BloodVert[], pi: number): string {
  const R = 5;
  if (!pts || pts.length < 1) return '';
  let d = `M ${pts[0]![0]} ${pts[0]![1]}`;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    if (Math.abs(a[1] - b[1]) < 0.5 && Math.abs(a[0] - b[0]) > 1) {
      const y = a[1];
      const dir = b[0] > a[0] ? 1 : -1;
      let xs = verts
        .filter(
          (v) =>
            v.pi !== pi &&
            v.y1 < y - 2 &&
            v.y2 > y + 2 &&
            v.x > Math.min(a[0], b[0]) + R + 1 &&
            v.x < Math.max(a[0], b[0]) - R - 1,
        )
        .map((v) => v.x);
      xs = [...new Set(xs)].sort((m, n) => dir * (m - n));
      for (const x of xs) {
        d += ` L ${x - dir * R} ${y} A ${R} ${R} 0 0 ${dir > 0 ? 1 : 0} ${x + dir * R} ${y}`;
      }
      d += ` L ${b[0]} ${b[1]}`;
    } else {
      d += ` L ${b[0]} ${b[1]}`;
    }
  }
  return d;
}

/** Sibling ⊓: stem up from each top, then a bar or a routed fork. */
/**
 * The strip between a household's Age up and + buttons and its top row of
 * cards: what is left of the tag band under the name and the buttons.
 */
const UNDER_BUTTONS = HH_TAG_BAND - HH_TAG_INSET - 2 * HH_TAG_PILL_H - HH_TAG_STACK_GAP;

type PillBox = { l: number; t: number; r: number; b: number };

/** Where a segment from `a` to `b` runs through one of `pills` (a hair's margin round each). */
function hitsPill(a: Point, b: Point, pills: PillBox[]): boolean {
  const [l, r] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
  const [t, bt] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  return pills.some((k) => l < k.r + 2 && r > k.l - 2 && t < k.b + 2 && bt > k.t - 2);
}

/**
 * A line into a child in their household's top row, kept off the
 * household's own name, Age up and + pills, which sit right above that row:
 * the first card's top centre is under the buttons, so a line from parents
 * elsewhere came down through them (Johnny Zest's, Cordelia Capp's). From the
 * last point before it would cross them, the line comes down beside them (or
 * goes round first, when it arrives above them), runs along the strip under
 * the buttons and drops into the card. Null when the line keeps clear
 * already, or no way round is clear of every other card and tag.
 */
export function underOwnButtons(
  pts: Point[],
  child: SimNode,
  chrome: HouseholdChrome | null,
  ctx: RoutingContext,
  ex: Set<string>,
): Point[] | null {
  if (!chrome || Math.abs(child.y - chrome.y0) > 0.5 || pts.length < 2) return null;
  const cx = child.x + child.w / 2;
  const end = pts[pts.length - 1]!;
  if (Math.abs(end[0] - cx) > 0.5 || Math.abs(end[1] - child.y) > 0.5) return null;
  const pills: PillBox[] = [
    { l: chrome.headerX, t: chrome.headerY, r: chrome.headerX + chrome.labelW, b: chrome.headerY + chrome.pillH },
    { l: chrome.ageX, t: chrome.ageY, r: chrome.addX + chrome.addW, b: chrome.ageY + chrome.pillH },
  ];
  const cut = pts.findIndex((p, i) => i > 0 && hitsPill(pts[i - 1]!, p, pills));
  if (cut < 0) return null;
  const from = pts[cut - 1]!;
  const strip = (chrome.ageY + chrome.pillH + child.y) / 2;
  const pillsL = Math.min(...pills.map((k) => k.l));
  const pillsR = Math.max(...pills.map((k) => k.r));
  const beside = from[0] < pillsL - RGAP || from[0] > pillsR + RGAP;
  // Down to the strip where the line is, when that is beside the pills; else
  // just past the name, or through the middle of the gap either side of the
  // box, the nearest that is clear first.
  const sides = [
    ...new Set([...(beside ? [from[0]] : []), pillsR + RGAP, chrome.boxL - TILE / 2, chrome.boxR + TILE / 2]),
  ].sort((a, b) => Math.abs(a - from[0]) - Math.abs(b - from[0]));
  const keep = new Set([...ex, child.id, ownTag(child)]);
  for (const x of sides) {
    // Only the new stretches are checked: the line up to `from` stays.
    const fresh: Point[] = [from, [x, from[1]], [x, strip], [cx, strip], [cx, child.y]];
    let ok = true;
    for (let i = 1; i < fresh.length && ok; i++) {
      const [a, b] = [fresh[i - 1]!, fresh[i]!];
      if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) < 0.5) continue;
      ok = !hitsPill(a, b, pills) && clearSeg(ctx, a[0], a[1], b[0], b[1], keep);
    }
    if (ok) return [...simplify([...pts.slice(0, cut), ...fresh.slice(1, -1)]), [cx, child.y]];
  }
  return null;
}

/**
 * Sibling connector: one bus above every member, then a mandatory top stem
 * into each card. Never route between staggered cards (that climbs through
 * the upper card and looks like a bottom exit).
 */
function drawSiblingFork(
  members: SimNode[],
  ids: string[],
  ctx: RoutingContext,
): BloodPath[] {
  const ex = new Set(members.map((n) => n.id));
  const cxs = members.map((n) => n.x + n.w / 2);
  const minx = Math.min(...cxs);
  const maxx = Math.max(...cxs);
  // Bus must sit at or above every stem junction (above the highest card).
  const laneTop = Math.min(...members.map((n) => childStemJunctionY(n.y)));

  let barY: number | null = null;
  // Search upward from the junctions; keep looking well above if the first
  // lanes are blocked by household frames / other edges.
  const searchCeil = laneTop - MINDROP * 4;
  for (let y = laneTop; y >= searchCeil; y -= 8) {
    if (!clearSeg(ctx, minx, y, maxx, y, ex)) continue;
    let ok = true;
    for (const n of members) {
      const cx = n.x + n.w / 2;
      if (!clearSeg(ctx, cx, y, cx, childStemJunctionY(n.y), ex)) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    barY = y;
    break;
  }

  // Siblings in their household's top row sit right under its name, Age up
  // and + buttons, so every way up crosses them (Laxmi and Raheel Kunal's
  // bracket ran through the +). The bar runs along the middle of the strip
  // under the buttons instead, still a bracket over the cards.
  const top = members[0]!.y;
  if (barY == null && members.every((n) => n.y === top)) {
    const y = top - UNDER_BUTTONS / 2;
    if (clearSeg(ctx, minx, y, maxx, y, new Set([...ex, ...members.map(ownTag)]))) barY = y;
  }

  // Last resort: still stay above every card — wing the bus above obstacles
  // rather than falling back to a between-card orthPath.
  if (barY == null) {
    barY = laneTop - STUB;
    const wing = simplify([
      [minx, laneTop],
      [minx, barY],
      [maxx, barY],
      [maxx, laneTop],
    ]);
    const out: BloodPath[] = [{ ids, pts: wing }];
    for (const n of members) {
      const cx = n.x + n.w / 2;
      out.push({
        ids,
        pts: ensureChildTopStem([[cx, laneTop]], n),
      });
    }
    return out;
  }

  const out: BloodPath[] = [];
  if (maxx - minx > 0.5) {
    out.push({
      ids,
      pts: [
        [minx, barY],
        [maxx, barY],
      ],
    });
  }
  for (const n of members) {
    const cx = n.x + n.w / 2;
    out.push({
      ids,
      // Under the buttons the bar is lower than a stem's usual start: each
      // leg runs from the bar itself, so none climbs back into the buttons.
      pts: barY > laneTop ? [[cx, barY], [cx, n.y]] : ensureChildTopStem([[cx, barY]], n),
    });
  }
  return out;
}

/**
 * One family's lines among the blood paths (`from` to `to`), for
 * separateTracks: `cards` are its parents and children, whose edges hold its
 * lines' fixed ends along with `anchors`; `ex` the obstacles its lines may
 * touch; `stems` those its upright legs may also pass, the children's own
 * household tags they come down through; `floor` the highest a run may sit,
 * clear of the parents' cards.
 */
export type TrackUnit = {
  from: number;
  to: number;
  cards: SimNode[];
  anchors: Point[];
  ex: Set<string>;
  stems: Set<string>;
  floor: number;
};

/** Flat runs closer than this read as one line. */
const TRACK_SEP = 10;
/**
 * Upright stretches in one column with less than this between them read as
 * one line: a parent's line seems to run on into another family's child.
 */
const COLUMN_GAP = 20;
/** Where a run that would share a track tries to go instead, nearest first. */
const TRACK_STEPS = [-12, 12, -24, 24, -36, 36];
/**
 * Where an upright stretch that would share a column tries to go instead, nearest first; then just
 * past TRACK_SEP, for a tight gap between cards none of those fit.
 */
const COLUMN_STEPS = [-16, 16, -28, 28, -40, 40, -12, 12];

type Run = { y: number; l: number; r: number };
type Upright = { x: number; t: number; b: number };

function flatRuns(paths: BloodPath[]): Run[] {
  const runs: Run[] = [];
  for (const p of paths) {
    for (let i = 1; i < p.pts.length; i++) {
      const [a, b] = [p.pts[i - 1]!, p.pts[i]!];
      if (Math.abs(a[1] - b[1]) < 0.5 && Math.abs(a[0] - b[0]) > 0.5) {
        runs.push({ y: a[1], l: Math.min(a[0], b[0]), r: Math.max(a[0], b[0]) });
      }
    }
  }
  return runs;
}

function uprights(paths: BloodPath[]): Upright[] {
  const out: Upright[] = [];
  for (const p of paths) {
    for (let i = 1; i < p.pts.length; i++) {
      const [a, b] = [p.pts[i - 1]!, p.pts[i]!];
      if (Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) > 0.5) {
        out.push({ x: a[0], t: Math.min(a[1], b[1]), b: Math.max(a[1], b[1]) });
      }
    }
  }
  return out;
}

/**
 * Two families' lines never share a track. Where a flat run of one family's
 * lines lies on another's (same height, overlapping or nearly meeting), it
 * would read as one line, its children as the other family's: Jawara's line
 * to Amarachi along Darren and Darleen's line to Dirk. Families settle in
 * order; a later family's run moves to the nearest free height that keeps its
 * stems their length, leaves its fixed ends where they are and stays clear of
 * every card, without its stems running on into another family's line in
 * the same column. When it has no such height, the family already on the
 * track moves instead if it has one; else both stay. New paths replace moved
 * ones, so cached routes are never changed in place.
 */
export function separateTracks(blood: BloodPath[], units: TrackUnit[], ctx: RoutingContext): void {
  type Index = { runs: Map<number, Run[]>; cols: Map<number, Upright[]> };
  const bucket = (y: number) => Math.floor(y / TRACK_SEP);
  const own = (u: TrackUnit) => blood.slice(u.from, u.to);
  const add = (ix: Index, u: TrackUnit): void => {
    for (const run of flatRuns(own(u))) {
      const b = bucket(run.y);
      ix.runs.set(b, [...(ix.runs.get(b) ?? []), run]);
    }
    for (const c of uprights(own(u))) {
      const k = Math.round(c.x);
      ix.cols.set(k, [...(ix.cols.get(k) ?? []), c]);
    }
  };
  const indexOf = (us: TrackUnit[]): Index => {
    const ix: Index = { runs: new Map(), cols: new Map() };
    for (const u of us) add(ix, u);
    return ix;
  };
  const meets = (run: Run, t: Run, y: number): boolean =>
    Math.abs(t.y - y) < TRACK_SEP && Math.min(run.r, t.r) - Math.max(run.l, t.l) > -TRACK_SEP;
  const clashes = (ix: Index, runs: Run[], y: number): boolean =>
    runs.some((run) => {
      for (let b = bucket(y) - 1; b <= bucket(y) + 1; b++) {
        if ((ix.runs.get(b) ?? []).some((t) => meets(run, t, y))) return true;
      }
      return false;
    });
  /** Upright stretches within TRACK_SEP of x: nearer than that, two read as one (user, Dec 1: 1px apart, 200px long). */
  const colsNear = (ix: Index, x: number): Upright[] => {
    const out: Upright[] = [];
    for (let k = Math.round(x) - TRACK_SEP + 1; k <= Math.round(x) + TRACK_SEP - 1; k++) {
      for (const c of ix.cols.get(k) ?? []) if (Math.abs(c.x - x) < TRACK_SEP) out.push(c);
    }
    return out;
  };
  const inColumn = (ix: Index, x: number, t: number, b: number): boolean =>
    colsNear(ix, x).some((c) => Math.min(b, c.b) - Math.max(t, c.t) > -COLUMN_GAP);
  const runsAt = (u: TrackUnit, y0: number) => flatRuns(own(u)).filter((r) => Math.abs(r.y - y0) < 0.5);

  /**
   * Moves u's runs at y0 to the nearest height clear of `ix`; false when none will do. `only`: just
   * that run, the others at that height staying (a line with a stretch at each end at one height).
   */
  const move = (u: TrackUnit, y0: number, ix: Index, only?: Run): boolean => {
    const fixed = (p: Point): boolean =>
      u.anchors.some((a) => Math.abs(a[0] - p[0]) < 0.5 && Math.abs(a[1] - p[1]) < 0.5) ||
      u.cards.some(
        (n) =>
          p[0] >= n.x - 0.5 &&
          p[0] <= n.x + n.w + 0.5 &&
          (Math.abs(p[1] - n.y) < 0.5 || Math.abs(p[1] - (n.y + n.h)) < 0.5),
      );
    const at = (p: Point) => Math.abs(p[1] - y0) < 0.5 && (!only || (p[0] >= only.l - 0.5 && p[0] <= only.r + 0.5));
    const base = own(u);
    if (base.some((p) => p.pts.some((q) => at(q) && fixed(q)))) return false;
    const runs = only ? [only] : runsAt(u, y0);
    for (const dy of TRACK_STEPS) {
      const y1 = y0 + dy;
      // A run under the parents stays under them; one their line climbs to, above them, may move either way.
      if ((y0 >= u.floor && y1 < u.floor) || clashes(ix, runs, y1)) continue;
      const moved = base.map((p): BloodPath => {
        if (!p.pts.some(at)) return p;
        const pts = p.pts.map((q): Point => (at(q) ? [q[0], y1] : q));
        const arrows = p.arrows?.map((a) =>
          a.dir[1] === 0 && Math.abs(a.tip[1] - y0) < 0.5 ? { ...a, tip: [a.tip[0], y1] as Point } : a,
        );
        return { ...p, pts, ...(arrows ? { arrows } : {}) };
      });
      const ok = moved.every((p, k) => {
        const before = base[k]!;
        if (p === before) return true;
        for (let i = 1; i < p.pts.length; i++) {
          const [a, b] = [p.pts[i - 1]!, p.pts[i]!];
          if (!at(before.pts[i - 1]!) && !at(before.pts[i]!)) continue;
          if (Math.abs(a[0] - b[0]) < 0.5) {
            // An upright stretch keeps its way, a stem into a card or out of
            // the parents keeps its full length, and none runs on into
            // another family's line in the same column.
            const was = before.pts[i]![1] - before.pts[i - 1]![1];
            const now = b[1] - a[1];
            const far = at(before.pts[i - 1]!) ? b : a;
            if (Math.sign(now) !== Math.sign(was) || Math.abs(now) < (fixed(far) ? STUB : 8)) return false;
            if (inColumn(ix, a[0], Math.min(a[1], b[1]), Math.max(a[1], b[1]))) return false;
            if (!clearSeg(ctx, a[0], a[1], b[0], b[1], u.stems)) return false;
            continue;
          }
          // A flat run never moves into a tag, its own household's either.
          if (!clearSeg(ctx, a[0], a[1], b[0], b[1], u.ex)) return false;
        }
        return true;
      });
      if (!ok) continue;
      moved.forEach((p, k) => {
        blood[u.from + k] = p;
      });
      return true;
    }
    return false;
  };

  /**
   * Moves u's upright stretches at x0 to the nearest column clear of `ix`
   * (user, Nov 29): two families' lines routed up the same clear column ran
   * as one, and neither's runs could move off the other's while they did.
   * Stems into a card or out of the parents stay; the runs either side keep
   * their way and stay off every card. False when no column will do.
   */
  const moveColumn = (
    u: TrackUnit,
    x0: number,
    ix: Index,
    targets: number[] = COLUMN_STEPS.map((dx) => x0 + dx),
  ): number | null => {
    const fixed = (p: Point): boolean =>
      u.anchors.some((a) => Math.abs(a[0] - p[0]) < 0.5 && Math.abs(a[1] - p[1]) < 0.5) ||
      u.cards.some(
        (n) =>
          p[0] >= n.x - 0.5 &&
          p[0] <= n.x + n.w + 0.5 &&
          (Math.abs(p[1] - n.y) < 0.5 || Math.abs(p[1] - (n.y + n.h)) < 0.5),
      );
    const at = (p: Point) => Math.abs(p[0] - x0) < 0.5;
    const base = own(u);
    if (base.some((p) => p.pts.some((q) => at(q) && fixed(q)))) return null;
    /** How often this family's lines cross the other families': the fewer, the better the side. */
    const allRuns = [...ix.runs.values()].flat();
    const allCols = [...ix.cols.values()].flat();
    const crossings = (paths: BloodPath[]): number => {
      let n = 0;
      for (const p of paths) {
        for (let i = 1; i < p.pts.length; i++) {
          const [a, b] = [p.pts[i - 1]!, p.pts[i]!];
          if (Math.abs(a[0] - b[0]) < 0.5) {
            const [t, bt] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
            n += allRuns.filter((r) => r.l < a[0] && a[0] < r.r && t < r.y && r.y < bt).length;
          } else {
            const [l, r] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
            n += allCols.filter((c) => l < c.x && c.x < r && c.t < a[1] && a[1] < c.b).length;
          }
        }
      }
      return n;
    };
    let best: { moved: BloodPath[]; n: number; x: number } | null = null;
    for (const x1 of targets) {
      const moved = base.map((p): BloodPath => {
        if (!p.pts.some(at)) return p;
        const pts = p.pts.map((q): Point => (at(q) ? [x1, q[1]] : q));
        const arrows = p.arrows?.map((a) =>
          a.dir[0] === 0 && Math.abs(a.tip[0] - x0) < 0.5 ? { ...a, tip: [x1, a.tip[1]] as Point } : a,
        );
        return { ...p, pts, ...(arrows ? { arrows } : {}) };
      });
      const ok = moved.every((p, k) => {
        const before = base[k]!;
        if (p === before) return true;
        for (let i = 1; i < p.pts.length; i++) {
          const [a, b] = [p.pts[i - 1]!, p.pts[i]!];
          if (!at(before.pts[i - 1]!) && !at(before.pts[i]!)) continue;
          if (Math.abs(a[0] - b[0]) < 0.5) {
            if (inColumn(ix, a[0], Math.min(a[1], b[1]), Math.max(a[1], b[1]))) return false;
            if (!clearSeg(ctx, a[0], a[1], b[0], b[1], u.stems)) return false;
            continue;
          }
          // A run beside it keeps its way and some length, and stays off the cards and tags.
          const was = before.pts[i]![0] - before.pts[i - 1]![0];
          const now = b[0] - a[0];
          if (Math.sign(now) !== Math.sign(was) || Math.abs(now) < 8) return false;
          if (!clearSeg(ctx, a[0], a[1], b[0], b[1], u.ex)) return false;
        }
        return true;
      });
      if (!ok) continue;
      // The nearest column on the side that crosses the fewest other lines.
      const n = crossings(moved);
      if (!best || n < best.n) best = { moved, n, x: x1 };
      if (n === 0) break;
    }
    if (!best) return null;
    best.moved.forEach((p, k) => {
      blood[u.from + k] = p;
    });
    return best.x;
  };

  const done: TrackUnit[] = [];
  let ix = indexOf(done);
  for (const u of units) {
    // Upright stretches first: off another family's column, its runs can then move off theirs.
    const movedCols: { x0: number; x: number }[] = [];
    for (const x0 of [...new Set(uprights(own(u)).map((c) => Math.round(c.x)))]) {
      const mine = uprights(own(u)).filter((c) => Math.round(c.x) === x0);
      const shared = (c: Upright) => mine.some((m) => Math.min(m.b, c.b) - Math.max(m.t, c.t) > -COLUMN_GAP);
      if (!colsNear(ix, mine[0]!.x).some(shared)) continue;
      const x = moveColumn(u, mine[0]!.x, ix);
      if (x !== null) {
        movedCols.push({ x0: mine[0]!.x, x });
        continue;
      }
      // No room for it: the family already in the column may have some.
      for (const v of done) {
        const theirs = uprights(own(v)).find((c) => Math.abs(c.x - mine[0]!.x) < TRACK_SEP && shared(c));
        if (!theirs) continue;
        if (moveColumn(v, theirs.x, indexOf([...done.filter((w) => w !== v), u])) !== null) {
          ix = indexOf(done);
          break;
        }
      }
    }
    for (const y0 of [...new Set(flatRuns(own(u)).map((r) => r.y))]) {
      const runs = runsAt(u, y0);
      if (!runs.length || !clashes(ix, runs, y0)) continue;
      if (move(u, y0, ix)) continue;
      // The run that clashes alone, the other at its height staying.
      if (runs.length > 1 && runs.filter((r) => clashes(ix, [r], y0)).every((r) => move(u, y0, ix, r))) continue;
      // No room for this run: the family already on the track may have some.
      for (const v of done) {
        const theirs = flatRuns(own(v)).find((t) => runs.some((run) => meets(run, t, y0)));
        if (!theirs) continue;
        const rest = indexOf([...done.filter((w) => w !== v), u]);
        if (move(v, theirs.y, rest)) {
          ix = indexOf(done);
          break;
        }
      }
    }
    // Its runs settled, each column moved aside takes the side that crosses the fewest lines.
    for (const { x0, x } of movedCols) {
      moveColumn(u, x, ix, [x, ...COLUMN_STEPS.map((dx) => x0 + dx).filter((t) => Math.abs(t - x) > 0.5)]);
    }
    done.push(u);
    add(ix, u);
  }
}

/**
 * Partner lines never run along each other (user, Dec 1): each is routed
 * on its own, so Thorne Bailey's secret lines to Venessa Jeong and to
 * Judith Ward left his card at one place, went down one column and along
 * one lane, and read as one line. As families' lines do (separateTracks),
 * each line that shares a stretch with one settled before it moves to the
 * nearest clear height or column: where it leaves a card's side too, so
 * lines out of one side fan out along it. Lines straight between their
 * cards settle first and stay; then the shortest. A moved line's pill moves
 * with its stretch. Changes `uPath` in place.
 */
function separateUnions(unions: Edge[], uPath: Map<string, UnionPath>, byid: Record<string, SimNode>, ctx: RoutingContext, settled: Point[][] = []): void {
  if (unions.length + settled.length < 2 || !unions.length) return;
  const length = (pts: Point[]) => pts.slice(1).reduce((s, q, i) => s + Math.abs(q[0] - pts[i]![0]) + Math.abs(q[1] - pts[i]![1]), 0);
  const order = unions
    .map((e) => ({ e, pts: uPath.get(e.id)!.pts }))
    .sort((x, y) => (x.pts.length > 2 ? 1 : 0) - (y.pts.length > 2 ? 1 : 0) || length(x.pts) - length(y.pts) || (x.e.id < y.e.id ? -1 : 1));
  // Lines drawn apart (by generation, the tree's) settle first and never move: every point fixed. Only
  // those near a line placed here matter.
  const box = (pts: Point[]) => {
    const xs = pts.map((q) => q[0]);
    const ys = pts.map((q) => q[1]);
    return { l: Math.min(...xs) - TRACK_SEP, t: Math.min(...ys) - TRACK_SEP, r: Math.max(...xs) + TRACK_SEP, b: Math.max(...ys) + TRACK_SEP };
  };
  const mine = order.map(({ pts }) => box(pts));
  settled = settled.filter((pts) => {
    const b = box(pts);
    return mine.some((m) => m.l < b.r && b.l < m.r && m.t < b.b && b.t < m.b);
  });
  const paths: BloodPath[] = [...settled.map((pts) => ({ ids: [], pts })), ...order.map(({ e, pts }) => ({ ids: [e.id], pts }))];
  const units: TrackUnit[] = [
    ...settled.map((pts, i) => ({ from: i, to: i + 1, cards: [], anchors: pts, ex: new Set<string>(), stems: new Set<string>(), floor: -Infinity })),
    ...order.map(({ e }, i) => ({
      from: settled.length + i,
      to: settled.length + i + 1,
      cards: [byid[e.a]!, byid[e.b]!],
      anchors: [],
      ex: new Set([e.a, e.b]),
      stems: new Set([e.a, e.b]),
      floor: -Infinity,
    })),
  ];
  separateTracks(paths, units, ctx);
  order.forEach(({ e, pts }, i) => {
    const now = paths[settled.length + i]!.pts;
    if (now === pts) return;
    const was = uPath.get(e.id)!;
    // The pill on the stretch it sat on, wherever that went: the flat run nearest its old place that spans it.
    let best: { x: number; y: number; d: number } | null = null;
    const half = PILL_W.romance / 2;
    for (let k = 1; k < now.length; k++) {
      const [p, q] = [now[k - 1]!, now[k]!];
      if (Math.abs(p[1] - q[1]) > 0.5) continue;
      const [l, r] = [Math.min(p[0], q[0]), Math.max(p[0], q[0])];
      if (r - l < 2 * half) continue;
      const x = Math.min(Math.max(was.rx, l + half), r - half);
      const d = Math.abs(p[1] - was.ry) + Math.abs(x - was.rx);
      if (!best || d < best.d) best = { x, y: p[1], d };
    }
    const [rx, ry] = best ? [best.x, best.y] : pillSpot(now);
    uPath.set(e.id, { pts: now, rx, ry });
  });
  // Nor do two pills stand one over the other: their children's lines would drop down one column
  // (user, Dec 1: Judith Ward's with Tybalt Capp and with Adekoya Darong, on lanes 12px apart).
  // A later one slides along its own stretch till it clears the ones before it.
  const half = PILL_W.romance / 2;
  const apart = PILL_W.romance + TRACK_SEP;
  const placed: Point[] = [];
  for (const { e } of order) {
    const u = uPath.get(e.id)!;
    const near = (x: number, y: number) => placed.some(([px, py]) => Math.abs(px - x) < apart && Math.abs(py - y) < CARD_H);
    if (near(u.rx, u.ry)) {
      const run = u.pts.slice(1).map((q, k) => [u.pts[k]!, q] as const).find(([p, q]) => Math.abs(p[1] - u.ry) < 0.5 && Math.abs(q[1] - u.ry) < 0.5 && u.rx >= Math.min(p[0], q[0]) - 0.5 && u.rx <= Math.max(p[0], q[0]) + 0.5);
      if (run) {
        const [l, r] = [Math.min(run[0][0], run[1][0]) + half, Math.max(run[0][0], run[1][0]) - half];
        const ok = (x: number) => x >= l && x <= r && !near(x, u.ry) && clearSeg(ctx, x, u.ry + PILL_DROP, x, u.ry + PILL_DROP + STUB, new Set([e.a, e.b]));
        for (let d = 4; d <= r - l; d += 4) {
          const x = [u.rx + d, u.rx - d].find(ok);
          if (x === undefined) continue;
          uPath.set(e.id, { ...u, rx: x });
          break;
        }
      }
    }
    const v = uPath.get(e.id)!;
    placed.push([v.rx, v.ry]);
  }
}

/**
 * Two families' lines separateTracks could not part, both in one narrow way
 * between cards (user, Dec 1: Siobhan Fyres's and Unknown Behr's lines 1px
 * apart for 200px, no room beside either): the later family is routed again
 * with every other family's lines as stretches to keep TRACK_SEP off, and
 * that way kept when it shares no stretch with any and runs behind no card.
 * Changes `blood` in place.
 */
function untangle(blood: BloodPath[], units: TrackUnit[], reroute: Map<number, (c: RoutingContext) => BloodPath[]>, ctx: RoutingContext): void {
  type Seg = { a: Point; b: Point; u: number };
  const segsOf = (paths: BloodPath[], u: number): Seg[] => paths.flatMap((p) => p.pts.slice(1).map((b, i) => ({ a: p.pts[i]!, b, u })));
  const flat = (s: Seg) => Math.abs(s.a[1] - s.b[1]) < 0.5 && Math.abs(s.a[0] - s.b[0]) > 0.5;
  const upright = (s: Seg) => Math.abs(s.a[0] - s.b[0]) < 0.5 && Math.abs(s.a[1] - s.b[1]) > 0.5;
  /** Two stretches that read as one: flat or upright together, nearer than TRACK_SEP, side by side for more than a couple of pixels. */
  const along = (s: Seg, t: Seg): boolean => {
    if (flat(s) && flat(t) && Math.abs(s.a[1] - t.a[1]) < TRACK_SEP) {
      return Math.min(Math.max(s.a[0], s.b[0]), Math.max(t.a[0], t.b[0])) - Math.max(Math.min(s.a[0], s.b[0]), Math.min(t.a[0], t.b[0])) > 2;
    }
    if (upright(s) && upright(t) && Math.abs(s.a[0] - t.a[0]) < TRACK_SEP) {
      return Math.min(Math.max(s.a[1], s.b[1]), Math.max(t.a[1], t.b[1])) - Math.max(Math.min(s.a[1], s.b[1]), Math.min(t.a[1], t.b[1])) > 2;
    }
    return false;
  };
  const now = units.map((u) => blood.slice(u.from, u.to));
  const all = (): Seg[] => now.flatMap((ps, u) => segsOf(ps, u));
  /** The units whose lines run along another's, each with the earliest it runs along. */
  const tangled = (segs: Seg[]): number[] => {
    const hit = new Set<number>();
    const byRow = new Map<number, Seg[]>();
    const byCol = new Map<number, Seg[]>();
    for (const s of segs) {
      if (flat(s)) {
        const k = Math.floor(s.a[1] / TRACK_SEP);
        byRow.set(k, [...(byRow.get(k) ?? []), s]);
      } else if (upright(s)) {
        const k = Math.floor(s.a[0] / TRACK_SEP);
        byCol.set(k, [...(byCol.get(k) ?? []), s]);
      }
    }
    for (const s of segs) {
      const [map, v] = flat(s) ? [byRow, s.a[1]] : upright(s) ? [byCol, s.a[0]] : [null, 0];
      if (!map) continue;
      const k = Math.floor(v / TRACK_SEP);
      for (let kk = k - 1; kk <= k + 1; kk++) {
        for (const t of map.get(kk) ?? []) if (t.u < s.u && along(s, t)) hit.add(s.u);
      }
    }
    return [...hit].sort((a, b) => a - b);
  };
  const first = tangled(all());
  if (!first.length) return;
  let changed = false;
  for (const u of first) {
    const again = reroute.get(u);
    if (!again) continue;
    // Every other family's lines, as stretches to keep off.
    const lines: Rect[] = [];
    now.forEach((ps, v) => {
      if (v === u) return;
      segsOf(ps, v).forEach((s, i) => {
        if (!flat(s) && !upright(s)) return;
        lines.push({
          l: Math.min(s.a[0], s.b[0]) - TRACK_SEP,
          t: Math.min(s.a[1], s.b[1]) - TRACK_SEP,
          r: Math.max(s.a[0], s.b[0]) + TRACK_SEP,
          b: Math.max(s.a[1], s.b[1]) + TRACK_SEP,
          id: `__o_${v}_${i}`,
          line: flat(s) ? 'h' : 'v',
        });
      });
    });
    const rbands: Record<number, Rect[]> = { ...ctx.rbands };
    for (const r of lines) {
      for (let bb = Math.floor(r.t / BAND); bb <= Math.floor(r.b / BAND); bb++) rbands[bb] = [...(rbands[bb] ?? []), r];
    }
    const { probe: _probe, ...base } = ctx;
    const next = again({ ...base, rects: [...ctx.rects, ...lines], rbands });
    const mine = segsOf(next, u);
    const others = all().filter((s) => s.u !== u);
    if (mine.some((s) => others.some((t) => along(s, t)))) continue;
    if (!next.every((p) => clearPts(ctx, p.pts, units[u]!.stems))) continue;
    now[u] = next;
    changed = true;
  }
  if (!changed) return;
  // Each family's lines where they were, in order.
  for (let u = units.length - 1; u >= 0; u--) blood.splice(units[u]!.from, units[u]!.to - units[u]!.from, ...now[u]!);
}

/**
 * The last word on a family's lines (user, Dec 1: "position my sims
 * anywhere"): a piece that still runs behind a card, the parents' and the
 * child's own included (a child dragged level with the lower parent, the
 * way down past them and back up crossing their card), is routed again
 * between its own two ends with tightPath, and kept when it then crosses no
 * card. Its arrowheads stay where they still lie on it; the one into a
 * child is drawn again. Changes `blood` in place.
 */
function repairBehind(blood: BloodPath[], cards: SimNode[], ctx: RoutingContext): void {
  if (ctx.fastRoute) return;
  const behind = (pts: Point[]): boolean => {
    let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of pts) [l, t, r, b] = [Math.min(l, x), Math.min(t, y), Math.max(r, x), Math.max(b, y)];
    return cards.some((n) => n.x < r && n.x + n.w > l && n.y < b && n.y + n.h > t && crossesCard(pts, n));
  };
  /** `d` along the line from `from` toward `to` (or past it, for a short stretch). */
  const into = (from: Point, to: Point, d: number): Point => [from[0] + Math.sign(to[0] - from[0]) * d, from[1] + Math.sign(to[1] - from[1]) * d];
  const onLine = (q: Point, pts: Point[]): boolean =>
    pts.slice(1).some((b, i) => {
      const a = pts[i]!;
      return q[0] >= Math.min(a[0], b[0]) - 0.5 && q[0] <= Math.max(a[0], b[0]) + 0.5 && q[1] >= Math.min(a[1], b[1]) - 0.5 && q[1] <= Math.max(a[1], b[1]) + 0.5;
    });
  for (let i = 0; i < blood.length; i++) {
    const p = blood[i]!;
    if (p.pts.length < 2 || !behind(p.pts)) continue;
    const [s, e] = [p.pts[0]!, p.pts[p.pts.length - 1]!];
    // A line into a child's top may come down through their household's tag, as every line into a child there does.
    const child = cards.find((n) => Math.abs(n.y - e[1]) < 0.5 && e[0] > n.x && e[0] < n.x + n.w);
    const [a, b] = [into(s, p.pts[1]!, 2 * TIGHT), into(e, p.pts[p.pts.length - 2]!, 2 * TIGHT)];
    const ex = child ? [ownTag(child)] : [];
    // Across the board, too far for the search round every card: round whole worlds.
    const path = tightPath(a, b, ex, ctx) ?? frameRoute(a, b, new Set(ex), tightCtx(ctx));
    if (!path) continue;
    const pts = simplify([s, ...path, e]);
    if (behind(pts)) continue;
    const arrows = (p.arrows ?? []).flatMap((a): Arrow[] => {
      if (Math.abs(a.tip[0] - e[0]) < 0.5 && Math.abs(a.tip[1] - e[1]) < 0.5) {
        const tip = endArrow(pts);
        return tip ? [tip] : [];
      }
      return onLine(a.tip, pts) ? [a] : [];
    });
    const { arrows: _old, ...rest } = p;
    blood[i] = arrows.length ? { ...rest, pts, arrows } : { ...rest, pts };
  }
}

export const EMPTY_EDGE_DATA: EdgeRenderData = {
  blood: [],
  unions: [],
  customs: [],
  rects: [],
};

export interface ComputeEdgeRenderInput {
  nodes: SimNode[];
  edges: Edge[];
  groups: Group[];
  show: ShowToggles;
  packVis: (n: SimNode) => boolean;
  fastRoute: boolean;
  /** Skip the whole routing pass (edges are hidden during pan/zoom/drag). */
  skipRoute?: boolean;
  /** Reuse routes from the previous pass that this edit cannot have changed. */
  cache?: RouteCache;
  /**
   * Lines drawn apart from this routing (by generation, the tree's own; see
   * treeObstacles): `block` other lines go round, `marks` no pill sits on.
   */
  around?: { block: Rect[]; marks: Rect[]; lines?: Point[][] };
}

type CachedRoute = { sig: string; probe: Box; out: unknown };

/**
 * Routes kept between passes. Each family, sibling group and custom link is a
 * unit whose route depends only on its own cards (its signature) and on the
 * obstacles inside the area its queries looked at (its probe). A unit is
 * reused when its signature is unchanged and no obstacle that moved, appeared
 * or vanished since the last pass touches its probe — so dropping one card
 * re-routes only the links near it, not the whole board.
 */
export class RouteCache {
  /** Obstacle boxes of the last pass, keyed by id (plus a count for repeats). */
  rects = new Map<string, Rect>();
  /** The cards and tags alone, which partner lines are routed round. */
  baseRects = new Map<string, Rect>();
  units = new Map<string, CachedRoute>();
  fastRoute = false;
  /** Units routed (not reused) by the last pass — for tests and profiling. */
  lastRouted = 0;
}

function rectKeyMap(rects: Rect[]): Map<string, Rect> {
  const m = new Map<string, Rect>();
  for (const r of rects) {
    let k = r.id;
    for (let i = 1; m.has(k); i++) k = `${r.id}#${i}`;
    m.set(k, r);
  }
  return m;
}

/** Boxes of every obstacle that moved, appeared or vanished between passes. */
function changedObstacles(prev: Map<string, Rect>, next: Map<string, Rect>): Box[] {
  const out: Box[] = [];
  for (const [k, r] of next) {
    const o = prev.get(k);
    if (!o) out.push(r);
    else if (o.l !== r.l || o.t !== r.t || o.r !== r.r || o.b !== r.b) out.push(o, r);
  }
  for (const [k, o] of prev) if (!next.has(k)) out.push(o);
  return out;
}

const nodeSig = (n: SimNode): string => `${n.id}@${n.x},${n.y},${n.w},${n.h},${n.gid}`;

function parentSetKey(parentsOf: Record<string, string[]>, id: string): string {
  return (parentsOf[id] || []).slice().sort().join('|');
}

/** Shared parent set → sibling connector is implied by the parent fork. */
function impliedSiblings(
  members: string[],
  parentsOf: Record<string, string[]>,
): boolean {
  if (members.length < 2) return false;
  const keys = members.map((m) => parentSetKey(parentsOf, m));
  const k0 = keys[0];
  return !!k0 && keys.every((k) => k === k0);
}

/** Child was raised in another household — parent line must still draw. */
/** `{ cross: true }` for a stroke that joins sims in different households, else nothing. */
function across(cross: boolean): { cross?: true } {
  return cross ? { cross: true } : {};
}

function crossHouseholdChild(
  child: SimNode,
  ps: string[],
  byid: Record<string, SimNode>,
): boolean {
  return ps.some((pid) => {
    const p = byid[pid];
    return p && p.gid !== child.gid;
  });
}

/** Pure routing pass — returns geometry instead of mutating the DOM. */
export function computeEdgeRenderData(
  input: ComputeEdgeRenderInput,
): EdgeRenderData {
  if (input.skipRoute) return EMPTY_EDGE_DATA;
  const { nodes, edges, groups, show, packVis, fastRoute } = input;
  const byid: Record<string, SimNode> = {};
  nodes.forEach((n) => {
    byid[n.id] = n;
  });

  const built = buildRects(nodes, groups, show, packVis);
  const RECTS = [...built.rects];
  const RBANDS = { ...built.rbands };
  const around = input.around;
  const band = (into: Record<number, Rect[]>, r: Rect) => {
    for (let bb = Math.floor(r.t / BAND); bb <= Math.floor(r.b / BAND); bb++) (into[bb] = into[bb] || []).push(r);
  };
  let marks: Record<number, Rect[]> | undefined;
  if (around) {
    for (const r of around.block) {
      RECTS.push(r);
      band(RBANDS, r);
    }
    marks = {};
    for (const r of around.marks) band(marks, r);
  }

  // Each world's box, for the lines too long to search round every card.
  const frames: Rect[] = [];
  if (groups.length) {
    const buckets = bucketNodes(nodes);
    for (const w of new Set(nodes.filter(packVis).map((n) => n.world))) {
      const f = worldFrame(w, nodes, groups, packVis, buckets);
      if (f) frames.push({ l: f.l - RGAP, t: f.t - RGAP, r: f.r + RGAP, b: f.b + RGAP, id: `__f_${w}` });
    }
  }

  const ctx: RoutingContext = { rects: RECTS, rbands: RBANDS, fastRoute, ...(marks ? { marks } : {}), ...(frames.length ? { frames } : {}) };
  const cache = input.cache;

  // Which family links show is decided before routing (linksInView).
  const vis = (e: Edge): boolean =>
    !!byid[e.a] &&
    !!byid[e.b] &&
    packVis(byid[e.a]!) &&
    packVis(byid[e.b]!);

  const unions = edges.filter(
    (e) =>
      (e.type === 'marriage' ||
        e.type === 'romance' ||
        e.type === 'divorced') &&
      vis(e),
  );

  const nextUnits = new Map<string, CachedRoute>();
  let routedCount = 0;
  /**
   * Reuse a unit's route from the last pass, or route it now and keep it.
   * `moved`: the obstacles that changed since then, or null to route anew.
   */
  const reuseOrRoute = <T>(moved: Box[] | null, key: string, sig: string, run: () => T): T => {
    const hit = moved ? cache!.units.get(key) : undefined;
    if (
      hit &&
      hit.sig === sig &&
      !moved!.some(
        (m) => m.l <= hit.probe.r && m.r >= hit.probe.l && m.t <= hit.probe.b && m.b >= hit.probe.t,
      )
    ) {
      nextUnits.set(key, hit);
      return hit.out as T;
    }
    const probe: Box = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
    ctx.probe = probe;
    const out = run();
    ctx.probe = undefined;
    routedCount++;
    nextUnits.set(key, { sig, probe, out });
    return out;
  };
  // Partner lines go round cards and tags only, so they are kept or
  // re-routed by what changed among those.
  const nextBase = cache ? rectKeyMap(around ? [...built.rects, ...around.block, ...around.marks] : built.rects) : null;
  const baseMoved =
    cache && nextBase && cache.fastRoute === fastRoute
      ? changedObstacles(cache.baseRects, nextBase)
      : null;

  const uAnchor: Record<string, { rx: number; ry: number }> = {};
  const mObs: Record<string, string[]> = {};

  // Every partner line is placed against the cards and tags alone, before
  // any of them becomes an obstacle, so one couple's line never pushes
  // another's.
  const uPath = new Map<string, UnionPath>();
  // Couples with a child shown: their pill goes where the child's stem can drop clear.
  const kidParents = new Map<string, string[]>();
  for (const e of edges) if (e.type === 'parent' && vis(e)) kidParents.set(e.b, [...(kidParents.get(e.b) ?? []), e.a]);
  const withKids = new Set<string>();
  for (const ps of kidParents.values()) for (const p of ps) for (const q of ps) if (p < q) withKids.add(uKey(p, q));
  // By generation, partner lines keep off every line of the tree's families too, not their bars alone:
  // they end at cards' sides, never in a child's top, where a family's line comes in.
  const treeLines = (around?.marks ?? []).filter((r) => r.line && r.id.startsWith('__g_b'));
  let uctx = ctx;
  if (treeLines.length) {
    const rbands: Record<number, Rect[]> = { ...RBANDS };
    for (const r of treeLines) for (let bb = Math.floor(r.t / BAND); bb <= Math.floor(r.b / BAND); bb++) rbands[bb] = [...(rbands[bb] ?? []), r];
    uctx = { ...ctx, rects: [...RECTS, ...treeLines], rbands };
  }
  for (const e of unions) {
    const a = byid[e.a]!;
    const b = byid[e.b]!;
    const kids = withKids.has(uKey(e.a, e.b));
    uPath.set(
      e.id,
      reuseOrRoute(baseMoved, `u:${e.id}`, `${nodeSig(a)};${nodeSig(b)}${kids ? ';k' : ''}`, () => unionRoute(a, b, uctx, kids)),
    );
  }
  // The tree's lines are settled lines there, kept off as each line moves: one step at a time, a line
  // into a side they come into too fans out from them there.
  let sctx = ctx;
  if (around?.lines?.length) {
    const rbands: Record<number, Rect[]> = {};
    for (const [k, rs] of Object.entries(RBANDS)) rbands[Number(k)] = rs.filter((r) => !r.id.startsWith('__g_b'));
    sctx = { ...ctx, rects: RECTS.filter((r) => !r.id.startsWith('__g_b')), rbands };
  }
  separateUnions(unions, uPath, byid, sctx, around?.lines ?? []);

  unions.forEach((e) => {
    const g0 = uPath.get(e.id)!;
    const key = uKey(e.a, e.b);
    uAnchor[key] = { rx: g0.rx, ry: g0.ry };
    mObs[key] = [];
    const pp = g0.pts;
    // Each stretch of the line, then its pill: other lines may cross the
    // line, but never run along it or through the pill, where they would
    // read as this couple's child. Nor within TRACK_SEP of it, where two
    // lines read as one (user, Dec 1: the Linhs' bar 4px over Judith Ward's
    // line to Tybalt Capp).
    const boxes: Rect[] = [];
    for (let i = 0; i + 1 < pp.length; i++) {
      const M = TRACK_SEP;
      const [p, q] = [pp[i]!, pp[i + 1]!];
      boxes.push({
        l: Math.min(p[0], q[0]) - M,
        t: Math.min(p[1], q[1]) - M,
        r: Math.max(p[0], q[0]) + M,
        b: Math.max(p[1], q[1]) + M,
        id: `__m_${i}_${key}`,
        line: Math.abs(p[1] - q[1]) < 0.5 ? 'h' : 'v',
      });
    }
    const pw = PILL_W[e.type as keyof typeof PILL_W] / 2 + 4;
    boxes.push({ l: g0.rx - pw, t: g0.ry - PILL_H / 2 - 4, r: g0.rx + pw, b: g0.ry + PILL_H / 2 + 4, id: `__m_p_${key}` });
    for (const segRect of boxes) {
      const id = segRect.id;
      RECTS.push(segRect);
      mObs[key]!.push(id);
      const b0 = Math.floor(segRect.t / BAND);
      const b1 = Math.floor(segRect.b / BAND);
      for (let bb = b0; bb <= b1; bb++) {
        (RBANDS[bb] = RBANDS[bb] || []).push(segRect);
      }
    }
  });

  ctx.rects = RECTS;
  ctx.rbands = RBANDS;

  const nextRects = cache ? rectKeyMap(RECTS) : null;
  const moved =
    cache && nextRects && cache.fastRoute === fastRoute
      ? changedObstacles(cache.rects, nextRects)
      : null;
  const routed = <T>(key: string, sig: string, run: () => T): T =>
    reuseOrRoute(moved, key, sig, run);

  const pEdges = edges.filter((e) => e.type === 'parent' && vis(e));
  const parentsOf: Record<string, string[]> = {};
  const pEB: Record<string, string[]> = {};

  pEdges.forEach((e) => {
    (parentsOf[e.b] = parentsOf[e.b] || []);
    if (!parentsOf[e.b]!.includes(e.a)) parentsOf[e.b]!.push(e.a);
    (pEB[e.b] = pEB[e.b] || []).push(e.id);
  });

  const parentOfEdge = new Map(pEdges.map((e) => [e.id, e.a]));
  /**
   * A child's parents as they are drawn. Two or fewer are one family. With
   * more (birth parents and adoptive ones, say), each couple among them hangs
   * the child from its own badge and the rest draw alone; with no couple
   * among them, each draws alone, as before.
   */
  const parentGroups = (ps: string[]): string[][] => {
    if (ps.length <= 2) return [ps];
    const rest = new Set(ps);
    const groups: string[][] = [];
    for (const a of ps) {
      if (!rest.has(a)) continue;
      const b = ps.find((x) => x !== a && rest.has(x) && !!uAnchor[uKey(a, x)]);
      if (!b) continue;
      rest.delete(a);
      rest.delete(b);
      groups.push([a, b].sort());
    }
    return groups.length ? [...groups, ...[...rest].map((p) => [p])] : [ps];
  };

  const fam: Record<
    string,
    { parents: string[]; kids: string[] }
  > = {};
  Object.keys(parentsOf).forEach((c) => {
    for (const ps of parentGroups((parentsOf[c] || []).slice().sort())) {
      const key = ps.join('|');
      (fam[key] = fam[key] || { parents: ps, kids: [] }).kids.push(c);
    }
  });

  const BLOOD: BloodPath[] = [];
  const parentBusKids = new Set<string>();
  const homes = new Map<string, SimNode[]>();
  for (const n of nodes) if (packVis(n)) homes.set(n.gid, [...(homes.get(n.gid) ?? []), n]);
  const groupOf = new Map(groups.map((g) => [g.gid, g]));
  const chromes = new Map<string, HouseholdChrome | null>();
  /** A household's tag, drawn only for a household with a group (GroupLayer). */
  const chromeOf = (gid: string): HouseholdChrome | null => {
    const g = groupOf.get(gid);
    if (!show.groups || !g) return null;
    if (!chromes.has(gid)) chromes.set(gid, householdChrome(homes.get(gid) ?? [], g));
    return chromes.get(gid)!;
  };
  /**
   * A family's lines from BLOOD[from] on, those into a child in their
   * household's top row kept off its own name and buttons (underOwnButtons).
   * New paths replace them, so cached routes stay as they were routed.
   */
  const clearOwnButtons = (from: number, kids: SimNode[], ex: Set<string>, into: BloodPath[] = BLOOD, c: RoutingContext = ctx): void => {
    for (let i = from; i < into.length; i++) {
      const p = into[i]!;
      const last = p.pts[p.pts.length - 1];
      const kid = last && kids.find((n) => Math.abs(n.x + n.w / 2 - last[0]) < 0.5 && Math.abs(n.y - last[1]) < 0.5);
      if (!kid) continue;
      const pts = underOwnButtons(p.pts, kid, chromeOf(kid.gid), c, ex);
      if (!pts) continue;
      const arrows = (p.arrows ?? []).flatMap((a): Arrow[] => {
        if (Math.abs(a.tip[0] - last[0]) < 0.5 && Math.abs(a.tip[1] - last[1]) < 0.5) {
          const tip = endArrow(pts);
          return tip ? [tip] : [];
        }
        if (a.dir[1] !== 0) return [a];
        // A leave arrow marks where the line turns off the trunk: it moves
        // to where the new way turns from that column.
        const base = a.tip[0] - a.dir[0] * ARROW_LEN;
        const at = pts.findIndex((q, j) => Math.abs(q[0] - base) < 0.5 && pts[j + 1] && Math.abs(pts[j + 1]![1] - q[1]) < 0.5);
        return at < 0 ? [] : [leaveArrow(pts[at]!, stepDir(pts[at]!, pts[at + 1]!))];
      });
      const { arrows: _old, ...rest } = p;
      into[i] = arrows.length ? { ...rest, pts, arrows } : { ...rest, pts };
    }
  };
  /** Each family's share of BLOOD, for separateTracks. */
  const tracks: TrackUnit[] = [];
  /** Each family's lines routed again against another context, by its index in `tracks` (untangle). */
  const reroute = new Map<number, (c: RoutingContext) => BloodPath[]>();
  const tagsOf = (kids: SimNode[]) => kids.map(ownTag);

  Object.values(fam).forEach((f) => {
    const kids = f.kids.filter((c) => byid[c]);
    if (!kids.length) return;
    const ps = f.parents;
    const kn = kids.map((c) => byid[c]!);
    // This family's own links to each child: a child with other parents
    // drawn apart has the rest of their links in those families.
    const fEB: Record<string, string[]> = {};
    for (const n of kn) fEB[n.id] = (pEB[n.id] || []).filter((id) => ps.includes(parentOfEdge.get(id)!));
    const isCouple = ps.length === 2 && !!uAnchor[uKey(ps[0]!, ps[1]!)];
    const sig = [
      isCouple ? 'u' : '-',
      ...ps.map((pid) => (byid[pid] ? nodeSig(byid[pid]!) : pid)),
      ...kn.map((n) => `${nodeSig(n)}<${(fEB[n.id] || []).join(',')}`),
    ].join(';');
    const key = `f:${ps.join('|')}`;

    if (ps.length > 2) {
      const pCards = ps.flatMap((pid) => (byid[pid] ? [byid[pid]!] : []));
      const run = (c: RoutingContext): BloodPath[] =>
        ps.flatMap((pid) => {
          const p = byid[pid];
          if (!p) return [];
          const lines = kn.map((n) => ({
            ids: fEB[n.id] || [],
            pts: childRoute(p.x + p.w / 2, p.y + p.h, n, [p], c, p.y + p.h),
            ...across(p.gid !== n.gid),
          }));
          return familyArrows(lines, p.x + p.w / 2, p.y + p.h, kn, false);
        });
      const from = BLOOD.length;
      BLOOD.push(...routed(key, sig, () => run(ctx)));
      clearOwnButtons(from, kn, new Set(ps));
      reroute.set(tracks.length, (c) => {
        const out = run(c);
        clearOwnButtons(0, kn, new Set(ps), out, c);
        return out;
      });
      tracks.push({
        from,
        to: BLOOD.length,
        cards: [...pCards, ...kn],
        anchors: pCards.map((p) => [p.x + p.w / 2, p.y + p.h] as Point),
        ex: new Set([...ps, ...kn.map((n) => n.id)]),
        stems: new Set([...ps, ...kn.map((n) => n.id), ...tagsOf(kn)]),
        floor: Math.min(...pCards.map((p) => p.y + p.h)) + STUB,
      });
      return;
    }

    let ax: number;
    let ay: number;
    let tagsBottom: number;
    let exBase: string[];
    let coParents: [SimNode, SimNode] | null = null;
    if (isCouple) {
      const a = uAnchor[uKey(ps[0]!, ps[1]!)]!;
      const p0 = byid[ps[0]!]!;
      const p1 = byid[ps[1]!]!;
      ax = a.rx;
      ay = a.ry + PILL_DROP;
      tagsBottom = Math.max(p0.y + p0.h, p1.y + p1.h);
      // Their children's line leaves the couple's pill, but runs along no other stretch of their line
      // (user, Dec 1: Mortimer Goth and Beatrice Capp's child's line ran 2px beside theirs, 3,488px).
      exBase = [ps[0]!, ps[1]!, `__m_p_${uKey(ps[0]!, ps[1]!)}`];
    } else if (ps.length === 2) {
      // Co-parents with no partner link: join them, then hang the kids from
      // the join. Starting at the bare midpoint left a line to nowhere.
      const p0 = byid[ps[0]!]!;
      const p1 = byid[ps[1]!]!;
      ax = (p0.x + p0.w / 2 + p1.x + p1.w / 2) / 2;
      ay = coParentJoinY(p0, p1);
      tagsBottom = Math.max(p0.y + p0.h, p1.y + p1.h);
      exBase = [ps[0]!, ps[1]!];
      coParents = [p0, p1];
    } else {
      const p = byid[ps[0]!]!;
      ax = p.x + p.w / 2;
      tagsBottom = p.y + p.h;
      ay = tagsBottom;
      exBase = [ps[0]!];
    }
    const parentCards = ps.flatMap((pid) => (byid[pid] ? [byid[pid]!] : []));
    const belowK = kn.filter((n) => childBelowFork(ay, n, tagsBottom));
    const sideK = kn.filter((n) => !childBelowFork(ay, n, tagsBottom));
    for (const n of belowK) parentBusKids.add(n.id);

    const run = (c: RoutingContext): BloodPath[] => {
      const out: BloodPath[] = [];
      if (coParents) {
        const ids = edgeIdsForKids(kn, fEB);
        const cross = across(coParents[0].gid !== coParents[1].gid);
        for (const pts of coParentJoin(...coParents, c).legs) out.push({ ids, pts, ...cross });
      }
      /** Cross-household kids get their own drop — no shared horizontal bus. */
      const inHHBelow = belowK.filter((n) => !crossHouseholdChild(n, ps, byid));
      const crossHHBelow = belowK.filter((n) => crossHouseholdChild(n, ps, byid));
      if (inHHBelow.length) {
        drawPedigreeFork(ax, ay, inHHBelow, fEB, exBase, c, out, tagsBottom);
      }
      for (const n of [...crossHHBelow, ...sideK]) {
        out.push({
          ids: fEB[n.id] || [],
          pts: childRoute(ax, ay, n, parentCards, c, tagsBottom, exBase),
          ...across(crossHouseholdChild(n, ps, byid)),
        });
      }
      return familyArrows(out, ax, ay, kn, isCouple);
    };
    const from = BLOOD.length;
    BLOOD.push(...routed(key, sig, () => run(ctx)));
    clearOwnButtons(from, kn, new Set(exBase));
    reroute.set(tracks.length, (c) => {
      const out = run(c);
      clearOwnButtons(0, kn, new Set(exBase), out, c);
      return out;
    });
    tracks.push({
      from,
      to: BLOOD.length,
      cards: [...parentCards, ...kn],
      anchors: [[ax, ay]],
      ex: new Set([...exBase, ...kn.map((n) => n.id)]),
      stems: new Set([...exBase, ...kn.map((n) => n.id), ...tagsOf(kn)]),
      floor: unionStemJunctionY(ay, tagsBottom),
    });
  });

  const sibEdges = edges.filter((e) => e.type === 'sibling' && vis(e));
  if (sibEdges.length) {
    const adj: Record<string, string[]> = {};
    const comp: Record<string, number> = {};
    sibEdges.forEach((e) => {
      (adj[e.a] = adj[e.a] || []).push(e.b);
      (adj[e.b] = adj[e.b] || []).push(e.a);
    });
    let ci = 0;
    const comps: string[][] = [];
    Object.keys(adj).forEach((s) => {
      if (comp[s] !== undefined) return;
      const st = [s];
      const mm: string[] = [];
      comp[s] = ci;
      while (st.length) {
        const x = st.pop()!;
        mm.push(x);
        (adj[x] || []).forEach((y) => {
          if (comp[y] === undefined) {
            comp[y] = ci;
            st.push(y);
          }
        });
      }
      comps.push(mm);
      ci++;
    });
    comps.forEach((members) => {
      const ms = members.filter((m) => byid[m]);
      if (ms.length < 2) return;
      if (impliedSiblings(ms, parentsOf) || ms.every((m) => parentBusKids.has(m))) {
        return;
      }
      const ids = sibEdges
        .filter((e) => members.includes(e.a) && members.includes(e.b))
        .map((e) => e.id);
      const mn = ms.map((m) => byid[m]!);
      const sig = [...mn.map(nodeSig), ids.join(',')].join(';');
      const cross = across(new Set(mn.map((n) => n.gid)).size > 1);
      const from = BLOOD.length;
      BLOOD.push(
        ...routed(`s:${ms.slice().sort().join('|')}`, sig, () =>
          drawSiblingFork(mn, ids, ctx).map((p) => ({ ...p, ...cross })),
        ),
      );
      tracks.push({
        from,
        to: BLOOD.length,
        cards: mn,
        anchors: [],
        ex: new Set(ms),
        stems: new Set([...ms, ...tagsOf(mn)]),
        floor: -Infinity,
      });
    });
  }
  separateTracks(BLOOD, tracks, ctx);
  untangle(BLOOD, tracks, reroute, ctx);
  repairBehind(BLOOD, nodes.filter(packVis), ctx);

  // A child under a card that isn't one of its parents takes its parent
  // lines in by the corner they arrive from, not under that card's centre.
  const shown = [...homes.values()].flat();
  const childOfEdge = new Map(pEdges.map((e) => [e.id, e.b]));
  const overOf = new Map<string, SimNode | null>();
  for (let i = 0; i < BLOOD.length; i++) {
    const p = BLOOD[i]!;
    const last = p.pts[p.pts.length - 1];
    if (!last) continue;
    const child = p.ids
      .map((id) => byid[childOfEdge.get(id) ?? ''])
      .find((c) => !!c && Math.abs(c.x + c.w / 2 - last[0]) < 0.5 && Math.abs(c.y - last[1]) < 0.5);
    if (!child) continue;
    if (!overOf.has(child.id)) overOf.set(child.id, cardOver(child, shown));
    const over = overOf.get(child.id);
    if (!over || (parentsOf[child.id] ?? []).includes(over.id)) continue;
    const pts = cornerDrop(p.pts, child, ctx);
    if (!pts) continue;
    const arrows = (p.arrows ?? []).flatMap((a): Arrow[] => {
      if (Math.abs(a.tip[0] - last[0]) > 0.5 || Math.abs(a.tip[1] - last[1]) > 0.5) return [a];
      const tip = endArrow(pts);
      return tip ? [tip] : [];
    });
    const { arrows: _old, ...rest } = p;
    BLOOD[i] = arrows.length ? { ...rest, pts, arrows } : { ...rest, pts };
  }

  const unionRenders: UnionRender[] = unions.map((e) => {
    const g0 = uPath.get(e.id)!;
    return {
      edgeId: e.id,
      type: e.type as UnionRender['type'],
      a: e.a,
      b: e.b,
      pts: g0.pts.map((p) => p.join(',')).join(' '),
      rx: g0.rx,
      ry: g0.ry,
      // Into each partner's card, at both ends of the line.
      arrows: [endArrow([...g0.pts].reverse()), endArrow(g0.pts)].filter((a): a is Arrow => !!a),
      isUser: isUserE(e),
      ...(e.type === 'romance' && e.secret ? { secret: true } : {}),
      ...((e.type === 'marriage' || e.type === 'romance') && e.ending ? { ending: true as const } : {}),
      ...across(byid[e.a]!.gid !== byid[e.b]!.gid),
    };
  });

  // A lock on the child's top stem — the one stroke every parent route ends
  // in — marks a secret parent, whichever way the parents are drawn.
  const secretIds = new Map<string, string[]>();
  for (const e of pEdges) {
    if (!e.secret || !byid[e.b]) continue;
    const ids = secretIds.get(e.b) ?? [];
    ids.push(e.id);
    secretIds.set(e.b, ids);
  }
  const secrets: SecretMark[] = [...secretIds].map(([child, ids]) => {
    const n = byid[child]!;
    // On the stem the secret parent's line ends in: by a corner, when it drops in there.
    const end = BLOOD.map((p) => p.ids.some((id) => ids.includes(id)) && p.pts[p.pts.length - 1]).find(
      (q): q is Point => !!q && Math.abs(q[1] - n.y) < 0.5 && q[0] >= n.x && q[0] <= n.x + n.w,
    );
    const x = end ? end[0] : n.x + n.w / 2;
    return { child, at: [x, n.y - STUB / 2], ids };
  });

  const customs: CustomRender[] = edges
    .filter((e) => e.type === 'custom' && vis(e))
    .map((e) => {
      const a = byid[e.a]!;
      const b = byid[e.b]!;
      const pts = routed(`c:${e.id}`, `${nodeSig(a)};${nodeSig(b)}`, () =>
        orthPath([a.x + a.w / 2, a.y + a.h / 2], [b.x + b.w / 2, b.y + b.h / 2], [e.a, e.b], ctx),
      );
      const arrow = customArrow(pts, b);
      return {
        edgeId: e.id,
        a: e.a,
        b: e.b,
        pts,
        isUser: isUserE(e),
        ...(arrow ? { arrows: [arrow] } : {}),
      };
    });

  if (cache) {
    cache.rects = nextRects!;
    cache.baseRects = nextBase!;
    cache.units = nextUnits;
    cache.fastRoute = fastRoute;
    cache.lastRouted = routedCount;
  }

  return {
    blood: BLOOD,
    unions: unionRenders,
    customs,
    ...(secrets.length ? { secrets } : {}),
    rects: RECTS,
  };
}
