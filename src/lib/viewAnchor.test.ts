import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchorIds, keepAnchor, type Placed } from './viewAnchor.ts';

const card = (x: number, y: number): Placed => ({ x, y, w: 200, h: 100 });
const screen = { w: 1000, h: 800, rail: 0 };
const view = { k: 1, tx: 0, ty: 0 };

test('anchorIds keeps the picked sim when it is on screen', () => {
  const was = { a: card(100, 100), b: card(400, 350), c: card(700, 600) };
  assert.deepEqual(anchorIds(was, was, view, screen, ['c']), ['c']);
});

test('anchorIds takes the card nearest the middle when nothing picked is on screen', () => {
  const was = { a: card(100, 100), b: card(400, 350), c: card(3000, 600) };
  // b's centre (500, 400) is the middle of the screen; c is picked but off screen.
  assert.deepEqual(anchorIds(was, was, view, screen, ['c']), ['b']);
});

test('anchorIds skips sims missing after the change, a sim just added, and cards under the names column', () => {
  const was = { a: card(30, 350), b: card(400, 350), c: card(420, 360) };
  const now = { a: card(0, 0), c: card(0, 0) };
  // b is gone after the change; c just arrived; a stands under a 300-wide names column.
  assert.deepEqual(anchorIds(was, now, view, { ...screen, rail: 300 }, [], 'c'), []);
  assert.deepEqual(anchorIds(was, now, view, screen, [], 'c'), ['a']);
});

test('anchorIds finds nothing on an empty screen', () => {
  const was = { a: card(5000, 5000) };
  assert.deepEqual(anchorIds(was, was, view, screen, []), []);
});

test('keepAnchor puts the sim back where it was on screen, at the same zoom', () => {
  // By household the sim stood at (400, 300); by generation at (14400, 2200).
  const was = { m: card(400, 300) };
  const now = { m: card(14400, 2200) };
  const v = { k: 0.5, tx: 100, ty: 50 };
  const next = keepAnchor(['m'], was, now, v)!;
  assert.equal(next.k, 0.5);
  // The card's centre lands on the same screen point: (500 * 0.5 + 100, 350 * 0.5 + 50).
  assert.equal((14500) * next.k + next.tx, 500 * 0.5 + 100);
  assert.equal((2250) * next.k + next.ty, 350 * 0.5 + 50);
});

test('keepAnchor keeps the middle of several picked sims, and nothing moves when they stay', () => {
  const was = { a: card(0, 0), b: card(400, 0) };
  const now = { a: card(1000, 500), b: card(1400, 500) };
  assert.deepEqual(keepAnchor(['a', 'b'], was, now, view), { k: 1, tx: -1000, ty: -500 });
  assert.equal(keepAnchor(['a', 'b'], was, was, view), null);
  assert.equal(keepAnchor([], was, now, view), null);
});

test('keepAnchor moves the cards clear of the names column', () => {
  // The sim stood at the left edge by household; by generation a 180-wide names column takes that strip.
  const was = { m: card(20, 300) };
  const now = { m: card(20, 900) };
  const next = keepAnchor(['m'], was, now, view, 180)!;
  assert.equal(20 * next.k + next.tx, 196);
  assert.equal(next.ty, -600);
});
