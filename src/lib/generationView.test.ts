import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CROSS_RISE, PARTNER_GAP, familyTreeOf, genRailLines, genRailShown, generationLayout, generations, hadLife } from './generationView.ts';
import { CARD_MIN_W } from './constants.ts';
import { genTreeEdges, partnerVerts } from './genTreeLines.ts';
import { hopD } from './routing.ts';
import type { Edge, SimNode } from '../types/whiteboard.ts';

const sim = (id: string, extra: Partial<SimNode> = {}): SimNode =>
  ({ id, first: id, sur: 'X', age: 'Adult', gender: 'Female', state: 'Sim', gid: 'W||X', hh: 'X', world: 'W', x: 0, y: 0, w: 200, h: 100, ...extra }) as SimNode;
/** From one partner's card to the next's: a card and the room for their ring (PARTNER_GAP). */
const PARTNERS = CARD_MIN_W + PARTNER_GAP;
const parent = (a: string, b: string, extra: Partial<Edge> = {}): Edge => ({ id: `${a}>${b}`, a, b, type: 'parent', ...extra });
const wed = (a: string, b: string, type: Edge['type'] = 'marriage'): Edge => ({ id: `${a}=${b}`, a, b, type });

type P = [number, number];
/**
 * What the tree's lines do wrong, counted: pieces that run behind another
 * sim's card, crossings between lines, and two families' bars sharing a
 * stretch. Each is 0 on a tidy tree.
 */
function lineFaults(nodes: SimNode[], edges: Edge[]) {
  const byid = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const { nodes: laid, links } = generationLayout(nodes, edges, 'sims');
  const at = Object.fromEntries(laid.map((n) => [n.id, n]));
  const data = genTreeEdges(links, at, edges, new Set(edges.map((e) => e.id)), () => true);
  const ends = (ids: string[]) => new Set(ids.flatMap((id) => edges.filter((e) => e.id === id).flatMap((e) => [e.a, e.b])));
  const paths: { pts: P[]; own: Set<string> }[] = [
    ...data.blood.map((b) => ({ pts: b.pts as P[], own: ends(b.ids) })),
    ...data.unions.map((u) => ({ pts: u.pts.split(' ').map((q) => q.split(',').map(Number) as P), own: new Set([u.a, u.b]) })),
  ];
  let behind = 0;
  for (const p of paths)
    for (let i = 1; i < p.pts.length; i++)
      for (const n of laid) {
        if (p.own.has(n.id) || !byid[n.id]) continue;
        const [a, b] = [p.pts[i - 1]!, p.pts[i]!];
        if (Math.max(a[0], b[0]) > n.x + 1 && Math.min(a[0], b[0]) < n.x + n.w - 1 && Math.max(a[1], b[1]) > n.y + 1 && Math.min(a[1], b[1]) < n.y + n.h - 1) behind++;
      }
  const segs = paths.flatMap((p, k) => p.pts.slice(1).map((b, i) => ({ a: p.pts[i]!, b, k })));
  const flat = segs.filter((s) => Math.abs(s.a[1] - s.b[1]) < 0.5 && Math.abs(s.a[0] - s.b[0]) > 0.5);
  const up = segs.filter((s) => Math.abs(s.a[0] - s.b[0]) < 0.5 && Math.abs(s.a[1] - s.b[1]) > 0.5);
  let crossings = 0;
  for (const h of flat)
    for (const v of up) {
      const [x, y] = [v.a[0], h.a[1]];
      if (h.k !== v.k && x > Math.min(h.a[0], h.b[0]) + 1 && x < Math.max(h.a[0], h.b[0]) - 1 && y > Math.min(v.a[1], v.b[1]) + 1 && y < Math.max(v.a[1], v.b[1]) - 1) crossings++;
    }
  let shared = 0;
  for (let i = 0; i < flat.length; i++)
    for (let j = i + 1; j < flat.length; j++) {
      const [a, b] = [flat[i]!, flat[j]!];
      const same = [...paths[a.k]!.own].join() === [...paths[b.k]!.own].join();
      if (!same && Math.abs(a.a[1] - b.a[1]) < 0.5 && Math.min(a.a[0], a.b[0]) < Math.max(b.a[0], b.b[0]) - 1 && Math.min(b.a[0], b.b[0]) < Math.max(a.a[0], a.b[0]) - 1) shared++;
    }
  return { behind, crossings, shared, laid: at, links, data };
}

