import { scaleOf } from './lifeClock.ts';
import { placeInLife, type PartnerCandidate } from './partners.ts';
import { cardName } from './plan.ts';
import { fold } from './utils.ts';
import type { Edge, SaveGameInfo, SimNode } from '../types/whiteboard.ts';

/** A sim "A child together" lists as the two's child. */
export type CoChildHit = {
  id: string;
  /** How much younger than the younger of the two (gapDays is negative). */
  candidate: PartnerCandidate;
  /** Which of the two is their parent already, if one is. */
  parentOf: string | null;
  /** Which of the two they live with, if one: their household's child, likely. */
  livesWith: string | null;
};

const COUPLE_TYPES: ReadonlySet<Edge['type']> = new Set(['marriage', 'romance', 'divorced']);

/**
 * Who could be the child of `a` and `b` together, for "A child together" in
 * Connect: younger than both, with no parent but them on the board, and not
 * their child twice over already. A child of one of them comes first (the
 * other parent is the one missing), then who lives with one of them, then
 * the youngest, then A to Z. Planned
 * babies not born yet count, and so do sims who passed away: the family's
 * story keeps them. A pet's child is a pet of its kind; a sim's, a sim.
 * `cycle` says why a parent link would loop, as Connect checks it. A name
 * in `query` narrows the list; `limit` keeps the first few.
 */
export function coChildSearch(opts: {
  a: string;
  b: string;
  nodes: readonly SimNode[];
  edges: readonly Edge[];
  cycle?: (parent: string, child: string) => string | null;
  /** Planned babies not born yet: no age gap to say, and the youngest of all. */
  unborn?: ReadonlySet<string>;
  query?: string;
  game?: SaveGameInfo | null;
  limit?: number;
}): CoChildHit[] {
  const A = opts.nodes.find((n) => n.id === opts.a);
  const B = opts.nodes.find((n) => n.id === opts.b);
  if (!A || !B) return [];
  const pets = !!A.species && !!B.species;
  const lives = [placeInLife(A), placeInLife(B)];
  // The younger of the two sets how young the child must be; with an age not known, any age goes.
  const known = lives.filter((l): l is NonNullable<typeof l> => !!l);
  const mine = known.length === 2 ? known.reduce((y, l) => (l.days < y.days ? l : y)) : null;
  const pair = new Set([opts.a, opts.b]);
  const parentsOf = new Map<string, Set<string>>();
  const partners = new Set<string>();
  for (const e of opts.edges) {
    if (e.type === 'parent') {
      const set = parentsOf.get(e.b) ?? new Set<string>();
      set.add(e.a);
      parentsOf.set(e.b, set);
    } else if (COUPLE_TYPES.has(e.type)) {
      if (pair.has(e.a)) partners.add(e.b);
      if (pair.has(e.b)) partners.add(e.a);
    }
  }
  const q = fold(opts.query ?? '');
  const scale = scaleOf(opts.game?.lifespan);
  const out: (CoChildHit & { days: number; name: string })[] = [];
  for (const n of opts.nodes) {
    if (pair.has(n.id) || partners.has(n.id)) continue;
    if (pets ? n.species !== A.species : !!n.species) continue;
    const theirs = [...(parentsOf.get(n.id) ?? [])];
    if (theirs.some((p) => !pair.has(p)) || theirs.length >= 2) continue;
    if (opts.cycle && (opts.cycle(opts.a, n.id) || opts.cycle(opts.b, n.id))) continue;
    const planned = !!opts.unborn?.has(n.id);
    const life = planned ? null : placeInLife(n);
    if (mine && life && life.days >= mine.days) continue;
    const name = cardName(n);
    if (q && !fold(`${n.first} ${n.sur}`).includes(q) && !fold(name).includes(q)) continue;
    const diff = life && mine ? life.days - mine.days : 0;
    out.push({
      id: n.id,
      candidate: {
        id: n.id,
        gap: Math.abs(diff),
        gapDays: diff * scale,
        approx: !life || !mine || lives.some((l) => l?.approx) || life.approx,
        ...(n.life?.frozen && life && !life.approx ? { frozen: n.life.frozen } : {}),
        taken: false,
        ...(planned ? { unknownGap: 'Not born yet' } : {}),
      },
      parentOf: theirs[0] ?? null,
      livesWith: n.gid === A.gid ? A.id : n.gid === B.gid ? B.id : null,
      days: planned ? -1 : (life?.days ?? Number.MAX_SAFE_INTEGER),
      name,
    });
  }
  out.sort(
    (x, y) =>
      Number(!x.parentOf) - Number(!y.parentOf) ||
      Number(!x.livesWith) - Number(!y.livesWith) ||
      x.days - y.days ||
      x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }) ||
      x.id.localeCompare(y.id),
  );
  const hits = out.map(({ days: _d, name: _n, ...h }) => h);
  return opts.limit ? hits.slice(0, opts.limit) : hits;
}
