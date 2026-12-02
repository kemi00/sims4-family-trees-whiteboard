import { memo } from 'react';
import { youngWord } from '../lib/pets.ts';
import { CARD_H, CARD_MIN_W, COL, DECEASED_STATE, DYNASTY_ROLES, OCC, PILL_H, SPECIES, UEDIT } from '../lib/constants.ts';
import { dynastyPhrase } from '../lib/generations.ts';
import { cardDetailLine } from '../lib/layout.ts';
import { textWidth } from '../lib/textWidth.ts';
import { isUserE, isHighlightMatch, type HighlightSets } from '../lib/utils.ts';
import { NOT_YET_AGE, PLANNED_MOVES_IN, cardName, isPlannedSim, nameWithNick } from '../lib/plan.ts';
import { cardTitle, titleText } from '../lib/titles.ts';
import type { DynastyStanding, SimMarker, SimNode } from '../types/whiteboard.ts';
import { crestPicture } from '../lib/crests.ts';
import { markerColor, markersOf } from '../lib/markers.ts';
import { PARKED } from '../lib/parked.ts';
import type { Relation } from '../lib/relations.ts';
import { RelationTab } from './RelationTab.tsx';

type Props = {
  node: SimNode;
  selected: boolean;
  /** Soft highlight when this card is inside a selected world/household. */
  groupSelected?: boolean;
  /** False when zoomed out far enough that card type would be sub-pixel. */
  labels: boolean;
  connectHighlight: boolean;
  hiAges: Set<string>;
  hiSingle: boolean;
  /** What the highlight chips ask about each sim (useWhiteboard's highlightSets). */
  highlightSets: HighlightSets;
  bloodlineIds: Set<string> | null;
  /** A highlighted family (familyOf): they glow, everyone else dims. */
  familyIds?: Set<string> | null;
  /** Their dynasty generation ("Gen 2"), added to the dynasty mark's hover. */
  generation?: string;
  /** Why their plan is off track ("Off plan: Beatrice married Adekoya…"): a ⚠ before the name. */
  offPlan?: string;
  /** A planned sim with no life stage yet: "Not born yet", or "Age not set", in place of it. */
  notYet?: string;
  /** A planned sim who isn't a planned child: "Planned: moves in" on the last line, in place of how they play. */
  plannedMoveIn?: boolean;
  /**
   * An unnamed planned child's parents (parentsLines, longest first), on
   * the card's last line so planned siblings and cousins tell apart.
   */
  parents?: { lines: string[]; title: string };
  /**
   * A ＋ on the card's foot, as a couple has under its ring: a child of this
   * sim alone, a new sim (a planned baby) or one to adopt (ChildMenu).
   * Shown on hover and while the card is selected.
   */
  babyPlus?: boolean;
  /** The board's markers (PlannerData.markers): the card shows those it carries before the name. */
  markerDefs?: readonly SimMarker[];
  /** Their photo's URL, or a silhouette in its place (an infant to teen, with Silhouettes on). */
  photo?: string;
  /** Their game dynasty's crest from the save: drawn small before the dynasty's name. */
  crest?: DynastyStanding['crest'];
  /**
   * A ♥ on each side of the card, where a couple's line meets it: it plans
   * a partner (married, romance, secret lovers, divorced). Shown on hover
   * and while the card is selected, as the ＋ below is.
   */
  partnerPlus?: boolean;
  /**
   * "Travis’s line" when another dynasty has the same name as theirs: the
   * last line then reads "Scott dynasty (Travis’s line)".
   */
  dynastyTag?: string;
  /** Why their dynasty could die out ("no heir"): "at risk" follows the dynasty on the last line. */
  dynastyRisk?: string;
  /**
   * The sim they are planned as heir after (SimNode.heirAfter), for "Lewis
   * heir after Eric" in place of the dynasty on the last line.
   */
  heirAfter?: { first: string; full: string };
  /** A planned birth or couple the save just confirmed: a sparkle, for a moment. */
  celebrate?: boolean;
  /**
   * What they are to the one picked sim ("Great-aunt"): a tab
   * across the card's top (RelationTab), its mark alone when zoomed out.
   */
  relation?: Relation;
  /** Zoomed out past the card's words: how much the tab's mark is scaled up to stay in sight. */
  relationScale?: number;
  /** Their years on the board's calendar ("1266–1299", "b. 1282"): after the life stage, given up last. */
  years?: string;
  onPointerDown: (e: React.PointerEvent, n: SimNode) => void;
};