describe('generations', () => {
  // GreatGran (passed) → Gran (passed) → Mum → Kid; Mum married In-law (no parents); a Gen 1 elder has a baby with Kid's generation.
  const nodes = [
    sim('GreatGran', { state: 'Deceased', age: 'Elder' }),
    sim('Gran', { state: 'Deceased', age: 'Elder' }),
    sim('GreatUncle', { state: 'Deceased', age: 'Elder' }),
    sim('Mum'),
    sim('InLaw'),
    sim('Kid', { age: 'Young Adult' }),
    sim('Elder', { age: 'Elder' }),
    sim('Baby', { age: 'Infant' }),
    sim('Adopted', { age: 'Child' }),
  ];
  const edges: Edge[] = [
    parent('GreatGran', 'Gran'),
    parent('GreatGran', 'GreatUncle'),
    parent('Gran', 'Mum'),
    parent('Mum', 'Kid'),
    parent('InLaw', 'Kid'),
    parent('Kid', 'Baby'),
    parent('Elder', 'Baby'),
    parent('Mum', 'Adopted', { adopted: true }),
  ];

  it('counts from the oldest in the tree: one more than the higher parent', () => {
    const g = generations(nodes, edges, 'known');
    assert.deepEqual(
      ['GreatGran', 'Gran', 'GreatUncle', 'Mum', 'InLaw', 'Kid', 'Elder', 'Baby', 'Adopted'].map((id) => g.get(id)),
      [1, 2, 2, 3, 1, 4, 1, 5, 4],
    );
  });

  it('counts from the oldest sims, names the board has no life for and their branches before Gen 1', () => {
    // Here the passed away are names only: no sim from a save, nothing the board lived with.
    const g = generations(nodes, edges, 'sims');
    assert.deepEqual(
      ['GreatGran', 'Gran', 'GreatUncle', 'Mum', 'InLaw', 'Kid', 'Elder', 'Baby', 'Adopted'].map((id) => g.get(id)),
      [-1, 0, 0, 1, 1, 2, 1, 3, 2],
    );
  });

  it('counts sims who passed away from Gen 1, the names only in the family tree above them', () => {
    // Bella and Mortimer Goth lived in the game and passed away; Cassandra, an elder, has children.
    // Mortimer's mother Cornelia is only a name in the game's family tree.
    const lived = (id: string) => `s${id}`;
    const fam = [
      sim('Cornelia', { state: 'Deceased', age: 'Unknown', treeId: '9001' }),
      sim('Mortimer', { state: 'Deceased', age: 'Elder', saveSimId: lived('M') }),
      sim('Bella', { state: 'Deceased', age: 'Elder', saveSimId: lived('B') }),
      sim('Cassandra', { age: 'Elder', saveSimId: lived('C') }),
      sim('Kid', { age: 'Young Adult', saveSimId: lived('K') }),
      sim('Baby', { age: 'Unknown', added: true }),
    ];
    const e: Edge[] = [
      parent('Cornelia', 'Mortimer'),
      parent('Mortimer', 'Cassandra'),
      parent('Bella', 'Cassandra'),
      parent('Cassandra', 'Kid'),
      parent('Kid', 'Baby'),
    ];
    const g = generations(fam, e, 'sims');
    assert.deepEqual(['Cornelia', 'Mortimer', 'Bella', 'Cassandra', 'Kid', 'Baby'].map((id) => g.get(id)), [0, 1, 1, 2, 3, 4]);
    // Counted in the tree, Cornelia is Gen 1.
    assert.equal(generations(fam, e, 'known').get('Cassandra'), 3);
  });

  it('tells a sim from a name: the save has them, or they live on the board', () => {
    assert.equal(hadLife({ state: 'Deceased', saveSimId: '1' }), true);
    assert.equal(hadLife({ state: 'Sim' }), true);
    assert.equal(hadLife({ state: 'Deceased', treeId: '7' }), false);
    assert.equal(hadLife({ state: 'Deceased' }), false);
  });

  it('lays rows top to bottom, a child under its parents and partners side by side', () => {
    const marriage: Edge = { id: 'm', a: 'Mum', b: 'InLaw', type: 'marriage' };
    const { nodes: laid, rows } = generationLayout([...nodes, sim('Rex', { species: 'Dog' })], [...edges, marriage], 'sims');
    assert.deepEqual(rows.map((r) => r.label), ['2 generations before Gen 1', 'Before Gen 1', 'Gen 1', 'Gen 2', 'Gen 3', 'Pets']);
    const at = new Map(laid.map((n) => [n.id, n]));
    assert.equal(at.get('Mum')!.y, at.get('InLaw')!.y);
    assert.equal(Math.abs(at.get('Mum')!.x - at.get('InLaw')!.x), PARTNERS);
    assert.ok(at.get('Kid')!.y > at.get('Mum')!.y);
    assert.ok(at.get('Baby')!.y > at.get('Kid')!.y);
    assert.equal(at.get('Rex')!.y, rows.at(-1)!.y);
  });

  it('keeps a family-tree parent beside their partner who is a sim, not above Gen 1', () => {
    const fam = [sim('Gran'), sim('Mum'), sim('LateDad', { state: 'Deceased' }), sim('Kid', { age: 'Child' })];
    const e: Edge[] = [parent('Gran', 'Mum'), parent('Mum', 'Kid'), parent('LateDad', 'Kid')];
    const g = generations(fam, e, 'sims');
    assert.deepEqual(['Gran', 'Mum', 'LateDad', 'Kid'].map((id) => g.get(id)), [1, 2, 2, 3]);
  });

  it('counts a family-tree son of sims from his parents, never above them', () => {
    const fam = [sim('Eleanor', { age: 'Elder' }), sim('Ekram', { age: 'Elder' }), sim('LateSon', { state: 'Deceased' }), sim('Rohan', { age: 'Teen' })];
    const e: Edge[] = [parent('Eleanor', 'LateSon'), parent('Ekram', 'LateSon'), parent('LateSon', 'Rohan')];
    const g = generations(fam, e, 'sims');
    assert.deepEqual(['Eleanor', 'Ekram', 'LateSon', 'Rohan'].map((id) => g.get(id)), [1, 1, 2, 3]);
  });

  it('keeps each family together and puts sims with no family in a grid of their own', () => {
    const fam = [sim('A'), sim('B'), sim('C', { age: 'Child' }), sim('Lone', { x: 5 }), sim('D'), sim('E', { age: 'Child' })];
    const e: Edge[] = [parent('A', 'C'), parent('B', 'C'), parent('D', 'E')];
    const { nodes: laid, rows } = generationLayout(fam, e, 'known');
    const at = new Map(laid.map((n) => [n.id, n]));
    // The bigger family first, the smaller beside it on the same shelf, its rows shared.
    assert.ok(at.get('D')!.x > at.get('B')!.x);
    assert.equal(at.get('D')!.y, at.get('A')!.y);
    assert.equal(at.get('E')!.y, at.get('C')!.y);
    assert.deepEqual(rows.map((r) => `${r.label} ${r.count}`), ['Gen 1 3', 'Gen 2 2', 'Gen 1, families of one 1']);
    assert.ok(at.get('Lone')!.y > at.get('E')!.y);
  });

  it('puts every family on the same rows, one row per generation', () => {
    const fam = [sim('A'), sim('B', { age: 'Child' }), sim('C', { age: 'Child' }), sim('D'), sim('E', { age: 'Child' })];
    const e: Edge[] = [parent('A', 'B'), parent('A', 'C'), parent('D', 'E')];
    const { rows } = generationLayout(fam, e, 'known');
    assert.deepEqual(rows.map((r) => r.label), ['Gen 1', 'Gen 2']);
  });

  it('finds a family tree: blood, adopted and married in, not the in-laws’ own parents', () => {
    const e: Edge[] = [
      parent('Gran', 'Mum'),
      parent('Gran', 'Aunt'),
      parent('Aunt', 'Cousin'),
      parent('Mum', 'Kid'),
      parent('Dad', 'Kid'),
      parent('DadsMum', 'Dad'),
      parent('Mum', 'Adopted', { adopted: true }),
      { id: 'w', a: 'Kid', b: 'Spouse', type: 'marriage' },
      parent('SpousesDad', 'Spouse'),
    ];
    const tree = familyTreeOf('Kid', e);
    assert.deepEqual([...tree].sort(), ['Adopted', 'Aunt', 'Cousin', 'Dad', 'DadsMum', 'Gran', 'Kid', 'Mum', 'Spouse'].sort());
    // Laid out alone: only the tree's sims move; the rest keep their places.
    const all = ['Gran', 'Mum', 'Aunt', 'Cousin', 'Kid', 'Dad', 'DadsMum', 'Adopted', 'Spouse', 'SpousesDad'].map((id) => sim(id, { x: 9999 }));
    const { nodes: laid } = generationLayout(all, e, 'known', tree);
    assert.equal(laid.find((n) => n.id === 'SpousesDad')!.x, 9999);
    assert.equal(laid.length, all.length);
  });

  it('keeps a married-in partner in their own row beside their partner, their line meeting both at the sides (user, Dec 1)', () => {
    // Arnessa → Hector; Hector marries Hilary (no parents: Gen 1); their children Greta and Jace; Tybalt's two beside them.
    const fam = ['Arnessa', 'Hector', 'Hilary', 'Greta', 'Jace', 'Tybalt', 'Beatrice', 'Celeste'].map((id) => sim(id));
    const e = [parent('Arnessa', 'Hector'), wed('Hector', 'Hilary'), parent('Hector', 'Greta'), parent('Hilary', 'Greta'), parent('Hector', 'Jace'), parent('Hilary', 'Jace'), parent('Tybalt', 'Beatrice'), parent('Tybalt', 'Celeste')];
    const { behind, crossings, shared, laid, data } = lineFaults(fam, e);
    assert.equal(laid.Hilary!.y, laid.Arnessa!.y, 'Hilary stays in Gen 1');
    assert.ok(laid.Hector!.y > laid.Hilary!.y);
    assert.equal(Math.abs(laid.Hilary!.x - laid.Hector!.x), PARTNERS, 'in the column next to Hector');
    // Out of Hilary's side, down beside her, and into Hector's side: into neither card's foot.
    const pts = data.unions.find((u) => u.a === 'Hector' && u.b === 'Hilary')!.pts.split(' ').map((q) => q.split(',').map(Number) as P);
    const [first, last] = [pts[0]!, pts[pts.length - 1]!];
    const [lower, upper] = Math.abs(first[1] - (laid.Hector!.y + laid.Hector!.h / 2)) < 0.5 ? [first, last] : [last, first];
    const left = laid.Hector!.x < laid.Hilary!.x;
    assert.deepEqual(lower, [left ? laid.Hector!.x + laid.Hector!.w : laid.Hector!.x, laid.Hector!.y + laid.Hector!.h / 2], 'into Hector’s side');
    assert.deepEqual(upper, [left ? laid.Hilary!.x : laid.Hilary!.x + laid.Hilary!.w, laid.Hilary!.y + laid.Hilary!.h / 2], 'into Hilary’s side');
    assert.ok(!pts.some(([, y]) => Math.abs(y - (laid.Hilary!.y + laid.Hilary!.h)) < 0.5), 'never into the foot of her card');
    // Their children centred under the badge, midway along the stretch into Hector's side.
    const x = left ? laid.Hilary!.x - CROSS_RISE : laid.Hilary!.x + 200 + CROSS_RISE;
    const ring = ((left ? laid.Hector!.x + 200 : laid.Hector!.x) + x) / 2;
    assert.ok(Math.abs((laid.Greta!.x + laid.Jace!.x) / 2 + 100 - ring) < 1, `children under the ring at ${ring}`);
    assert.deepEqual({ behind, crossings, shared }, { behind: 0, crossings: 0, shared: 0 });
  });

  it('puts a child whose partner stands in the parents’ row at the end of the siblings, the partner outside', () => {
    // Minerva → Gemma, Darrel; Darrel's girlfriend Emilia has no parents here: Gen 1, beside Minerva's row.
    const fam = [sim('Minerva', { age: 'Elder' }), sim('Darrel', { age: 'Young Adult' }), sim('Gemma', { age: 'Teen' }), sim('Kit', { age: 'Child' }), sim('Emilia', { age: 'Young Adult' })];
    const e = [parent('Minerva', 'Darrel'), parent('Minerva', 'Gemma'), parent('Minerva', 'Kit'), wed('Darrel', 'Emilia', 'romance')];
    const { behind, crossings, shared, laid } = lineFaults(fam, e);
    assert.equal(laid.Emilia!.y, laid.Minerva!.y);
    assert.ok(laid.Darrel!.x > laid.Gemma!.x && laid.Darrel!.x > laid.Kit!.x, 'Darrel at the end');
    assert.ok(laid.Emilia!.x > laid.Darrel!.x, 'Emilia on the outer side');
    assert.deepEqual({ behind, crossings, shared }, { behind: 0, crossings: 0, shared: 0 });
  });

  it('stands the parents of a sim who married in right over them, their line dropping straight in', () => {
    // Eric's mother Vivian; Alice's father Dennis; Eric and Alice married, their child named Lewis.
    const fam = [sim('Vivian', { sur: 'Lewis', age: 'Elder' }), sim('Eric', { sur: 'Lewis' }), sim('Dennis', { sur: 'Kim', age: 'Elder' }), sim('Alice', { sur: 'Kim' }), sim('Olivia', { sur: 'Lewis', age: 'Child' })];
    const e = [parent('Vivian', 'Eric'), parent('Dennis', 'Alice'), wed('Eric', 'Alice'), parent('Eric', 'Olivia'), parent('Alice', 'Olivia')];
    const { behind, crossings, shared, laid, links, data } = lineFaults(fam, e);
    assert.equal(Math.abs(laid.Alice!.x - laid.Eric!.x), PARTNERS, 'Alice beside Eric');
    assert.equal(laid.Dennis!.x, laid.Alice!.x, 'Dennis right over Alice');
    assert.ok(laid.Dennis!.y < laid.Alice!.y);
    assert.deepEqual(links.families.find((f) => f.parents.includes('Dennis'))!.kids, ['Alice']);
    assert.ok(links.drawn.has('Dennis>Alice'), 'Dennis’s line is the tree’s own');
    assert.equal(data.blood.filter((b) => b.ids.includes('Dennis>Alice')).length > 0, true);
    assert.deepEqual({ behind, crossings, shared }, { behind: 0, crossings: 0, shared: 0 });
  });

  it('leaves the line to a child of partners who don’t stand side by side to their badge (user, Nov 29)', () => {
    // Mortimer stands with his wife Bella; his secret lover Beatrice with her husband Alexander, his son.
    // Their child Kid carries Beatrice's name: no line of its own from either parent's card.
    const fam = [
      sim('Mortimer', { sur: 'Goth' }),
      sim('Bella', { sur: 'Goth' }),
      sim('Alexander', { sur: 'Goth' }),
      sim('Tybalt', { sur: 'Capp', age: 'Elder' }),
      sim('Beatrice', { sur: 'Capp' }),
      sim('Kid', { sur: 'Capp', age: 'Child' }),
    ];
    const secret: Edge = { id: 'Mortimer~Beatrice', a: 'Mortimer', b: 'Beatrice', type: 'romance', secret: true };
    const e = [
      wed('Mortimer', 'Bella'),
      parent('Mortimer', 'Alexander'),
      parent('Bella', 'Alexander'),
      parent('Tybalt', 'Beatrice'),
      wed('Alexander', 'Beatrice'),
      secret,
      parent('Mortimer', 'Kid'),
      parent('Beatrice', 'Kid'),
    ];
    const { links } = lineFaults(fam, e);
    assert.ok(!links.couples.some((c) => c.edgeIds.includes(secret.id)), 'the secret lovers don’t stand side by side');
    assert.ok(!links.drawn.has(secret.id) && !links.drawn.has('Mortimer>Kid') && !links.drawn.has('Beatrice>Kid'), 'drawn the usual way, from the badge');
    assert.ok(!links.families.some((f) => f.kids.includes('Kid')), 'no line of the tree’s own into Kid');
    // A child of the couple side by side keeps the tree's line.
    assert.ok(links.drawn.has('Mortimer>Alexander') && links.drawn.has('Bella>Alexander'));
  });

  it('moves the parents’ family out where it can’t stand right over them, its line reaching over through empty room', () => {
    // Thiago's sister Sofia can't stand over the bar to Cordelia V's and Thiago's three children: the Abrantes move out.
    const fam = [
      sim('Cordelia IV', { sur: 'Thebe' }),
      sim('Cordelia V', { sur: 'Thebe' }),
      sim('Ermelinda', { sur: 'Abrantes' }),
      sim('Sofia', { sur: 'Abrantes' }),
      sim('Thiago', { sur: 'Abrantes' }),
      ...['K1', 'K2', 'K3'].map((id) => sim(id, { sur: 'Thebe', age: 'Child' })),
    ];
    const e = [
      parent('Cordelia IV', 'Cordelia V'),
      parent('Ermelinda', 'Sofia'),
      parent('Ermelinda', 'Thiago'),
      wed('Cordelia V', 'Thiago'),
      ...['K1', 'K2', 'K3'].flatMap((k) => [parent('Cordelia V', k), parent('Thiago', k)]),
    ];
    const { behind, crossings, shared, laid, links } = lineFaults(fam, e);
    assert.equal(Math.abs(laid.Thiago!.x - laid['Cordelia V']!.x), PARTNERS, 'Thiago stands beside Cordelia V');
    assert.deepEqual(links.families.find((f) => f.parents.includes('Ermelinda'))!.kids.sort(), ['Sofia', 'Thiago']);
    assert.ok(laid.Sofia!.x > Math.max(...['K1', 'K2', 'K3'].map((k) => laid[k]!.x)) - 240, 'Sofia clear of the children’s bar');
    assert.ok(e.filter((x) => x.type === 'parent').every((x) => links.drawn.has(x.id)), 'every parent line is the tree’s own');
    assert.deepEqual({ behind, crossings, shared }, { behind: 0, crossings: 0, shared: 0 });
  });

  it('stands a secret parent’s partner in the child beside them, so the child hangs from the line between them', () => {
    // Afua's mother Aghata (her own mother Ekene here) and her secret father Adekoya, married to Imani, with their son Jawara.
    const fam = [
      sim('Ekene', { sur: 'Ananou', age: 'Elder' }),
      sim('Aghata', { sur: 'Ananou', state: 'Deceased' }),
      sim('Ade', { sur: 'Darong', age: 'Elder' }),
      sim('Adekoya', { sur: 'Darong' }),
      sim('Imani', { sur: 'Darong' }),
      sim('Jawara', { sur: 'Darong', age: 'Young Adult' }),
      sim('Afua', { sur: 'Ananou', age: 'Child' }),
    ];
    const e = [
      parent('Ekene', 'Aghata'),
      parent('Ade', 'Adekoya'),
      wed('Adekoya', 'Imani'),
      parent('Adekoya', 'Jawara'),
      parent('Imani', 'Jawara'),
      parent('Aghata', 'Afua'),
      parent('Adekoya', 'Afua', { secret: true }),
    ];
    const { behind, crossings, shared, laid, links } = lineFaults(fam, e);
    assert.equal(Math.abs(laid.Aghata!.x - laid.Adekoya!.x), PARTNERS, 'Aghata beside Adekoya');
    assert.ok(links.families.some((f) => f.parents.length === 2 && f.parents.includes('Aghata') && f.parents.includes('Adekoya') && f.kids.includes('Afua')));
    assert.ok(e.filter((x) => x.type === 'parent').every((x) => links.drawn.has(x.id)), 'every parent line is the tree’s own');
    assert.deepEqual({ behind, crossings, shared }, { behind: 0, crossings: 0, shared: 0 });
  });

  it('stands co-parents with no partner link side by side, and a sim between two partners', () => {
    const fam = ['Ann', 'Bo', 'Cy', 'Ex', 'K1', 'K2', 'K3'].map((id) => sim(id, id.startsWith('K') ? { age: 'Child' } : {}));
    // Ann's child with Bo (no partner link), then with her husband Cy; Cy's ex Ex has K3 with him.
    const e = [parent('Ann', 'K1'), parent('Bo', 'K1'), wed('Ann', 'Cy'), parent('Ann', 'K2'), parent('Cy', 'K2'), wed('Cy', 'Ex', 'divorced'), parent('Cy', 'K3'), parent('Ex', 'K3')];
    const { behind, crossings, shared, laid } = lineFaults(fam, e);
    assert.equal(Math.abs(laid.Ann!.x - laid.Bo!.x), PARTNERS);
    assert.equal(Math.abs(laid.Cy!.x - laid.Ex!.x), PARTNERS);
    assert.equal(Math.abs(laid.Ann!.x - laid.Cy!.x), PARTNERS);
    assert.deepEqual({ behind, crossings, shared }, { behind: 0, crossings: 0, shared: 0 });
  });

  it('hangs both children from their parents’ badge when two families marry across both ways', () => {
    // The Romeos’ son marries a Le Chien daughter (their kids are Romeos), and their daughter a Le Chien son (Le Chiens).
    // Yuki has an older sister, Candy, whose husband Gunther has his mother Mila on the board.
    const fam = [
      sim('Gran', { sur: 'Behr', age: 'Elder', state: 'Deceased' }),
      sim('Candy', { sur: 'Behr' }),
      sim('Gunther', { sur: 'Munch', age: 'Young Adult' }),
      sim('Mila', { sur: 'Munch', age: 'Elder' }),
      sim('Wolfgang', { sur: 'Munch', age: 'Teen' }),
      sim('Lucas', { sur: 'Munch', age: 'Child' }),
      ...['B1', 'B2'].map((id) => sim(id, { sur: 'Behr', age: 'Child' })),
      sim('Yuki', { sur: 'Behr', age: 'Young Adult' }),
      sim('Joaquin', { sur: 'LeChien' }),
      sim('Dominic', { sur: 'Fyres', age: 'Elder' }),
      sim('Moira', { sur: 'Fyres', age: 'Elder' }),
      sim('Siobhan', { sur: 'Fyres' }),
      sim('Sergio', { sur: 'Romeo' }),
      ...['R1', 'R2'].map((id) => sim(id, { sur: 'Romeo', age: 'Young Adult' })),
      ...['L1', 'L2'].map((id) => sim(id, { sur: 'LeChien', age: 'Young Adult' })),
      ...['R3', 'R4'].map((id) => sim(id, { sur: 'Romeo', age: 'Child' })),
      ...['L3', 'L4'].map((id) => sim(id, { sur: 'LeChien', age: 'Child' })),
    ];
    const e = [
      parent('Mila', 'Gunther'),
      parent('Mila', 'Wolfgang'),
      parent('Mila', 'Lucas'),
      parent('Gran', 'Candy'),
      parent('Gran', 'Yuki'),
      wed('Candy', 'Gunther'),
      ...['B1', 'B2'].flatMap((k) => [parent('Candy', k), parent('Gunther', k)]),
      wed('Yuki', 'Joaquin'),
      wed('Dominic', 'Moira'),
      parent('Dominic', 'Siobhan'),
      parent('Moira', 'Siobhan'),
      wed('Siobhan', 'Sergio'),
      ...['R1', 'R2'].flatMap((k) => [parent('Siobhan', k), parent('Sergio', k)]),
      ...['L1', 'L2'].flatMap((k) => [parent('Yuki', k), parent('Joaquin', k)]),
      wed('R1', 'L2'),
      wed('L1', 'R2'),
      ...['R3', 'R4'].flatMap((k) => [parent('R1', k), parent('L2', k)]),
      ...['L3', 'L4'].flatMap((k) => [parent('L1', k), parent('R2', k)]),
    ];
    for (const mode of ['sims', 'known'] as const) {
      const { links, nodes } = generationLayout(fam, e, mode);
      const at = Object.fromEntries(nodes.map((n) => [n.id, n.x]));
      // Each couple stands under the parents whose name their children carry: the Behrs standing over
      // the Le Chien daughter turn Yuki toward her, Candy’s family outward, never between the Romeos’
      // son and his parents.
      assert.ok(Math.abs(at.R1! - (at.Siobhan! + at.Sergio!) / 2) <= 1.5 * 240, `${mode}: R1 under Siobhan and Sergio`);
      assert.ok(Math.abs(at.L1! - (at.Yuki! + at.Joaquin!) / 2) <= 1.5 * 240, `${mode}: L1 under Yuki and Joaquin`);
      assert.deepEqual(links.families.find((f) => f.parents.includes('Siobhan'))!.kids.sort(), ['R1', 'R2'], mode);
      assert.deepEqual(links.families.find((f) => f.parents.includes('Yuki'))!.kids.sort(), ['L1', 'L2'], mode);
      // Every parent line is the tree’s own: none routed again from each parent’s card.
      assert.ok(e.filter((x) => x.type === 'parent').every((x) => links.drawn.has(x.id)), mode);
    }
  });

  it('stands a couple with the other family when theirs can’t stand over the one who married in', () => {
    // Celeste Capp marries Enzo Alto; their children are Altos. The Capps already stand over
    // Juliette, who married into the Montys, so they can't stand over Celeste with the Altos too.
    const lived = (id: string, extra: Partial<SimNode> = {}) => sim(id, { saveSimId: `s${id}`, ...extra });
    const name = (id: string, sur: string) => sim(id, { sur, state: 'Deceased', age: 'Unknown', treeId: `t${id}` });
    const fam: SimNode[] = [name('Cordelia', 'Capp'), name('Caliban', 'Capp'), name('UnknownAlto', 'Alto'), name('Bert', 'Alto')];
    const e: Edge[] = [wed('Cordelia', 'Caliban')];
    for (const k of ['A', 'B', 'D']) {
      fam.push(lived(k, { sur: 'Capp', age: 'Elder' }), lived(`${k}w`, { sur: `Other${k}` }), lived(`${k}1`, { sur: 'Capp', age: 'Young Adult' }), lived(`${k}2`, { sur: 'Capp', age: 'Young Adult' }));
      e.push(parent('Cordelia', k), parent('Caliban', k), wed(k, `${k}w`), parent(k, `${k}1`), parent(`${k}w`, `${k}1`), parent(k, `${k}2`), parent(`${k}w`, `${k}2`));
    }
    fam.push(lived('Tybalt', { sur: 'Capp' }), lived('Celeste', { sur: 'Capp', age: 'Young Adult' }), lived('Virgilio', { sur: 'Capp', age: 'Young Adult' }));
    e.push(parent('Cordelia', 'Tybalt'), parent('Caliban', 'Tybalt'), parent('Tybalt', 'Celeste'), parent('Tybalt', 'Virgilio'));
    fam.push(lived('Enzo', { sur: 'Alto' }), lived('Nick', { sur: 'Alto' }), sim('Alto1', { sur: 'Alto', age: 'Unknown', added: true }), sim('Alto2', { sur: 'Alto', age: 'Unknown', added: true }));
    e.push(parent('UnknownAlto', 'Bert'), parent('UnknownAlto', 'Nick'), parent('Bert', 'Enzo'), wed('Enzo', 'Celeste'));
    e.push(parent('Enzo', 'Alto1'), parent('Celeste', 'Alto1'), parent('Enzo', 'Alto2'), parent('Celeste', 'Alto2'));
    fam.push(lived('MontyDad', { sur: 'Monty', age: 'Elder' }), lived('Romeo', { sur: 'Monty' }), lived('Juliette', { sur: 'Capp' }), lived('Dante', { sur: 'Monty', age: 'Teen' }));
    e.push(parent('Cordelia', 'Juliette'), parent('Caliban', 'Juliette'), parent('MontyDad', 'Romeo'), wed('Romeo', 'Juliette'), parent('Romeo', 'Dante'), parent('Juliette', 'Dante'));
    const { nodes } = generationLayout(fam, e, 'sims');
    const at = Object.fromEntries(nodes.map((n) => [n.id, n.x / 240]));
    // Celeste stands among her brothers and sisters under Tybalt, Enzo beside her, his Altos over him.
    assert.ok(Math.abs(at.Celeste! - at.Tybalt!) <= 1, `Celeste ${at.Celeste} under Tybalt ${at.Tybalt}`);
    assert.equal(Math.abs(at.Enzo! - at.Celeste!), PARTNERS / 240);
    assert.ok(Math.abs(at.Enzo! - at.Bert!) <= 1, `Enzo ${at.Enzo} under Bert ${at.Bert}`);
  });

  it('draws arrowheads as on the household board, and no household dashes, by generation', () => {
    const fam = [sim('A'), sim('B', { gid: 'W||Y' }), sim('C', { age: 'Child', gid: 'W||Z' })];
    const { data, laid } = lineFaults(fam, [wed('A', 'B'), parent('A', 'C'), parent('B', 'C')]);
    assert.ok(data.blood.every((b) => !b.cross));
    assert.ok(data.unions.every((u) => !u.cross));
    assert.equal(data.unions.length, 1);
    // Into each partner's card, sideways.
    assert.deepEqual(data.unions[0]!.arrows!.map((a) => a.dir).sort(), [[-1, 0], [1, 0]]);
    const arrows = data.blood.flatMap((b) => b.arrows ?? []);
    const c = laid.C!;
    // Out of the couple's badge, and into the child's card, both pointing down.
    assert.equal(arrows.length, 2);
    assert.ok(arrows.every((a) => a.dir[0] === 0 && a.dir[1] === 1));
    assert.ok(arrows.some((a) => a.tip[0] === c.x + c.w / 2 && a.tip[1] === c.y));
  });

  it('names each row for the column on the left, in full and short, and hides it when rows are too close', () => {
    assert.deepEqual(genRailLines({ gen: 2, kind: 'gen' }), { lines: ['Gen 2'], short: 'Gen 2' });
    assert.deepEqual(genRailLines({ gen: 0, kind: 'gen' }).lines, ['Before Gen 1']);
    assert.deepEqual(genRailLines({ gen: -3, kind: 'gen' }), { lines: ['4 generations', 'before Gen 1'], short: '4 before Gen 1' });
    assert.deepEqual(genRailLines({ gen: 1, kind: 'alone' }).lines, ['Gen 1,', 'families of one']);
    const { rows } = generationLayout([sim('A'), sim('B', { age: 'Child' })], [parent('A', 'B')], 'known');
    assert.ok(rows.every((r) => r.h === 100));
    assert.ok(genRailShown(0.5) && !genRailShown(0.05));
  });

  it('keeps a man’s children under him and their mothers when a lover’s partner brings a big family (user, Dec 1)', () => {
    // Thorne, married to Octavia, has secret lovers Venessa and Judith; Judith also has a planned baby with
    // Tybalt, whose family (his grandparents' four children in the row Thorne's children stand in) is big.
    const fam = [
      sim('Octavia', { sur: 'Moon' }),
      sim('Thorne', { sur: 'Bailey', gender: 'Male' }),
      sim('Venessa', { sur: 'Jeong' }),
      sim('Judith', { sur: 'Ward' }),
      sim('Orange', { sur: 'Bailey-Moon', age: 'Child' }),
      sim('Moon', { sur: 'Moon', age: 'Child' }),
      sim('Bailey', { sur: 'Bailey', age: 'Child' }),
      sim('W1', { sur: 'Ward', age: 'Child' }),
      sim('W2', { sur: 'Ward', age: 'Child' }),
      sim('Ana', { sur: 'Capp', age: 'Elder' }),
      sim('Ben', { sur: 'Capp', age: 'Elder', gender: 'Male' }),
      ...['C1', 'C2', 'C3', 'C4'].map((id) => sim(id, { sur: 'Capp' })),
      sim('X', { sur: 'Capp' }),
      sim('Tybalt', { sur: 'Capp', gender: 'Male' }),
      sim('T2', { sur: 'Capp' }),
      sim('T3', { sur: 'Capp' }),
    ];
    const e = [
      wed('Thorne', 'Octavia'),
      parent('Thorne', 'Orange'),
      parent('Octavia', 'Orange'),
      parent('Thorne', 'Moon'),
      parent('Octavia', 'Moon'),
      { ...wed('Thorne', 'Venessa', 'romance'), secret: true },
      parent('Thorne', 'Bailey'),
      parent('Venessa', 'Bailey'),
      { ...wed('Judith', 'Thorne', 'romance'), secret: true },
      parent('Judith', 'W1'),
      parent('Thorne', 'W1'),
      wed('Judith', 'Tybalt', 'romance'),
      parent('Judith', 'W2'),
      parent('Tybalt', 'W2'),
      wed('Ana', 'Ben'),
      ...['C1', 'C2', 'C3', 'C4'].flatMap((k) => [parent('Ana', k), parent('Ben', k)]),
      wed('C1', 'X'),
      ...['Tybalt', 'T2', 'T3'].flatMap((k) => [parent('C1', k), parent('X', k)]),
    ];
    const { nodes } = generationLayout(fam, e, 'known');
    const at = Object.fromEntries(nodes.map((n) => [n.id, n]));
    const under = (kid: string, ps: string[]) => Math.abs(at[kid]!.x - ps.reduce((s, p) => s + at[p]!.x, 0) / ps.length);
    for (const [kid, ps] of [['Orange', ['Thorne', 'Octavia']], ['Moon', ['Thorne', 'Octavia']], ['Bailey', ['Thorne', 'Venessa']], ['W1', ['Judith', 'Thorne']]] as const) {
      assert.ok(under(kid, [...ps]) <= 2 * 240, `${kid} near their parents, ${Math.round(under(kid, [...ps]))}px off`);
    }
    assert.equal(Math.abs(at.Thorne!.x - at.Octavia!.x), PARTNERS, 'Thorne beside Octavia, room for their ring');
  });

  it('hops a family’s bar over a partner’s long line where, by the oldest known, it has to cross one', () => {
    // A wife who married in stands in Gen 1, her line coming down from her card into her husband's side two rows below.
    const unions = [{ edgeId: 'w', type: 'marriage' as const, a: 'Kid', b: 'Wife', pts: '300,550 440,550 440,100', rx: 370, ry: 550, isUser: false }];
    const verts = partnerVerts(unions);
    assert.deepEqual(verts, [{ x: 440, y1: 100, y2: 550, pi: -1 }]);
    // Gran's bar, in the gap under Gen 1, crosses it: it hops there, and only there.
    const bar: [number, number][] = [
      [200, 175],
      [700, 175],
    ];
    assert.equal((hopD(bar, verts, 0).match(/ A 5 5 /g) ?? []).length, 1);
    assert.equal(hopD([[200, 600], [700, 600]], verts, 0).includes(' A '), false, 'no hop where the line does not run');
  });
});

