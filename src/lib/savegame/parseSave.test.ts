import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { freeLotsIn, householdLots, lotPick, saveLotCatalog, worldOfLotHashes } from '../places.ts';
import { moveDestination } from '../householdMove.ts';
import { readDbpf, SAVE_GAME_DATA_TYPE } from './dbpf.ts';
import { mergeSaveIntoBoard } from './mergeSave.ts';
import { genderFromPronouns, inferTreeDeaths, pairTagsFromBits, parseSaveGame, readableHouseholdName } from './parseSave.ts';
import { decodeFields, utf8 } from './protobuf.ts';
import { refpackDecompress } from './refpack.ts';

const LOCAL_SAVE =
  '/Users/kemi/Documents/Electronic Arts/The Sims 4/saves/Slot_0000000a.save';

function concat(...parts: Uint8Array[]): Uint8Array {
  const n = parts.reduce((s, p) => s + p.byteLength, 0);
  const out = new Uint8Array(n);
  let i = 0;
  for (const p of parts) {
    out.set(p, i);
    i += p.byteLength;
  }
  return out;
}

function encodeVarint(n: number | bigint): Uint8Array {
  let x = BigInt(n);
  const bytes: number[] = [];
  while (x >= 0x80n) {
    bytes.push(Number((x & 0x7fn) | 0x80n));
    x >>= 7n;
  }
  bytes.push(Number(x));
  return Uint8Array.from(bytes);
}

function encodeKey(field: number, wire: number): Uint8Array {
  return encodeVarint((field << 3) | wire);
}

function encodeVarintField(field: number, n: number | bigint): Uint8Array {
  return concat(encodeKey(field, 0), encodeVarint(n));
}

function encodeBytes(field: number, data: Uint8Array): Uint8Array {
  return concat(encodeKey(field, 2), encodeVarint(data.byteLength), data);
}

function encodeString(field: number, s: string): Uint8Array {
  return encodeBytes(field, new TextEncoder().encode(s));
}

function refpackCompress(data: Uint8Array): Uint8Array {
  const size = data.byteLength;
  const chunks: number[] = [
    0x10,
    0xfb,
    (size >> 16) & 0xff,
    (size >> 8) & 0xff,
    size & 0xff,
  ];
  let i = 0;
  while (i < size) {
    const left = size - i;
    if (left >= 4) {
      const n = Math.min(112, Math.floor(left / 4) * 4);
      chunks.push(0xe0 | ((n - 4) >> 2));
      for (let j = 0; j < n; j++) chunks.push(data[i++]!);
    } else {
      chunks.push(0xfc | left);
      for (let j = 0; j < left; j++) chunks.push(data[i++]!);
    }
  }
  if (size === 0 || size % 4 === 0) chunks.push(0xfc);
  return Uint8Array.from(chunks);
}

/**
 * One-resource DBPF. `compactGroup` writes the index the way late-2026 saves
 * do: flags 0x2 and the shared group once, then 28-byte entries without it.
 */
function wrapDbpf(payload: Uint8Array, compactGroup = false): Uint8Array {
  const headerSize = 96;
  const indexSize = compactGroup ? 4 + 4 + 28 : 4 + 32;
  const indexOff = headerSize + payload.byteLength;
  const buf = new Uint8Array(indexOff + indexSize);
  const view = new DataView(buf.buffer);
  buf[0] = 0x44;
  buf[1] = 0x42;
  buf[2] = 0x50;
  buf[3] = 0x46;
  view.setUint32(4, 2, true);
  view.setUint32(8, 1, true);
  view.setUint32(0x24, 1, true);
  view.setUint32(0x2c, indexSize, true);
  view.setUint32(0x40, indexOff, true);
  buf.set(payload, headerSize);
  let at = indexOff;
  const put = (v: number) => {
    view.setUint32(at, v, true);
    at += 4;
  };
  put(compactGroup ? 0x2 : 0); // index flags
  if (compactGroup) put(0); // the shared group
  put(SAVE_GAME_DATA_TYPE);
  if (!compactGroup) put(0); // group
  put(0); // instance high
  put(1); // instance low
  put(headerSize); // offset
  put(payload.byteLength); // file size
  put(payload.byteLength); // memory size
  put(0); // compression code + committed
  return buf;
}

function simBlob(opts: {
  id: number;
  householdId: number;
  /** Lot the sim stood on when the game saved; home unless given. */
  zone?: number;
  /** Creation source, as the game writes it ("filter: filter_Walkby_Scout"). */
  source?: string;
  first: string;
  last: string;
  household: string;
  gender: number;
  age: number;
  /** The game's Species value; humans leave it out. */
  species?: number;
  /** Ticks since birth (gameplay field 16). */
  alive?: number;
  /** Days into the life stage (field 13, a float). */
  stageDays?: number;
  /** Pronouns set in Create a Sim, subject to reflexive (field 69). */
  pronouns?: string[];
  /** More fields as the game writes them (trackers, aspiration). */
  extra?: Uint8Array[];
}): Uint8Array {
  const play = concat(
    ...(opts.alive !== undefined ? [encodeVarintField(16, opts.alive)] : []),
    ...(opts.source ? [encodeString(17, opts.source)] : []),
  );
  return concat(
    encodeVarintField(1, opts.id),
    encodeVarintField(2, opts.zone ?? 0),
    encodeVarintField(4, opts.householdId),
    encodeString(5, opts.first),
    encodeString(6, opts.last),
    encodeVarintField(7, opts.gender),
    encodeVarintField(8, opts.age),
    ...(opts.stageDays !== undefined ? [encodeFloat(13, opts.stageDays)] : []),
    encodeString(22, opts.household),
    ...(play.byteLength ? [encodeBytes(47, play)] : []),
    ...(opts.species ? [encodeVarintField(60, opts.species)] : []),
    ...(opts.pronouns
      ? [
          encodeBytes(
            69,
            concat(...opts.pronouns.map((w, i) => encodeBytes(1, concat(encodeVarintField(1, i + 1), encodeString(2, w))))),
          ),
        ]
      : []),
    ...(opts.extra ?? []),
  );
}

function encodeFloat(field: number, x: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setFloat32(0, x, true);
  return concat(encodeKey(field, 5), bytes);
}

/** A save of the given top-level records (sims are field 6, the slot 2). */
function saveOf(...records: Uint8Array[]): Uint8Array {
  return wrapDbpf(refpackCompress(concat(...records)));
}

function treeEdge(a: number, b: number, kind: number): Uint8Array {
  return encodeBytes(
    4,
    concat(
      encodeVarintField(1, a),
      encodeVarintField(2, b),
      encodeVarintField(3, kind),
    ),
  );
}

