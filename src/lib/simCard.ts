import { DECEASED_STATE, DYNASTY_ROLES } from './constants.ts';
import { simDynastyRisk, type DynastyRisk } from './dynastyMenu.ts';
import { dynastyKey, dynastyPhrase, type DynastyName } from './generations.ts';
import { gapText, type PartnerCandidate } from './partners.ts';
import { cardName } from './plan.ts';
import type { SimMarker, SimNode } from '../types/whiteboard.ts';
import { markersOf } from './markers.ts';
import { topTitle } from './titles.ts';

export type SimCardOptions = {
  /** Every dynasty's name on the board (dynastyNames), for "Watson dynasty". */
  dynasties: Map<string, DynastyName>;
  /** The dynasties at risk (dynastyRiskMap): "at risk" follows theirs, as on the board. */
  risks: ReadonlyMap<string, DynastyRisk>;
  /** Set for a suggested partner: how close in life they are. */
  candidate?: PartnerCandidate;
  /**
   * What they are, first on the grey line, in place of the age gap or the
   * life stage: "Elder", "Heir · Young Adult", "Parent · Elder".
   */
  what?: string;
  /** Add the world after the household: a list that isn't grouped by world. */
  world?: boolean;
  /** Leave the dynasty off: a dynasty's own list names it in its title. */
  noDynasty?: boolean;
  /** Two lines, as a bloodline's list reads: the name, then what they are (whose child, life stage). No household, nothing in amber. */
  brief?: boolean;
  /** A blood relative: found by name, never suggested. */
  related?: boolean;
  /** Kin the finder lets in ("second cousin"), said in place of "related". */
  kin?: string;
  /**
   * Family too close for the game to let them romance or marry: a small
   * prohibited mark after the name, this its tip ("First cousin: the game
   * won’t let them romance or marry"). Only a mark: any plan stays possible.
   */
  forbidden?: string;
  /** The board's markers: those the sim carries show before the name, as on the board. */
  markerDefs?: readonly SimMarker[];
  married?: boolean;
  /**
   * Who they're with now, by name ("Married to Bob Pancakes"), first on the
   * amber line in place of a bare "married" or "in a romance" (coupleLine).
   */
  couples?: string;
  /** More to weigh, after the rest (the adoption list's "has 2 parents"). */
  extra?: string[];
};

/** One thing to weigh on a card's amber line; `risk` is "at risk", set apart as on the board. */
export type SimCardFlag = { text: string; risk?: true };

/** A sim card's three lines. */
export type SimCardLines = {
  /** Their labels' symbols, then their dynasty role's mark (👑 ⚜️ 🥀), as text; or nothing. */
  mark: string;
  /** The labels they carry, for their symbols in colour before the name. */
  labels: SimMarker[];
  /** Their dynasty role's mark alone, or nothing. */
  roleMark: string;
  name: string;
  /** Grey: what they are, then where they live. */
  meta: string;
  /** Amber: what to weigh. Empty for none. */
  flags: SimCardFlag[];
  /** Why their dynasty is at risk, as the board card's tip says it: "The Kim dynasty is at risk: no heir". */
  riskTitle?: string;
};

/**
 * One sim in any list on the board, the same everywhere: their dynasty
 * role's mark and name; what they are and where they live, in grey; then
 * what to weigh, in amber (related, married or in a romance, not aging now,
 * their dynasty, and "at risk" after it when it could die out, as the board
 * card says it). A sim who passed away says so on the grey line.
 */
export function simCardLines(p: SimNode, o: SimCardOptions): SimCardLines {
  const c = o.candidate;
  const passed = p.state === DECEASED_STATE;
  // A partner's age is weighed from where they are in life; anyone else's
  // only when the save says so for their life stage now.
  const frozen = c ? !!c.frozen : !passed && !!p.life?.frozen && p.life.stage === p.age;
  const title = o.brief ? undefined : topTitle(p);
  const meta = [
    o.what ?? (c ? gapText(c) : p.age),
    title ? title.title : '',
    passed ? 'passed away' : '',
    o.brief ? '' : p.hh || 'no household',
    o.world && !o.brief ? p.world : '',
  ];
  const phrase = p.dynasty && !o.noDynasty ? dynastyPhrase(o.dynasties.get(dynastyKey(p) ?? '') ?? { name: p.dynasty }) : '';
  // A dynasty's own list says it once, under its title, not on each card.
  const risk = phrase ? simDynastyRisk(p, o.risks) : undefined;
  const flags: SimCardFlag[] = o.brief
    ? []
    : [
        ...[
          o.couples ?? '',
          o.kin ?? (o.related ? 'related' : ''),
          o.couples !== undefined ? '' : o.married ? 'married' : c?.taken ? 'in a romance' : '',
          frozen ? 'not aging now' : '',
          phrase,
        ]
          .filter(Boolean)
          .map((text) => ({ text })),
        ...(risk ? [{ text: 'at risk', risk: true as const }] : []),
        ...(o.extra ?? []).filter(Boolean).map((text) => ({ text })),
      ];
  const labels = o.markerDefs ? markersOf(p, o.markerDefs) : [];
  const roleMark = p.dynastyRole ? DYNASTY_ROLES[p.dynastyRole].mark : '';
  return {
    mark: [...labels.map((m) => m.mark), roleMark].filter(Boolean).join(' '),
    labels,
    roleMark,
    name: cardName(p),
    meta: meta.filter(Boolean).join(' · '),
    flags,
    ...(risk ? { riskTitle: `The ${phrase} is at risk: ${risk}` } : {}),
  };
}

/**
 * A sim card as one line of text, for a list copied to paste elsewhere: the
 * card's own words in its order, "👑 Marilla Cuthbert – Elder · Green Gables
 * · Cuthbert dynasty · at risk".
 */
export function simCardText(p: SimNode, o: SimCardOptions): string {
  const { mark, name, meta, flags } = simCardLines(p, o);
  const rest = [meta, ...flags.map((f) => f.text)].filter(Boolean).join(' · ');
  return `${mark ? `${mark} ` : ''}${name}${rest ? ` – ${rest}` : ''}`;
}

/** A card's button class: a sim who passed away fades, as on the board; `on` is a menu's keyboard pick. */
export function simCardClass(p: SimNode, on = false): string {
  return ['simcard', p.state === DECEASED_STATE ? 'simcard--passed' : '', on ? 'simcard--on' : ''].filter(Boolean).join(' ');
}
