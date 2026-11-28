import { PILL_H, STUB } from './constants.ts';
import { simName } from './connectionLog.ts';
import { GEN_ROW_GAP, type GenLinks } from './generationView.ts';
import { isUserE } from './utils.ts';
import type { BloodPath, Edge, EdgeRenderData, GenJump, Point, SecretMark, SimNode, UnionRender } from '../types/whiteboard.ts';

/** A chip's height; the stub from a card's top up to a chip naming their parents. */
export const JUMP_H = 22;
const GUEST_STUB = 14;
/** How far a bar moves down when another family's bar already runs there. */
const BAR_STEP = 12;
/** How far a single parent's stem moves aside when their partner's line comes into the middle of their card's bottom. */
const STEM_ASIDE = 30;

/**
 * The line between two partners side by side, and where its badge sits:
 * straight between their cards in one row; else from the lower one's side
 * to under the upper one, then up into their card.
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
  const y = lo.y + lo.h / 2;
  const from = lo.x < up.x ? lo.x + lo.w : lo.x;
  const ux = up.x + up.w / 2;
  return {
    pts: [
      [from, y],
      [ux, y],
      [ux, up.y + up.h],
    ],
    rx: (from + ux) / 2,
    ry: y,
  };
}

const names = (ns: SimNode[]) => (ns.length > 1 ? `${ns.slice(0, -1).map(simName).join(', ')} and ${simName(ns.at(-1)!)}` : ns[0] ? simName(ns[0]) : '');

/**
 * The generation view's family lines, from the tree the layout made
 * (GenLinks): each couple's line with its badge; one stem from the badge (or
 * a parent alone) down to a bar over their children, and a drop to each; a
 * chip where a child who stands elsewhere would be, and over a sim who
 * stands away from their parents. No arrowheads: the rows say who came
 * first. Only links in `shown` between cards `vis` lets through are drawn.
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
  const jumps: GenJump[] = [];
  const rings = new Map<string, Point>();
  const partnerOf = new Map<string, string[]>();
  for (const c of links.couples) {
    partnerOf.set(c.a, [...(partnerOf.get(c.a) ?? []), c.b]);
    partnerOf.set(c.b, [...(partnerOf.get(c.b) ?? []), c.a]);
    const a = card(c.a);
    const b = card(c.b);
    if (!a || !b) continue;
    const line = pairLine(a, b);
    const us = c.edgeIds.filter((id) => shown.has(id)).map((id) => edgeById.get(id)!);
    if (!us.length) continue;
    rings.set(pairKey(c.a, c.b), [line.rx, line.ry + PILL_H / 2]);
    for (const e of us) {
      unions.push({
        edgeId: e.id,
        type: e.type as UnionRender['type'],
        a: e.a,
        b: e.b,
        pts: line.pts.map((p) => p.join(',')).join(' '),
        rx: line.rx,
        ry: line.ry,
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
  /** Who a sim stands under: their parents' names, for a chip's tip. */
  const homeOf = new Map<string, string[]>();
  for (const f of links.families) for (const k of f.kids) homeOf.set(k, f.parents);

  for (const f of links.families) {
    const ps = f.parents.flatMap((p) => (card(p) ? [card(p)!] : []));
    if (!ps.length) continue;
    const kids = f.kids.flatMap((id) => {
      const n = card(id);
      const ls = n ? kidLinks(f.parents, id) : [];
      return n && ls.length ? [{ n, ls }] : [];
    });
    const ghosts = f.ghosts.flatMap((g) => {
      const ids = g.edgeIds.filter((id) => shown.has(id));
      return ids.length && card(g.target) ? [{ g, ids }] : [];
    });
    if (!kids.length && !ghosts.length) continue;
    const all = [...kids.flatMap((k) => k.ls.map((e) => e.id)), ...ghosts.flatMap((g) => g.ids)];
    let ax: number;
    let ay: number;
    if (ps.length === 2) {
      const ring = rings.get(pairKey(ps[0]!.id, ps[1]!.id));
      if (ring) [ax, ay] = ring;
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
      // Their partner's line comes up into the middle of their card's bottom: the stem keeps clear of it.
      const lower = (partnerOf.get(p.id) ?? []).map((id) => byid[id]).find((q) => q && q.y > p.y + 0.5);
      if (lower) ax += lower.x > p.x ? -STEM_ASIDE : STEM_ASIDE;
    }
    const xs = [ax, ...kids.map((k) => k.n.x + k.n.w / 2), ...ghosts.map((g) => g.g.x + byid[g.g.target]!.w / 2)];
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const barY = barAt(Math.max(...ps.map((p) => p.y + p.h)) + GEN_ROW_GAP / 2, minX, maxX);
    blood.push({
      ids: all,
      pts: [
        [ax, ay],
        [ax, barY],
      ],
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
      blood.push({
        ids: ls.map((e) => e.id),
        pts: [
          [cx, barY],
          [cx, n.y],
        ],
      });
      const secret = ls.filter((e) => e.secret).map((e) => e.id);
      if (secret.length) secrets.push({ child: n.id, at: [cx, n.y - STUB / 2], ids: secret });
    }
    for (const { g, ids } of ghosts) {
      const t = byid[g.target]!;
      const gx = g.x + t.w / 2;
      blood.push({
        ids,
        pts: [
          [gx, barY],
          [gx, g.y],
        ],
      });
      const beside = (partnerOf.get(g.target) ?? []).map((id) => byid[id]).filter((n): n is SimNode => !!n);
      const home = (homeOf.get(g.target) ?? []).map((id) => byid[id]).filter((n): n is SimNode => !!n);
      const where = beside.length
        ? `${simName(t)} stands beside ${names(beside)}, in their family.`
        : home.length
          ? `${simName(t)} stands under ${names(home)}.`
          : `${simName(t)} stands elsewhere on the board.`;
      jumps.push({ key: `ghost:${g.target}:${f.parents.join('|')}`, at: [gx, g.y + JUMP_H / 2], label: simName(t), target: g.target, ids, tip: `${where}\nClick to go there.` });
    }
  }

  // A sim who stands with their partner, away from their parents: a chip over them names the parents.
  for (const g of links.guests) {
    const n = card(g.sim);
    const ids = g.edgeIds.filter((id) => shown.has(id));
    const pp = g.parents.map((id) => byid[id]).filter((p): p is SimNode => !!p);
    if (!n || !ids.length || !pp.length) continue;
    const cx = n.x + n.w / 2;
    blood.push({
      ids,
      pts: [
        [cx, n.y],
        [cx, n.y - GUEST_STUB],
      ],
    });
    jumps.push({
      key: `parents:${g.sim}`,
      at: [cx, n.y - GUEST_STUB - JUMP_H / 2],
      label: names(pp),
      target: pp[0]!.id,
      ids,
      tip: `${simName(n)}’s ${pp.length > 1 ? 'parents' : 'parent'}: ${names(pp)}. ${simName(n)} stands here, beside their partner.\nClick to go to their ${pp.length > 1 ? 'parents' : 'parent'}.`,
    });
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

  return { blood, unions, customs: [], ...(secrets.length ? { secrets } : {}), ...(jumps.length ? { jumps } : {}), rects: [] };
}