function treeNode(self: number, ...edges: Uint8Array[]): Uint8Array {
  return encodeBytes(1, concat(encodeVarintField(1, self), ...edges));
}

/** Tiny DBPF + RefPack + protobuf save: two spouses and one child. */
function tinySave(
  compactGroup = false,
  moreTree: Uint8Array[] = [],
  /** More gameplay fields, beside the family tree (62). */
  moreGameplay: Uint8Array[] = [],
): Uint8Array {
  const bob = simBlob({
    id: 1,
    householdId: 10,
    first: 'Bob',
    last: 'Pancakes',
    household: 'Pancakes',
    gender: 4096,
    age: 32,
  });
  const eliza = simBlob({
    id: 2,
    householdId: 10,
    first: 'Eliza',
    // The game keeps stray spaces in names now and then.
    last: 'Pancakes ',
    household: 'Pancakes',
    gender: 8192,
    age: 32,
  });
  const iggy = simBlob({
    id: 3,
    householdId: 10,
    first: 'Iggy',
    last: 'Pancakes',
    household: 'Pancakes',
    gender: 4096,
    age: 4,
  });
  const graph = concat(
    treeNode(1, treeEdge(1, 2, 4), treeEdge(1, 3, 1)),
    treeNode(2, treeEdge(2, 1, 4), treeEdge(2, 3, 1)),
    treeNode(3),
    ...moreTree,
  );
  const tree = encodeBytes(62, encodeBytes(1, graph));
  const gameplay = encodeBytes(8, concat(tree, ...moreGameplay));
  const slot = encodeBytes(2, gameplay);
  const data = concat(
    encodeBytes(6, bob),
    encodeBytes(6, eliza),
    encodeBytes(6, iggy),
    slot,
  );
  return wrapDbpf(refpackCompress(data), compactGroup);
}

/** Packed repeated varint field (how the game stores relationship bits). */
function encodePacked(field: number, values: (number | bigint)[]): Uint8Array {
  return encodeBytes(field, concat(...values.map(encodeVarint)));
}

/** One relationship record: shared bits, then each side's one-way bits. */
function relRecord(
  a: number,
  b: number,
  shared: number[],
  aAboutB: number[] = [],
  bAboutA: number[] = [],
): Uint8Array {
  return encodeBytes(
    1,
    concat(
      encodeVarintField(1, a),
      encodeVarintField(2, b),
      encodeBytes(3, encodePacked(1, shared)),
      encodeBytes(4, aAboutB.length ? encodePacked(1, aAboutB) : new Uint8Array()),
      encodeBytes(5, bAboutA.length ? encodePacked(1, bAboutA) : new Uint8Array()),
    ),
  );
}

/**
 * Four sims: Ann (1) married to Ben (2), their child Cal (3) in the tree,
 * and Dee (4), Ann's secret lover and Cal's secret parent — the tree leaves
 * Dee out. Ben and Dee are best (and good) friends.
 */
function secretsSave(): Uint8Array {
  const sims = [
    [1, 'Ann', 8192, 32],
    [2, 'Ben', 4096, 32],
    [3, 'Cal', 4096, 4],
    [4, 'Dee', 4096, 32],
  ] as const;
  const blobs = sims.map(([id, first, gender, age]) =>
    encodeBytes(
      6,
      simBlob({ id, householdId: 10, first, last: 'Ames', household: 'Ames', gender, age }),
    ),
  );
  const graph = concat(
    treeNode(1, treeEdge(1, 2, 4), treeEdge(1, 3, 1)),
    treeNode(2, treeEdge(2, 3, 1)),
  );
  const rels = concat(
    relRecord(1, 2, [15822, 15797]), // married, friends
    relRecord(1, 4, [491011]), // secret lovers
    relRecord(3, 4, [], [491219], [487507]), // Dee (b) holds secret child about Cal
    relRecord(2, 4, [15794, 15799, 15797]), // bff + good friends + friends
    relRecord(2, 3, [26560, 15802]), // enemy + disliked
  );
  const gameplay = encodeBytes(
    8,
    concat(encodeBytes(13, rels), encodeBytes(62, encodeBytes(1, graph))),
  );
  return wrapDbpf(refpackCompress(concat(...blobs, encodeBytes(2, gameplay))));
}

/**
 * Marilla (1) adopted Anne (2): the family tree leaves that out, the family
 * bits have it. Matthew (3) is Marilla's son in the tree and in the bits.
 * Hot-Pursuit (4) is a horse, Rosie (5) a small dog. Crispin (6) adopted
 * Ollie (7): the tree lists him as a parent; the adoption bits say how.
 */
function familySave(): Uint8Array {
  const sims = [
    [1, 'Marilla', 8192, 64, 0],
    [2, 'Anne', 8192, 8, 0],
    [3, 'Matthew', 4096, 32, 0],
    [4, 'Hot-Pursuit', 8192, 4, 6],
    [5, 'Rosie', 8192, 32, 4],
    [6, 'Crispin', 4096, 32, 0],
    [7, 'Ollie', 4096, 8, 0],
  ] as const;
  const blobs = sims.map(([id, first, gender, age, species]) =>
    encodeBytes(
      6,
      simBlob({ id, householdId: 10, first, last: 'Cuthbert', household: 'Green Gables', gender, age, species }),
    ),
  );
  const graph = concat(
    treeNode(1, treeEdge(1, 3, 1)),
    treeNode(2),
    treeNode(3),
    treeNode(6, treeEdge(6, 7, 1)),
    treeNode(7),
  );
  const rels = concat(
    relRecord(1, 2, [15799], [8805, 310897], [8809, 310896]), // Marilla: child, adopted child
    relRecord(3, 1, [15799], [8809], [8805]), // Matthew holds parent about Marilla
    relRecord(7, 6, [15799], [8809, 310896], [8805, 310897]), // Ollie (a): parent, adoptive parent
  );
  const gameplay = encodeBytes(
    8,
    concat(encodeBytes(13, rels), encodeBytes(62, encodeBytes(1, graph))),
  );
  return wrapDbpf(refpackCompress(concat(...blobs, encodeBytes(2, gameplay))));
}

