import { PARKED } from './parked.ts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NON_BINARY } from './constants.ts';
import { cardTitle, currentTitles, gameNobleTitle, nobleTitle, titleShown, titleSource, topTitle, withGameTitle, withTreeTitle } from './titles.ts';
import type { SimTitle } from '../types/whiteboard.ts';

describe('noble titles', () => {
  it("words each rank as the game does, in the sim's own form", () => {
    assert.equal(nobleTitle(9, 'Male'), 'Grand Duke');
    assert.equal(nobleTitle(9, 'Female'), 'Grand Duchess');
    assert.equal(nobleTitle(9, NON_BINARY), 'Grand Duchum');
    assert.equal(nobleTitle(1, 'Female'), 'Dame');
    assert.equal(nobleTitle(10, 'Female'), 'Queen');
    assert.equal(nobleTitle(9, 'Female', true), 'Lady');
    assert.equal(nobleTitle(10, 'Male', true), 'Prince');
    assert.equal(nobleTitle(11, 'Male'), undefined);
  });

  it('gives the highest of career, marriage and birth, the own career first at a tie', () => {
    // Thiago Abrantes: a Duke by career, married to a Grand Duchess.
    assert.deepEqual(gameNobleTitle({ gender: 'Male', career: 8, spouses: [{ id: 'cordelia', rank: 9 }], parents: [] }), {
      title: 'Grand Duke',
      rank: 9,
      game: 'marriage',
      via: 'cordelia',
    });
    assert.deepEqual(gameNobleTitle({ gender: 'Female', career: 9, spouses: [{ id: 's', rank: 9 }], parents: [] }), {
      title: 'Grand Duchess',
      rank: 9,
      game: 'career',
    });
    // A Grand Duke's daughter is a Lady.
    assert.deepEqual(gameNobleTitle({ gender: 'Female', spouses: [], parents: [{ id: 'tybalt', rank: 9 }] }), {
      title: 'Lady',
      rank: 9,
      game: 'birth',
      via: 'tybalt',
    });
    assert.equal(gameNobleTitle({ gender: 'Female', spouses: [], parents: [] }), undefined);
  });

  it('keeps an unchanged title, ends one the game takes, and dates the next from the second upload on', () => {
    const duke: SimTitle = { title: 'Duke', rank: 8, game: 'career' };
    const grand: SimTitle = { title: 'Grand Duke', rank: 9, game: 'career' };
    assert.deepEqual(withGameTitle([duke], { ...duke }, 5), [duke]);
    assert.deepEqual(withGameTitle([duke], grand, 5), [{ ...duke, to: 5 }, { ...grand, from: 5 }]);
    // First upload: no day to date it by, and nothing kept of a title never seen.
    assert.deepEqual(withGameTitle(undefined, grand, undefined), [grand]);
    // Their own titles stay, whatever the game says.
    const own: SimTitle = { title: 'High Priestess', rank: 3 };
    assert.deepEqual(withGameTitle([own, duke], undefined, 7), [own, { ...duke, to: 7 }]);
    assert.deepEqual(withGameTitle([own], undefined, 7), [own]);
  });

  it('keeps a tree ancestor’s title beside titles of your own', () => {
    const own: SimTitle = { title: 'Founder' };
    assert.deepEqual(withTreeTitle([own], { title: 'Queen', realm: 'Ondarion', rank: 10 }), [
      own,
      { title: 'Queen', realm: 'Ondarion', rank: 10, game: 'tree' },
    ]);
  });

  it('shows the highest title held now, and says where each comes from', () => {
    const titles: SimTitle[] = [
      { title: 'Knight', rank: 1, game: 'career', to: 3 },
      { title: 'Founder' },
      { title: 'Countess', rank: 5, game: 'career' },
    ];
    assert.equal(topTitle({ titles })?.title, 'Countess');
    // A title of your own ("Founder") shows only while such titles aren't parked.
    assert.deepEqual(currentTitles({ titles }).map((t) => t.title), PARKED.titles ? ['Countess'] : ['Countess', 'Founder']);
    const nameOf = (id: string) => (id === 't' ? 'Tybalt Capp' : undefined);
    assert.equal(titleSource({ title: 'Lady', rank: 9, game: 'birth', via: 't' }, nameOf), 'As the child of Tybalt Capp, rank 9');
    assert.equal(titleSource({ title: 'Grand Duke', rank: 9, game: 'marriage', via: 'x' }, nameOf), 'By marriage, rank 9');
    assert.equal(titleSource({ title: 'Founder' }, nameOf), '');
  });

  it('shows a planned title as a plan until the game gives that rank, then the game’s stands', () => {
    const plan: SimTitle = { title: 'Duchess', rank: 8, planned: true };
    assert.equal(topTitle({ titles: [plan] }), undefined);
    // Planning titles is parked: the card shows no plan meanwhile.
    assert.equal(cardTitle({ titles: [plan] })?.title, PARKED.titles ? undefined : 'Duchess');
    assert.equal(titleSource(plan, () => undefined), 'Planned, noble rank 8');
    // A lower rank from the game leaves the plan; that rank or higher fulfils it.
    assert.deepEqual(withGameTitle([plan], { title: 'Countess', rank: 5, game: 'career' }, 3), [plan, { title: 'Countess', rank: 5, game: 'career' }]);
    assert.deepEqual(withGameTitle([plan], { title: 'Grand Duchess', rank: 9, game: 'marriage', via: 'x' }, 3), [
      { title: 'Grand Duchess', rank: 9, game: 'marriage', via: 'x' },
    ]);
  });
});

describe('titles while planning and your own are parked', () => {
  it('shows only the game’s titles, keeping the rest', () => {
    const titles: SimTitle[] = [
      { title: 'Duchess', rank: 8, planned: true },
      { title: 'High Priestess' },
      { title: 'Lady', rank: 9, game: 'birth' },
    ];
    if (!PARKED.titles) return;
    assert.deepEqual(currentTitles({ titles }, true).map((t) => t.title), ['Lady']);
    assert.equal(cardTitle({ titles })?.title, 'Lady');
    assert.equal(cardTitle({ titles: titles.slice(0, 2) }), undefined);
    assert.deepEqual([titleShown(titles[0]!), titleShown(titles[1]!), titleShown(titles[2]!)], [false, false, true]);
  });
});
