import type { Viewport } from '../types/whiteboard.ts';

/** A card's box in board units. */
export type Placed = { x: number; y: number; w: number; h: number };

/** The screen the view shows: its size, and the column the rows' names take on the left (0 by household). */
export type Screen = { w: number; h: number; rail: number };

const centre = (n: Placed, v: Viewport) => ({ x: (n.x + n.w / 2) * v.k + v.tx, y: (n.y + n.h / 2) * v.k + v.ty });

/**
 * The sims a change keeps where they were on screen: the picked ones still
 * on screen, else the card nearest the middle of the screen. Only sims drawn
 * both before and after count; `skip` is one that just arrived.
 */
export function anchorIds(
  was: Record<string, Placed>,
  now: Record<string, Placed>,
  view: Viewport,
  screen: Screen,
  picked: readonly string[],
  skip: string | null = null,
): string[] {
  const usable = (id: string) => {
    const n = was[id];
    if (id === skip || !n || !now[id]) return false;
    const c = centre(n, view);
    return c.x > screen.rail && c.x < screen.w && c.y > 0 && c.y < screen.h;
  };
  const fromPick = picked.filter(usable);
  if (fromPick.length) return fromPick;
  const mid = { x: (screen.rail + screen.w) / 2, y: screen.h / 2 };
  let best: string | null = null;
  let bestD = Infinity;
  for (const id in was) {
    if (!usable(id)) continue;
    const c = centre(was[id]!, view);
    const d = Math.hypot(c.x - mid.x, c.y - mid.y);
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best ? [best] : [];
}

/**
 * The view that puts `ids` back where they were on screen, at the same zoom,
 * now that their cards stand elsewhere on the board. With `rail`, the cards
 * also stay clear of the rows' names column. Null when nothing needs to move.
 */
export function keepAnchor(
  ids: readonly string[],
  was: Record<string, Placed>,
  now: Record<string, Placed>,
  view: Viewport,
  rail = 0,
): Viewport | null {
  if (!ids.length) return null;
  const avg = (at: Record<string, Placed>) => ({
    x: ids.reduce((s, id) => s + at[id]!.x + at[id]!.w / 2, 0) / ids.length,
    y: ids.reduce((s, id) => s + at[id]!.y + at[id]!.h / 2, 0) / ids.length,
  });
  const a = avg(was);
  const b = avg(now);
  const { k } = view;
  let tx = view.tx + (a.x - b.x) * k;
  const ty = view.ty + (a.y - b.y) * k;
  if (rail) {
    const left = Math.min(...ids.map((id) => now[id]!.x)) * k + tx;
    if (left < rail + 16) tx += rail + 16 - left;
  }
  return tx === view.tx && ty === view.ty ? null : { k, tx, ty };
}
