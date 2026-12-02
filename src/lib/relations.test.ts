import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { relationsFrom } from './relations.ts';
import type { Edge, SimNode } from '../types/whiteboard.ts';

function sim(id: string, gender: string, extra: Partial<SimNode> = {}): SimNode {
  return {
    id,
    first: id,
    sur: 'Goth',
    age: 'Adult',
    state: 'Sim',
    gender,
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

let n = 0;
const link = (type: Edge['type'], a: string, b: string, extra: Partial<Edge> = {}): Edge => ({ id: `e${n++}`, type, a, b, ...extra });
const parent = (p: string, c: string, extra: Partial<Edge> = {}) => link('parent', p, c, extra);

/** What each sim is to `id`: their tab's words. */
const labels = (id: string, nodes: SimNode[], edges: Edge[]) =>
  Object.fromEntries([...relationsFrom(id, nodes, edges)].map(([x, r]) => [x, r.label]));

describe('relationsFrom: the Goths', () => {
  const nodes = [
    sim('Prudence', 'Female'),
    sim('Simon', 'Male'),
    sim('Cornelia', 'Female'),
    sim('Agnes', 'Female'),
    sim('Mortimer', 'Male'),
    sim('Bella', 'Female'),
    sim('Cassandra', 'Female'),
    sim('Alexander', 'Male'),
  ];
  const edges = [
    link('marriage', 'Prudence', 'Simon'),
    parent('Prudence', 'Cornelia'),
    parent('Simon', 'Cornelia'),
    parent('Prudence', 'Agnes'),
    parent('Simon', 'Agnes'),
    parent('Cornelia', 'Mortimer'),
    link('marriage', 'Mortimer', 'Bella'),
    parent('Mortimer', 'Cassandra'),
    parent('Bella', 'Cassandra'),
    parent('Mortimer', 'Alexander'),
    parent('Bella', 'Alexander'),
  ];

  it('names everyone from Cassandra, the game’s family with a dot', () => {
    assert.deepEqual(labels('Cassandra', nodes, edges), {
      Prudence: 'Great-grandparent',
      Simon: 'Great-grandparent',
      Cornelia: 'Grandparent',
      Agnes: 'Great-aunt',
      Mortimer: 'Parent',
      Bella: 'Parent',
      Alexander: 'Sibling',
    });
    const r = relationsFrom('Cassandra', nodes, edges);
    assert.equal(r.get('Cornelia')!.mark, 'game');
    assert.equal(r.get('Agnes')!.mark, 'board');
    assert.equal(r.get('Prudence')!.mark, 'board');
  });

  it('gives a spouse’s family the in-law words, and the rest the partner’s name', () => {
    assert.deepEqual(labels('Bella', nodes, edges), {
      Mortimer: 'Spouse',
      Cassandra: 'Child',
      Alexander: 'Child',
      Cornelia: 'Parent-in-law',
      Agnes: 'Mortimer’s aunt',
      Prudence: 'Mortimer’s grandparent',
      Simon: 'Mortimer’s grandparent',
    });
    assert.equal(relationsFrom('Bella', nodes, edges).get('Mortimer')!.mark, 'married');
    assert.equal(labels('Cornelia', nodes, edges).Bella, 'Child-in-law');
    assert.equal(labels('Agnes', nodes, edges).Bella, 'Mortimer’s spouse');
    assert.equal(labels('Agnes', nodes, edges).Cassandra, 'Great-niece');
  });

  it('says how, step by step, when it takes more than one', () => {
    const r = relationsFrom('Cassandra', nodes, edges);
    assert.equal(
      r.get('Agnes')!.how,
      'Agnes is Cassandra’s great-aunt.\nMortimer is Cassandra’s parent, Cornelia is Mortimer’s parent, Agnes is Cornelia’s sibling.',
    );
    assert.equal(r.get('Bella')!.how, 'Bella is Cassandra’s parent.');
    assert.equal(
      relationsFrom('Bella', nodes, edges).get('Agnes')!.how,
      'Agnes is Mortimer’s aunt.\nMortimer is Bella’s spouse, Cornelia is Mortimer’s parent, Agnes is Cornelia’s sibling.',
    );
  });
});

describe('relationsFrom: harder families', () => {
  it('finds two ties at once: half-siblings who are first cousins', () => {
    // Don had a child with each of two sisters.
    const nodes = ['Gran', 'Gramps', 'Dina', 'Dina2', 'Don', 'Kid1', 'Kid2'].map((id) => sim(id, id === 'Kid2' ? 'Male' : 'Female'));
    const edges = [
      parent('Gran', 'Dina'),
      parent('Gramps', 'Dina'),
      parent('Gran', 'Dina2'),
      parent('Gramps', 'Dina2'),
      parent('Don', 'Kid1'),
      parent('Dina', 'Kid1'),
      parent('Don', 'Kid2'),
      parent('Dina2', 'Kid2'),
    ];
    const r = relationsFrom('Kid1', nodes, edges).get('Kid2')!;
    assert.equal(r.label, 'Half-sibling · first cousin');
    assert.equal(r.mark, 'game');
    assert.match(r.how, /^Kid2 is Kid1’s half-sibling and first cousin\./);
  });

  it('names step-family through a marriage, and a half-brother who is a stepfather too', () => {
    const nodes = [sim('Mum', 'Female'), sim('Dad', 'Male'), sim('Step', 'Male'), sim('Me', 'Female'), sim('StepKid', 'Female'), sim('Ex', 'Male'), sim('Old', 'Female')];
    const edges = [
      parent('Mum', 'Me'),
      parent('Dad', 'Me'),
      link('divorced', 'Mum', 'Dad'),
      link('marriage', 'Mum', 'Step'),
      parent('Step', 'StepKid'),
      parent('Ex', 'StepKid'),
      link('divorced', 'Dad', 'Old'),
    ];
    assert.deepEqual(labels('Me', nodes, edges), {
      Mum: 'Parent',
      Dad: 'Parent',
      Step: 'Step-parent',
      StepKid: 'Step-sibling',
      Old: 'Dad’s ex-spouse',
    });
    assert.deepEqual(labels('Step', nodes, edges), {
      Mum: 'Spouse',
      Me: 'Step-child',
      StepKid: 'Child',
      Ex: 'Co-parent',
    });
    assert.equal(labels('Mum', nodes, edges).Dad, 'Ex-spouse');
    // A father's son with another woman, who then married the first child's mother.
    const half = [sim('A', 'Female'), sim('F', 'Male'), sim('B', 'Female'), sim('Son', 'Male'), sim('Kid', 'Female')];
    const tangled = [parent('F', 'Kid'), parent('A', 'Kid'), parent('F', 'Son'), parent('B', 'Son'), link('marriage', 'A', 'Son')];
    assert.equal(labels('Kid', half, tangled).Son, 'Half-sibling · step-parent');
  });

  it('says parent, child and sibling for anyone, and aunts by their gender', () => {
    const nodes = [sim('P', 'Female'), sim('Q', 'Male'), sim('R', 'Non-binary'), sim('S', 'Female'), sim('T', 'Female'), sim('U', 'Male')];
    const edges = [parent('P', 'R'), parent('Q', 'R'), parent('P', 'S'), parent('Q', 'S'), parent('S', 'T'), parent('R', 'U')];
    assert.equal(labels('S', nodes, edges).R, 'Sibling');
    assert.equal(labels('R', nodes, edges).P, 'Parent');
    assert.equal(labels('P', nodes, edges).T, 'Grandchild');
    assert.equal(labels('U', nodes, edges).S, 'Aunt');
    assert.equal(labels('T', nodes, edges).R, 'Parent’s sibling');
    assert.equal(labels('S', nodes, edges).U, 'Nephew');
  });

  it('marks a secret parent and says adopted in the tip only', () => {
    const nodes = [sim('Mum', 'Female'), sim('Secret', 'Male'), sim('Kid', 'Female'), sim('Adopted', 'Male')];
    const edges = [parent('Mum', 'Kid'), parent('Secret', 'Kid', { secret: true }), parent('Mum', 'Adopted', { adopted: true })];
    const r = relationsFrom('Kid', nodes, edges);
    assert.equal(r.get('Secret')!.label, 'Parent');
    assert.equal(r.get('Secret')!.secret, true);
    assert.equal(r.get('Secret')!.how, 'Secret is Kid’s secret parent. The game’s family tree doesn’t show it.');
    const m = relationsFrom('Mum', nodes, edges).get('Adopted')!;
    assert.equal(m.label, 'Child');
    assert.equal(m.how, 'Adopted is Mum’s adopted child.');
    assert.equal(relationsFrom('Adopted', nodes, edges).get('Mum')!.how, 'Mum is Adopted’s adoptive parent.');
  });

  it('counts siblings linked on their own, with no parents on the board', () => {
    const nodes = [sim('Aunt', 'Female'), sim('Dad', 'Male'), sim('Kid', 'Male'), sim('Cousin', 'Female'), sim('Stranger', 'Male')];
    const edges = [link('sibling', 'Aunt', 'Dad'), parent('Dad', 'Kid'), parent('Aunt', 'Cousin')];
    assert.deepEqual(labels('Kid', nodes, edges), { Dad: 'Parent', Aunt: 'Aunt', Cousin: 'First cousin' });
    assert.equal(relationsFrom('Kid', nodes, edges).get('Aunt')!.how, 'Aunt is Kid’s aunt.\nDad is Kid’s parent, Aunt is Dad’s sibling.');
  });

  it('gives a partner and secret lovers their own marks, and no one else a tab', () => {
    const nodes = [sim('A', 'Female'), sim('B', 'Male'), sim('C', 'Female'), sim('D', 'Male')];
    const edges = [link('romance', 'A', 'B'), link('romance', 'A', 'C', { secret: true })];
    const r = relationsFrom('A', nodes, edges);
    assert.equal(r.get('B')!.label, 'Partner');
    assert.equal(r.get('B')!.mark, 'partner');
    assert.equal(r.get('C')!.secret, true);
    assert.equal(r.get('C')!.how, 'C is A’s secret lover.');
    assert.equal(r.has('D'), false);
    assert.equal(relationsFrom('nobody', nodes, edges).size, 0);
  });
});
