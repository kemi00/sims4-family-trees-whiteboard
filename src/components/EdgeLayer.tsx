import { memo, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ARROW_HALF_W,
  ARROW_LEN,
  COL,
  LINK_STROKE,
  LINK_STROKE_ACROSS,
  OFF_PLAN,
  OTHER_LINK_WIDTH,
  PILL_H,
  PILL_HALF_W,
  PILL_W,
  UEDIT,
  linkDash,
  otherLinkDots,
} from '../lib/constants.ts';
import { JUMP_H } from '../lib/genTreeLines.ts';
import { sharedChromeValue } from '../lib/liveScene.ts';
import { textWidth } from '../lib/textWidth.ts';
import { ptsStr } from '../lib/utils.ts';
import type { Arrow, BloodPath, BloodVert, GenJump, SecretMark, UnionRender } from '../types/whiteboard.ts';
import { LockGlyph } from './LockGlyph.tsx';

/**
 * A line's arrowheads, in its colour: which way the link runs. Inside the
 * line's own group, so they fade, highlight and move with it.
 */
function ArrowHeads({ arrows, color }: { arrows?: readonly Arrow[]; color: string }) {
  if (!arrows?.length) return null;
  return (
    <>
      {arrows.map(({ tip: [x, y], dir: [dx, dy] }) => {
        const bx = x - dx * ARROW_LEN;
        const by = y - dy * ARROW_LEN;
        const px = -dy * ARROW_HALF_W;
        const py = dx * ARROW_HALF_W;
        return (
          <polygon
            key={`${x},${y},${dx},${dy}`}
            className="link-arrow"
            points={`${x},${y} ${bx + px},${by + py} ${bx - px},${by - py}`}
            fill={color}
            stroke={color}
            strokeWidth={1}
            strokeLinejoin="round"
          />
        );
      })}
    </>
  );
}

/** Opaque capsule that masks the connector where the relationship glyph sits. */
function PillBg({
  x,
  y,
  w,
  color,
}: {
  x: number;
  y: number;
  w: number;
  color: string;
}) {
  return (
    <rect
      x={x - w / 2}
      y={y - PILL_H / 2}
      width={w}
      height={PILL_H}
      rx={PILL_H / 2}
      fill="#fff"
      stroke={`${color}44`}
      strokeWidth={1}
    />
  );
}

export function RingPill({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <>
      <PillBg x={x} y={y} w={PILL_W.marriage} color={color} />
      <circle cx={x - 5.5} cy={y} r={6.6} fill="none" stroke={color} strokeWidth={2.3} />
      <circle cx={x + 5.5} cy={y} r={6.6} fill="none" stroke={color} strokeWidth={2.3} />
    </>
  );
}

// Material "favorite" glyph, authored in a 24×24 box centred on (12, 12.2).
const HEART_D =
  'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z';

export function HeartPill({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <>
      <PillBg x={x} y={y} w={PILL_W.romance} color={color} />
      <path
        d={HEART_D}
        fill={color}
        stroke="none"
        transform={`translate(${x} ${y}) scale(0.9) translate(-12 -12.2)`}
      />
    </>
  );
}

/** Secret lovers: the romance heart with a padlock beside it. */
export function SecretLoversPill({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <>
      <PillBg x={x} y={y} w={PILL_W.secret} color={color} />
      <path
        d={HEART_D}
        fill={color}
        stroke="none"
        transform={`translate(${x - 6} ${y}) scale(0.68) translate(-12 -12.2)`}
      />
      <LockGlyph x={x + 9} y={y} color={color} size={10} />
    </>
  );
}

/** Lock on a child's top stem: one of the child's parents is a secret. */
function SecretBadge({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <>
      <circle cx={x} cy={y} r={8.5} fill="#fff" stroke={`${color}55`} strokeWidth={1} />
      <LockGlyph x={x} y={y} color={color} size={9} />
    </>
  );
}

