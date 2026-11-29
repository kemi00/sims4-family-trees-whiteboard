import { hasDied } from './constants.ts';
import { dynastyKey } from './generations.ts';
import { isPlannedSim } from './plan.ts';
import { successionLine } from './succession.ts';
import type { Edge, SimNode } from '../types/whiteboard.ts';

/**
 * Who joins a dynasty with less clicking (user, Nov 29): a head's
 * descendants in one click, the eldest down the line as heirs; and a new
 * planned baby into their parent's dynasty, the first child of the line
 * as its next heir. Everything set here is a plan (dynastyPlan), like a
 * link drawn on the board, until a save shows it.
 */

type DynastyFields = Pick<SimNode, 'dynasty' | 'dynastyId' | 'dynastyRef'>;

/** The fields naming a dynasty, as a member carries them. */
function fieldsOf(n: DynastyFields): DynastyFields {
  return { dynasty: n.dynasty, dynastyId: n.dynastyId, dynastyRef: n.dynastyRef };
}

/** In a dynasty they pass on to a child: in it (not planned to leave) and no outcast. */
function passesOn(n: SimNode): boolean {
  return !!dynastyKey(n) && n.dynastyPlan !== 'none' && n.dynastyRole !== 'outcast';
}

/** Children by birth (not adopted, not only declared), any state. */
function bornChildrenIds(id: string, edges: readonly Edge[]): string[] {
  return edges.filter((e) => e.type === 'parent' && e.a === id && !e.adopted && !e.declared).map((e) => e.b);
}

const STAGES = ['Elder', 'Adult', 'Young Adult', 'Teen', 'Child', 'Toddler', 'Infant'];

/**
 * Eldest first: by the game's birth tick when both have one, else by life
 * stage (an elder before a teen), planned and unknown ages last, then by
 * the order they were added (their id's number).
 */
export function eldestFirst<T extends Pick<SimNode, 'id' | 'age' | 'life'>>(sims: readonly T[]): T[] {
  const stage = (n: T) => {
    const i = STAGES.indexOf(n.age);
    return i < 0 ? STAGES.length : i;
  };
  const num = (n: T) => Number(n.id.replace(/\D+/g, '')) || 0;
  return [...sims].sort((a, b) => {
    if (a.life && b.life && a.life.born !== b.life.born) return a.life.born - b.life.born;
    return stage(a) - stage(b) || num(a) - num(b) || a.id.localeCompare(b.id);
  });
}

/** Living or planned, not a pet: who joins and who can stand in line. */
const joinable = (n: SimNode) => !n.species && (!hasDied(n.state) || isPlannedSim(n));

/**
 * The head's dynasty for every descendant (children, grandchildren and on,
 * by birth or adoption), living or planned, as plans; anyone already in
 * another dynasty stays where they are, their branch with them. Then the line: the head's eldest
 * child by birth is heir, each heir's eldest child the heir after them, on
 * from wherever the line stands now (an heir already named stays).
 */
export function joinDescendants(
  nodes: readonly SimNode[],
  edges: readonly Edge[],
  headId: string,
): { nodes: SimNode[]; joined: number; elsewhere: number; heirs: number } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const head = byId.get(headId);
  const key = head ? dynastyKey(head) : null;
  if (!head || !key) return { nodes: [...nodes], joined: 0, elsewhere: 0, heirs: 0 };
  const kids = new Map<string, string[]>();
  for (const e of edges) if (e.type === 'parent' && !e.declared) kids.set(e.a, [...(kids.get(e.a) ?? []), e.b]);
  /** In another dynasty: they stay there, and so does their branch below them. */
  const otherDynasty = (id: string) => {
    const n = byId.get(id);
    const theirs = n && n.dynastyPlan !== 'none' ? dynastyKey(n) : null;
    return !!theirs && theirs !== key;
  };
  const down = new Set<string>();
  for (let level = [headId]; level.length; ) {
    const next: string[] = [];
    for (const id of level) {
      for (const c of kids.get(id) ?? []) {
        if (down.has(c) || c === headId) continue;
        down.add(c);
        if (!otherDynasty(c)) next.push(c);
      }
    }
    level = next;
  }
  const out = new Map(nodes.map((n) => [n.id, n]));
  let joined = 0;
  let elsewhere = 0;
  for (const id of down) {
    const n = out.get(id);
    if (!n || !joinable(n)) continue;
    const theirs = n.dynastyPlan === 'none' ? null : dynastyKey(n);
    if (theirs === key) continue;
    if (theirs) {
      elsewhere++;
      continue;
    }
    out.set(id, { ...n, ...fieldsOf(head), dynastyRole: undefined, dynastyPlan: 'member' });
    joined++;
  }
  // The line, on from its last place: each one's eldest child by birth, in this dynasty.
  let heirs = 0;
  const now = () => [...out.values()];
  const line = successionLine(now(), key);
  const placed = new Set(line.map((p) => p.id));
  let last = line[line.length - 1];
  while (last) {
    const from = last;
    const next = eldestFirst(
      bornChildrenIds(from.id, edges)
        .map((id) => out.get(id))
        .filter((n): n is SimNode => !!n && joinable(n) && dynastyKey(n) === key && n.dynastyPlan !== 'none' && n.dynastyRole !== 'outcast'),
    )[0];
    if (!next || placed.has(next.id)) break;
    const plan = next.dynastyPlan === 'member' ? 'member' : 'role';
    if (from.place === 'head') out.set(next.id, { ...next, dynastyRole: 'heir', dynastyPlan: plan });
    // An heir after another is always a plan of its own (heirAfter), whatever the save has them as.
    else out.set(next.id, { ...next, heirAfter: from.id });
    placed.add(next.id);
    heirs++;
    last = { id: next.id, place: from.place === 'head' ? 'heir' : 'later', planned: true };
  }
  return { nodes: nodes.map((n) => out.get(n.id)!), joined, elsewhere, heirs };
}

/** The dynasties a couple's baby could join: each parent's that passes on, once. */
export function babyDynastyKeys(parents: readonly SimNode[]): string[] {
  return [...new Set(parents.filter(passesOn).map((p) => dynastyKey(p)!))];
}

/**
 * A new planned baby's dynasty, as a plan: their parents' (`key` picks one
 * when the two are in different dynasties; with two and none picked, no
 * dynasty; `key` '' is no dynasty, picked in the baby menu). A baby born to the last sim in the line of succession who has
 * no children yet is the line's next heir: heir to a head, else heir after
 * that parent. Any other baby, and every adopted one, is a member.
 */
export function babyDynasty(
  parents: readonly SimNode[],
  nodes: readonly SimNode[],
  edges: readonly Edge[],
  opts: { adopted?: boolean; key?: string | null } = {},
): Partial<SimNode> {
  if (opts.key === '') return {};
  const keys = babyDynastyKeys(parents);
  const key = opts.key && keys.includes(opts.key) ? opts.key : keys.length === 1 ? keys[0]! : null;
  if (!key) return {};
  const from = parents.find((p) => passesOn(p) && dynastyKey(p) === key)!;
  const fields: Partial<SimNode> = { ...fieldsOf(from), dynastyPlan: 'member' };
  if (opts.adopted) return fields;
  const line = successionLine([...nodes], key);
  const last = line[line.length - 1];
  const parent = last && parents.find((p) => p.id === last.id);
  if (!parent || bornChildrenIds(parent.id, edges).length) return fields;
  return last.place === 'head' ? { ...fields, dynastyRole: 'heir' } : { ...fields, heirAfter: parent.id };
}
