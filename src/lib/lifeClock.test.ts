import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SaveGameInfo, SimNode } from '../types/whiteboard.ts';
import {
  TICKS_PER_DAY,
  clockText,
  dayOf,
  dayText,
  daysBeforeStage,
  daysFromBirth,
  daysUntilStage,
  frozenReason,
  lifeDays,
  lifeView,
  oldAgeEarliest,
  saveChipText,
  seasonNow,
  wholeDaysText,
  yearOf,
} from './lifeClock.ts';

const node = (extra: Partial<SimNode>): SimNode =>
  ({ id: 'x', first: 'Malcolm', sur: 'Landgraab', age: 'Teen', ...extra }) as SimNode;
const game = (lifespan: SaveGameInfo['lifespan'], extra: Partial<SaveGameInfo> = {}): SaveGameInfo => ({
  importedAt: 'now',
  clock: 11_135_049,
  lifespan,
  seasonDays: 7,
  ...extra,
});
/** Malcolm in the real save: 31.82 days old, 5.45 Short days (10.9 Normal) into his teens. */
const malcolm = node({
  life: { born: 11_135_049 - Math.round(31.82 * TICKS_PER_DAY), stageDays: 10.9, stage: 'Teen', at: 11_135_049 },
});

describe('the game clock', () => {
  it('numbers days from tick 0, with no Day 0 gap before play', () => {
    assert.equal(dayOf(0), 1);
    assert.equal(dayOf(11_135_049), 6);
    assert.equal(dayOf(-1), 0);
    assert.equal(dayOf(-TICKS_PER_DAY - 1), -1);
  });

  it('counts four seasons to a year, with Year 0 before play', () => {
    assert.equal(yearOf(1, 7), 1);
    assert.equal(yearOf(28, 7), 1);
    assert.equal(yearOf(29, 7), 2);
    assert.equal(yearOf(0, 7), 0);
    assert.equal(yearOf(-27, 7), 0);
    assert.equal(yearOf(-28, 7), -1);
    assert.equal(yearOf(56, 14), 1);
  });

  it('writes days before play with a minus sign', () => {
    assert.equal(dayText(-26), 'Day \u221226');
    assert.equal(dayText(6), 'Day 6');
  });

  it('reads the time of day', () => {
    assert.equal(clockText(11_135_049), 'Day 6, 3:43 AM');
    assert.equal(clockText(720_000), 'Day 1, 8:00 AM');
    assert.equal(clockText(12_600_000), 'Day 6, 8:00 PM');
  });

  it('rounds whole days down, as the game does', () => {
    assert.equal(wholeDaysText(5.05), '5 days');
    assert.equal(wholeDaysText(1.9), '1 day');
    assert.equal(wholeDaysText(0.4), 'less than a day');
  });
});

describe('a sim’s place in life', () => {
  it('adds the Normal stages before theirs', () => {
    assert.equal(daysBeforeStage('Infant', true), 0);
    assert.equal(daysBeforeStage('Infant'), 1);
    assert.equal(daysBeforeStage('Child'), 13);
    assert.equal(daysBeforeStage('Teen'), 27);
    assert.equal(daysBeforeStage('Young Adult'), 48);
    assert.equal(daysBeforeStage('Elder'), 118);
    assert.equal(daysBeforeStage('Unknown'), null);
    assert.equal(lifeDays(malcolm.life!), 37.9);
  });

  it('gives the days to the next stage the game shows on each lifespan', () => {
    // The game showed 5 on Short, 10 on Normal; Long works out at 40.
    assert.equal(Math.floor(lifeView(malcolm, game('Short'))!.daysToNext!), 5);
    assert.equal(Math.floor(lifeView(malcolm, game('Normal'))!.daysToNext!), 10);
    assert.equal(Math.floor(lifeView(malcolm, game('Long'))!.daysToNext!), 40);
    const v = lifeView(malcolm, game('Short'))!;
    assert.equal(v.next, 'Young Adult');
    assert.ok(Math.abs(v.through! - 10.9 / 21) < 1e-9);
    assert.ok(Math.abs(v.daysAlive - 31.82) < 1e-6);
    assert.deepEqual([v.bornDay, v.bornYear, v.fromEarlierImport, v.lifespanGuessed], [-26, 0, false, false]);
  });

  it('counts an elder’s days as one, and a newborn’s next stage is infancy', () => {
    const elder = node({ age: 'Elder', life: { born: 0, stageDays: 2, stage: 'Elder', at: 0 } });
    const v = lifeView(elder, game('Short'))!;
    assert.deepEqual([v.elderDays, v.daysToNext, v.next], [1, undefined, undefined]);
    const baby = node({ age: 'Infant', life: { born: 0, stageDays: 0.25, stage: 'Infant', newborn: true, at: 0 } });
    const b = lifeView(baby, game('Normal'))!;
    assert.deepEqual([b.next, b.daysToNext], ['Infant', 0.75]);
  });

  it('has nothing to say once the card’s stage changed, or for a pet', () => {
    assert.equal(lifeView({ ...malcolm, age: 'Young Adult' }, game('Short')), null);
    assert.equal(lifeView({ ...malcolm, species: 'Dog' }, game('Short')), null);
    assert.equal(lifeView(node({}), game('Short')), null);
  });

  it('flags facts from an earlier import and a lifespan it had to guess', () => {
    const v = lifeView(malcolm, game(undefined, { clock: 20_000_000 }))!;
    assert.deepEqual([v.fromEarlierImport, v.lifespanGuessed, v.lifespan], [true, true, 'Normal']);
  });
});