/** A planned breakup: the romance heart, struck through. */
export function BreakupPill({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <>
      <PillBg x={x} y={y} w={PILL_W.romance} color={color} />
      <path
        d={HEART_D}
        fill={color}
        fillOpacity={0.45}
        stroke="none"
        transform={`translate(${x} ${y}) scale(0.9) translate(-12 -12.2)`}
      />
      <line x1={x - 4} y1={y + 8} x2={x + 4} y2={y - 8} stroke="#fff" strokeWidth={3.4} />
      <line x1={x - 4} y1={y + 8} x2={x + 4} y2={y - 8} stroke={color} strokeWidth={1.9} />
    </>
  );
}

export function DivorcePill({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <>
      <PillBg x={x} y={y} w={PILL_W.divorced} color={color} />
      <circle cx={x - 6.5} cy={y} r={6.3} fill="none" stroke={color} strokeWidth={2.2} />
      <circle cx={x + 6.5} cy={y} r={6.3} fill="none" stroke={color} strokeWidth={2.2} />
      {[-2.5, 1.5].map((o) => (
        <g key={o}>
          <line
            x1={x + o - 3}
            y1={y + 8}
            x2={x + o + 3}
            y2={y - 8}
            stroke="#fff"
            strokeWidth={3.4}
          />
          <line
            x1={x + o - 3}
            y1={y + 8}
            x2={x + o + 3}
            y2={y - 8}
            stroke={color}
            strokeWidth={1.9}
          />
        </g>
      ))}
    </>
  );
}

/** An off-plan couple: an amber ring round the badge and a ⚠ at its corner. */
export function OffPlanMark({ x, y }: { x: number; y: number }) {
  return (
    <g pointerEvents="none" data-tip="Off plan: your game went another way">
      <rect
        x={x - PILL_HALF_W - 2}
        y={y - PILL_H / 2 - 2}
        width={PILL_HALF_W * 2 + 4}
        height={PILL_H + 4}
        rx={PILL_H / 2 + 2}
        fill="none"
        stroke={OFF_PLAN}
        strokeWidth={2}
      />
      <circle cx={x + PILL_HALF_W} cy={y - PILL_H / 2} r={7} fill={OFF_PLAN} stroke="#fff" strokeWidth={1.4} />
      <text x={x + PILL_HALF_W} y={y - PILL_H / 2 + 3.6} fontSize={10} fontWeight={800} textAnchor="middle" fill="#fff">
        !
      </text>
    </g>
  );
}

function AddInfantPlus({
  x,
  y,
  onPointerDown,
}: {
  x: number;
  y: number;
  onPointerDown: (e: ReactPointerEvent) => void;
}) {
  const r = PILL_H / 2;
  return (
    <g
      className="union-add"
      role="button"
      aria-label="Add a child of this couple: a new sim, or one they adopt"
      style={{ cursor: 'pointer' }}
      onPointerDown={onPointerDown}
      data-tip="Add a child of this couple: a new sim, or one they adopt"
    >
      <circle
        cx={x}
        cy={y}
        r={r}
        fill={UEDIT}
        stroke="#fff"
        strokeWidth={1.4}
      />
      <text
        x={x}
        y={y + 4.5}
        fontSize={13}
        fontWeight={700}
        textAnchor="middle"
        fill="#fff"
        style={{ pointerEvents: 'none' }}
      >
        ＋
      </text>
    </g>
  );
}

/**
 * Generation view: a chip naming a relative who stands elsewhere (a child
 * beside their partner, in the partner's family; or a sim's parents), on
 * the end of their line. Pressing it takes the view there.
 */
