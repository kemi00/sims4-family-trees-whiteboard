import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeEdgeRenderData, RouteCache } from './routing.ts';
import { treeObstacles } from './genTreeLines.ts';
import type { Edge, Group, Point, Rect, ShowToggles, SimNode } from '../types/whiteboard.ts';

function card(partial: Partial<SimNode> & Pick<SimNode, 'id' | 'x' | 'y'>): SimNode {
  return {
    first: partial.id,
    sur: '',
    age: 'Young Adult',
    state: 'Sim',
    gender: 'Female',
    hh: 'H',
    world: 'W',
    nb: '',
    color: '#000',
    townie: false,
    oworld: 'W',
    onb: '',
    ohh: 'H',
    oplay: 'Played',
    pack: 'Base Game',
    gid: 'g',
    w: 200,
    h: 100,
    ox: 0,
    oy: 0,
    ...partial,
  };
}

const show: ShowToggles = { groups: false, worlds: false, funds: false, photos: false, silhouettes: false };
const route = (nodes: SimNode[], edges: Edge[], around?: { block: Rect[]; marks: Rect[] }) =>
  computeEdgeRenderData({ nodes, edges, groups: [], show, packVis: () => true, fastRoute: false, cache: new RouteCache(), ...(around ? { around } : {}) });
const parse = (s: string): Point[] => s.split(' ').map((p) => p.split(',').map(Number) as Point);

/** The cards a line runs behind, its own ends' cards included only where it runs through them. */
function behind(pts: Point[], nodes: SimNode[]): string[] {
  return nodes
    .filter((n) =>
      pts.slice(1).some((b, i) => {
        const a = pts[i]!;
        return !(
          Math.max(a[0], b[0]) <= n.x + 2 ||
          Math.min(a[0], b[0]) >= n.x + n.w - 2 ||
          Math.max(a[1], b[1]) <= n.y + 2 ||
          Math.min(a[1], b[1]) >= n.y + n.h - 2
        );
      }),
    )
    .map((n) => n.id);
}

describe('lines kept off cards', () => {
  it('takes a partner line round a card between the pair when cards stand 40px apart (user, Dec 1)', () => {
    // By generation every card in a row stands 40px from the next: the line's
    // usual 26px step out from the side came within 16px of the next card, so
    // every way round looked blocked and it ran straight behind them.
    const nodes = [card({ id: 'judith', x: 0, y: 0 }), card({ id: 'venessa', x: 240, y: 0 }), card({ id: 'adekoya', x: 480, y: 0 })];
    const out = route(nodes, [{ id: 'r', a: 'judith', b: 'adekoya', type: 'romance' } as Edge]);
    assert.equal(out.unions.length, 1);
    assert.deepEqual(behind(parse(out.unions[0]!.pts), nodes), []);
  });

  it('hangs a couple’s children from a pill they can drop from, not above a card (user, Dec 1)', () => {
    // Judith a row above Tybalt, far apart; the way under them is blocked
    // beside Judith, so the line went over her row and its pill sat above
    // Lily, the children's line dropping straight down behind her card.
    const nodes = [
      card({ id: 'judith', x: 2000, y: 0 }),
      card({ id: 'lily', x: 1000, y: 0 }),
      card({ id: 'ward', x: 1900, y: 250 }),
      card({ id: 'tybalt', x: 0, y: 500 }),
      card({ id: 'baby', x: 2300, y: 750 }),
    ];
    const edges = [
      { id: 'r', a: 'judith', b: 'tybalt', type: 'romance' },
      { id: 'p1', a: 'judith', b: 'baby', type: 'parent' },
      { id: 'p2', a: 'tybalt', b: 'baby', type: 'parent' },
    ] as Edge[];
    const out = route(nodes, edges);
    for (const u of out.unions) assert.deepEqual(behind(parse(u.pts), nodes), [], 'partner line');
    assert.ok(out.blood.length > 0);
    for (const b of out.blood) assert.deepEqual(behind(b.pts, nodes), [], 'children’s line');
  });

  it('keeps a pill off a line drawn apart (by generation, the tree’s own)', () => {
    const nodes = [card({ id: 'a', x: 0, y: 0 }), card({ id: 'b', x: 240, y: 0 }), card({ id: 'c', x: 480, y: 0 })];
    const edges = [{ id: 'r', a: 'a', b: 'c', type: 'romance' } as Edge];
    const free = route(nodes, edges).unions[0]!;
    // A tree line running down through where the pill would sit.
    const stem = { blood: [{ ids: ['x'], pts: [[free.rx, -50], [free.rx, 400]] as Point[] }], unions: [] };
    const moved = route(nodes, edges, treeObstacles(stem)).unions[0]!;
    assert.ok(Math.abs(moved.rx - free.rx) >= 22, `pill at ${moved.rx}, the line at ${free.rx}`);
    assert.deepEqual(behind(parse(moved.pts), nodes), []);
  });
});