describe('family bits and species', () => {
  const parsed = parseSaveGame(familySave());

  it('adds an adoptive parent the family tree leaves out', () => {
    const parents = parsed.rels.filter((r) => r.type === 'parent').map((r) => `${r.a}>${r.b}`);
    assert.deepEqual(parents.sort(), ['1>2', '1>3', '6>7']);
  });

  it('marks adoptive parents, whether the tree lists them or not', () => {
    const adopted = parsed.rels
      .filter((r) => r.type === 'parent' && r.adopted)
      .map((r) => `${r.a}>${r.b}`);
    assert.deepEqual(adopted.sort(), ['1>2', '6>7']);
  });

  it('reads horses and small dogs as pets', () => {
    const species = Object.fromEntries(parsed.sims.map((s) => [s.first, s.species ?? 'human']));
    assert.deepEqual(species, {
      Marilla: 'human',
      Anne: 'human',
      Matthew: 'human',
      'Hot-Pursuit': 'Horse',
      Rosie: 'Dog',
      Crispin: 'human',
      Ollie: 'human',
    });
  });
});

/**
 * Darrel (1) and Emilia (2) are engaged, which the family tree leaves out;
 * Ann (3) and Ben (4) are married in the tree and in their status alike.
 */
function couplesSave(): Uint8Array {
  const sims = [
    [1, 'Darrel', 4096],
    [2, 'Emilia', 8192],
    [3, 'Ann', 8192],
    [4, 'Ben', 4096],
  ] as const;
  const blobs = sims.map(([id, first, gender]) =>
    encodeBytes(
      6,
      simBlob({ id, householdId: 10, first, last: 'Charm', household: 'Charm', gender, age: 16 }),
    ),
  );
  const graph = concat(treeNode(3, treeEdge(3, 4, 4)), treeNode(4, treeEdge(4, 3, 4)));
  const rels = concat(
    relRecord(1, 2, [15816, 15799]), // engaged, good friends
    relRecord(3, 4, [15822]), // married
  );
  const gameplay = encodeBytes(
    8,
    concat(encodeBytes(13, rels), encodeBytes(62, encodeBytes(1, graph))),
  );
  return wrapDbpf(refpackCompress(concat(...blobs, encodeBytes(2, gameplay))));
}

describe('couples the family tree leaves out', () => {
  it('links an engaged couple from their status, once per couple', () => {
    const couples = parseSaveGame(couplesSave()).rels.map((r) => `${r.type}:${[r.a, r.b].sort().join('|')}`);
    assert.deepEqual(couples.sort(), ['marriage:3|4', 'romance:1|2']);
  });
});

describe('save relationships', () => {
  const parsed = parseSaveGame(secretsSave());
  const tags = (a: string, b: string) =>
    parsed.pairs?.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a))?.tags;

  it('reads each pair\'s strongest status of each kind', () => {
    assert.deepEqual(tags('1', '2'), ['married', 'friends']);
    assert.deepEqual(tags('2', '4'), ['bestFriends']);
    assert.deepEqual(tags('2', '3'), ['enemies']);
    assert.deepEqual(tags('1', '4'), ['secretLovers']);
  });

  it('adds the secret parent the family tree leaves out', () => {
    const parents = parsed.rels.filter((r) => r.type === 'parent' && r.b === '3');
    assert.deepEqual(
      parents.map((r) => [r.a, !!r.secret]).sort(),
      [
        ['1', false],
        ['2', false],
        ['4', true],
      ],
    );
  });

  it('adds secret lovers as a secret romance', () => {
    const romance = parsed.rels.filter((r) => r.type === 'romance');
    assert.deepEqual(romance, [{ a: '1', b: '4', type: 'romance', secret: true }]);
  });

  it('ignores bits it does not know', () => {
    assert.deepEqual(pairTagsFromBits(new Set([1n, 34619n])), []);
  });
});

/** A household record: id, name, home lot (0 for none). */
function householdRecord(id: number, name: string, homeZone: number): Uint8Array {
  return encodeBytes(
    5,
    concat(
      encodeVarintField(1, 999),
      encodeVarintField(2, id),
      encodeString(3, name),
      encodeVarintField(4, homeZone),
    ),
  );
}

/** A world record with lots: [zone id, owning household id]. */
function worldRecord(name: string, lots: [number, number][]): Uint8Array {
  return encodeBytes(
    4,
    concat(
      encodeString(3, name),
      ...lots.map(([zone, owner]) =>
        encodeBytes(
          5,
          concat(
            encodeVarintField(2, zone),
            encodeBytes(4, encodeVarintField(3, owner)),
          ),
        ),
      ),
    ),
  );
}

/**
 * The Scotts (household 10) live on lot 100 in Henford-on-Bagley; Simon was
 * out on lot 200 (the Watsons' home) when the game saved. Rae (household 30)
 * has no home lot and was visiting lot 300 in Ravenwood.
 */
function visitorsSave(): Uint8Array {
  const sim = (id: number, first: string, last: string, householdId: number, zone: number) =>
    encodeBytes(
      6,
      simBlob({ id, householdId, zone, first, last, household: last, gender: 4096, age: 16 }),
    );
  const data = concat(
    worldRecord('Henford-on-Bagley', [
      [100, 10],
      [200, 20],
    ]),
    worldRecord('Ravenwood', [[300, 40]]),
    householdRecord(10, 'Scott', 100),
    householdRecord(20, 'Watson', 200),
    householdRecord(30, 'Durham', 0),
    householdRecord(40, 'Gomes', 300),
    sim(1, 'Sara', 'Scott', 10, 100),
    sim(2, 'Simon', 'Scott', 10, 200),
    sim(3, 'Imran', 'Watson', 20, 200),
    encodeBytes(6, simBlob({ id: 4, householdId: 30, zone: 300, first: 'Rae', last: 'Durham', household: 'Durham', gender: 4096, age: 16, source: 'filter: filter_Walkby_Scout' })),
    encodeBytes(6, simBlob({ id: 5, householdId: 20, zone: 200, first: 'Maira', last: 'Watson', household: '', gender: 8192, age: 16 })),
  );
  return wrapDbpf(refpackCompress(data));
}

