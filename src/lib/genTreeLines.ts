import { PILL_H, PILL_W, STUB } from './constants.ts';
import { CROSS_RISE, GEN_ROW_GAP, type GenLinks } from './generationView.ts';
import { endArrow, leaveArrow } from './routing.ts';
import { isUserE } from './utils.ts';
import type { Arrow, BloodPath, BloodVert, Edge, EdgeRenderData, Point, Rect, SecretMark, SimNode, UnionRender } from '../types/whiteboard.ts';

/** How far a bar moves down when another family's bar already runs there. */
const BAR_STEP = 12;

/**
 * The line between two partners side by side, and where its badge sits:
 * straight between their cards in one row. In different rows, side to side
 * and never into a card's foot (user, Dec 1): out of the upper one's side
 * facing the lower one, down the column beside it (CROSS_RISE out), and in
 * to the lower one's side, the badge midway along that last stretch.
 */
export function pairLine(a: SimNode, b: SimNode): { pts: Point[]; rx: number; ry: number } {
  const [l, r] = a.x <= b.x ? [a, b] : [b, a];
  if (Math.abs(l.y - r.y) < 0.5) {
    const y = l.y + l.h / 2;
    const x1 = l.x + l.w;
    const x2 = r.x;
    return {
      pts: [
        [x1, y],
        [x2, y],
      ],
      rx: (x1 + x2) / 2,
      ry: y,
    };
  }
  const [lo, up] = l.y > r.y ? [l, r] : [r, l];
  const right = lo.x + lo.w / 2 > up.x + up.w / 2;
  const upSide = right ? up.x + up.w : up.x;
  // The lower one's facing side, or their far side when their card reaches past the upper one's.
  const loSide = right ? (lo.x > upSide ? lo.x : lo.x + lo.w) : lo.x + lo.w < up.x ? lo.x + lo.w : lo.x;
  const dir = right ? 1 : -1;
  const room = dir * (loSide - upSide);
  // Down CROSS_RISE out from the upper one's side, or a quarter of the way when they stand nearer.
  const x = room > 0 ? upSide + dir * Math.min(CROSS_RISE, room / 4) : (right ? Math.max(upSide, loSide) : Math.min(upSide, loSide)) + dir * CROSS_RISE;
  const y = lo.y + lo.h / 2;
  return {
    pts: [
      [loSide, y],
      [x, y],
      [x, up.y + up.h / 2],
      [upSide, up.y + up.h / 2],
    ],
    rx: (loSide + x) / 2,
    ry: y,
  };
}

/**
 * The generation view's family lines, from the tree the layout made
 * (GenLinks): each couple's line with its badge; one stem from the badge (or
 * a parent alone) down to a bar over their children, and a drop to each.
 * Arrowheads as on the household board, so a long tree reads who comes
 * from whom: into each partner's card, out of a couple's badge, and into
 * each child's card. Only links in `shown` between cards `vis` lets
 * through are drawn.
 */
