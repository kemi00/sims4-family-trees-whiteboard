import { memo, type PointerEvent as ReactPointerEvent } from 'react';
import type { Group, SimNode } from '../types/whiteboard.ts';
import { rectsIntersect, type WorldRect } from '../lib/marquee.ts';
import { nodesForGid, type NodeBuckets } from '../lib/nodeIndex.ts';
import { HH_TAG_INSET, HH_TAG_STACK_GAP } from '../lib/constants.ts';
import { needsHome, sizeOfLimit } from '../lib/whereTheyLive.ts';
import { planBadge, type PlanTally } from '../lib/householdPlan.ts';
import { animalLaneDivider, householdChrome, tagPillWidth, UNHOUSED_MARK_W } from '../lib/tiles.ts';
import { isUnhousedGid } from '../lib/unhoused.ts';
import { neighbourhoodIconUrl, type GameLot } from '../lib/places.ts';
import { UnhousedGlyph } from './UnhousedGlyph.tsx';
import { BlankDisc } from './BlankDisc.tsx';
import { money, togetherText, type BoxFunds } from '../lib/funds.ts';

type Props = {
  groups: Group[];
  nodes: SimNode[];
  show: boolean;
  packVis: (n: SimNode) => boolean;
  /** `frames` = dashed boxes (under edges); `handles` = name/Age up on top. */
  mode: 'frames' | 'handles';
  /** False when zoomed out far enough that pill type would be sub-pixel. */
  labels: boolean;
  selectedGids?: ReadonlySet<string>;
  buckets?: NodeBuckets;
  /** Render window — households outside it are not mounted (see viewportCull). */
  cull?: WorldRect | null;
  /** Households that stay mounted wherever they are (e.g. being dragged). */
  keepGids?: ReadonlySet<string>;
  onHouseholdDragStart: (
    gid: string,
    wx: number,
    wy: number,
    base: Record<string, { ox: number; oy: number }>,
    ev: ReactPointerEvent,
  ) => void;
  onAgeUp: (gid: string) => void;
  /** The household's + : add a new sim to it. */
  /** The household tag's ＋, with where it was clicked. */
  onAddSim?: (gid: string, ev: { clientX: number; clientY: number }) => void;
  /** Each household's plan items by state, for the badge beside its +. */
  tallies?: ReadonlyMap<string, PlanTally>;
  /** The badge: open the household's plan. */
  onOpenPlan?: (gid: string) => void;
  /** The game lot each household lives on (householdLots), for its tag's tip. */
  homes?: ReadonlyMap<string, GameLot>;
  /** The household the save was last played in: a soft glow, no label. */
  lastPlayedGid?: string;
  /** Households past the household limit, and how many live there: a ⚠ chip on the tag. */
  overLimit?: ReadonlyMap<string, number>;
  /** The household limit: the game's 8, a mod's number, or null for none. */
  householdLimit?: number | null;
  /** The ⚠ chip: what the limit means, and what to do. */
  onOpenLimit?: (gid: string, ev: { clientX: number; clientY: number }) => void;
  /** A Needs a home box's "Choose a home". */
  onChooseHome?: (gid: string, ev: { clientX: number; clientY: number }) => void;
  /** Each household's money (fundsByBox): a quiet chip at the end of its tag's row; none hides them. */
  funds?: ReadonlyMap<string, BoxFunds>;
  /** When the save had that money: "Spring, day 2 of 7 · Year 1". */
  fundsWhen?: string;
};

/** The neighbourhood icon in a household tag, where the grip would be. */
const NB_ICON = 18;

/** Badge colors: ready to do, off plan, or only waiting. */
const BADGE = {
  // A window for babies closing: amber on white, to play soon.
  closing: { fill: '#ffffff', stroke: '#b45309', text: '#8a4208' },
  ready: { fill: '#e3f3ea', stroke: '#2f8f5b', text: '#1f6b43' },
  offPlan: { fill: '#fdf0dc', stroke: '#b45309', text: '#8a4208' },
  waiting: { fill: '#ffffff', stroke: '#aeb9c7', text: '#5a6675' },
} as const;

/** A Needs a home box's edge and grip: the ⚠ chips' amber, a little soft. */
const WARN = { edge: '#b45309aa' } as const;