describe('saved residential lots', () => {
  it('keeps tiny-home venues and rooms through a save import', () => {
    const world = 'Sulani';
    const parsed = parseSaveGame(saveOf(
      encodeBytes(4, concat(encodeString(3, world), encodeBytes(5, concat(
        encodeVarintField(2, 100), encodeVarintField(5, 3988783106), encodeVarintField(7, 229251),
      )))),
      encodeBytes(7, concat(
        encodeVarintField(1, 100), encodeString(2, 'Sapphire Shores'),
        encodeVarintField(16, 3), encodeVarintField(17, 3),
      )),
      encodeBytes(6, simBlob({
        id: 1, householdId: 10, first: 'Ari', last: 'Rivera', household: 'Rivera', gender: 4096, age: 16,
      })),
      encodeBytes(2, encodeBytes(8, encodeVarintField(1, 1))),
    ));
    const board = mergeSaveIntoBoard({
      nodes: [], edges: [], groups: [], worlds: [{ name: world, color: '#fff' }], parsed,
      seedNameKeys: new Set<string>(), now: '2026-11-19T12:00:00.000Z', nextEdgeId: () => 'v1',
    });
    const catalog = saveLotCatalog(board.saveGame?.lotZones);
    const lot = freeLotsIn(world, new Map(), catalog).find((l) => l.zone === '100');
    assert.ok(lot);
    assert.deepEqual([lot.venue, lot.kind, lot.beds, lot.baths], ['tiny', 'house', 3, 3]);
  });

  it('imports a converted lot with two tenants and one vacant unit by exact zone', () => {
    const world = 'Ciudad Enamorada';
    const hash = 1539899495; // Calle del Ensueño is an empty lot in the shipped catalog.
    const shared = 743964202073981217n;
    const first = shared + 1n;
    const second = shared + 2n;
    const vacant = shared + 3n;
    const zone = (id: bigint, name: string, listing: number) => encodeBytes(7, concat(
      encodeVarintField(1, id), encodeString(2, name), encodeVarintField(16, 2),
      encodeVarintField(17, 1), encodeVarintField(18, listing),
    ));
    const worldLots = encodeBytes(4, concat(
      encodeString(3, world),
      ...[second, shared, vacant, first].map((id) => encodeBytes(5, concat(
        encodeVarintField(2, id), encodeVarintField(5, hash), encodeVarintField(7, 341299),
      ))),
    ));
    const household = (id: number, home: bigint) => encodeBytes(5, concat(
      encodeVarintField(2, id), encodeString(3, 'Rivera'), encodeVarintField(4, home),
    ));
    const tenant = (id: number, householdId: number, first: string) => encodeBytes(6, simBlob({
      id, householdId, first, last: 'Rivera', household: 'Rivera', gender: 4096, age: 16,
    }));
    const parsed = parseSaveGame(saveOf(
      worldLots,
      zone(shared, 'Calle del Ensueño', 300),
      zone(first, 'Loft', 301),
      zone(second, 'Loft', 302),
      zone(vacant, 'Garden Suite', 303),
      household(10, first),
      household(20, second),
      tenant(1, 10, 'Ari'),
      tenant(2, 20, 'Mar'),
      encodeBytes(2, encodeBytes(8, encodeVarintField(1, 1))),
    ));
    assert.deepEqual(parsed.sims.map((s) => s.lot?.zone), [String(first), String(second)]);

    const worlds = [{ name: world, color: '#fff' }];
    const input = {
      nodes: [], edges: [], groups: [], worlds, parsed, seedNameKeys: new Set<string>(),
      now: '2026-11-18T12:00:00.000Z', nextEdgeId: () => 'v1',
    };
    const board = mergeSaveIntoBoard(input);
    // An existing board may have had the two Sims together before they moved.
    const updated = mergeSaveIntoBoard({
      ...input,
      groups: board.groups.slice(0, 1),
      nodes: board.nodes.map((n) => ({ ...n, gid: board.nodes[0]!.gid })),
    });
    const catalog = saveLotCatalog(updated.saveGame?.lotZones);
    const homes = householdLots(updated.nodes, catalog);
    assert.notEqual(updated.nodes[0]!.gid, updated.nodes[1]!.gid);
    assert.deepEqual(updated.nodes.map((n) => homes.get(n.gid)?.zone), [String(first), String(second)]);
    assert.deepEqual(updated.nodes.map((n) => n.lot), ['Loft · Unit 1', 'Loft · Unit 2']);
    const free = freeLotsIn(world, new Map(), catalog).filter((l) => l.hash === hash);
    assert.deepEqual(free.map((l) => [l.name, l.venue, l.beds, l.baths]), [['Garden Suite', 'rental', 2, 1]]);
    const dest = moveDestination(updated.groups, updated.nodes, worlds, world, lotPick(free[0]!), 'New family', catalog);
    assert.equal(dest?.lotZone, String(vacant));
  });
});

describe('households', () => {
  const parsed = parseSaveGame(visitorsSave());
  const sim = (first: string) => parsed.sims.find((s) => s.first === first)!;

  it('keeps a sim who was out visiting in their own household', () => {
    assert.equal(sim('Simon').householdId, sim('Sara').householdId);
    assert.notEqual(sim('Simon').householdId, sim('Imran').householdId);
  });

  it('puts a household in the world of its home lot, not where its sims stood', () => {
    assert.equal(sim('Simon').world, 'Henford-on-Bagley');
    assert.equal(parsed.householdWorld?.['10'], 'Henford-on-Bagley');
  });

  it('marks a household with no home lot unhoused, with no world', () => {
    assert.equal(sim('Rae').world, undefined);
    assert.equal(sim('Rae').unhoused, true);
    assert.equal(sim('Simon').unhoused, undefined);
    assert.equal(parsed.householdWorld?.['30'], undefined);
  });

  it('tells sims the game generated from premade and player-made ones', () => {
    assert.equal(sim('Rae').generated, true);
    assert.equal(sim('Sara').generated, undefined);
  });

  it('takes the household name from the household when a sim\'s copy is blank', () => {
    assert.equal(sim('Maira').household, 'Watson');
  });
});

/**
 * A world record as a game in another language writes it: the world's id
 * (field 4), its name in that language (3, left out when absent), and lots
 * of [zone id, owning household id, the game's lot id].
 */
function localWorldRecord(id: number, name: string, lots: [number, number, number][]): Uint8Array {
  return encodeBytes(
    4,
    concat(
      ...(name ? [encodeString(3, name)] : []),
      encodeVarintField(4, id),
      ...lots.map(([zone, owner, hash]) =>
        encodeBytes(5, concat(encodeVarintField(2, zone), encodeBytes(4, encodeVarintField(3, owner)), encodeVarintField(5, hash))),
      ),
    ),
  );
}

