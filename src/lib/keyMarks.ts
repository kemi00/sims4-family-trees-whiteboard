import { DECEASED_STATE, NOT_IN_WORLD } from './constants.ts';
import { isUnhousedGid } from './unhoused.ts';
import { edgeSourceOf, endedByPassing, isPet } from './utils.ts';
import type { Edge, SimNode } from '../types/whiteboard.ts';

/**
 * The key teaches the board's grammar (family lines, the family shapes,
 * married, tags) always, and the marks below only when the board shows one:
 * a board without pets has no pet lane to explain. "Show every mark" in the
 * key brings the rest back.
 */
export type KeyMark =
  | 'secretParent'
  | 'romance'
  | 'secretLovers'
  | 'divorced'
  | 'partnerPassed'
  | 'dynastyRoles'
  | 'deceased'
  | 'fromSave'
  | 'pets'
  | 'unhoused'
  | 'notInWorld'
  | 'freeLots'
  | 'added'
  | 'plannedRole'
  | 'offPlan'
  | 'closing'
  | 'householdWarn'
  | 'otherLink'
  | 'jump'
  | 'pastLine';

export const ALL_KEY_MARKS: ReadonlySet<KeyMark> = new Set<KeyMark>([
  'secretParent',
  'romance',
  'secretLovers',
  'divorced',
  'partnerPassed',
  'dynastyRoles',
  'deceased',
  'fromSave',
  'pets',
  'unhoused',
  'notInWorld',
  'freeLots',
  'added',
  'plannedRole',
  'offPlan',
  'closing',
  'householdWarn',
  'otherLink',
  'jump',
  'pastLine',
]);

/** The marks the board shows now: its cards and links as drawn (filters applied). */
export function keyMarks(board: {
  nodes: readonly SimNode[];
  edges: readonly Edge[];
  /** A Free lots box is on the board. */
  freeLots: boolean;
  /** Something is flagged off plan. */
  offPlan: boolean;
  /** A household tag has a closing badge. */
  closing: boolean;
  /** A household tag has a ⚠: a home still to choose, or past the household limit. */
  householdWarn?: boolean;
  /** By generation, a chip names a relative who stands elsewhere. */
  jumps?: boolean;
}): Set<KeyMark> {
  const out = new Set<KeyMark>();
  const dead = new Set(board.nodes.filter((n) => n.state === DECEASED_STATE).map((n) => n.id));
  for (const e of board.edges) {
    if (edgeSourceOf(e) !== 'planned' && endedByPassing(e, (id) => dead.has(id))) out.add('partnerPassed');
    if (e.type === 'parent' && dead.has(e.a) && dead.has(e.b)) out.add('pastLine');
    if (e.type === 'parent' && e.secret) out.add('secretParent');
    else if (e.type === 'romance') out.add(e.secret ? 'secretLovers' : 'romance');
    else if (e.type === 'divorced') out.add('divorced');
    else if (e.type === 'custom') out.add('otherLink');
  }
  for (const n of board.nodes) {
    if (n.added) out.add('added');
    else if (n.fromSave) out.add('fromSave');
    if (n.dynastyRole) out.add(n.dynastyPlan === 'member' || n.dynastyPlan === 'role' ? 'plannedRole' : 'dynastyRoles');
    if (n.state === DECEASED_STATE) out.add('deceased');
    if (isPet(n)) out.add('pets');
    if (isUnhousedGid(n.gid)) out.add('unhoused');
    if (n.world === NOT_IN_WORLD) out.add('notInWorld');
  }
  if (board.freeLots) out.add('freeLots');
  if (board.offPlan) out.add('offPlan');
  if (board.closing) out.add('closing');
  if (board.householdWarn) out.add('householdWarn');
  if (board.jumps) out.add('jump');
  return out;
}
