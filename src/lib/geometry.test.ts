import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  TILE,
  WORLD_TAG_NORMAL_ZOOM,
  WORLD_TAG_PILL_H,
  WORLD_TAG_MIN_SCREEN_PX,
  WORLD_TAG_ZOOM_OUT_MAX,
  ZOOM_MIN,
} from './constants.ts';
import {
  separateOverlappingWorldFrames,
  unionGeom,
  introducedWorldNames,
  worldFrame,
  wheelViewport,
  worldTagZoomScale,
  zoomFloor,
  zoomViewportAt,
} from './geometry.ts';
import type { Group, SimNode } from '../types/whiteboard.ts';

function card(
  id: string,
  world: string,
  gid: string,
  x: number,
  y: number,
): SimNode {
  return {
    id,
    fn: id,
    ln: '',
    age: 'Young Adult',
    gender: 'Female',
    play: 'Played',
    pack: 'Base Game',
    world,
    gid,
    x,
    y,
    w: TILE * 2,
    h: TILE,
    ox: 0,
    oy: 0,
  };
}

describe('worldTagZoomScale', () => {
  it('is 1 at or above normal zoom (≥ 100%)', () => {
    assert.equal(worldTagZoomScale(WORLD_TAG_NORMAL_ZOOM), 1);
    assert.equal(worldTagZoomScale(1), 1);
    assert.equal(worldTagZoomScale(2), 1);
  });

  it('grows so the pill stays ~MIN_SCREEN_PX tall on screen, capped', () => {
    // screenH = PILL_H * scale * k  ≈ MIN → scale ≈ MIN / (PILL_H * k)
    assert.ok(worldTagZoomScale(0.5) > 1);
    assert.equal(
      worldTagZoomScale(0.1),
      Math.min(
        WORLD_TAG_ZOOM_OUT_MAX,
        WORLD_TAG_MIN_SCREEN_PX / (WORLD_TAG_PILL_H * 0.1),
      ),
    );
    assert.equal(worldTagZoomScale(0.04), WORLD_TAG_ZOOM_OUT_MAX);
  });
});

describe('separateOverlappingWorldFrames', () => {
  it('nudges the lower world down by whole tiles until frames clear', () => {
    const groups: Group[] = [
      { gid: 'a', name: 'A' },
      { gid: 'b', name: 'B' },
    ];
    const nodes = [
      card('n1', 'World A', 'a', 0, 0),
      // Overlaps World A's frame vertically (same column, too close).
      card('n2', 'World B', 'b', 0, TILE * 2),
    ];
    const beforeA = worldFrame('World A', nodes, groups, () => true)!;
    const beforeB = worldFrame('World B', nodes, groups, () => true)!;
    assert.ok(
      beforeA.l < beforeB.r &&
        beforeA.r > beforeB.l &&
        beforeA.t < beforeB.b &&
        beforeA.b > beforeB.t,
      'fixtures must overlap before separation',
    );

    const next = separateOverlappingWorldFrames(nodes, groups);
    const afterA = worldFrame('World A', next, groups, () => true)!;
    const afterB = worldFrame('World B', next, groups, () => true)!;
    const overlap =
      afterA.l < afterB.r &&
      afterA.r > afterB.l &&
      afterA.t < afterB.b &&
      afterA.b > afterB.t;
    assert.equal(overlap, false);

    const moved = next.find((n) => n.id === 'n2')!;
    assert.ok(moved.y > nodes[1]!.y);
    assert.equal(moved.y % TILE, 0);
    // At least one tile of gap between frames.
    assert.ok(afterB.t >= afterA.b + TILE);
  });

  it('leaves user-stacked worlds alone when neither is movable', () => {
    const groups: Group[] = [
      { gid: 'a', name: 'A' },
      { gid: 'b', name: 'B' },
    ];
    const nodes = [
      card('n1', 'World A', 'a', 0, 0),
      card('n2', 'World B', 'b', 0, TILE * 2),
    ];
    const next = separateOverlappingWorldFrames(
      nodes,
      groups,
      () => true,
      TILE,
      new Set(),
    );
    assert.equal(next[0]!.x, nodes[0]!.x);
    assert.equal(next[0]!.y, nodes[0]!.y);
    assert.equal(next[1]!.x, nodes[1]!.x);
    assert.equal(next[1]!.y, nodes[1]!.y);
  });

  it('moves only a platform-placed world off a user-stacked one', () => {
    const groups: Group[] = [
      { gid: 'a', name: 'A' },
      { gid: 'b', name: 'B' },
    ];
    const nodes = [
      card('n1', 'World A', 'a', 0, 0),
      card('n2', 'World B', 'b', 0, TILE * 2),
    ];
    const next = separateOverlappingWorldFrames(
      nodes,
      groups,
      () => true,
      TILE,
      new Set(['World B']),
    );
    assert.equal(next[0]!.x, nodes[0]!.x);
    assert.equal(next[0]!.y, nodes[0]!.y);
    assert.ok(next[1]!.y > nodes[1]!.y);
    const afterA = worldFrame('World A', next, groups, () => true)!;
    const afterB = worldFrame('World B', next, groups, () => true)!;
    const overlap =
      afterA.l < afterB.r &&
      afterA.r > afterB.l &&
      afterA.t < afterB.b &&
      afterA.b > afterB.t;
    assert.equal(overlap, false);
  });
});