describe('worlds in a game that is not in English', () => {
  /** One household (10) on a lot (zone 100) of the world `record` describes. */
  const parseWith = (record: Uint8Array) =>
    parseSaveGame(saveOf(
      record,
      householdRecord(10, 'Гот', 100),
      encodeBytes(6, simBlob({ id: 1, householdId: 10, zone: 100, first: 'Белла', last: 'Гот', household: 'Гот', gender: 8192, age: 16 })),
    ));
  // Brook Bungalow and Pique Hearth, two of Willow Creek's lots.
  const WILLOW_LOTS = [1468068720, 1046187072];

  it('knows a world by its id, whatever language its name is in', () => {
    const parsed = parseWith(localWorldRecord(8086, 'Віллоу-Крік', [[100, 10, WILLOW_LOTS[0]!]]));
    assert.equal(parsed.sims[0]!.world, 'Willow Creek');
    assert.deepEqual(parsed.worlds, ['Willow Creek']);
  });

  it('keeps each world record for the problem report: id, stored name, how it was found, homes', () => {
    const parsed = parseWith(localWorldRecord(8086, 'Віллоу-Крік', [[100, 10, WILLOW_LOTS[0]!], [101, 0, WILLOW_LOTS[1]!]]));
    assert.deepEqual(parsed.read, {
      sims: 1,
      households: 1,
      unhoused: 0,
      worlds: [{ id: 8086, stored: 'Віллоу-Крік', world: 'Willow Creek', by: 'id', lots: 2, homes: 1 }],
    });
  });

  it('knows a world whose record has no name, as in some saves', () => {
    const parsed = parseWith(localWorldRecord(329915, '', [[100, 10, 699991114]]));
    assert.equal(parsed.sims[0]!.world, 'Chestnut Ridge');
  });

  it('knows a world it has no id for by the lots the game puts in it', () => {
    const parsed = parseWith(localWorldRecord(1, 'Віллоу-Крік', [[100, 10, WILLOW_LOTS[0]!], [101, 0, WILLOW_LOTS[1]!]]));
    assert.equal(parsed.sims[0]!.world, 'Willow Creek');
  });

  it('keeps the save\'s own name when neither its id nor its lots are known', () => {
    const parsed = parseWith(localWorldRecord(1, 'Новий світ', [[100, 10, 12345]]));
    assert.equal(parsed.sims[0]!.world, 'Новий світ');
  });

  it('puts the Magic Realm in Glimmerbrook by its id', () => {
    const parsed = parseWith(localWorldRecord(230656, 'Магічне царство', [[100, 10, 12345]]));
    assert.equal(parsed.sims[0]!.world, 'Glimmerbrook');
  });
});

describe('worldOfLotHashes', () => {
  it('names the world most of the lots belong to', () => {
    assert.equal(worldOfLotHashes([1468068720, 1046187072, 12345]), 'Willow Creek');
  });

  it('names none for lots no world has, or when two worlds tie', () => {
    assert.equal(worldOfLotHashes([12345]), undefined);
    assert.equal(worldOfLotHashes([1468068720, 699991114]), undefined);
  });
});

describe('parseSaveGame', () => {
  it('rejects a file that is not DBPF', () => {
    assert.throws(
      () => parseSaveGame(new Uint8Array([1, 2, 3, 4, 5])),
      /too small|DBPF/,
    );
  });

  it('reads sims and parent/marriage edges from a tiny fixture', () => {
    const parsed = parseSaveGame(tinySave());
    assert.equal(parsed.sims.length, 3);
    assert.deepEqual(
      parsed.sims.map((s) => `${s.first} ${s.last}`).sort(),
      ['Bob Pancakes', 'Eliza Pancakes', 'Iggy Pancakes'],
    );
    const bob = parsed.sims.find((s) => s.first === 'Bob')!;
    assert.equal(parsed.sims.find((s) => s.first === 'Eliza')!.last, 'Pancakes', 'trimmed');
    assert.equal(bob.saveSimId, '1');
    assert.equal(bob.household, 'Pancakes');
    assert.equal(bob.age, 'Adult');
    assert.equal(bob.gender, 'Male');
    assert.ok(
      parsed.rels.some(
        (r) => r.type === 'marriage' && r.a === '1' && r.b === '2',
      ),
    );
    assert.ok(
      parsed.rels.some((r) => r.type === 'parent' && r.b === '3'),
    );
  });

  it('reads family-tree relatives who are no sim, with gender and death', () => {
    // Bob's mother died of old age; his father the game never made.
    const mother = encodeBytes(
      1,
      concat(encodeVarintField(1, 9), treeEdge(9, 1, 1), encodeVarintField(7, 101685), encodeVarintField(8, 8192)),
    );
    const father = encodeBytes(1, concat(encodeVarintField(1, 8), treeEdge(8, 1, 1), encodeVarintField(8, 4096)));
    const parsed = parseSaveGame(tinySave(false, [mother, father]));
    assert.deepEqual(parsed.relatives, [
      { treeId: '9', gender: 'Female', deceased: true, deathTrait: '101685' },
      { treeId: '8', gender: 'Male' },
    ]);
    assert.ok(parsed.rels.some((r) => r.type === 'parent' && r.a === '9' && r.b === '1'));
    assert.deepEqual(parseSaveGame(tinySave()).relatives, []);
  });

  it('works out deaths the tree leaves out, from the children', () => {
    // The Darongs: an Unknown great-grandmother with no death, her two dead
    // children; an Unknown father of an elder; an absent father of a teen.
    const relatives = [
      { treeId: 'gg', gender: 'Female' },
      { treeId: 'ade', gender: 'Male', deceased: true as const },
      { treeId: 'lina', gender: 'Female', deceased: true as const },
      { treeId: 'eldersDad', gender: 'Male' },
      { treeId: 'teensDad', gender: 'Male' },
      { treeId: 'childless', gender: 'Male' },
      // Her son, dead only by inference from his own: it climbs the tree.
      { treeId: 'top', gender: 'Male' },
    ];
    const rels = [
      { a: 'gg', b: 'ade', type: 'parent' as const },
      { a: 'gg', b: 'lina', type: 'parent' as const },
      { a: 'top', b: 'gg', type: 'parent' as const },
      { a: 'eldersDad', b: 'arnessa', type: 'parent' as const },
      { a: 'teensDad', b: 'yuki', type: 'parent' as const },
      { a: 'teensDad', b: 'arnessa', type: 'marriage' as const },
    ];
    const sims = [
      { saveSimId: 'arnessa', age: 'Elder' },
      { saveSimId: 'yuki', age: 'Teen' },
    ];
    const out = inferTreeDeaths(relatives, rels, sims);
    const dead = (id: string) => out.find((r) => r.treeId === id)!;
    assert.deepEqual(
      ['gg', 'top', 'eldersDad'].map((id) => [dead(id).deceased, dead(id).deathInferred]),
      [[true, true], [true, true], [true, true]],
    );
    assert.deepEqual(dead('ade'), { treeId: 'ade', gender: 'Male', deceased: true });
    assert.equal(dead('teensDad').deceased, undefined);
    assert.equal(dead('childless').deceased, undefined);
    // Nothing to work out: the same list back.
    const none = relatives.slice(3, 6);
    assert.equal(inferTreeDeaths(none, [], sims), none);
  });

  it("names a relative from the game's text when the board knows the key", () => {
    // Mortimer Goth's mother; her name's key, and one the board does not know.
    const named = (id: number, key: number) =>
      encodeBytes(1, concat(encodeVarintField(1, id), treeEdge(id, 1, 1), encodeBytes(5, encodeVarintField(1, key))));
    const parsed = parseSaveGame(tinySave(false, [named(9, 2983627535), named(8, 12345)]));
    assert.deepEqual(
      parsed.relatives?.map((r) => [r.treeId, r.nameKey, r.name]),
      [
        ['9', '2983627535', 'Cornelia Goth'],
        ['8', '12345', undefined],
      ],
    );
  });

  it('reads a save whose index writes the shared group once (late-2026 saves)', () => {
    const compact = parseSaveGame(tinySave(true));
    assert.deepEqual(compact, parseSaveGame(tinySave()));
    assert.equal(compact.sims.length, 3);
  });

  it('still refuses index flags it does not know', () => {
    const buf = tinySave();
    const view = new DataView(buf.buffer);
    view.setUint32(view.getUint32(0x40, true), 0x8, true);
    assert.throws(() => parseSaveGame(buf), /index layout/);
  });

  it('round-trips RefPack on a protobuf blob', () => {
    const blob = encodeString(5, 'Willow');
    const out = refpackDecompress(refpackCompress(blob));
    assert.deepEqual([...out], [...blob]);
    const fields = decodeFields(out);
    assert.equal(utf8(fields[0]!.bytes), 'Willow');
  });

  it('indexes a one-resource DBPF', () => {
    const payload = new Uint8Array([0x10, 0xfb, 0, 0, 0, 0xfc]);
    const resources = readDbpf(wrapDbpf(payload));
    assert.equal(resources.length, 1);
    assert.equal(resources[0]!.type, SAVE_GAME_DATA_TYPE);
  });

  it('reads the local slot when present', { skip: !existsSync(LOCAL_SAVE) }, () => {
    const parsed = parseSaveGame(readFileSync(LOCAL_SAVE));
    assert.ok(parsed.sims.length > 0);
    assert.ok(parsed.sims.some((s) => s.first === 'Bob' && s.last === 'Pancakes'));
    assert.ok(parsed.rels.some((r) => r.type === 'marriage'));
    assert.ok(parsed.rels.some((r) => r.type === 'parent'));
    const kealoha = parsed.sims.find((s) => s.last === 'Kealoha' && s.household === 'Kealoha');
    if (kealoha) {
      assert.equal(parsed.householdWorld?.[kealoha.householdId], 'Sulani');
      assert.equal(kealoha.world, 'Sulani');
    }
    const flores = parsed.sims.find((s) => s.first === 'Eden' && s.last === 'Flores');
    if (flores) {
      assert.equal(flores.world, 'Ciudad Enamorada');
    }
    assert.ok(parsed.worlds?.includes('Willow Creek'));
    assert.ok(parsed.worlds?.includes('Ciudad Enamorada'));
    assert.ok(!parsed.worlds?.includes('Batuu'));
  });
});

