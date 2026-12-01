import type { ReactNode } from 'react';
import { COL, LINK_STROKE, OTHER_LINK_WIDTH, UEDIT, otherLinkDots } from '../lib/constants.ts';
import { DivorcePill, HeartPill, RingPill, SecretLoversPill } from './EdgeLayer.tsx';
import { LockGlyph } from './LockGlyph.tsx';

/** What a Connect choice draws on the board, shown on its tile. */
export type LinkMarkKind =
  | 'married'
  | 'partners'
  | 'secretlovers'
  | 'divorced'
  | 'parent'
  | 'secretparent'
  | 'child'
  | 'secretchild'
  | 'sibling'
  | 'together'
  | 'other';

/** The Key's sample size (Legend), so a tile's mark reads as the Key's. */
const W = 26;
const H = 15;

function Box({ viewBox = `0 0 ${W} ${H}`, children }: { viewBox?: string; children: ReactNode }) {
  return (
    <svg className="linkmark" viewBox={viewBox} width={W} height={H} aria-hidden="true">
      {children}
    </svg>
  );
}

/** A family shape in board lines, arrowheads where a line meets a child, as the Key draws them. */
function Shape({ d, into = [], up = [], lock }: { d: string; into?: number[]; up?: number[]; lock?: boolean }) {
  return (
    <Box>
      <path d={d} fill="none" stroke={COL.blood} strokeWidth={1.7} strokeLinejoin="round" strokeLinecap="round" />
      {into.map((x) => (
        <polygon key={`d${x}`} points={`${x},${H} ${x - 2.6},${H - 4} ${x + 2.6},${H - 4}`} fill={COL.blood} />
      ))}
      {up.map((x) => (
        <polygon key={`u${x}`} points={`${x},0 ${x - 2.6},4 ${x + 2.6},4`} fill={COL.blood} />
      ))}
      {lock && (
        <>
          <circle cx={W / 2} cy={H / 2} r={5.4} fill="#fff" stroke={`${COL.blood}55`} strokeWidth={1} />
          <LockGlyph x={W / 2} y={H / 2} color={COL.blood} size={6.4} />
        </>
      )}
    </Box>
  );
}

/** A couple's badge on the line between them, drawn by the board's own pills. */
function Pill({ line = COL.marriage, children }: { line?: string; children: ReactNode }) {
  return (
    <Box viewBox="-22 -13 44 26">
      <line x1={-22} y1={0} x2={22} y2={0} stroke={line} strokeWidth={LINK_STROKE} />
      {children}
    </Box>
  );
}

/**
 * The mark a link draws on the board, at the Key's size: the couple's
 * badge, the family shape (a fork down to a child, up from one, the
 * co-parents' U, the siblings' bracket), a padlock for a secret, the
 * dotted line of an other link.
 */
export function LinkMark({ kind }: { kind: LinkMarkKind }) {
  switch (kind) {
    case 'married':
      return (
        <Pill>
          <RingPill x={0} y={0} color={COL.marriage} />
        </Pill>
      );
    case 'partners':
      return (
        <Pill line={COL.romance}>
          <HeartPill x={0} y={0} color={COL.romance} />
        </Pill>
      );
    case 'secretlovers':
      return (
        <Pill line={COL.romance}>
          <SecretLoversPill x={0} y={0} color={COL.romance} />
        </Pill>
      );
    case 'divorced':
      return (
        <Pill>
          <DivorcePill x={0} y={0} color={COL.marriage} />
        </Pill>
      );
    case 'parent':
    case 'secretparent':
      // They are above: the line goes down from them to the other.
      return <Shape d="M13 1.5 V6 M5 11 V6 H21 V11" into={[5, 21]} lock={kind === 'secretparent'} />;
    case 'child':
    case 'secretchild':
      // They are below: the line comes down to them.
      return <Shape d="M13 4 V9 M5 13.5 V9 H21 V13.5" up={[13]} lock={kind === 'secretchild'} />;
    case 'sibling':
      return <Shape d="M5 13.5 V3 H21 V13.5" />;
    case 'together':
      return <Shape d="M5 1.5 V6 H21 V1.5 M13 6 V11" into={[13]} />;
    case 'other':
      return (
        <Box>
          <line
            x1={4}
            y1={H / 2}
            x2={W - 4}
            y2={H / 2}
            stroke={UEDIT}
            strokeWidth={OTHER_LINK_WIDTH}
            strokeDasharray={otherLinkDots(OTHER_LINK_WIDTH)}
            strokeLinecap="round"
          />
        </Box>
      );
  }
}