describe('countdowns', () => {
  const near = (a: number | null | undefined, b: number) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

  it('counts the days to a later stage across the stages between', () => {
    near(daysUntilStage('Teen', 10.9, 'Young Adult', 'Short'), 5.05);
    near(daysUntilStage('Child', 0, 'Young Adult', 'Short'), 17.5);
    near(daysUntilStage('Child', 0, 'Young Adult', 'Normal'), 35);
    near(daysUntilStage('Infant', 0.5, 'Toddler', 'Normal', true), 5.5);
    assert.equal(daysUntilStage('Adult', 3, 'Young Adult', 'Short'), 0);
    assert.equal(daysUntilStage('Unknown', 0, 'Young Adult', 'Short'), null);
  });

  it('counts a baby not born yet from birth', () => {
    assert.equal(daysFromBirth('Young Adult', 'Short'), 24);
    assert.equal(daysFromBirth('Young Adult', 'Normal'), 48);
    assert.equal(daysFromBirth('Unknown', 'Short'), null);
  });

  it('gives an elder the earliest days before old age, never less than none', () => {
    assert.equal(oldAgeEarliest(2, 'Short'), 6);
    assert.equal(oldAgeEarliest(2, 'Normal'), 12);
    assert.equal(oldAgeEarliest(20, 'Short'), 0);
  });

  it('puts them on the age facts: grown up for the young, old age for elders', () => {
    near(lifeView(malcolm, game('Short'))!.grownUpIn, 5.05);
    const elder = node({ age: 'Elder', life: { born: 0, stageDays: 10, stage: 'Elder', at: 0 } });
    const v = lifeView(elder, game('Short'))!;
    assert.deepEqual([v.elderDays, v.oldAgeIn, v.grownUpIn], [5, 2, undefined]);
    const adult = node({ age: 'Adult', life: { born: 0, stageDays: 1, stage: 'Adult', at: 0 } });
    assert.equal(lifeView(adult, game('Short'))!.grownUpIn, undefined);
  });
});

describe('who is aging', () => {
  it('follows the played and unplayed options', () => {
    assert.equal(frozenReason({ played: true, active: true, playedAging: 'Active' }), null);
    assert.equal(frozenReason({ played: true, active: false, playedAging: 'Active' }), 'inactive');
    assert.equal(frozenReason({ played: true, active: false, playedAging: 'Yes' }), null);
    assert.equal(frozenReason({ played: true, active: true, playedAging: 'No' }), 'played');
    assert.equal(frozenReason({ played: false, active: false, unplayedAging: false }), 'unplayed');
    assert.equal(frozenReason({ played: false, active: false, unplayedAging: true }), null);
    assert.equal(frozenReason({ played: false, active: false }), undefined);
  });
});