/** A dynasty record as gameplay field 60 holds it (see parseDynasties). */
function dynasty(name: string, head: number, heir: number, members: [number, boolean?][]): Uint8Array {
  return encodeBytes(
    1,
    concat(
      encodeVarintField(1, 900 + head),
      encodeString(2, name),
      encodeVarintField(4, head),
      encodeVarintField(5, heir),
      ...members.map(([id, outcast], i) =>
        encodeBytes(
          6,
          concat(encodeVarintField(1, id), encodeVarintField(4, i + 1), encodeVarintField(6, outcast ? 1 : 0)),
        ),
      ),
    ),
  );
}

describe('dynasties', () => {
  it('reads each member\'s dynasty and the head, heir and outcasts', () => {
    // Eliza heads the Pancakes, Iggy is her heir and Bob her outcast.
    const parsed = parseSaveGame(
      tinySave(false, [], [encodeBytes(60, dynasty('Pancakes', 2, 3, [[2], [1, true], [3]]))]),
    );
    const of = (first: string) => parsed.sims.find((s) => s.first === first)!;
    assert.equal(parsed.dynasties, true);
    assert.deepEqual(
      ['Eliza', 'Iggy', 'Bob'].map((f) => [of(f).dynasty, of(f).dynastyId, of(f).dynastyRole]),
      [
        ['Pancakes', '902', 'head'],
        ['Pancakes', '902', 'heir'],
        ['Pancakes', '902', 'outcast'],
      ],
    );
  });

  it('tells apart two dynasties that share a name', () => {
    const parsed = parseSaveGame(
      tinySave(false, [], [encodeBytes(60, concat(dynasty('Pancakes', 1, 0, [[1]]), dynasty('Pancakes', 2, 3, [[2], [3]])))]),
    );
    const of = (first: string) => parsed.sims.find((s) => s.first === first)!;
    assert.deepEqual(
      ['Bob', 'Eliza'].map((f) => [of(f).dynasty, of(f).dynastyId, of(f).dynastyRole]),
      [
        ['Pancakes', '901', 'head'],
        ['Pancakes', '902', 'head'],
      ],
    );
  });

  it('gives a plain member the dynasty and no role, and a dynasty without an heir none', () => {
    const parsed = parseSaveGame(tinySave(false, [], [encodeBytes(60, dynasty('Pancakes', 1, 0, [[1], [2]]))]));
    const of = (first: string) => parsed.sims.find((s) => s.first === first)!;
    assert.deepEqual([of('Bob').dynastyRole, of('Eliza').dynasty, of('Eliza').dynastyRole], ['head', 'Pancakes', undefined]);
    assert.equal(of('Iggy').dynasty, undefined);
  });

  it('says nothing about dynasties when the save keeps none', () => {
    const parsed = parseSaveGame(tinySave());
    assert.equal(parsed.dynasties, undefined);
    assert.ok(parsed.sims.every((s) => !s.dynasty && !s.dynastyRole));
  });
});

