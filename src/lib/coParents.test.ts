import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { coChildSearch } from './coParents.ts';
import type { Edge, SimNode } from '../types/whiteboard.ts';

function sim(id: string, age: string, extra: Partial<SimNode> = {}): SimNode {
  return {
    id,
    first: id,
    sur: 'X',
    age,
    state: 'Sim',
    gender: 'Female',
    hh: 'X',
    world: 'Willow Creek',
    nb: '-',
    color: '#000',
    townie: false,
    oworld: 'Willow Creek',
    onb: '-',
    ohh: 'X',
    oplay: 'Resident',
    pack: 'Base Game',
    gid: 'Willow Creek||X',
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    ...extra,
  };
}

describe('coChildSearch', () => {
  const nodes = [
    sim('Fran', 'Elder'),
    sim('Mary', 'Adult'),
    sim('Ivy', 'Child'),
    sim('Theo', 'Teen'),
    sim('Wren', 'Toddler'),
    sim('Both', 'Child'),
    sim('Other', 'Child'),
    sim('Peer', 'Adult'),
    sim('Old', 'Elder'),
    sim('Lover', 'Child'),
    sim('Gone', 'Child', { state: 'Deceased' }),
    sim('Rex', 'Child', { species: 'Dog' }),
    sim('Bump', 'Infant'),
  ];
  const edges: Edge[] = [
    { id: 'p1', a: 'Fran', b: 'Ivy', type: 'parent', source: 'save' },
    { id: 'p2', a: 'Fran', b: 'Both', type: 'parent', source: 'save' },
    { id: 'p3', a: 'Mary', b: 'Both', type: 'parent', source: 'save' },
    { id: 'p4', a: 'Bob', b: 'Other', type: 'parent', source: 'save' },
    { id: 'r1', a: 'Mary', b: 'Lover', type: 'romance', source: 'planned' },
  ];
  const ids = (hits: { id: string }[]) => hits.map((h) => h.id);

  it('lists who is younger than both, missing a parent, a child of one of them first', () => {
    const hits = coChildSearch({ a: 'Fran', b: 'Mary', nodes, edges, unborn: new Set(['Bump']) });
    assert.deepEqual(ids(hits), ['Ivy', 'Bump', 'Wren', 'Gone', 'Theo']);
    assert.equal(hits[0]!.parentOf, 'Fran');
    assert.equal(hits.find((h) => h.id === 'Bump')!.candidate.unknownGap, 'Not born yet');
  });

  it('leaves out their child already, another parent’s, partners, pets and anyone looping', () => {
    const hits = ids(coChildSearch({ a: 'Fran', b: 'Mary', nodes, edges, cycle: (_p, c) => (c === 'Wren' ? 'loop' : null) }));
    for (const id of ['Both', 'Other', 'Lover', 'Rex', 'Wren', 'Peer', 'Old']) assert.ok(!hits.includes(id), id);
  });

  it('puts who lives with one of them next', () => {
    const home = nodes.map((n) => (n.id === 'Theo' || n.id === 'Fran' ? { ...n, gid: 'W||Spencer' } : n.id === 'Mary' ? { ...n, gid: 'W||Green' } : n));
    const hits = coChildSearch({ a: 'Fran', b: 'Mary', nodes: home, edges });
    assert.deepEqual(ids(hits).slice(0, 2), ['Ivy', 'Theo']);
    assert.equal(hits[1]!.livesWith, 'Fran');
  });

  it('finds by name and keeps a few', () => {
    assert.deepEqual(ids(coChildSearch({ a: 'Fran', b: 'Mary', nodes, edges, query: 'th' })), ['Theo']);
    assert.equal(coChildSearch({ a: 'Fran', b: 'Mary', nodes, edges, limit: 2 }).length, 2);
  });

  it('gives two pets a pet of their kind', () => {
    const pets = [sim('Ma', 'Adult', { species: 'Dog' }), sim('Pa', 'Adult', { species: 'Dog' }), sim('Pup', 'Child', { species: 'Dog' }), sim('Kit', 'Child', { species: 'Cat' })];
    assert.deepEqual(ids(coChildSearch({ a: 'Ma', b: 'Pa', nodes: [...pets, sim('Kid', 'Child')], edges: [] })), ['Pup']);
  });
});
