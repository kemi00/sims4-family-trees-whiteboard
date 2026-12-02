import { COL } from '../lib/constants.ts';
import type { Relation, RelationMark } from '../lib/relations.ts';
import { textWidth } from '../lib/textWidth.ts';
import { HEART_D } from './EdgeLayer.tsx';
import { LockGlyph } from './LockGlyph.tsx';

/** The card's ink (--ink) and its quieter grey (--ink-2), as the card's own text is drawn. */
const INK = '#1b2b3a';
const INK_2 = '#5a6675';
/** The tab's edge (--press-line). */
const EDGE = '#aeb9c7';

const H = 20;
const PAD = 8;
const GAP = 5;
const FONT = 11;
/** How wide each mark is drawn. */
const MARK_W: Record<RelationMark, number> = { game: 7, board: 7, married: 12, partner: 10, ex: 14 };
const LOCK_W = 7;

/** The mark a tab starts with, centred on (x, y): a dot, a hollow dot, rings, a heart, rings apart. */
export function RelationGlyph({ mark, x = 0, y = 0 }: { mark: RelationMark; x?: number; y?: number }) {
  switch (mark) {
    case 'game':
      return <circle cx={x} cy={y} r={3.5} fill={INK} />;
    case 'board':
      return <circle cx={x} cy={y} r={3} fill="#fff" stroke={INK_2} strokeWidth={1.4} />;
    case 'married':
      return (
        <g fill="none" stroke={COL.marriage} strokeWidth={1.4}>
          <circle cx={x - 2.4} cy={y} r={3.4} />
          <circle cx={x + 2.4} cy={y} r={3.4} />
        </g>
      );
    case 'partner':
      return <path d={HEART_D} fill={COL.romance} transform={`translate(${x} ${y}) scale(0.42) translate(-12 -12.2)`} />;
    case 'ex':
      return (
        <g fill="none" stroke={COL.marriage} strokeWidth={1.4} opacity={0.6}>
          <circle cx={x - 3.6} cy={y} r={3.2} />
          <circle cx={x + 3.6} cy={y} r={3.2} />
        </g>
      );
  }
}

/**
 * What a relative is to the picked sim, on a tab that sits across the top
 * of their card, where their family line comes in: the mark, then the
 * word ("Great-aunt"). Its tip says how ("Agnes is Cassandra’s
 * great-aunt", then the family path). A label wider than `maxW` (a long
 * name's "Montgomery’s grandmother") is set smaller. Zoomed out too far
 * for words (`words` false), only the mark shows, on a disc `scale` times
 * its size, so it stays big enough to see.
 */
export function RelationTab({
  relation,
  cx,
  words,
  scale = 1,
  maxW = Infinity,
}: {
  relation: Relation;
  cx: number;
  words: boolean;
  scale?: number;
  /** The widest the tab may be: a long name's words are set smaller to keep within it. */
  maxW?: number;
}) {
  const { label, mark, secret, how } = relation;
  const markW = MARK_W[mark] + (secret ? 3 + LOCK_W : 0);
  if (!words) {
    const r = Math.max(9, markW / 2 + 4);
    return (
      <g className="reltab" transform={`translate(${cx},0) scale(${scale})`} data-tip={how}>
        <circle r={r} fill="#fff" stroke={EDGE} strokeWidth={1} />
        <RelationGlyph mark={mark} x={secret ? -(3 + LOCK_W) / 2 : 0} />
        {secret && <LockGlyph x={MARK_W[mark] / 2 + 3 - (3 + LOCK_W) / 2 + LOCK_W / 2} y={0} color={INK} size={7} />}
      </g>
    );
  }
  const natural = textWidth(label, FONT, 600);
  const room = maxW - (PAD + markW + GAP + PAD + 1);
  const font = natural > room ? Math.max(8.5, Math.floor(((FONT * room) / natural) * 2) / 2) : FONT;
  const w = PAD + markW + GAP + (font === FONT ? natural : textWidth(label, font, 600)) + PAD + 1;
  const left = -w / 2;
  return (
    <g className="reltab" transform={`translate(${cx},0)`} data-tip={how}>
      <rect x={left} y={-H / 2} width={w} height={H} rx={H / 2} fill="#fff" stroke={EDGE} strokeWidth={1} />
      <RelationGlyph mark={mark} x={left + PAD + MARK_W[mark] / 2} />
      {secret && <LockGlyph x={left + PAD + MARK_W[mark] + 3 + LOCK_W / 2} y={0} color={INK} size={7} />}
      <text x={left + PAD + markW + GAP} y={font * 0.355} fontSize={font} fontWeight={600} fill={INK}>
        {label}
      </text>
    </g>
  );
}