describe('game clock, options and sim ages', () => {
  const DAY = 2_160_000;
  /** Game Options as Save Game Data field 3 → 14 → 2 holds them. */
  const options = (o: { lifespan: number; played: number; unplayed: number; season: number }) =>
    encodeBytes(
      3,
      encodeBytes(
        14,
        encodeBytes(
          2,
          concat(
            encodeVarintField(1, 3),
            encodeVarintField(3, o.lifespan),
            encodeVarintField(8, o.played),
            encodeVarintField(9, o.unplayed),
            encodeVarintField(12, o.season),
          ),
        ),
      ),
    );
  const household = (id: number, name: string, played: boolean) =>
    encodeBytes(5, concat(encodeVarintField(2, id), encodeString(3, name), encodeVarintField(31, played ? 1 : 0)));
  const sims = [
    simBlob({ id: 1, householdId: 10, first: 'Malcolm', last: 'Landgraab', household: 'Landgraab', gender: 4096, age: 8, alive: Math.round(31.82 * DAY), stageDays: 5.45 }),
    simBlob({ id: 2, householdId: 20, first: 'Kelvin', last: 'Bheeda', household: 'Bheeda', gender: 4096, age: 1, alive: Math.round(1.91 * DAY), stageDays: 0, source: 'pregnancy' }),
    simBlob({ id: 3, householdId: 20, first: 'Old', last: 'Format', household: 'Bheeda', gender: 4096, age: 16 }),
  ].map((s) => encodeBytes(6, s));
  const slot = (clock?: number) =>
    encodeBytes(
      2,
      concat(
        encodeVarintField(11, 10),
        encodeBytes(8, clock === undefined ? new Uint8Array() : encodeVarintField(1, clock)),
      ),
    );

  it('reads the clock, the active household, played households and the aging options', () => {
    const parsed = parseSaveGame(
      saveOf(...sims, slot(11_135_049), options({ lifespan: 0, played: 2, unplayed: 0, season: 0 }), household(10, 'Landgraab', true), household(20, 'Bheeda', false)),
    );
    assert.deepEqual(parsed.game, {
      clock: 11_135_049,
      activeHouseholdId: '10',
      playedHouseholds: ['10'],
      lifespan: 'Short',
      seasonDays: 7,
      playedAging: 'Active',
      unplayedAging: false,
    });
    const long = parseSaveGame(saveOf(...sims, slot(1), options({ lifespan: 2, played: 1, unplayed: 1, season: 2 })));
    assert.deepEqual(
      [long.game?.lifespan, long.game?.seasonDays, long.game?.playedAging, long.game?.unplayedAging],
      ['Long', 28, 'Yes', true],
    );
  });

  it('reads days alive, days into the stage, newborns and births in play', () => {
    const parsed = parseSaveGame(saveOf(...sims, slot(11_135_049)));
    const of = (first: string) => parsed.sims.find((s) => s.first === first)!;
    assert.equal(of('Malcolm').aliveTicks, Math.round(31.82 * DAY));
    assert.ok(Math.abs(of('Malcolm').stageDays! - 5.45) < 1e-5);
    assert.equal(of('Malcolm').bornInPlay, undefined);
    assert.deepEqual([of('Kelvin').age, of('Kelvin').newborn, of('Kelvin').bornInPlay], ['Infant', true, true]);
    assert.deepEqual([of('Old').aliveTicks, of('Old').stageDays], [undefined, undefined]);
  });

  it('reads each household’s funds, by its id', () => {
    const rich = (id: number, name: string, funds: number) =>
      encodeBytes(5, concat(encodeVarintField(2, id), encodeString(3, name), encodeVarintField(5, funds), encodeVarintField(31, 0)));
    const parsed = parseSaveGame(saveOf(...sims, slot(5), rich(10, 'Landgraab', 85000), rich(20, 'Bheeda', 20000)));
    assert.deepEqual(parsed.game?.households, {
      '10': { name: 'Landgraab', funds: 85000 },
      '20': { name: 'Bheeda', funds: 20000 },
    });
  });

  it('leaves the game out when the save has no clock, and gives options it lacks the game’s defaults', () => {
    assert.equal(parseSaveGame(saveOf(...sims, slot())).game, undefined);
    // A new game keeps no options until one is changed in Game Options: it plays by Normal,
    // Auto Age Yes for played households and on for unplayed ones (Season Length only with Seasons).
    const bare = parseSaveGame(saveOf(...sims, slot(5)));
    assert.deepEqual(bare.game, {
      clock: 5,
      activeHouseholdId: '10',
      playedHouseholds: [],
      lifespan: 'Normal',
      playedAging: 'Yes',
      unplayedAging: true,
      optionDefaults: ['lifespan', 'playedAging', 'unplayedAging'],
    });
  });
});

describe('readableHouseholdName', () => {
  it('turns a premade template id into words', () => {
    assert.equal(readableHouseholdName('premadeHouseholdTemplate_EP14_MysteriousRancher'), 'Mysterious Rancher');
    assert.equal(readableHouseholdName('premadeHouseholdTemplate_EP17_RavendancerGoth'), 'Ravendancer Goth');
    assert.equal(readableHouseholdName('premadeHouseholdTemplate_WolfTown_Greg'), 'Wolf Town Greg');
    assert.equal(readableHouseholdName('premadeHouseholdTemplate_GP12_NPCHousehold'), 'NPC Household');
  });

  it('leaves ordinary names alone', () => {
    for (const name of ['Goth', 'Caliente', 'Bro', 'Fixer_Upper', '']) {
      assert.equal(readableHouseholdName(name), name);
    }
  });
});

describe('a sim\u2019s pronouns', () => {
  const they = ['they', 'them', 'their', 'theirs', 'themself'];
  const save = () =>
    saveOf(
      encodeBytes(6, simBlob({ id: 1, householdId: 10, first: 'Dani', last: 'Davila', household: 'Duo', gender: 8192, age: 32, pronouns: they })),
      encodeBytes(6, simBlob({ id: 2, householdId: 10, first: 'Celeste', last: 'Capp', household: 'Capp', gender: 4096, age: 32, pronouns: they })),
      encodeBytes(6, simBlob({ id: 3, householdId: 10, first: 'Esther', last: 'Gomes', household: 'Gomes', gender: 8192, age: 32, pronouns: ['xie', 'xem', 'xir', 'xirs', 'xirself'] })),
      encodeBytes(6, simBlob({ id: 4, householdId: 10, first: 'Ana', last: 'Rosa', household: 'Rosa', gender: 4096, age: 32, pronouns: ['she', 'her', 'her', 'hers', 'herself'] })),
      encodeBytes(6, simBlob({ id: 5, householdId: 10, first: 'Bob', last: 'Pancakes', household: 'Pancakes', gender: 4096, age: 32 })),
    );

  it('makes a sim with they/them or xie/xem Non-Binary, keeping their words', () => {
    const sims = new Map(parseSaveGame(save()).sims.map((s) => [s.first, s]));
    assert.equal(sims.get('Dani')!.gender, 'Non-Binary');
    assert.equal(sims.get('Celeste')!.gender, 'Non-Binary');
    assert.deepEqual(sims.get('Dani')!.pronouns, {
      subject: 'they',
      object: 'them',
      possessive: 'their',
      independent: 'theirs',
      reflexive: 'themself',
    });
    assert.equal(sims.get('Esther')!.gender, 'Non-Binary');
    assert.equal(sims.get('Esther')!.pronouns!.possessive, 'xir');
  });

  it('goes by she and he over the game\u2019s two-value gender, and by that without pronouns', () => {
    const sims = new Map(parseSaveGame(save()).sims.map((s) => [s.first, s]));
    assert.equal(sims.get('Ana')!.gender, 'Female');
    assert.equal(sims.get('Bob')!.gender, 'Male');
    assert.equal(sims.get('Bob')!.pronouns, undefined);
    assert.equal(genderFromPronouns({ subject: 'He', object: 'him', possessive: 'his', independent: 'his', reflexive: 'himself' }, 'Female'), 'Male');
  });
});