describe('long lines between worlds kept off cards', () => {
  const group = (world: string, hh: string): Group => ({ gid: `${world}||${hh}`, hh, world, nb: '', color: '#888', x: 0, y: 0, w: 0, h: 0 });
  const inWorld = (world: string, hh: string, n: Partial<SimNode> & Pick<SimNode, 'id' | 'x' | 'y'>) =>
    card({ ...n, world, oworld: world, hh, ohh: hh, gid: `${world}||${hh}` });

  it('goes round a world full of sims, not straight behind them (user, Dec 1)', () => {
    // Kristopher Volkov's line to Rory Oaklow crossed the whole board: too
    // many cards between them for the grid search, which gave up, and the
    // line ran straight behind seven cards.
    const parent = inWorld('Moonwood Mill', 'Volkov', { id: 'kristopher', x: 0, y: 0 });
    const child = inWorld('Not in any world', 'Oaklow', { id: 'rory', x: 20000, y: 700 });
    // A world in between, its sims standing every which way.
    const crowd = Array.from({ length: 450 }, (_, i) =>
      inWorld('Del Sol Valley', 'Crowd', { id: `c${i}`, x: 2000 + i * 35, y: -1500 + ((i * 137) % 5000) }),
    );
    const nodes = [parent, child, ...crowd];
    const groups = [group('Moonwood Mill', 'Volkov'), group('Not in any world', 'Oaklow'), group('Del Sol Valley', 'Crowd')];
    const out = computeEdgeRenderData({
      nodes,
      edges: [{ id: 'p', a: 'kristopher', b: 'rory', type: 'parent' } as Edge],
      groups,
      show: { ...show, groups: true, worlds: true },
      packVis: () => true,
      fastRoute: false,
      cache: new RouteCache(),
    });
    const lines = out.blood.filter((b) => b.ids.includes('p'));
    assert.ok(lines.length > 0);
    for (const b of lines) assert.deepEqual(behind(b.pts, nodes), [], JSON.stringify(b.pts));
  });
});

/** Stretches of two lines that run along each other, nearer than 6px, in px. */
function alongside(p: Point[], q: Point[]): number {
  let len = 0;
  for (let i = 1; i < p.length; i++) {
    for (let j = 1; j < q.length; j++) {
      const [a, b, c, d] = [p[i - 1]!, p[i]!, q[j - 1]!, q[j]!];
      const flat = (u: Point, v: Point) => Math.abs(u[1] - v[1]) < 0.5 && Math.abs(u[0] - v[0]) > 0.5;
      const up = (u: Point, v: Point) => Math.abs(u[0] - v[0]) < 0.5 && Math.abs(u[1] - v[1]) > 0.5;
      if (flat(a, b) && flat(c, d) && Math.abs(a[1] - c[1]) < 6) len += Math.max(0, Math.min(Math.max(a[0], b[0]), Math.max(c[0], d[0])) - Math.max(Math.min(a[0], b[0]), Math.min(c[0], d[0])));
      if (up(a, b) && up(c, d) && Math.abs(a[0] - c[0]) < 6) len += Math.max(0, Math.min(Math.max(a[1], b[1]), Math.max(c[1], d[1])) - Math.max(Math.min(a[1], b[1]), Math.min(c[1], d[1])));
    }
  }
  return len;
}