/** Where a celebration's sparkles sit round a card, as fractions of its size, and their delay. */
const SPARKLES = [
  { x: -0.04, y: -0.18, s: 1, d: 0 },
  { x: 0.5, y: -0.28, s: 0.7, d: 0.25 },
  { x: 1.05, y: -0.12, s: 0.9, d: 0.5 },
  { x: 1.08, y: 0.95, s: 0.75, d: 0.15 },
  { x: -0.06, y: 1.05, s: 0.8, d: 0.4 },
];
/** A four-pointed star, 12 across. */
const STAR = 'M0,-6 C0.8,-1.4 1.4,-0.8 6,0 C1.4,0.8 0.8,1.4 0,6 C-0.8,1.4 -1.4,0.8 -6,0 C-1.4,-0.8 -0.8,-1.4 0,-6Z';

/** A piece of a card's last line; `dyn` marks the dynasty, styled by its plan, and `risk` its warning. */
type Part = { text: string; dyn?: true; risk?: true; later?: true; plan?: true };

/**
 * The first line (of parts) that fits `room`, else the last with its end
 * cut short with an ellipsis.
 */
function fitParts(lines: Part[][], room: number): Part[] {
  const width = (ps: Part[]) => textWidth(ps.map((p) => p.text).join(''), 10.5, 400);
  for (const line of lines) if (width(line) <= room) return line;
  const last = (lines[lines.length - 1] ?? []).map((p) => ({ ...p }));
  const tail = last[last.length - 1];
  if (!tail) return last;
  while (tail.text.length > 1 && width(last) > room) tail.text = tail.text.slice(0, -1);
  tail.text = `${tail.text.trimEnd()}…`;
  return last;
}

/**
 * The card's second line, best first: the life stage, gender and species,
 * then the board's calendar years ("Elder · Female · 1266–1299"). Short of
 * room, the gender goes before the years do. The years are set a little
 * bolder (as `dyn` parts are), so they read at a glance on a big tree.
 */
function stageLines(stage: string, n: Pick<SimNode, 'gender' | 'species'>, years?: string): Part[][] {
  const gender = n.gender && n.gender !== '-' ? ` · ${n.gender}` : '';
  const species = n.species ? ` · ${n.species}` : '';
  const full: Part[] = [{ text: `${stage}${gender}${species}` }];
  if (!years) return [full];
  const y: Part = { text: years, dyn: true };
  return [
    [{ text: `${stage}${gender}${species} · ` }, y],
    [{ text: `${stage}${species} · ` }, y],
    [{ text: `${stage} · ` }, y],
    full,
  ];
}

/** The room a crest takes before a dynasty's name: 13px and a clear gap on each side, so it never touches the name. */
const CREST_ROOM = 19;
/** How far the crest stands from the text before it, to even the gaps either side of it. */
const CREST_LEAD = 1.5;

/** Where a card's text starts when it has a photo: right of the 44px circle. */
const TEXT_BESIDE_PHOTO = 64;
/** The photo circle: its centre and radius on the card. */
const PHOTO_C = { x: 36, y: 50, r: 22 } as const;
/** Head and shoulders, for a silhouette in the photo circle (0 to 44 across). */
const SILHOUETTE =
  'M22 9a8.5 8.5 0 1 1 0 17a8.5 8.5 0 1 1 0-17Zm-15 35c1.5-9 7.5-14 15-14s13.5 5 15 14Z';