describe('what a sim does and is', () => {
  // Mortimer Goth as Slot 10 has him: Writer level 3, Writing at 7,300 points (level 5), Renaissance Sim.
  const packed = (field: number, ids: number[]) => encodeBytes(field, concat(...ids.map((n) => encodeVarint(n))));
  const trackers = concat(
    encodeBytes(10, packed(1, [27086, 27916, 16850, 361823])),
    encodeBytes(12, concat(
      encodeBytes(1, concat(encodeVarintField(1, 27933), encodeVarintField(2, 29960), encodeVarintField(3, 2), encodeVarintField(4, 3))),
      encodeBytes(2, concat(encodeVarintField(1, 27933), encodeVarintField(2, 29960), encodeVarintField(3, 2), encodeVarintField(4, 2))),
    )),
    encodeBytes(13, encodeBytes(1, concat(encodeVarintField(1, 16714), encodeFloat(2, 7300)))),
  );
  const mortimer = simBlob({
    id: 77, householdId: 5, first: 'Mortimer', last: 'Goth', household: 'Goth', gender: 4096, age: 32,
    extra: [encodeBytes(30, trackers), encodeVarintField(34, 25440)],
  });

  it('reads traits, the job now (not its history), skills and the aspiration', () => {
    const sim = parseSaveGame(saveOf(encodeBytes(6, mortimer))).sims[0]!;
    assert.deepEqual(sim.about, {
      traits: ['27086', '27916', '16850', '361823'],
      jobs: [{ track: '29960', at: 2, level: 3 }],
      skills: [{ id: '16714', points: 7300 }],
      aspiration: '25440',
    });
  });

  it('leaves it out for a sim the save has nothing on', () => {
    const plain = simBlob({ id: 78, householdId: 5, first: 'Bella', last: 'Goth', household: 'Goth', gender: 8192, age: 16 });
    assert.equal(parseSaveGame(saveOf(encodeBytes(6, plain))).sims[0]!.about, undefined);
  });
});

describe('a death in the save', () => {
  // Bella Goth in Slot 10 after she died of a broken heart: death type 95 at Day 2, 5:38 AM, and the game's ghost trait.
  const packed = (field: number, ids: number[]) => encodeBytes(field, concat(...ids.map((n) => encodeVarint(n))));
  const bellaWith = (death: Uint8Array, traits: number[]) =>
    simBlob({
      id: 78, householdId: 9, first: 'Bella', last: 'Goth', household: '', gender: 8192, age: 16,
      extra: [encodeBytes(30, concat(encodeBytes(7, death), encodeBytes(10, packed(1, traits))))],
    });

  it('reads when and how a sim died in play', () => {
    const dead = bellaWith(concat(encodeVarintField(1, 95), encodeVarintField(2, 2_667_018), encodeVarintField(3, 0)), [16850, 379066]);
    const sim = parseSaveGame(saveOf(encodeBytes(6, dead))).sims[0]!;
    assert.deepEqual(sim.death, { tick: 2_667_018, type: 95 });
    assert.equal(sim.deathTrait, '379066');
  });

  it('has no death for the living, whose record is all zeros', () => {
    const alive = bellaWith(concat(encodeVarintField(1, 0), encodeVarintField(2, 0), encodeVarintField(3, 0)), [16850]);
    const sim = parseSaveGame(saveOf(encodeBytes(6, alive))).sims[0]!;
    assert.equal(sim.death, undefined);
    assert.equal(sim.deathTrait, undefined);
  });

  it('knows a premade ghost by the ghost trait alone', () => {
    // Consort Capp: made dead, so no death record, only the Old Age ghost trait.
    const ghost = bellaWith(concat(encodeVarintField(1, 0), encodeVarintField(2, 0)), [101685]);
    const sim = parseSaveGame(saveOf(encodeBytes(6, ghost))).sims[0]!;
    assert.equal(sim.death, undefined);
    assert.equal(sim.deathTrait, '101685');
  });
});

describe('a pregnancy in the save', () => {
  // Jesminder Bheeda in Slot 10: by Arun, 53 points along (due Day 4, 5:59 AM).
  const fixed64s = (...ids: bigint[]) => {
    const out = new Uint8Array(ids.length * 8);
    ids.forEach((id, i) => new DataView(out.buffer).setBigUint64(i * 8, id, true));
    return out;
  };
  const fixed64Field = (field: number, id: bigint) => concat(encodeKey(field, 1), fixed64s(id));
  const jesminder = (record: Uint8Array, progress?: number) =>
    simBlob({
      id: 81, householdId: 12, first: 'Jesminder', last: 'Bheeda', household: 'Bheeda', gender: 8192, age: 16,
      extra: [
        encodeBytes(30, concat(
          ...(progress === undefined ? [] : [encodeBytes(2, encodeBytes(1, concat(encodeVarintField(1, 16640), encodeFloat(2, progress))))]),
          encodeBytes(8, record),
        )),
      ],
    });

  it('reads how far along she is and the other parent', () => {
    const record = concat(encodeBytes(2, fixed64s(81n, 82n)), encodeVarintField(4, 2460765811), encodeVarintField(5, 0), fixed64Field(6, 82n));
    const sim = parseSaveGame(saveOf(encodeBytes(6, jesminder(record, 53.0333)))).sims[0]!;
    assert.equal(sim.pregnancy!.with, '82');
    assert.ok(Math.abs(sim.pregnancy!.progress - 53.0333) < 1e-3);
  });

  it('has none for a sim not expecting, whose record keeps no parents', () => {
    const record = concat(encodeVarintField(4, 12345), encodeVarintField(5, 0));
    assert.equal(parseSaveGame(saveOf(encodeBytes(6, jesminder(record, 0)))).sims[0]!.pregnancy, undefined);
  });

  it('takes the other parent from the pair when the record has no field of its own, and 0 with no commodity', () => {
    const record = concat(encodeBytes(2, fixed64s(81n, 82n)), encodeVarintField(5, 0));
    assert.deepEqual(parseSaveGame(saveOf(encodeBytes(6, jesminder(record)))).sims[0]!.pregnancy, { progress: 0, with: '82' });
  });
});