describe('lines kept off each other', () => {
  it('fans out two partner lines leaving one side of a card, never one over the other (user, Dec 1)', () => {
    // Thorne Bailey married to Octavia Moon beside him; secret lovers Venessa Jeong and Judith Ward further along the row.
    const nodes = [
      card({ id: 'thorne', x: 0, y: 0 }),
      card({ id: 'octavia', x: 300, y: 0 }),
      card({ id: 'venessa', x: 900, y: 0 }),
      card({ id: 'judith', x: 1500, y: 0 }),
    ];
    const edges = [
      { id: 'm', a: 'thorne', b: 'octavia', type: 'marriage' },
      { id: 'v', a: 'thorne', b: 'venessa', type: 'romance', secret: true },
      { id: 'j', a: 'thorne', b: 'judith', type: 'romance', secret: true },
    ] as Edge[];
    const out = route(nodes, edges);
    const pts = Object.fromEntries(out.unions.map((u) => [u.edgeId, parse(u.pts)]));
    for (const [x, y] of [['m', 'v'], ['m', 'j'], ['v', 'j']] as const) assert.equal(alongside(pts[x]!, pts[y]!), 0, `${x} and ${y} share no stretch`);
    for (const u of out.unions) assert.deepEqual(behind(parse(u.pts), nodes), [], `${u.edgeId} behind no card`);
  });

  it('runs a couple’s children’s line along no stretch of the couple’s own line (user, Dec 1)', () => {
    // Mortimer Goth and Beatrice Capp far apart, sims between them (as Mortimer's line to Beatrice
    // climbed one gap between worlds, and their child's line climbed it 2px beside theirs, 3,488px).
    const nodes = [
      card({ id: 'mortimer', x: 2500, y: 100 }),
      card({ id: 'beatrice', x: 2500, y: 2800 }),
      card({ id: 'kid', x: 2200, y: 500 }),
      card({ id: 'w0', x: 1800, y: 2500, h: 700 }),
      card({ id: 'w1', x: 1300, y: 1600, h: 600 }),
      card({ id: 'w2', x: 600, y: 700, h: 1200 }),
      card({ id: 'w3', x: 2100, y: 2500, h: 600 }),
    ];
    const edges = [
      { id: 'r', a: 'mortimer', b: 'beatrice', type: 'romance' },
      { id: 'p1', a: 'mortimer', b: 'kid', type: 'parent' },
      { id: 'p2', a: 'beatrice', b: 'kid', type: 'parent' },
    ] as Edge[];
    const out = route(nodes, edges);
    const couple = parse(out.unions[0]!.pts);
    for (const b of out.blood) assert.ok(alongside(b.pts, couple) <= 0, `child's line ${JSON.stringify(b.pts)} beside theirs ${JSON.stringify(couple)}`);
  });

  it('drops to a child dragged right under their sister, not through her card (user, Dec 1)', () => {
    const nodes = [
      card({ id: 'mum', x: 0, y: 0 }),
      card({ id: 'dad', x: 300, y: 0 }),
      card({ id: 'older', x: 150, y: 300 }),
      card({ id: 'younger', x: 150, y: 600 }),
    ];
    const edges = [
      { id: 'w', a: 'mum', b: 'dad', type: 'marriage' },
      ...['older', 'younger'].flatMap((k) => [
        { id: `m${k}`, a: 'mum', b: k, type: 'parent' },
        { id: `d${k}`, a: 'dad', b: k, type: 'parent' },
      ]),
    ] as Edge[];
    const out = route(nodes, edges);
    for (const b of out.blood) assert.ok(!behind(b.pts, nodes).includes('older') || b.pts[b.pts.length - 1]![1] === 300, `through her card: ${JSON.stringify(b.pts)}`);
  });
});