export function genTreeEdges(
  links: GenLinks,
  byid: Readonly<Record<string, SimNode>>,
  edges: readonly Edge[],
  shown: ReadonlySet<string>,
  vis: (n: SimNode) => boolean,
): EdgeRenderData {
  const edgeById = new Map(edges.map((e) => [e.id, e]));
  const parentEdge = new Map<string, Edge>();
  for (const e of edges) if (e.type === 'parent' && shown.has(e.id) && !parentEdge.has(`${e.a}>${e.b}`)) parentEdge.set(`${e.a}>${e.b}`, e);
  const card = (id: string) => {
    const n = byid[id];
    return n && vis(n) ? n : undefined;
  };
  const kidLinks = (from: readonly string[], kid: string) =>
    from.flatMap((p) => (parentEdge.has(`${p}>${kid}`) ? [parentEdge.get(`${p}>${kid}`)!] : []));
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  const unions: UnionRender[] = [];
  const blood: BloodPath[] = [];
  const secrets: SecretMark[] = [];
  const rings = new Map<string, Point>();
  for (const c of links.couples) {
    const a = card(c.a);
    const b = card(c.b);
    if (!a || !b) continue;
    const line = pairLine(a, b);
    const us = c.edgeIds.filter((id) => shown.has(id)).map((id) => edgeById.get(id)!);
    if (!us.length) continue;
    rings.set(pairKey(c.a, c.b), [line.rx, line.ry + PILL_H / 2]);
    // Into each partner's card, at both ends of the line.
    const arrows = [endArrow([...line.pts].reverse()), endArrow(line.pts)].filter((a): a is Arrow => !!a);
    for (const e of us) {
      unions.push({
        edgeId: e.id,
        type: e.type as UnionRender['type'],
        a: e.a,
        b: e.b,
        pts: line.pts.map((p) => p.join(',')).join(' '),
        rx: line.rx,
        ry: line.ry,
        arrows,
        isUser: isUserE(e),
        ...(e.type === 'romance' && e.secret ? { secret: true } : {}),
        ...((e.type === 'marriage' || e.type === 'romance') && e.ending ? { ending: true as const } : {}),
      });
    }
  }
  /** Bars drawn so far, by height: a family's bar never runs along another's. */
  const bars = new Map<number, [number, number][]>();
  const barAt = (y0: number, l: number, r: number): number => {
    let y = y0;
    for (let n = 0; n < 4 && (bars.get(y) ?? []).some(([a, b]) => a < r + 1 && l < b + 1); n++) y += BAR_STEP;
    bars.set(y, [...(bars.get(y) ?? []), [l, r]]);
    return y;
  };
  for (const f of links.families) {
    const ps = f.parents.flatMap((p) => (card(p) ? [card(p)!] : []));
    if (!ps.length) continue;
    const kids = f.kids.flatMap((id) => {
      const n = card(id);
      const ls = n ? kidLinks(f.parents, id) : [];
      return n && ls.length ? [{ n, ls }] : [];
    });
    if (!kids.length) continue;
    const all = kids.flatMap((k) => k.ls.map((e) => e.id));
    let ax: number;
    let ay: number;
    let fromRing = false;
    if (ps.length === 2) {
      const ring = rings.get(pairKey(ps[0]!.id, ps[1]!.id));
      if (ring) {
        [ax, ay] = ring;
        fromRing = true;
      }
      else {
        // Co-parents with no partner link: a plain line between them, the children's stem from its middle.
        const line = pairLine(ps[0]!, ps[1]!);
        blood.push({ ids: all, pts: line.pts });
        ax = line.rx;
        ay = line.ry;
      }
    } else {
      const p = ps[0]!;
      ax = p.x + p.w / 2;
      ay = p.y + p.h;
    }
    const xs = [ax, ...kids.map((k) => k.n.x + k.n.w / 2)];
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const barY = barAt(Math.max(...ps.map((p) => p.y + p.h)) + GEN_ROW_GAP / 2, minX, maxX);
    blood.push({
      ids: all,
      pts: [
        [ax, ay],
        [ax, barY],
      ],
      // Out of the couple's badge, down to their children.
      ...(fromRing ? { arrows: [leaveArrow([ax, ay], [0, 1])] } : {}),
    });
    if (maxX - minX > 0.5) {
      blood.push({
        ids: all,
        pts: [
          [minX, barY],
          [maxX, barY],
        ],
      });
    }
    for (const { n, ls } of kids) {
      const cx = n.x + n.w / 2;
      const drop: Point[] = [
        [cx, barY],
        [cx, n.y],
      ];
      const into = endArrow(drop);
      blood.push({ ids: ls.map((e) => e.id), pts: drop, ...(into ? { arrows: [into] } : {}) });
      const secret = ls.filter((e) => e.secret).map((e) => e.id);
      if (secret.length) secrets.push({ child: n.id, at: [cx, n.y - STUB / 2], ids: secret });
    }
  }

  // Siblings with no parents on the board: a bar over them.
  for (const s of links.siblings) {
    const kids = s.kids.flatMap((id) => (card(id) ? [card(id)!] : []));
    const ids = s.edgeIds.filter((id) => shown.has(id));
    if (kids.length < 2 || !ids.length) continue;
    const barY = Math.min(...kids.map((k) => k.y)) - GEN_ROW_GAP / 2;
    const xs = kids.map((k) => k.x + k.w / 2);
    blood.push({
      ids,
      pts: [
        [Math.min(...xs), barY],
        [Math.max(...xs), barY],
      ],
    });
    for (const k of kids) {
      blood.push({
        ids,
        pts: [
          [k.x + k.w / 2, barY],
          [k.x + k.w / 2, k.y],
        ],
      });
    }
  }

  return { blood, unions, customs: [], ...(secrets.length ? { secrets } : {}), rects: [] };
}