describe('introducedWorldNames', () => {
  it('returns only worlds that did not exist on the previous board', () => {
    const prev = [card('n1', 'World A', 'a', 0, 0)];
    const next = [
      card('n1', 'World A', 'a', 0, 0),
      card('n2', 'World B', 'b', 100, 0),
    ];
    assert.deepEqual([...introducedWorldNames(prev, next)], ['World B']);
    assert.deepEqual([...introducedWorldNames(next, next)], []);
  });
});

describe('zoomViewportAt', () => {
  it('keeps the cursor world point stable', () => {
    const svg = { left: 10, top: 20, width: 800, height: 600 } as DOMRect;
    const v = { tx: 40, ty: 50, k: 1 };
    const cx = 210;
    const cy = 120;
    const next = zoomViewportAt(v, 2, cx, cy, svg);
    assert.equal(next.k, 2);
    const mx = cx - svg.left;
    const my = cy - svg.top;
    const worldX = (mx - v.tx) / v.k;
    const worldY = (my - v.ty) / v.k;
    assert.equal((mx - next.tx) / next.k, worldX);
    assert.equal((my - next.ty) / next.k, worldY);
  });
});

describe('wheelViewport', () => {
  const svg = { left: 0, top: 0, width: 800, height: 600 } as DOMRect;
  const v = { tx: 40, ty: 50, k: 0.5 };
  const wheel = (o: Partial<WheelEvent>) =>
    ({ deltaY: 0, deltaMode: 0, ctrlKey: false, clientX: 400, clientY: 300, ...o }) as WheelEvent;
  const pointerStays = (next: { tx: number; k: number }) =>
    Math.abs((400 - next.tx) / next.k - (400 - v.tx) / v.k) < 1e-9;

  it('zooms at the pointer when scrolled, whichever way the wheel turns', () => {
    const inward = wheelViewport(v, wheel({ deltaY: -100 }), svg);
    assert.ok(inward.k > v.k);
    assert.ok(pointerStays(inward));
    assert.ok(wheelViewport(v, wheel({ deltaY: 3, deltaMode: 1 }), svg).k < v.k);
  });

  it('zooms on a trackpad pinch, which arrives with Ctrl held', () => {
    const pinch = wheelViewport(v, wheel({ deltaY: -10, ctrlKey: true }), svg);
    assert.ok(pinch.k > v.k);
    assert.ok(pointerStays(pinch));
  });

  it('never pans', () => {
    const next = wheelViewport(v, wheel({ deltaY: 0 }), svg);
    assert.equal(next, v);
  });
});

describe('zoomFloor', () => {
  const svg = { left: 0, top: 0, width: 1000, height: 600 } as DOMRect;

  it('keeps the usual floor for a board that fits at it', () => {
    assert.equal(zoomFloor([0, 0, 5000, 3000], 1000, 600), ZOOM_MIN);
  });

  it('goes lower for a board too big to show whole at the usual floor', () => {
    const floor = zoomFloor([0, 0, 40000, 6000], 1000, 600);
    assert.ok(floor < ZOOM_MIN);
    assert.ok(40000 * floor <= 1000, 'the whole board fits at the floor');
  });

  it('never zooms a view in when zooming out below the floor', () => {
    const v = { tx: 0, ty: 0, k: ZOOM_MIN / 2 };
    assert.equal(zoomViewportAt(v, 0.5, 0, 0, svg, ZOOM_MIN), v);
    assert.equal(zoomViewportAt(v, 4, 0, 0, svg, ZOOM_MIN).k, ZOOM_MIN * 2);
  });
});

describe('a partner line between rows, one card over part of the other (user, Nov 29)', () => {
  // Mortimer in Gen 1; Beatrice three rows down, a little to his left.
  const mortimer = { id: 'm', x: 405, y: 100, w: 200, h: 100 } as SimNode;
  const beatrice = { id: 'b', x: 320, y: 800, w: 200, h: 100 } as SimNode;

  it('rounds the side the lower partner stands to, out of both cards’ sides there', () => {
    const g = unionGeom(mortimer, beatrice);
    const pts = g.pts.split(' ').map((p) => p.split(',').map(Number));
    // Out of Mortimer's left side, never his right, where a spouse beside him is joined.
    assert.deepEqual(pts[0], [405, 150]);
    assert.ok(pts[1]![0] < 320, 'out past both cards on the left');
    // Into Beatrice's left side, the badge on that last run, beside her.
    assert.deepEqual(pts.at(-1), [320, 850]);
    assert.equal(g.ry, 850);
    assert.ok(g.rx > pts[1]![0] && g.rx < 320);
    // The same either way round.
    assert.equal(unionGeom(beatrice, mortimer).pts, g.pts);
  });

  it('rounds the right side when the lower partner stands to the right', () => {
    const right = { ...beatrice, x: 490 } as SimNode;
    const pts = unionGeom(mortimer, right).pts.split(' ').map((p) => p.split(',').map(Number));
    assert.deepEqual(pts[0], [605, 150]);
    assert.deepEqual(pts.at(-1), [690, 850]);
  });
});