describe('the save chip’s calendar', () => {
  const day = 2_160_000;
  it('says the season and its day with Seasons, the day alone without', () => {
    const game = { importedAt: 'x', clock: 720_000 + day, lifespan: 'Short' as const, seasonDays: 7 };
    assert.equal(saveChipText({ ...game, season: 'Spring', seasonSince: 0, calendar: 'seasons' }), 'Short · Spring, day 2 of 7');
    assert.deepEqual(seasonNow({ ...game, season: 'Spring', seasonSince: 0 }), { season: 'Spring', day: 2, of: 7, next: 'Summer', nextIn: 6 });
    assert.equal(saveChipText({ ...game, calendar: 'days' }), 'Short · Day 2');
    // Read before the board knew the calendar.
    assert.equal(saveChipText(game), 'Short · 7-day seasons');
    // A new game keeps no options yet: its day alone, never "Lifespan unknown lifespan".
    const fresh: SaveGameInfo = { importedAt: 'now', clock: 721_399 };
    assert.equal(saveChipText(fresh), 'Day 1');
    assert.equal(saveChipText({ ...fresh, season: 'Spring', seasonSince: 0 }), 'Day 1');
  });
});

describe('stage lengths of your own (a mod like MCCC)', () => {
  it('counts a stage you set by its days, and the rest by the game’s lifespan', async () => {
    const { paceOf, stageScale, paceStageDays, stageAfterDays, stageAtAge } = await import('./lifeClock.ts');
    // Malcolm, 5.45 days into his teens on Short (10.9 Normal), with teens set to last 12 days.
    const own = game('Short', { stageLengths: { Teen: 12 } });
    const pace = paceOf(own);
    assert.deepEqual(pace, { lifespan: 'Short', days: { Teen: 12 } });
    assert.equal(stageScale('Teen', pace), 12 / 21);
    assert.equal(stageScale('Young Adult', pace), 0.5);
    // His 5.45 real days in, counted on a 12-day teen life.
    assert.ok(Math.abs(paceStageDays('Teen', 10.9, pace) - (5.45 * 21) / 12) < 1e-9);
    // A young adult in 12 − 5.45 days, then an adult 14 Short days after.
    assert.ok(Math.abs(daysUntilStage('Teen', 10.9, 'Young Adult', pace)! - 6.55) < 1e-9);
    assert.ok(Math.abs(daysUntilStage('Teen', 10.9, 'Adult', pace)! - (6.55 + 14)) < 1e-9);
    assert.equal(stageAfterDays('Teen', 10.9, 6, pace), 'Teen');
    assert.equal(stageAfterDays('Teen', 10.9, 7, pace), 'Young Adult');
    // From birth: newborn 0.5 + infant 2.5 + toddler 3.5 + child 7 + teen 12 on Short with a 12-day teen.
    assert.equal(daysFromBirth('Young Adult', pace), 0.5 + 2.5 + 3.5 + 7 + 12);
    // Young adult at 25.5 days with a 12-day teen life, at 24 on plain Short.
    assert.equal(stageAtAge(25, pace), 'Teen');
    assert.equal(stageAtAge(26, pace), 'Young Adult');
    assert.equal(stageAtAge(25, 'Short'), 'Young Adult');
    assert.equal(stageAtAge(20, pace), 'Teen');
  });

  it('shows the editor’s days by them, and changes nothing without them', () => {
    const own = lifeView(malcolm, game('Short', { stageLengths: { Teen: 12 } }))!;
    assert.ok(Math.abs(own.daysToNext! - 6.55) < 1e-9);
    const plain = lifeView(malcolm, game('Short'))!;
    assert.ok(Math.abs(plain.daysToNext! - 5.05) < 1e-9);
    assert.equal(daysUntilStage('Teen', 10.9, 'Young Adult', 'Short'), daysUntilStage('Teen', 10.9, 'Young Adult', { lifespan: 'Short', days: {} }));
  });

  it('gives old age by the elder days you set', () => {
    // 7 Normal days into old age on Short (3.5 real), elders set to last 20 days.
    assert.equal(oldAgeEarliest(7, { lifespan: 'Short', days: { Elder: 20 } }), 20 - 3.5);
    assert.equal(oldAgeEarliest(7, 'Short'), 3.5);
  });
});