/**
 * The upright stretches of partners' lines, for a family's bar to hop over
 * where it must cross one (a partner who married in stands rows above the
 * other, by the oldest known): `pi` -1, no parent line's own.
 */
export function partnerVerts(unions: readonly UnionRender[]): BloodVert[] {
  const out: BloodVert[] = [];
  for (const u of unions) {
    const pts = u.pts.split(' ').map((p) => p.split(',').map(Number) as Point);
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1]!, pts[i]!];
      if (Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) > 1) out.push({ x: a[0], y1: Math.min(a[1], b[1]), y2: Math.max(a[1], b[1]), pi: -1 });
    }
  }
  return out;
}

/** How far either side of a line or badge the links drawn round them keep. */
const AROUND = 4;

/**
 * The tree's lines and badges, for the few links drawn the usual way beside
 * them (computeEdgeRenderData's `around`). Those go round every badge and
 * never run along a family's bar (`block`), and their own badges sit on no
 * line or badge of the tree (`marks`). They may cross a tree line, as any
 * two lines may, and meet its partner lines at a card's side, as partners'
 * lines meet there.
 */
export function treeObstacles(tree: Pick<EdgeRenderData, 'blood' | 'unions'>): { block: Rect[]; marks: Rect[]; lines: Point[][] } {
  const block: Rect[] = [];
  const marks: Rect[] = [];
  const stretches = (pts: readonly Point[], id: string, bars: boolean) => {
    for (let i = 1; i < pts.length; i++) {
      const [p, q] = [pts[i - 1]!, pts[i]!];
      const flat = Math.abs(p[1] - q[1]) < 0.5;
      if (!flat && Math.abs(p[0] - q[0]) >= 0.5) continue;
      const r: Rect = {
        l: Math.min(p[0], q[0]) - AROUND,
        t: Math.min(p[1], q[1]) - AROUND,
        r: Math.max(p[0], q[0]) + AROUND,
        b: Math.max(p[1], q[1]) + AROUND,
        id: `${id}_${i}`,
        line: flat ? 'h' : 'v',
      };
      marks.push(r);
      if (bars && flat) block.push(r);
    }
  };
  tree.unions.forEach((u, k) => {
    stretches(u.pts.split(' ').map((p) => p.split(',').map(Number) as Point), `__g_u${k}`, false);
    const w = PILL_W[u.type as keyof typeof PILL_W] ?? PILL_W.romance;
    const badge: Rect = { l: u.rx - w / 2 - AROUND, t: u.ry - PILL_H / 2 - AROUND, r: u.rx + w / 2 + AROUND, b: u.ry + PILL_H / 2 + AROUND, id: `__g_p${k}` };
    block.push(badge);
    marks.push(badge);
  });
  tree.blood.forEach((b, k) => stretches(b.pts, `__g_b${k}`, true));
  // The tree's lines, for partner lines drawn round them to fan out from where they leave a card
  // (a co-parents' plain line comes into a side too) and keep off.
  const lines = [...tree.unions.map((u) => u.pts.split(' ').map((p) => p.split(',').map(Number) as Point)), ...tree.blood.map((b) => b.pts)];
  return { block, marks, lines };
}
