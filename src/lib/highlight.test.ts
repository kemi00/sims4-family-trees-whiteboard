import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SimNode } from '../types/whiteboard.ts';
import { HI_AGE_UNSET, HI_DESCENDANTS, HI_IN_GAME, HI_IN_WORLD, HI_MARRIED, HI_NO_CHILDREN, HI_NO_DYNASTY, HI_NO_SIBLINGS, HI_NO_WORLD, HI_NOT_BORN, HI_PLANNED, HI_ROMANCE, HI_SIBLINGS, hiDynastyChip, hiHouseholdChip, hiHouseholdRange, hiLabelChip } from './constants.ts';
import { highlightActive, highlightPhrase, highlightSummary } from './highlight.ts';

const sim = (id: string, extra: Partial<SimNode>): SimNode =>
  ({ id, first: id, sur: 'X', age: 'Adult', gender: 'Female', state: 'Sim', pack: 'Base Game', ...extra }) as SimNode;

describe('the highlight in words', () => {
  it('names what the chips pick', () => {
    assert.equal(highlightPhrase(new Set(['Female', 'Infant']), false, 12), 'female infants');
    assert.equal(highlightPhrase(new Set(['Female', 'Infant']), false, 1), 'female infant');
    assert.equal(highlightPhrase(new Set(['Male', 'Elder', 'Teen']), true, 5), 'single male teens and elders');
    assert.equal(highlightPhrase(new Set(['Child', 'Toddler']), false, 1), 'toddler or child');
    assert.equal(highlightPhrase(new Set(['Female']), false, 30), 'female sims');
    assert.equal(highlightPhrase(new Set(), true, 2), 'single sims');
    assert.equal(highlightPhrase(new Set(['Cat', 'Female']), false, 3), 'female cats');
    assert.equal(highlightPhrase(new Set(['Infant', 'Dog']), false, 4), 'infants, plus dogs');
    assert.equal(highlightPhrase(new Set(['Female', 'Male', 'Adult']), false, 9), 'female or male adults');
    assert.equal(
      highlightPhrase(new Set(['Female', 'Young Adult', HI_NO_CHILDREN, hiDynastyChip('member')]), true, 4),
      'single female young adults with no descendants who are dynasty members with no role',
    );
    assert.equal(
      highlightPhrase(new Set([hiDynastyChip('head'), hiDynastyChip('heir')]), false, 1),
      'sim who is a dynasty head or heir',
    );
    assert.equal(highlightPhrase(new Set([HI_NO_CHILDREN]), false, 7), 'sims with no descendants');
    assert.equal(highlightPhrase(new Set([HI_NO_SIBLINGS]), false, 1), 'sim with no siblings');
    assert.equal(highlightPhrase(new Set([HI_NO_CHILDREN, HI_NO_SIBLINGS]), false, 7), 'sims with no descendants or siblings');
  });

  it('names the other side of each pair, partners and household sizes', () => {
    assert.equal(highlightPhrase(new Set([HI_MARRIED]), false, 7), 'married sims');
    assert.equal(highlightPhrase(new Set([HI_ROMANCE, HI_MARRIED, 'Adult']), false, 7), 'adults who are in a romance or married');
    assert.equal(highlightPhrase(new Set([HI_ROMANCE, HI_MARRIED]), true, 9), 'sims', 'all three partner picks are everyone');
    assert.equal(highlightPhrase(new Set([HI_DESCENDANTS, HI_NO_SIBLINGS]), false, 3), 'sims with descendants and no siblings');
    assert.equal(highlightPhrase(new Set([HI_SIBLINGS, HI_NO_SIBLINGS]), false, 3), 'sims', 'both sides of a pair are everyone');
    assert.equal(highlightPhrase(new Set([hiHouseholdChip(2), hiHouseholdChip(1)]), false, 6), 'sims in 1-sim or 2-sim households');
    assert.equal(highlightPhrase(new Set([HI_MARRIED, hiHouseholdChip(2)]), false, 1), 'married sim in a 2-sim household');
    assert.equal(highlightPhrase(new Set([HI_NOT_BORN]), false, 3), 'babies not born yet');
    assert.equal(highlightPhrase(new Set([HI_NOT_BORN, 'Infant']), false, 1), 'baby not born yet or infant');
  });

  it('says household ranges, planned sims, an age not set and no dynasty', () => {
    assert.equal(highlightPhrase(new Set([hiHouseholdRange(2, 4)]), false, 6), 'sims in households of 2 to 4');
    assert.equal(highlightPhrase(new Set([hiHouseholdRange(8, null)]), false, 1), 'sim in a household of 8 or more');
    assert.equal(highlightPhrase(new Set([hiHouseholdRange(1, 3)]), false, 4), 'sims in households of up to 3');
    // Pets left out of the size: said after it, and only when a size is picked.
    assert.equal(highlightPhrase(new Set([hiHouseholdRange(1, 2), HI_MARRIED]), false, 4, [], false), 'married sims in households of up to 2 (pets not counted)');
    assert.equal(highlightPhrase(new Set([HI_MARRIED]), false, 4, [], false), 'married sims');
    assert.equal(highlightPhrase(new Set([HI_PLANNED, 'Young Adult']), false, 2), 'planned young adults');
    assert.equal(highlightPhrase(new Set([HI_IN_GAME, HI_MARRIED]), false, 2), 'married sims in your game');
    assert.equal(highlightPhrase(new Set([HI_IN_GAME, HI_PLANNED]), false, 9), 'sims');
    assert.equal(highlightPhrase(new Set([HI_IN_WORLD, 'Female']), false, 175), 'female sims in a world');
    assert.equal(highlightPhrase(new Set([HI_NO_WORLD]), false, 1), 'sim not in any world');
    assert.equal(highlightPhrase(new Set([HI_IN_GAME, HI_IN_WORLD]), false, 3), 'sims in your game and in a world');
    assert.equal(highlightPhrase(new Set([HI_IN_WORLD, HI_NO_WORLD]), false, 9), 'sims');
    assert.equal(highlightPhrase(new Set([HI_AGE_UNSET]), false, 2), 'sims with no age set');
    assert.equal(highlightPhrase(new Set([HI_NO_DYNASTY]), false, 5), 'sims who are in no dynasty');
    assert.equal(highlightPhrase(new Set([HI_NO_DYNASTY, hiDynastyChip('head')]), false, 5), 'sims who are dynasty heads or in no dynasty');
  });

  it('is on when any chip is', () => {
    assert.equal(highlightActive(new Set(), false), false);
    assert.equal(highlightActive(new Set(), true), true);
    assert.equal(highlightActive(new Set(['Teen']), false), true);
  });
});

