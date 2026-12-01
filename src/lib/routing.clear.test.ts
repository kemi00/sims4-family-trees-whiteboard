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
