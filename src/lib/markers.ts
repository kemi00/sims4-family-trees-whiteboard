import type { PlannerData, SimMarker, SimNode } from '../types/whiteboard.ts';
import { fold } from './utils.ts';

/**
 * The symbols a label can have, each with its colour on the cards: plain
 * text symbols every system draws as text (none turns into an emoji), none
 * of them a mark the board already uses (dynasty roles, the ⚠ of a plan the
 * game went against). Sixteen, in the order the picker shows them, two rows
 * of eight; the square, note, cross and flag came Dec 1.
 */
export const MARKER_SYMBOLS: readonly { mark: string; color: string; name: string }[] = [
  { mark: '★', color: '#b45309', name: 'star' },
  { mark: '◆', color: '#0f766e', name: 'diamond' },
  { mark: '●', color: '#1d4ed8', name: 'dot' },
  { mark: '▲', color: '#4d7c0f', name: 'triangle' },
  { mark: '■', color: '#7c3aed', name: 'square' },
  { mark: '✦', color: '#0369a1', name: 'four-pointed star' },
  { mark: '☾', color: '#4338ca', name: 'moon' },
  { mark: '✿', color: '#a21caf', name: 'flower' },
  { mark: '♣', color: '#15803d', name: 'club' },
  { mark: '♠', color: '#334155', name: 'spade' },
  { mark: '♥', color: '#be123c', name: 'heart' },
  { mark: '♪', color: '#db2777', name: 'note' },
  { mark: '✚', color: '#c2410c', name: 'cross' },
  { mark: '⚑', color: '#0e7490', name: 'flag' },
  { mark: '§', color: '#a16207', name: 'simoleon' },
  { mark: '⊘', color: '#9f1239', name: 'circle with a stroke' },
];

/**
 * Labels (the player's word for markers; the data keeps "markers"). Boards
 * used to start with these two; a board that never changed its list keeps
 * the ones a sim carries, and a new board starts with none.
 */
export const PRESET_MARKERS: readonly SimMarker[] = [
  { id: 'illegitimate', label: 'Illegitimate', mark: '⊘' },
  { id: 'wealthy', label: 'Wealthy', mark: '§' },
];

/**
 * The board's labels: its own list once the player changed it; before that,
 * the two old starters some sim carries, so nothing given is lost.
 */
export function boardMarkers(planner: Pick<PlannerData, 'markers'>, nodes: readonly Pick<SimNode, 'markers'>[] = []): readonly SimMarker[] {
  if (planner.markers) return planner.markers;
  const used = new Set(nodes.flatMap((n) => n.markers ?? []));
  return PRESET_MARKERS.filter((m) => used.has(m.id));
}

/** A symbol's colour on the cards. */
export function markerColor(mark: string): string {
  return MARKER_SYMBOLS.find((s) => s.mark === mark)?.color ?? '#475569';
}

/** The markers a sim carries, in the board's order; ids of markers since removed are left out. */
export function markersOf(n: Pick<SimNode, 'markers'>, defs: readonly SimMarker[]): SimMarker[] {
  if (!n.markers?.length) return [];
  const has = new Set(n.markers);
  return defs.filter((d) => has.has(d.id));
}

/** A new marker's id, not one the board has. */
export function newMarkerId(defs: readonly SimMarker[]): string {
  let i = defs.length + 1;
  while (defs.some((d) => d.id === `m${i}`)) i++;
  return `m${i}`;
}

/** The board's markers carried by at least one of these sims, for the Key. */
export function markersInUse(nodes: readonly Pick<SimNode, 'markers'>[], defs: readonly SimMarker[]): SimMarker[] {
  const used = new Set(nodes.flatMap((n) => n.markers ?? []));
  return defs.filter((d) => used.has(d.id));
}

/** How many sims carry each label, by id. */
export function markerCounts(nodes: readonly Pick<SimNode, 'markers'>[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const n of nodes) for (const id of new Set(n.markers ?? [])) out.set(id, (out.get(id) ?? 0) + 1);
  return out;
}

/**
 * The labels to suggest while giving one to a sim: the board's labels the
 * sim doesn't have yet whose name holds what was typed, those starting with
 * it first, then the most used, then A to Z. `exact` is a label already
 * named what was typed (any case, any accents), so no second one is made.
 */
export function markerSuggestions(
  defs: readonly SimMarker[],
  counts: ReadonlyMap<string, number>,
  query: string,
  has: ReadonlySet<string>,
): { list: SimMarker[]; exact: SimMarker | undefined } {
  const q = fold(query.trim());
  const exact = q ? defs.find((d) => fold(d.label) === q) : undefined;
  const list = defs
    .filter((d) => !has.has(d.id) && (!q || fold(d.label).includes(q)))
    .map((d) => ({ d, starts: q ? fold(d.label).startsWith(q) : false, n: counts.get(d.id) ?? 0 }))
    .sort((a, b) => Number(b.starts) - Number(a.starts) || b.n - a.n || a.d.label.localeCompare(b.d.label))
    .map((x) => x.d);
  return { list, exact };
}

/**
 * A new label's symbol: the first no label has yet, so it stands apart on
 * the cards, in the picker's order from the star on; the simoleon and the
 * struck circle come last there, as they say something of their own. A star
 * once all are taken.
 */
export function freeMarkerSymbol(defs: readonly SimMarker[]): string {
  const taken = new Set(defs.map((d) => d.mark));
  return MARKER_SYMBOLS.find((s) => !taken.has(s.mark))?.mark ?? '★';
}

/**
 * These sims given a label (`on`), or with it taken off: a new list with
 * only the sims that change replaced. Pets are the caller's to leave out.
 */
export function withMarker<T extends Pick<SimNode, 'id' | 'markers'>>(nodes: readonly T[], ids: ReadonlySet<string>, markerId: string, on: boolean): T[] {
  return nodes.map((n) => {
    if (!ids.has(n.id)) return n;
    const has = !!n.markers?.includes(markerId);
    if (has === on) return n;
    const left = on ? [...(n.markers ?? []), markerId] : (n.markers ?? []).filter((id) => id !== markerId);
    const { markers: _all, ...rest } = n;
    return (left.length ? { ...rest, markers: left } : rest) as T;
  });
}

/** One label folded into another: every sim with `from` has `into` instead, once. */
export function mergeMarker<T extends Pick<SimNode, 'markers'>>(nodes: readonly T[], from: string, into: string): T[] {
  return nodes.map((n) => {
    if (!n.markers?.includes(from)) return n;
    const left = [...new Set(n.markers.map((id) => (id === from ? into : id)))];
    return { ...n, markers: left };
  });
}

/** The label already named this (any case, any accents), other than `except`: renaming into it merges. */
export function markerNamed(defs: readonly SimMarker[], name: string, except?: string): SimMarker | undefined {
  const q = fold(name.trim());
  return q ? defs.find((d) => d.id !== except && fold(d.label) === q) : undefined;
}