describe('the highlight count', () => {
  const nodes = [
    sim('a', { age: 'Infant' }),
    sim('b', { age: 'Infant' }),
    sim('c', { age: 'Infant', gender: 'Male' }),
    sim('d', { age: 'Infant', state: 'Deceased' }),
    sim('e', { age: 'Infant', pack: 'Hidden' }),
    sim('f', { age: 'Elder' }),
  ];
  it('counts living shown matches, of the living shown', () => {
    const s = highlightSummary({
      nodes,
      shown: (n) => n.pack !== 'Hidden',
      hi: new Set(['Female', 'Infant']),
      hiSingle: false,
      partnered: new Set(),
    });
    assert.deepEqual(s, { count: 2, living: 4, phrase: 'female infants' });
  });

  it('uses the sibling set for its count and phrase', () => {
    assert.deepEqual(highlightSummary({
      nodes, shown: (n) => n.pack !== 'Hidden', hi: new Set([HI_NO_SIBLINGS]), hiSingle: false,
      partnered: new Set(), siblings: new Set(['a', 'c']),
    }), { count: 2, living: 4, phrase: 'sims with no siblings' });
  });

  it('picks sims by their labels: labels add up, other chips narrow them, pets carry none', () => {
    const labels = [
      { id: 'm1', label: 'Criminal', mark: '★' },
      { id: 'm2', label: 'Wealthy', mark: '§' },
    ];
    const nodes = [
      sim('a', { markers: ['m1'] }),
      sim('b', { markers: ['m1', 'm2'], age: 'Elder' }),
      sim('c', { markers: ['m2'], age: 'Elder' }),
      sim('d', {}),
      sim('e', { markers: ['m1'], state: 'Deceased' }),
      sim('f', { markers: ['m1'], species: 'Cat' } as Partial<SimNode>),
    ];
    const run = (hi: string[]) =>
      highlightSummary({ nodes, shown: () => true, hi: new Set(hi), hiSingle: false, partnered: new Set(), labels });
    assert.deepEqual(run([hiLabelChip('m1')]), { count: 2, living: 5, phrase: 'sims labelled Criminal' });
    assert.equal(run([hiLabelChip('m1'), hiLabelChip('m2')]).phrase, 'sims labelled Criminal or Wealthy');
    assert.equal(run([hiLabelChip('m1'), hiLabelChip('m2')]).count, 3);
    assert.deepEqual(run([hiLabelChip('m1'), 'Elder']), { count: 1, living: 5, phrase: 'elder labelled Criminal' });
    // A label gone from the board picks no one and says nothing.
    assert.equal(run([hiLabelChip('gone')]).count, 0);
  });
});