/** A card's photo, or the silhouette drawn in its place: a circle at the card's left. */
function CardPhoto({ id, photo }: { id: string; photo: string }) {
  const clip = `photo-${id.replace(/[^\w-]/g, '_')}`;
  const { x, y, r } = PHOTO_C;
  return (
    <g aria-hidden="true" style={{ pointerEvents: 'none' }}>
      <clipPath id={clip}>
        <circle cx={x} cy={y} r={r} />
      </clipPath>
      {photo === 'silhouette' ? (
        <>
          <circle cx={x} cy={y} r={r} fill="#e6ebf1" />
          {/* The clip is in the card's space: on the group, not inside the path's own transform. */}
          <g clipPath={`url(#${clip})`}>
            <path d={SILHOUETTE} transform={`translate(${x - r},${y - r})`} fill="#9aa6b4" />
          </g>
        </>
      ) : (
        <image href={photo} x={x - r} y={y - r} width={r * 2} height={r * 2} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${clip})`} />
      )}
      <circle cx={x} cy={y} r={r} fill="none" stroke="#d5dbe3" strokeWidth={1.2} />
    </g>
  );
}

export const SimNodeView = memo(function SimNodeView({
  node: n,
  selected,
  groupSelected = false,
  labels,
  connectHighlight,
  hiAges,
  hiSingle,
  highlightSets,
  bloodlineIds,
  familyIds = null,
  generation,
  offPlan,
  notYet,
  plannedMoveIn,
  parents,
  babyPlus = false,
  partnerPlus = false,
  dynastyTag,
  dynastyRisk,
  heirAfter,
  celebrate = false,
  relation,
  relationScale,
  years,
  markerDefs,
  photo,
  crest,
  onPointerDown,
}: Props) {
  const added = !!n.added;
  const fromSave = !!n.fromSave && !added;
  const fill = added ? '#f4efff' : '#ffffff';
  const bcol = added ? UEDIT : n.color;
  const speciesBadge = n.species ? SPECIES[n.species] : null;
  const stateBadge =
    !speciesBadge && n.state && n.state !== 'Sim' && OCC[n.state]
      ? OCC[n.state]
      : null;
  const hasBadge = !!(speciesBadge || stateBadge);
  const highlighting = hiAges.size > 0 || hiSingle;
  const ageMatch =
    !highlighting || isHighlightMatch(n, hiAges, hiSingle, highlightSets);
  const bloodMatch = !bloodlineIds || bloodlineIds.has(n.id);
  const familyMatch = !familyIds || familyIds.has(n.id);
  const match = ageMatch && bloodMatch && familyMatch;
  const dim = (highlighting || !!bloodlineIds || !!familyIds) && !match;
  const ageClass = (highlighting || !!familyIds) && match ? 'agehl' : dim ? 'agedim' : '';
  // Their highest title now says who they are better than "Resident" does.
  const title = n.species ? undefined : cardTitle(n);
  const detail = plannedMoveIn ? PLANNED_MOVES_IN : title ? title.title : cardDetailLine(n);
  const titleTip = title ? `${title.planned ? 'Planned: ' : ''}${titleText(title)}${title.rank !== undefined ? `, rank ${title.rank}` : ''}${title.planned ? ', not in your save yet' : ''}` : '';
  // A planned title is drawn as plans are: violet.
  const detailPart: Part = title?.planned && !plannedMoveIn ? { text: detail, plan: true } : { text: detail };
  // A planned baby says how many tries it has had, after its stage: "Not born yet · 2 tries".
  const tries = !PARKED.babyTries && isPlannedSim(n) && n.tries?.length ? `${n.tries.length} ${n.tries.length === 1 ? 'try' : 'tries'}` : '';
  const h = n.h || CARD_H;
  const role = n.dynastyRole ? DYNASTY_ROLES[n.dynastyRole] : null;
  const shownName = nameWithNick(n);
  const marks = markerDefs ? markersOf(n, markerDefs) : [];
  const markText = marks.map((m) => m.mark).join('\u2009');
  const name = `${offPlan ? '⚠ ' : ''}${markText ? markText + ' ' : ''}${role ? role.mark + ' ' : ''}${shownName}`;
  const stage = isPlannedSim(n) && n.age === NOT_YET_AGE && notYet ? notYet : n.age;
  // The name stops short of the corner badges; a long one (a crown and
  // "Anne-Shirley Cuthbert") is set a little smaller rather than run under them.
  const corner = fromSave && (hasBadge || added) ? 48 : hasBadge || added || fromSave ? 27 : 10;
  // A photo sits at the card's left, the text beside it.
  const tx = photo ? TEXT_BESIDE_PHOTO : 16;
  const room = (n.w || CARD_MIN_W) - tx - corner;
  const wide = labels ? textWidth(name, 13, 700) : 0;
  const nameSize = wide > room ? Math.max(10, Math.floor((13 * room) / wide * 2) / 2) : 13;
  /** "Scott dynasty", or "Scott dynasty (Travis’s line)" for one of two Scotts. */
  const phrase = n.dynasty ? dynastyPhrase({ name: n.dynasty, ...(dynastyTag ? { tag: dynastyTag } : {}) }) : '';
  const roleText = role ? (phrase ? `${role.noun} of the ${phrase}` : role.label) : '';
  // One planned to leave keeps the game's role until they do.
  const rolePlanned = n.dynastyPlan === 'member' || n.dynastyPlan === 'role';
  // A role planned on the board: its mark shows faded, like a plan not in the game yet.
  const roleTitle = role
    ? `${rolePlanned ? `Planned ${roleText.charAt(0).toLowerCase()}${roleText.slice(1)}: not in your save yet` : roleText}${generation ? ` · ${generation}` : ''}`
    : null;
  /**
   * The dynasty they are in, on the last line beside how they play (or an
   * unnamed planned baby's parents): faded while only planned, crossed out
   * while planned to leave. Nothing for a sim in none. Where the line is
   * short of room, the dynasty is kept over "Resident"; a planned baby's
   * parents are kept over the dynasty, as they tell planned siblings apart.
   * One of two dynasties of a name keeps its founder's tag over the word
   * "dynasty": "Scott (Travis’s line)".
   */
  const dyn: Part | null = phrase && !n.species ? { text: phrase, dyn: true } : null;
  const dynShort: Part | null = dyn && dynastyTag ? { text: `${n.dynasty} (${dynastyTag})`, dyn: true } : null;
  /** Heir once another sim is head: said in place of the dynasty, and kept over "Resident". */
  const later: Part | null =
    dyn && heirAfter && n.heirAfter && n.dynastyPlan !== 'none'
      ? { text: `${n.dynasty} heir after ${heirAfter.first || heirAfter.full}`, dyn: true, later: true }
      : null;
  const dynTitle = !dyn
    ? ''
    : `${
        n.dynastyPlan === 'member'
          ? `Planned into the ${phrase}: not in your save yet`
          : n.dynastyPlan === 'none'
            ? `Planned to leave the ${phrase}: your save still has them in it`
            : `In the ${phrase}`
      }${later ? `\nPlanned heir once ${heirAfter!.full} is head` : ''}${dynastyRisk ? `\nThe ${phrase} is at risk: ${dynastyRisk}` : ''}`;
  const sep: Part = { text: ' · ' };
  const dyns = [dyn, dynShort].filter((p): p is Part => !!p);
  /**
   * A dynasty at risk says so after its name, kept over "Resident" (as the
   * dynasty is), and given up only when the dynasty alone doesn't fit.
   */
  const risk: Part[] = dynastyRisk && dyn ? [sep, { text: 'at risk', risk: true }] : [];
  const lines: Part[][] = parents
    ? [
        ...dyns.flatMap((d) => parents.lines.map((l) => [{ text: l }, sep, d])),
        ...parents.lines.map((l) => [{ text: l }]),
      ]
    : detail
      ? dyns.length
        ? [...dyns.map((d) => [detailPart, sep, d]), ...dyns.map((d) => [d])]
        : [[detailPart]]
      : dyns.map((d) => [d]);
  if (later) {
    const lead = parents ? parents.lines : detail ? [detail] : [];
    lines.unshift(...lead.map((l) => [{ text: l }, sep, later]), [later]);
  }
  const lastLines: Part[][] = risk.length
    ? [...lines.filter((l) => l.some((p) => p.dyn)).map((l) => [...l, ...risk]), ...lines]
    : lines;
  const lastTitle = [titleTip, parents?.title, dynTitle].filter(Boolean).join('\n');

  return (
    <g
      className={`node ${ageClass} ${selected ? 'sel' : ''} ${groupSelected && !selected ? 'msel' : ''}${n.state === DECEASED_STATE ? ' dead' : ''}`}
      data-id={n.id}
      transform={`translate(${n.x},${n.y})`}
      onPointerDown={(e) => onPointerDown(e, n)}
    >
      {celebrate && (
        <g className="node__celebrate" aria-hidden="true" style={{ pointerEvents: 'none' }}>
          <rect className="node__glow" x={-6} y={-6} width={n.w + 12} height={h + 12} rx={16} />
          {SPARKLES.map((p, i) => (
            // Placed and sized by the groups; the star itself twinkles.
            <g key={i} transform={`translate(${p.x * n.w},${p.y * h}) scale(${p.s * 1.6})`}>
              <path className="node__sparkle" d={STAR} style={{ animationDelay: `${p.d}s` }} />
            </g>
          ))}
        </g>
      )}
      <rect
        x={0}
        y={0}
        width={n.w}
        height={h}
        rx={11}
        fill={fill}
        stroke={connectHighlight ? '#1b6cd6' : bcol}
        strokeWidth={2.4}
        strokeDasharray={added ? '5 3' : undefined}
        style={{ cursor: 'grab' }}
      />
      <rect
        x={0}
        y={0}
        width={7}
        height={h}
        fill={bcol}
        clipPath="url(#tagclip)"
      />
      {labels && (
        <>
          {photo && <CardPhoto id={n.id} photo={photo} />}
          <text
            x={tx}
            y={32}
            fontSize={nameSize}
            fontWeight={700}
            fill="#1b2b3a"
            fontStyle={isPlannedSim(n) && !n.first.trim() ? 'italic' : undefined}
            data-tip={roleTitle || offPlan || marks.length ? [offPlan, ...marks.map((m) => `${m.mark} ${m.label} (your label)`), roleTitle].filter(Boolean).join('\n') : undefined}
          >
            {offPlan && <tspan fill="#b45309">⚠ </tspan>}
            {marks.map((m, i) => (
              <tspan key={m.id} fill={markerColor(m.mark)}>
                {/* A thin space between symbols, so two labels don't run together. */}
                {i === marks.length - 1 ? `${m.mark} ` : `${m.mark}\u2009`}
              </tspan>
            ))}
            {role && <tspan fillOpacity={rolePlanned ? 0.4 : undefined}>{role.mark} </tspan>}
            {shownName}
          </text>
          <text x={tx} y={52} fontSize={10.5} fill="#5b6472">
            {fitParts(stageLines(stage, n, years || tries || undefined), (n.w || CARD_MIN_W) - tx - 10).map((p, i) =>
              p.dyn ? (
                <tspan key={i} fill="#3b4757" fontWeight={600}>
                  {p.text}
                </tspan>
              ) : (
                <tspan key={i}>{p.text}</tspan>
              ),
            )}
          </text>
          {lastLines.length > 0 &&
            (() => {
              // The dynasty's crest just before its name: room is made for it, and it sits where the name begins.
              const crestUrls = crest ? [crestPicture(crest.shield), crestPicture(crest.emblem)].filter((u): u is string => !!u) : [];
              const line = fitParts(lastLines, (n.w || CARD_MIN_W) - tx - 30 - (crestUrls.length ? CREST_ROOM : 0));
              const at = crestUrls.length ? line.findIndex((p) => p.dyn) : -1;
              const crestX = at >= 0 ? tx + textWidth(line.slice(0, at).map((p) => p.text).join(''), 10.5, 400) : 0;
              return (
                <>
                  {at >= 0 &&
                    crestUrls.map((u) => (
                      <image key={u} href={u} x={crestX + CREST_LEAD} y={72 - 11} width={13} height={13} style={{ pointerEvents: 'none' }} />
                    ))}
            <text x={tx} y={72} fontSize={10.5} fill="#697380" data-tip={lastTitle || undefined}>
              {line.map((p, i) =>
                p.risk ? (
                  <tspan key={i} fill="#b45309" fontWeight={600}>
                    {p.text}
                  </tspan>
                ) : p.plan ? (
                  <tspan key={i} fill={UEDIT}>
                    {p.text}
                  </tspan>
                ) : p.dyn ? (
                  <tspan
                    key={i}
                    dx={i === at ? CREST_ROOM : undefined}
                    fill="#3b4757"
                    fillOpacity={p.later || n.dynastyPlan === 'member' || n.dynastyPlan === 'none' ? 0.5 : undefined}
                    textDecoration={n.dynastyPlan === 'none' ? 'line-through' : undefined}
                  >
                    {p.text}
                  </tspan>
                ) : (
                  <tspan key={i}>{p.text}</tspan>
                ),
              )}
            </text>
                </>
              );
            })()}
        </>
      )}
      {hasBadge && (
        <>
          <circle
            cx={n.w - 15}
            cy={15}
            r={10}
            fill="#fff"
            stroke={n.color}
            strokeWidth={1.4}
          />
          {labels && (
            <text
              x={n.w - 15}
              y={19}
              fontSize={11}
              textAnchor="middle"
            >
              {speciesBadge ?? stateBadge}
            </text>
          )}
        </>
      )}
      {added && !hasBadge && (
        <>
          <circle
            cx={n.w - 15}
            cy={15}
            r={10}
            fill={UEDIT}
            stroke="#fff"
            strokeWidth={1.4}
          />
          {labels && (
            <text
              x={n.w - 15}
              y={19.5}
              fontSize={13}
              fontWeight={700}
              textAnchor="middle"
              fill="#fff"
            >
              ＋
            </text>
          )}
        </>
      )}
      {/* ⠇ says the card has more to it: one click opens its editor (see
          WhiteboardStage), where double-clicking the card is easy to miss.
          Drawn only with the text, like Age up, so it is never a blank spot. */}
      {labels && (
        <g className="node__more" transform={`translate(${n.w - 17},${h - 17})`} data-tip="Edit or move this sim">
          <circle className="node__more-bg" r={11} />
          {[-5, 0, 5].map((dy) => (
            <circle key={dy} cy={dy} r={1.7} />
          ))}
        </g>
      )}
      {/* Where a child's line leaves the card, so it reads as "a child
          below"; the same ＋ as a couple's. Clicked through WhiteboardStage. */}
      {labels && babyPlus && (
        <g
          className="node__baby"
          transform={`translate(${(n.w || CARD_MIN_W) / 2},${h})`}
          data-tip={n.species ? `Plan a ${youngWord(n.species)} of ${cardName(n)}` : `Add a child of ${cardName(n)}: a new sim, or one to adopt`}
        >
          <circle r={PILL_H / 2} fill={UEDIT} stroke="#fff" strokeWidth={1.4} />
          <text y={4.5} fontSize={13} fontWeight={700} textAnchor="middle" fill="#fff">
            ＋
          </text>
        </g>
      )}
      {/* Couples' lines meet a card at its sides, children's at its foot:
          the ♥ on either side plans a partner. Clicked through WhiteboardStage. */}
      {labels &&
        partnerPlus &&
        (['left', 'right'] as const).map((side) => (
          <g
            key={side}
            className="node__partner"
            data-side={side}
            transform={`translate(${side === 'left' ? 0 : n.w || CARD_MIN_W},${h / 2})`}
            data-tip={`Plan a partner for ${cardName(n)}`}
          >
            <circle r={PILL_H / 2} fill={UEDIT} stroke="#fff" strokeWidth={1.4} />
            <text y={4} fontSize={11} fontWeight={700} textAnchor="middle" fill="#fff">
              ♥
            </text>
          </g>
        ))}
      {fromSave && (
        <g
          transform={`translate(${hasBadge || added ? n.w - 38 : n.w - 15}, 15)`}
        >
          <circle r={8} fill={n.color} stroke="#fff" strokeWidth={1.3} />
          {labels && (
            <text
              y={4}
              fontSize={10}
              fontWeight={700}
              textAnchor="middle"
              fill="#fff"
            >
              S
            </text>
          )}
        </g>
      )}
      {relation && (
        <RelationTab
          relation={relation}
          cx={(n.w || CARD_MIN_W) / 2}
          maxW={(n.w || CARD_MIN_W) + 24}
          words={labels}
          {...(relationScale ? { scale: relationScale } : {})}
        />
      )}
    </g>
  );
});

export { COL, isUserE };