export const GroupLayer = memo(function GroupLayer({
  groups,
  nodes,
  show,
  packVis,
  mode,
  labels,
  selectedGids,
  buckets,
  cull,
  keepGids,
  onHouseholdDragStart,
  onAgeUp,
  onAddSim,
  tallies,
  onOpenPlan,
  homes,
  lastPlayedGid,
  overLimit,
  householdLimit = null,
  onOpenLimit,
  onChooseHome,
  funds,
  fundsWhen,
}: Props) {
  if (!show) return null;

  return (
    <g id={mode === 'frames' ? 'lGroups' : 'lGroupHandles'}>
      {groups.map((g0) => {
        const mem = nodesForGid(g0.gid, nodes, buckets).filter(packVis);
        const chrome = householdChrome(mem, g0);
        if (!chrome) return null;
        const {
          boxL,
          boxT,
          boxR,
          boxB,
          headerX,
          headerY,
          ageX,
          ageY,
          addX,
          addW,
          pillH,
          label,
          labelW,
          ageLabel,
          ageW,
        } = chrome;
        const textY = (pillY: number) => pillY + pillH / 2;
        const selected = !!selectedGids?.has(g0.gid);
        /** Unhoused sims: not a home, so a dotted box, an outlined tag and no Age up. */
        const unhoused = isUnhousedGid(g0.gid);
        /** The board's box for sims with no home yet: "Choose a home" in place of the ＋. */
        const homeless = needsHome(g0.gid);
        const nbIcon = unhoused ? undefined : neighbourhoodIconUrl(g0.world, g0.nb);
        /** A neighbourhood the game draws no picture of that we have: a blank disc. */
        const nbBlank = !unhoused && !nbIcon && !!g0.nb && g0.nb !== '-';
        if (
          cull &&
          !selected &&
          !keepGids?.has(g0.gid) &&
          !rectsIntersect({ l: boxL, t: boxT, r: boxR, b: boxB }, cull)
        ) {
          return null;
        }

        // The tag's row after Age up: ＋ (or Choose a home), the plan badge, then a ⚠ past the limit.
        const chooseW = homeless ? tagPillWidth('Choose a home', 18) : 0;
        const firstX = (homeless ? addX + chooseW : addX + addW) + HH_TAG_STACK_GAP;
        const badge = !unhoused && labels && onOpenPlan ? planBadge(tallies?.get(g0.gid)) : null;
        const badgeW = badge ? tagPillWidth(badge.text, 18) : 0;
        const over = labels && onOpenLimit ? overLimit?.get(g0.gid) : undefined;
        const overText = over !== undefined ? `⚠ ${sizeOfLimit(over, householdLimit)}` : '';
        const overX = firstX + (badge ? badgeW + HH_TAG_STACK_GAP : 0);
        // The household's money, last in the row: quiet, as it only tells.
        const money_ = labels && !unhoused && !homeless ? funds?.get(g0.gid) : undefined;
        const moneyText = money_ ? money(money_.amount) : '';
        const moneyX = overX + (over !== undefined ? tagPillWidth(overText, 18) + HH_TAG_STACK_GAP : 0);
        /** Where the row of buttons ends. */
        const rowR = money_ ? moneyX + tagPillWidth(moneyText, 18) : moneyX - HH_TAG_STACK_GAP;
        /**
         * The box as drawn (user, Nov 29): round the cards with a margin, as
         * round the tag, so its edge and tint show beside and under them (a
         * lone sim's card filled it edge to edge, and read as hanging below
         * the tag), and wide enough for the whole row of buttons. Only the
         * drawing: packing and lines go by the box itself, so nothing moves.
         */
        const frame = {
          l: boxL - HH_TAG_INSET,
          t: boxT,
          r: Math.max(boxR, rowR + HH_TAG_INSET) + HH_TAG_INSET,
          b: boxB + HH_TAG_INSET,
        };

        if (mode === 'frames') {
          const lane = animalLaneDivider(mem);
          return (
            <g key={g0.gid} data-gid={g0.gid}>
              {g0.gid === lastPlayedGid && (
                // Where you were when the game saved: a glow in its colour.
                <rect
                  className="hh-lastplayed"
                  x={frame.l - 6}
                  y={frame.t - 6}
                  width={frame.r - frame.l + 12}
                  height={frame.b - frame.t + 12}
                  rx={18}
                  fill="none"
                  stroke={g0.color}
                  strokeWidth={10}
                  strokeOpacity={0.35}
                  filter="url(#softGlow)"
                  style={{ pointerEvents: 'none' }}
                />
              )}
              <rect
                x={frame.l}
                y={frame.t}
                width={frame.r - frame.l}
                height={frame.b - frame.t}
                rx={14}
                // Needs a home: an amber dashed edge, as a ⚠ chip is amber, so the
                // decision still to make shows from afar.
                fill={selected ? '#1b6cd622' : g0.color + (unhoused ? '08' : homeless ? '0a' : '12')}
                stroke={selected ? '#1b6cd6' : homeless ? WARN.edge : g0.color + (unhoused ? '88' : '55')}
                strokeWidth={selected ? 3 : unhoused || homeless ? 2 : 1.5}
                strokeDasharray={selected ? undefined : unhoused ? '0.1 7' : homeless ? '7 5' : '2 4'}
                strokeLinecap={unhoused && !selected ? 'round' : undefined}
                vectorEffect={selected ? 'non-scaling-stroke' : undefined}
                style={{ pointerEvents: 'none' }}
              />
              {lane && (
                // Midway through the empty column, which puts it on a grid
                // line: bolder than the box's own dashes so it still shows.
                <line
                  className="hh-lane"
                  x1={lane.x}
                  y1={lane.t}
                  x2={lane.x}
                  y2={lane.b}
                  stroke={g0.color + 'aa'}
                  strokeWidth={2.5}
                  strokeDasharray="8 7"
                  strokeLinecap="round"
                  style={{ pointerEvents: 'none' }}
                />
              )}
              {selected && (
                <rect
                  x={frame.l}
                  y={frame.t}
                  width={frame.r - frame.l}
                  height={frame.b - frame.t}
                  rx={14}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={1.25}
                  strokeOpacity={0.9}
                  vectorEffect="non-scaling-stroke"
                  style={{ pointerEvents: 'none' }}
                />
              )}
            </g>
          );
        }

        const moneyTip = money_
          ? `${money_.shares.length > 1 ? togetherText(money_) : `${moneyText} in funds.`}\nFrom your save${fundsWhen ? `, ${fundsWhen}` : ''}.${onOpenPlan ? ' Click for the household’s plan.' : ''}`
          : '';
        return (
          <g key={g0.gid} data-gid={g0.gid}>
            <g
              className={selected ? 'hhandle hhandle--sel' : 'hhandle'}
              style={{ cursor: 'grab' }}
              data-tip={
                unhoused
                  ? 'Unhoused sims\nTownies the game made as you played. Premade sims with no home keep their own households.'
                  : homeless
                    ? 'Needs a home\nSims you added with no household or lot yet. Nothing waits on it: choose a home when you know.'
                    : `${homeLine(homes?.get(g0.gid), g0.nb)}${g0.gid === lastPlayedGid ? 'The household you last played, when the game saved.\n' : ''}Click for this household’s plan, drag to move it.`
              }
              onPointerDown={(ev) => {
                ev.stopPropagation();
                const base: Record<string, { ox: number; oy: number }> = {};
                for (const n of nodesForGid(g0.gid, nodes, buckets)) {
                  base[n.id] = { ox: n.ox ?? 0, oy: n.oy ?? 0 };
                }
                const svg = (ev.target as Element).closest('svg');
                const r = svg!.getBoundingClientRect();
                const scene = svg!.querySelector('#scene')!;
                const { tx, ty, k } = JSON.parse(
                  scene.getAttribute('data-vp') || '{}',
                ) as { tx: number; ty: number; k: number };
                const wx = (ev.clientX - r.left - tx) / k;
                const wy = (ev.clientY - r.top - ty) / k;
                onHouseholdDragStart(g0.gid, wx, wy, base, ev);
              }}
            >
              <rect
                x={headerX}
                y={headerY}
                width={labelW}
                height={pillH}
                rx={8}
                fill={selected ? '#1b6cd6' : homeless ? BADGE.offPlan.fill : unhoused ? '#fbfcfe' : g0.color + '22'}
                stroke={selected ? '#ffffff' : homeless ? BADGE.offPlan.stroke : g0.color + (unhoused ? 'aa' : '55')}
                strokeWidth={selected ? 2 : unhoused || homeless ? 1.5 : 1}
                strokeDasharray={unhoused && !selected ? '4 3' : undefined}
                vectorEffect={selected ? 'non-scaling-stroke' : undefined}
              />
              {labels && (
                <>
                  {nbIcon ? (
                    // The neighbourhood's icon stands for the grip: the whole
                    // tag is the handle, and it shows where they live.
                    <>
                      <circle
                        cx={headerX + 4 + NB_ICON / 2}
                        cy={textY(headerY)}
                        r={NB_ICON / 2 + 1}
                        fill={selected ? '#ffffff' : g0.color + '33'}
                      />
                      <image
                        className="hh-nb"
                        href={nbIcon}
                        x={headerX + 4}
                        y={textY(headerY) - NB_ICON / 2}
                        width={NB_ICON}
                        height={NB_ICON}
                        preserveAspectRatio="xMidYMid meet"
                      />
                    </>
                  ) : nbBlank ? (
                    <BlankDisc cx={headerX + 4 + NB_ICON / 2} cy={textY(headerY)} r={NB_ICON / 2} color={selected ? '#ffffff' : g0.color} />
                  ) : (
                    <text
                      x={headerX + 10}
                      y={textY(headerY)}
                      dominantBaseline="middle"
                      fontSize={12}
                      fill={selected ? '#ffffffbb' : homeless ? WARN.edge : g0.color + '99'}
                    >
                      ⠿
                    </text>
                  )}
                  {unhoused && (
                    <UnhousedGlyph
                      x={headerX + 24 + UNHOUSED_MARK_W / 2 - 2}
                      y={textY(headerY)}
                      color={selected ? '#fff' : g0.color}
                    />
                  )}
                  <text
                    x={headerX + 24 + (unhoused ? UNHOUSED_MARK_W : 0)}
                    y={textY(headerY)}
                    dominantBaseline="middle"
                    fontSize={12}
                    fontWeight={700}
                    fill={selected ? '#fff' : homeless ? BADGE.offPlan.text : g0.color}
                  >
                    {label}
                  </text>
                </>
              )}
            </g>
            {/* Without its text, Age up is a blank pill a stray click hits. */}
            {!unhoused && labels && (
              <g
                className="hh-ageup"
                role="button"
                aria-label={`Age up ${g0.hh}`}
                style={{ cursor: 'pointer' }}
                onPointerDown={(ev) => {
                  ev.stopPropagation();
                  onAgeUp(g0.gid);
                }}
                data-tip="Age up this household"
              >
                <rect
                  x={ageX}
                  y={ageY}
                  width={ageW}
                  height={pillH}
                  rx={8}
                  fill={g0.color}
                  stroke={g0.color}
                  strokeWidth={1}
                />
                <text
                  x={ageX + ageW / 2}
                  y={textY(ageY)}
                  dominantBaseline="middle"
                  fontSize={12}
                  fontWeight={700}
                  textAnchor="middle"
                  fill="#fff"
                >
                  {ageLabel}
                </text>
              </g>
            )}
            {homeless && labels && onChooseHome && (
              <g
                className="hh-home"
                role="button"
                aria-label="Choose a home for them"
                style={{ cursor: 'pointer' }}
                onPointerDown={(ev) => ev.stopPropagation()}
                onClick={(ev) => onChooseHome(g0.gid, ev)}
                data-tip="Choose a household, a free lot or a world for them"
              >
                <rect x={addX} y={ageY} width={chooseW} height={pillH} rx={8} fill={BADGE.closing.fill} stroke={BADGE.closing.stroke} strokeWidth={1.5} />
                <text
                  x={addX + chooseW / 2}
                  y={textY(ageY)}
                  dominantBaseline="middle"
                  fontSize={12}
                  fontWeight={700}
                  textAnchor="middle"
                  fill={BADGE.closing.text}
                >
                  Choose a home
                </text>
              </g>
            )}
            {!unhoused && !homeless && labels && onAddSim && (
              <g
                className="hh-add"
                role="button"
                aria-label={`Add a sim or a pet to ${g0.hh}`}
                // Acts on click, not press, so a press that turns into a pan
                // or a stray tap while zooming adds nobody.
                onPointerDown={(ev) => ev.stopPropagation()}
                onClick={(ev) => onAddSim(g0.gid, ev)}
                data-tip="Add a sim or a pet to this household"
              >
                <rect
                  x={addX}
                  y={ageY}
                  width={addW}
                  height={pillH}
                  rx={8}
                  fill="#fff"
                  stroke={g0.color}
                  strokeWidth={1.5}
                />
                <text
                  x={addX + addW / 2}
                  y={textY(ageY)}
                  dominantBaseline="central"
                  fontSize={18}
                  fontWeight={700}
                  textAnchor="middle"
                  fill={g0.color}
                >
                  +
                </text>
              </g>
            )}
            {badge && onOpenPlan && (() => {
              const tone = BADGE[badge.tone];
              const x = firstX;
              const w = badgeW;
              return (
                <g
                  className="hh-plan"
                  role="button"
                  aria-label={`${g0.hh} household plan: ${badge.title}`}
                  style={{ cursor: 'pointer' }}
                  // Acts on click, like the +, so a pan that starts here opens nothing.
                  onPointerDown={(ev) => ev.stopPropagation()}
                  onClick={() => onOpenPlan(g0.gid)}
                  data-tip={`${badge.title}\nClick for the household’s plan.`}
                >
                  <rect x={x} y={ageY} width={w} height={pillH} rx={8} fill={tone.fill} stroke={tone.stroke} strokeWidth={1.5} />
                  <text
                    x={x + w / 2}
                    y={textY(ageY)}
                    dominantBaseline="middle"
                    fontSize={12}
                    fontWeight={700}
                    textAnchor="middle"
                    fill={tone.text}
                  >
                    {badge.text}
                  </text>
                </g>
              );
            })()}
            {over !== undefined && onOpenLimit && (
              <g
                className="hh-limit"
                role="button"
                aria-label={`${g0.hh}: ${over} sims and pets, past the household limit of ${householdLimit}`}
                style={{ cursor: 'pointer' }}
                onPointerDown={(ev) => ev.stopPropagation()}
                onClick={(ev) => onOpenLimit(g0.gid, ev)}
                data-tip={`${over} sims and pets live here, past the household limit of ${householdLimit}.\nClick for what to do, or to change the limit.`}
              >
                <rect x={overX} y={ageY} width={tagPillWidth(overText, 18)} height={pillH} rx={8} fill={BADGE.offPlan.fill} stroke={BADGE.offPlan.stroke} strokeWidth={1.5} />
                <text
                  x={overX + tagPillWidth(overText, 18) / 2}
                  y={textY(ageY)}
                  dominantBaseline="middle"
                  fontSize={12}
                  fontWeight={700}
                  textAnchor="middle"
                  fill={BADGE.offPlan.text}
                >
                  {overText}
                </text>
              </g>
            )}
            {money_ && (
              <g
                className="hh-funds"
                role={onOpenPlan ? 'button' : undefined}
                aria-label={`${g0.hh}: ${moneyText} in funds`}
                style={onOpenPlan ? { cursor: 'pointer' } : undefined}
                onPointerDown={(ev) => ev.stopPropagation()}
                onClick={onOpenPlan ? () => onOpenPlan(g0.gid) : undefined}
                data-tip={moneyTip}
              >
                <rect
                  x={moneyX}
                  y={ageY}
                  width={tagPillWidth(moneyText, 18)}
                  height={pillH}
                  rx={8}
                  fill="#ffffff"
                  stroke={g0.color + '66'}
                  strokeWidth={1}
                />
                <text
                  x={moneyX + tagPillWidth(moneyText, 18) / 2}
                  y={textY(ageY)}
                  dominantBaseline="middle"
                  fontSize={12}
                  fontWeight={700}
                  textAnchor="middle"
                  fill={g0.color}
                >
                  {moneyText}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
});

/** "Lives on Ophelia Villa, Pendula View." and a line break, for a tag's tip. */
function homeLine(lot: GameLot | undefined, nb: string): string {
  if (lot) {
    const building = lot.building && !lot.name.includes(lot.building) ? ` at ${lot.building}` : '';
    return `Lives ${lot.venue === 'rental' ? 'in' : 'on'} ${lot.name}${building}, ${lot.nb}.\n`;
  }
  return nb && nb !== '-' ? `Lives in ${nb}.\n` : '';
}
