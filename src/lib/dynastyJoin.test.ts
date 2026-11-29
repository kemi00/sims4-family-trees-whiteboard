import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { babyDynasty, babyDynastyKeys, eldestFirst, joinDescendants } from './dynastyJoin.ts';
import { successionLine } from './succession.ts';
import type { Edge, SimNode } from '../types/whiteboard.ts';

const sim = (id: string, extra: Partial<SimNode> = {}): SimNode =>
  ({ id, first: id, sur: 'Straud', age: 'Adult', gender: 'Male', state: 'Sim', gid: 'W||S', hh: 'S', world: 'W', saveSimId: `s${id}`, ...extra }) as SimNode;
const parent = (a: string, b: string, extra: Partial<Edge> = {}): Edge => ({ id: `${a}>${b}`, a, b, type: 'parent', ...extra });
const straud = { dynasty: 'Straud' };

describe('the eldest first', () => {
  it('goes by birth, else life stage, planned last, then the order they were added', () => {
    const order = eldestFirst([
      sim('new3', { age: 'Unknown', saveSimId: undefined, added: true }),
      sim('teen', { age: 'Teen' }),
      sim('new2', { age: 'Unknown', saveSimId: undefined, added: true }),
      sim('elder', { age: 'Elder' }),
    ]).map((n) => n.id);
    assert.deepEqual(order, ['elder', 'teen', 'new2', 'new3']);
    const born = eldestFirst([sim('b', { life: { born: 50, stageDays: 1, stage: 'Adult', at: 0 } }), sim('a', { life: { born: 10, stageDays: 1, stage: 'Adult', at: 0 } })]);
    assert.deepEqual(born.map((n) => n.id), ['a', 'b']);
  });
});

describe('a head’s descendants in one click', () => {
  const nodes = [
    sim('Head', { ...straud, dynastyRole: 'head', dynastyPlan: 'member' }),
    sim('Anna', { age: 'Adult' }),
    sim('Boris', { age: 'Teen' }),
    sim('Anna1', { age: 'Child' }),
    sim('Anna2', { age: 'Unknown', saveSimId: undefined, added: true }),
    sim('Cleo', { age: 'Child' }),
    sim('Dora', { age: 'Young Adult', dynasty: 'Other' }),
    sim('Emil', { state: 'Deceased', age: 'Elder' }),
    sim('Dora1', { age: 'Infant' }),
  ];
  const edges = [
    parent('Head', 'Anna'),
    parent('Head', 'Boris'),
    parent('Head', 'Cleo', { adopted: true }),
    parent('Head', 'Dora'),
    parent('Head', 'Emil'),
    parent('Anna', 'Anna1'),
    parent('Anna', 'Anna2'),
    parent('Dora', 'Dora1'),
  ];

  it('puts living and planned descendants in, leaves another dynasty’s, and names the eldest down the line', () => {
    const r = joinDescendants(nodes, edges, 'Head');
    const by = new Map(r.nodes.map((n) => [n.id, n]));
    // Dora is in another dynasty, her daughter's branch with her; Emil passed away.
    assert.deepEqual([r.joined, r.elsewhere, r.heirs], [5, 1, 2]);
    assert.deepEqual(['Anna', 'Boris', 'Cleo', 'Anna1', 'Anna2'].map((id) => by.get(id)!.dynasty), Array(5).fill('Straud'));
    assert.equal(by.get('Dora')!.dynasty, 'Other');
    assert.equal(by.get('Dora1')!.dynasty, undefined);
    assert.equal(by.get('Emil')!.dynasty, undefined);
    // Anna is the eldest by birth: heir; her eldest, Anna1, heir after her. Cleo, adopted, isn't in line.
    assert.deepEqual(successionLine(r.nodes, 'name:Straud').map((p) => p.id), ['Head', 'Anna', 'Anna1']);
    assert.equal(by.get('Anna')!.dynastyRole, 'heir');
    assert.equal(by.get('Anna1')!.heirAfter, 'Anna');
    assert.equal(by.get('Boris')!.dynastyRole, undefined);
  });

  it('keeps an heir already named and goes on from them', () => {
    const named = nodes.map((n) => (n.id === 'Boris' ? { ...n, ...straud, dynastyRole: 'heir' as const, dynastyPlan: 'member' as const } : n));
    const r = joinDescendants(named, edges, 'Head');
    assert.deepEqual(successionLine(r.nodes, 'name:Straud').map((p) => p.id), ['Head', 'Boris']);
    assert.equal(r.heirs, 0);
  });
});

describe('a new baby’s dynasty', () => {
  const head = sim('Head', { ...straud, dynastyRole: 'head' });
  const wife = sim('Wife', { sur: 'Capp', dynasty: 'Capp' });

  it('makes the first child of the last in line its next heir', () => {
    assert.deepEqual(babyDynasty([head], [head], []), { dynasty: 'Straud', dynastyId: undefined, dynastyRef: undefined, dynastyPlan: 'member', dynastyRole: 'heir' });
    const heir = sim('Heir', { ...straud, dynastyRole: 'heir' });
    const after = babyDynasty([heir], [head, heir], [parent('Head', 'Heir')]);
    assert.equal(after.heirAfter, 'Heir');
    assert.equal(after.dynastyRole, undefined);
  });

  it('makes any other baby a member: a second child, a child off the line, an adopted one', () => {
    const older = [parent('Head', 'First')];
    assert.equal(babyDynasty([head], [head], older).dynastyRole, undefined);
    const member = sim('Member', straud);
    const heir = sim('Heir', { ...straud, dynastyRole: 'heir' });
    assert.deepEqual(babyDynasty([member], [head, heir, member], []).dynastyPlan, 'member');
    assert.equal(babyDynasty([member], [head, heir, member], []).heirAfter, undefined);
    assert.equal(babyDynasty([head], [head], [], { adopted: true }).dynastyRole, undefined);
  });

  it('asks between two dynasties, and passes on none from an outcast', () => {
    assert.deepEqual(babyDynastyKeys([head, wife]), ['name:Straud', 'name:Capp']);
    assert.deepEqual(babyDynasty([head, wife], [head, wife], []), {});
    assert.equal(babyDynasty([head, wife], [head, wife], [], { key: 'name:Capp' }).dynasty, 'Capp');
    // No dynasty, picked in the baby menu: neither, nor an heir's place.
    assert.deepEqual(babyDynasty([head, wife], [head, wife], [], { key: '' }), {});
    assert.deepEqual(babyDynasty([head], [head], [], { key: '' }), {});
    const outcast = sim('Out', { ...straud, dynastyRole: 'outcast' });
    assert.deepEqual(babyDynastyKeys([outcast, wife]), ['name:Capp']);
  });
});