function JumpChip({ j, className, onJump }: { j: GenJump; className: string; onJump?: (id: string) => void }) {
  const [x, y] = j.at;
  const w = Math.round(textWidth(j.label, 11, 600)) + 38;
  const ax = x + w / 2 - 19;
  return (
    <g
      className={`${className} gen-jump`}
      data-tip={j.tip}
      role="button"
      aria-label={`Go to ${j.label}`}
      style={{ cursor: 'pointer' }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => onJump?.(j.target)}
    >
      <rect x={x - w / 2} y={y - JUMP_H / 2} width={w} height={JUMP_H} rx={JUMP_H / 2} fill="#fff" stroke={COL.blood} strokeWidth={1.2} />
      <text x={x - w / 2 + 12} y={y + 4} fontSize={11} fontWeight={600} fill="#3b4757">
        {j.label}
      </text>
      <path
        d={`M${ax} ${y + 3.5} L${ax + 7} ${y - 3.5} M${ax + 2.5} ${y - 3.5} L${ax + 7} ${y - 3.5} L${ax + 7} ${y + 1}`}
        fill="none"
        stroke="#3b4757"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
}

type Props = {
  blood: BloodPath[];
  /** Index of each `blood` path in the full routed list, when culled. */
  bloodIdx?: readonly number[];
  bloodVerts: BloodVert[];
  hopD: (pts: [number, number][], verts: BloodVert[], pi: number) => string;
  unions: UnionRender[];
  customs: {
    edgeId: string;
    pts: [number, number][];
    isUser: boolean;
    a?: string;
    b?: string;
    arrows?: Arrow[];
  }[];
  secrets?: SecretMark[];
  /** Generation view: chips for relatives who stand elsewhere, and where pressing one goes. */
  jumps?: GenJump[];
  onJump?: (id: string) => void;
  endsById: ReadonlyMap<string, readonly [string, string]>;
  userEdgeIds: Set<string>;
  isSelLink: (ids: string[]) => boolean;
  connectMode: boolean;
  hitStroke: number;
  /** Visible stroke for a selected link (thicker than the default 2.3). */
  selStroke: number;
  /** The picked couple whose badge PickedUnionBadge draws above the cards: not drawn here. */
  liftedUnionId?: string;
  /** Planned steps in each couple's story, by the link drawn for them (two or more). */
  storySteps?: ReadonlyMap<string, number>;
  onLinkClick: (ids: string[], e: ReactPointerEvent) => void;
  /** A couple's line was pressed: `edgeId` is the one drawn there, on top of any other between them. */
  onUnionClick: (a: string, b: string, e: ReactPointerEvent, edgeId: string) => void;
  onAddInfant: (u: UnionRender, e: ReactPointerEvent) => void;
  worldById?: ReadonlyMap<string, string>;
  gidById?: ReadonlyMap<string, string>;
  /** A highlighted family's links (familyOf): the rest fade behind them. */
  focusEdgeIds?: ReadonlySet<string> | null;
  /** Planned couples the game went against: their badge gets an amber ring and a ⚠. */
  offPlanEdgeIds?: ReadonlySet<string>;
  /**
   * Sims who have passed away. A couple with a partner who passed is over
   * (endedByPassing): its line and badge stay as their history, very faded,
   * with no ＋ for a baby. A parent line fades the same way when everyone it
   * joins has passed away; a line to a living child is drawn as ever.
   */
  deadIds?: ReadonlySet<string>;
};

/**
 * A couple's line and badge colours. Violet means planned, not in the save
 * yet, for divorces as for every couple: a divorce from the save is gray like
 * a marriage. A planned divorce or breakup is violet too, drawn as it will be.
 */
function unionColors(u: UnionRender, picked: boolean): { line: string; pill: string } {
  if (picked) return { line: '#1b6cd6', pill: '#1b6cd6' };
  const line = u.isUser || u.ending ? UEDIT : COL.marriage;
  return { line, pill: u.type === 'romance' && !u.ending ? COL.romance : line };
}

/** A couple a passing ended (endedByPassing): very faded, with no ＋ for a baby. */
function unionPassed(u: UnionRender, deadIds: ReadonlySet<string> | undefined): boolean {
  return !!deadIds && !u.isUser && (u.type === 'marriage' || u.type === 'romance') && (deadIds.has(u.a) || deadIds.has(u.b));
}

/** A couple's badge on its line, with the ＋ for a baby under it (shown on hover, or when picked). */
/** How many planned steps a couple's story has, at the badge's top left (two or more). */
function StoryCount({ x, y, n }: { x: number; y: number; n: number }) {
  const cx = x - PILL_HALF_W;
  const cy = y - PILL_H / 2;
  return (
    <g pointerEvents="none" data-tip={`${n} planned steps in their story`}>
      <circle cx={cx} cy={cy} r={7} fill={UEDIT} stroke="#fff" strokeWidth={1.4} />
      <text x={cx} y={cy + 3.4} fontSize={9.5} fontWeight={800} textAnchor="middle" fill="#fff">
        {n > 9 ? '9+' : n}
      </text>
    </g>
  );
}

function UnionBadge({
  u,
  picked,
  color,
  passed,
  offPlan,
  steps = 0,
  scale = 1,
  onAddInfant,
}: {
  u: UnionRender;
  picked: boolean;
  color: string;
  passed: boolean;
  offPlan: boolean;
  /** Planned steps in the couple's story: counted on the badge from two. */
  steps?: number;
  /** Grown about the badge's centre, to keep its size on screen when zoomed out. */
  scale?: number;
  onAddInfant: (u: UnionRender, e: ReactPointerEvent) => void;
}) {
  const { rx: x, ry: y } = u;
  return (
    <g
      className={picked ? 'union-pill union-pill--plus' : 'union-pill'}
      transform={scale > 1 ? `translate(${x} ${y}) scale(${scale}) translate(${-x} ${-y})` : undefined}
    >
      {(u.type === 'divorced' || (u.type === 'marriage' && u.ending)) && <DivorcePill x={x} y={y} color={color} />}
      {u.type === 'romance' && u.ending && <BreakupPill x={x} y={y} color={color} />}
      {u.type === 'romance' &&
        !u.ending &&
        (u.secret ? <SecretLoversPill x={x} y={y} color={color} /> : <HeartPill x={x} y={y} color={color} />)}
      {u.type === 'marriage' && !u.ending && <RingPill x={x} y={y} color={color} />}
      {offPlan && <OffPlanMark x={x} y={y} />}
      {steps > 1 && <StoryCount x={x} y={y} n={steps} />}
      {!passed && (
        <AddInfantPlus
          x={x}
          y={y + PILL_H}
          onPointerDown={(e) => {
            e.stopPropagation();
            onAddInfant(u, e);
          }}
        />
      )}
    </g>
  );
}

/**
 * The picked couple's badge and ＋, drawn above the cards. Zoomed out it
 * grows (`scale`) to stay as easy to see and tap as its bold line, and its
 * partners' cards would hide its sides. A link group (data-ends), so a live
 * drag carries it along with its line.
 */
export function PickedUnionBadge({
  u,
  scale,
  deadIds,
  offPlan,
  steps,
  worldById,
  gidById,
  onUnionClick,
  onAddInfant,
}: {
  u: UnionRender;
  scale: number;
  /** Planned steps in the couple's story. */
  steps?: number;
  deadIds?: ReadonlySet<string>;
  offPlan: boolean;
  worldById?: ReadonlyMap<string, string>;
  gidById?: ReadonlyMap<string, string>;
  onUnionClick: (a: string, b: string, e: ReactPointerEvent, edgeId: string) => void;
  onAddInfant: (u: UnionRender, e: ReactPointerEvent) => void;
}) {
  return (
    <g
      className="link edge sel"
      data-ends={JSON.stringify([u.a, u.b])}
      {...chromeDataProps([u.a, u.b], worldById, gidById)}
      onPointerDown={(e) => {
        e.stopPropagation();
        onUnionClick(u.a, u.b, e, u.edgeId);
      }}
    >
      <UnionBadge
        u={u}
        picked
        color={unionColors(u, true).pill}
        passed={unionPassed(u, deadIds)}
        offPlan={offPlan}
        steps={steps}
        scale={scale}
        onAddInfant={onAddInfant}
      />
    </g>
  );
}

const STROKE = LINK_STROKE;
const STROKE_ACROSS = LINK_STROKE_ACROSS;
const dashFor = linkDash;

/** Link class: selected, or faded behind a highlighted family. */
function linkClass(
  selected: boolean,
  ids: readonly string[] | undefined,
  focus: ReadonlySet<string> | null | undefined,
): string {
  if (selected) return 'link edge sel';
  if (focus && !ids?.some((id) => focus.has(id))) return 'link edge edge--faded';
  return 'link edge';
}

function nodeIdsFromEdges(
  edgeIds: string[] | undefined,
  endsById: ReadonlyMap<string, readonly [string, string]>,
): string[] {
  if (!edgeIds?.length) return [];
  const s = new Set<string>();
  for (const id of edgeIds) {
    const ab = endsById.get(id);
    if (!ab) continue;
    s.add(ab[0]);
    s.add(ab[1]);
  }
  return [...s];
}

function chromeDataProps(
  nodeIds: readonly string[],
  worldById: ReadonlyMap<string, string> | undefined,
  gidById: ReadonlyMap<string, string> | undefined,
): { 'data-world'?: string; 'data-gid'?: string } {
  const world = sharedChromeValue(nodeIds, worldById);
  const gid = sharedChromeValue(nodeIds, gidById);
  return {
    ...(world ? { 'data-world': world } : {}),
    ...(gid ? { 'data-gid': gid } : {}),
  };
}

export const EdgeLayer = memo(function EdgeLayer({
  blood,
  bloodIdx,
  bloodVerts,
  hopD,
  unions,
  customs,
  secrets,
  jumps,
  onJump,
  endsById,
  userEdgeIds,
  isSelLink,
  connectMode,
  hitStroke,
  selStroke,
  liftedUnionId,
  storySteps,
  onLinkClick,
  onUnionClick,
  onAddInfant,
  worldById,
  gidById,
  focusEdgeIds,
  offPlanEdgeIds,
  deadIds,
}: Props) {
  return (
    <g id="lEdges">
      {blood.map((p, i) => {
        const pi = bloodIdx?.[i] ?? i;
        const isU = p.ids?.some((id) => userEdgeIds.has(id));
        const selected = isSelLink(p.ids);
        const col = selected ? '#1b6cd6' : isU ? UEDIT : COL.blood;
        const d = hopD(p.pts, bloodVerts, pi);
        const nodeIds = nodeIdsFromEdges(p.ids, endsById);
        // Everyone this line joins has passed away: it fades, as a couple's line does.
        const passed = nodeIds.length > 1 && nodeIds.every((id) => deadIds?.has(id));
        return (
          <g
            key={`blood-${pi}`}
            className={`${linkClass(selected, p.ids, focusEdgeIds)}${passed ? ' blood--passed' : ''}`}
            data-ends={nodeIds.length ? JSON.stringify(nodeIds) : ''}
            {...chromeDataProps(nodeIds, worldById, gidById)}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (p.ids?.length) onLinkClick(p.ids, e);
            }}
          >
            <path
              d={d}
              fill="none"
              stroke={col}
              strokeWidth={selected ? selStroke : p.cross ? STROKE_ACROSS : STROKE}
              strokeDasharray={
                p.cross ? dashFor(selected ? selStroke : STROKE_ACROSS) : undefined
              }
              strokeLinejoin="round"
              strokeLinecap={p.cross ? 'butt' : 'round'}
              style={selected ? { pointerEvents: 'none' } : undefined}
            />
            <ArrowHeads arrows={p.arrows} color={col} />
            <path
              d={d}
              fill="none"
              stroke="transparent"
              strokeWidth={hitStroke}
            />
          </g>
        );
      })}
      {unions.map((u) => {
        const sq = isSelLink([u.edgeId]);
        const { line: lc, pill: pc } = unionColors(u, sq);
        const passed = unionPassed(u, deadIds);
        return (
          <g
            key={u.edgeId}
            className={`${linkClass(sq, [u.edgeId], focusEdgeIds)}${passed ? ' union--passed' : ''}`}
            data-tip={passed ? 'Together until a passing\nNothing to divorce or plan.' : undefined}
            data-ends={JSON.stringify([u.a, u.b])}
            {...chromeDataProps([u.a, u.b], worldById, gidById)}
            style={{ cursor: connectMode ? 'crosshair' : undefined }}
            onPointerDown={(e) => {
              e.stopPropagation();
              onUnionClick(u.a, u.b, e, u.edgeId);
            }}
          >
            <polyline
              points={u.pts}
              fill="none"
              stroke="transparent"
              strokeWidth={hitStroke}
            />
            <polyline
              points={u.pts}
              fill="none"
              stroke={lc}
              strokeWidth={sq ? selStroke : u.cross ? STROKE_ACROSS : STROKE}
              strokeDasharray={u.cross ? dashFor(sq ? selStroke : STROKE_ACROSS) : undefined}
              strokeLinejoin="round"
              strokeLinecap={u.cross ? 'butt' : 'round'}
            />
            <ArrowHeads arrows={u.arrows} color={lc} />
            {u.edgeId !== liftedUnionId && (
              <UnionBadge
                u={u}
                picked={sq}
                color={pc}
                passed={passed}
                offPlan={!!offPlanEdgeIds?.has(u.edgeId)}
                steps={storySteps?.get(u.edgeId)}
                onAddInfant={onAddInfant}
              />
            )}
          </g>
        );
      })}
      {secrets?.map((m) => {
        const sq = isSelLink(m.ids);
        const nodeIds = nodeIdsFromEdges(m.ids, endsById);
        const passed = nodeIds.length > 1 && nodeIds.every((id) => deadIds?.has(id));
        return (
          <g
            key={`secret-${m.child}`}
            className={`${linkClass(sq, m.ids, focusEdgeIds)}${passed ? ' blood--passed' : ''}`}
            data-ends={nodeIds.length ? JSON.stringify(nodeIds) : ''}
            {...chromeDataProps(nodeIds, worldById, gidById)}
            onPointerDown={(e) => {
              e.stopPropagation();
              onLinkClick(m.ids, e);
            }}
            data-tip="Secret parent"
          >
            <SecretBadge x={m.at[0]} y={m.at[1]} color={sq ? '#1b6cd6' : COL.blood} />
          </g>
        );
      })}
      {customs.map((c) => {
        const sq = isSelLink([c.edgeId]);
        const col = sq ? '#1b6cd6' : UEDIT;
        const pts = ptsStr(c.pts);
        const nodeIds =
          c.a && c.b ? [c.a, c.b] : nodeIdsFromEdges([c.edgeId], endsById);
        return (
          <g
            key={c.edgeId}
            className={linkClass(sq, [c.edgeId], focusEdgeIds)}
            data-ends={nodeIds.length ? JSON.stringify(nodeIds) : ''}
            {...chromeDataProps(nodeIds, worldById, gidById)}
            onPointerDown={(e) => {
              e.stopPropagation();
              onLinkClick([c.edgeId], e);
            }}
          >
            <polyline
              points={pts}
              fill="none"
              stroke={col}
              strokeWidth={sq ? selStroke : OTHER_LINK_WIDTH}
              strokeDasharray={otherLinkDots(sq ? selStroke : OTHER_LINK_WIDTH)}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <ArrowHeads arrows={c.arrows} color={col} />
            <polyline
              points={pts}
              fill="none"
              stroke="transparent"
              strokeWidth={hitStroke}
            />
          </g>
        );
      })}
      {jumps?.map((j) => (
        <JumpChip key={j.key} j={j} className={linkClass(isSelLink(j.ids), j.ids, focusEdgeIds)} onJump={onJump} />
      ))}
    </g>
  );
});
