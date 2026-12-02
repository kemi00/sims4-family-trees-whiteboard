import { FLOATING_POPUPS } from '../hooks/usePopupFront.ts';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { ROYALTY_AND_LEGACY } from '../lib/packs.ts';
import { boardTipPin } from '../lib/boardTip.ts';
import { border, dominantWorldInViewport, unionAtPoint, unionGeom, viewportWorldRect, wheelViewport, zoomViewportAt, type SnapSticky } from '../lib/geometry.ts';
import { householdChrome, tileSnapOrigin } from '../lib/tiles.ts';
import {
  CARD_H,
  CARD_MIN_W,
  DECEASED_STATE,
  DRAG_SLOP_PX,
  EDGE_HIT_SCREEN_PX,
  EDGE_SEL_SCREEN_PX,
  LABEL_MIN_K,
  RELATION_MARK_MIN_PX,
  LONG_PRESS_MS,
  PILL_H,
  SEL_BADGE_MIN_SCREEN_PX,
  TILE,
  ZOOM_MAX,
  selectModeTip,
} from '../lib/constants.ts';
import {
  applyChromeTranslates,
  applyEdgeTranslates,
  applyNodeTranslates,
  applySceneTransform,
  clearDragChrome,
  paintDragChrome,
  restoreChromeTranslates,
  restoreEdgeTranslates,
  restoreNodeTranslates,
  GLIDE_MIN,
  glideAt,
  glideMs,
  sceneTransformAttr,
  type LiveCamera,
} from '../lib/liveScene.ts';
import {
  idsForMultiSel,
  multiSelContainsGid,
  multiSelContainsNode,
  multiSelContainsWorld,
  normalizeRect,
  resolveMarqueeSelection,
  type WorldRect,
} from '../lib/marquee.ts';
import {
  cullWindow,
  cullWindowStale,
  nodeInCull,
  parsePointList,
  pathInCull,
  tileGridRect,
} from '../lib/viewportCull.ts';
import {
  describeLinkSelection,
  type ChipObstacle,
} from '../lib/linkLabel.ts';
import { slug, trackAction } from '../lib/analytics.ts';
import { whyCantAdopt } from '../lib/adoption.ts';
import { edgeSourceOf, endedByPassing, isPet, isUserE, siblingsShareParents, uKey } from '../lib/utils.ts';
import { PARTNER_LABEL, type WhiteboardApi } from '../hooks/useWhiteboard.ts';
import { useCompactChrome } from '../hooks/useCompactChrome.ts';
import type { BabyTry, BoardMultiSel, SimNode, UnionRender } from '../types/whiteboard.ts';
import { BloodlineBanner } from './BloodlineBanner.tsx';
import { bloodlineOf, generationCounts } from '../lib/bloodline.ts';
import { DynastyBanner } from './DynastyBanner.tsx';
import { FamilyBanner } from './FamilyBanner.tsx';
import { GenFamilyBanner } from './GenFamilyBanner.tsx';
import { HighlightBanner } from './HighlightBanner.tsx';
import type { ListOf } from './HighlightList.tsx';
import { SaveStatus } from './SaveStatus.tsx';
import { SelectionBar } from './SelectionBar.tsx';
import { StaleTabBanner } from './StaleTabBanner.tsx';
import { ConnectMenu } from './ConnectMenu.tsx';
import { EdgeLayer, PickedUnionBadge } from './EdgeLayer.tsx';
import { LotLayer } from './LotLayer.tsx';
import { BlankHatchPattern } from './BlankDisc.tsx';
import { LotMoveInMenu } from './LotMoveInMenu.tsx';
import { RecapPanel } from './RecapPanel.tsx';
import { coupleLotChoices, freeLotsIn, lotKey, type GameLot } from '../lib/places.ts';
import { householdNamed } from '../lib/householdMove.ts';
import type { CoupleLots } from './MoveToLotForm.tsx';
import { homeRoom } from '../lib/homeRoom.ts';
import { GroupLayer } from './GroupLayer.tsx';
import { Hint } from './Hint.tsx';
import { whenAt } from '../lib/firstChapter.ts';
import { money } from '../lib/funds.ts';
import { BoardTip } from './BoardTip.tsx';
import { InfantHouseMenu } from './InfantHouseMenu.tsx';
import { PartnerMenu } from './PartnerMenu.tsx';
import { ChildMenu } from './ChildMenu.tsx';
import { AddKindMenu } from './AddKindMenu.tsx';
import type { ParentPair } from './NewChildForm.tsx';
import { householdParents } from '../lib/childParents.ts';
import { HomeMenu } from './HomeMenu.tsx';
import { LimitMenu } from './LimitMenu.tsx';
import { homePlaces, needsHome } from '../lib/whereTheyLive.ts';
import { ChroniclePanel } from './ChroniclePanel.tsx';
import { LookBackBar } from './LookBackBar.tsx';
import { pastNode } from '../lib/lookBack.ts';
import { connectOptions } from '../lib/connectOptions.ts';
import { isOngoingCouple, isUnionEdge, nextStepLabel, nextSteps, storiesByPair, storySteps, type StoryStep } from '../lib/coupleStory.ts';
import { Legend } from './Legend.tsx';
import { keyMarks } from '../lib/keyMarks.ts';
import { relationsFrom } from '../lib/relations.ts';
import { markerCounts, markersInUse } from '../lib/markers.ts';
import { BulkLabels } from './BulkLabels.tsx';
import { StoryTabs } from './PanelTabs.tsx';
import { LinkSelectionChip } from './LinkSelectionChip.tsx';
import { Minimap } from './Minimap.tsx';
import { SimEditor } from './SimEditor.tsx';
import { cardName, isPlannedSim, notYetText, plannedChildLines, shortName } from '../lib/plan.ts';
import { moveInChoices } from '../lib/partners.ts';
import { eldersOf, householdName, itemsFor, unblockedBy } from '../lib/householdPlan.ts';
import { HouseholdBrief } from './HouseholdBrief.tsx';
import { isUnhousedGid } from '../lib/unhoused.ts';
import { dynastyKey, dynastyPhrase, type DynastyGeneration } from '../lib/generations.ts';
import { simDynastyRisk } from '../lib/dynastyMenu.ts';
import { highlightActive, highlightSummary } from '../lib/highlight.ts';
import { SimNodeView } from './SimNode.tsx';
import { StepText } from './StepText.tsx';
import { named } from '../lib/undoNames.ts';
import { ViewControls } from './ViewControls.tsx';
import { WorldLayer } from './WorldLayer.tsx';
import { GEN_ROW_GAP, genRailLines, genRailShown, genRailWidth } from '../lib/generationView.ts';
import { PARKED } from '../lib/parked.ts';

/** "Gen 2" or "Gen 1 by marriage" for a card's dynasty hover. */
function generationTitle(g: DynastyGeneration | undefined): string | undefined {
  if (!g) return undefined;
  if (g.before) return 'before the count';
  return g.gen ? `Gen ${g.gen}${g.byMarriage ? ' by marriage' : ''}` : undefined;
}

type Props = {
  wb: WhiteboardApi;
  svgRef: React.RefObject<SVGSVGElement | null>;
  stageRef: React.RefObject<HTMLDivElement | null>;
  /** No dialog is open: a first visit may show the Getting around card. */
  tipsReady?: boolean;
  /** Open a .save from the board's status line while the board has none. */
  onOpenSave?: () => void;
  /** Make a poster of a household (by gid). */
  onPoster?: (gid: string) => void;
  /** Which highlight's list is open beside the board: its banner steps aside. */
  listOf?: ListOf | null;
  /** Open a highlight's list. */
  onList?: (of: ListOf) => void;
};

/**
 * The board's own gestures (wheel and pinch zoom, touch panning) belong to
 * the board itself: the svg. Everything drawn over it, every panel, menu,
 * card, bar or banner, today's and any added later, keeps the wheel and the
 * finger to itself: it scrolls when it can, and nothing happens when it can't.
 */
const onBoardSvg = (svg: SVGSVGElement | null, t: EventTarget | null): boolean =>
  !!svg && t instanceof Node && svg.contains(t);

export function WhiteboardStage({ wb, svgRef, stageRef, tipsReady, onOpenSave, onPoster, listOf, onList }: Props) {
  const compact = useCompactChrome();
  /** When the save had the households' money: "Spring, day 2 of 7 · Year 1". */
  const fundsWhen = wb.saveGame ? whenAt(wb.saveGame, wb.saveGame.clock) : '';
  /** The board panel (bottom left), and the spot in its head the tips button renders into. */
  const panelRef = useRef<HTMLDivElement>(null);
  const [tipsSlot, setTipsSlot] = useState<HTMLElement | null>(null);
  // The panel's height, as --panel-h: the tips open just above it.
  useLayoutEffect(() => {
    const el = panelRef.current;
    const stage = el?.parentElement;
    if (!el || !stage) return;
    const set = () => stage.style.setProperty('--panel-h', `${Math.round(el.offsetHeight)}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [tempLine, setTempLine] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{
    l: number;
    t: number;
    r: number;
    b: number;
  } | null>(null);
  const [stageSize, setStageSize] = useState({ w: 800, h: 600 });
  const stageSizeRef = useRef(stageSize);
  stageSizeRef.current = stageSize;
  /** Render window (see viewportCull). Moves with the live camera, not only on commit. */
  const [cullWinLive, setCullWin] = useState<WorldRect | null>(null);
  /** While the whole tree is drawn as a file, every card is mounted: no render window. */
  const cullWin = wb.boardExporting ? null : cullWinLive;
  const cullWinRef = useRef<WorldRect | null>(null);
  /** Sims and households a live drag is moving — kept mounted wherever they are. */
  const [dragUnit, setDragUnit] = useState<{
    ids: ReadonlySet<string>;
    gids: ReadonlySet<string>;
  } | null>(null);
  const [viewFitted, setViewFitted] = useState(false);
  const [editorPos, setEditorPos] = useState({ left: 0, top: 0 });
  const editorRef = useRef<HTMLDivElement>(null);

  const panRef = useRef<{
    x: number;
    y: number;
    lastX: number;
    lastY: number;
    tx: number;
    ty: number;
    k: number;
    armed: boolean;
    /** Space or the middle button: only moves the view, even as a tap. */
    hand?: boolean;
  } | null>(null);
  /** Space held with the pointer over the board: every press pans (see onSvgPointerDownCapture). */
  const spaceHandRef = useRef(false);
  const dragRef = useRef<{
    n: SimNode;
    dx: number;
    dy: number;
    sticky: SnapSticky;
    sx: number;
    sy: number;
    originX: number;
    originY: number;
    lastX: number;
    lastY: number;
    base: Record<string, { ox: number; oy: number }>;
    armed: boolean;
    /** Pressed on the card's ⠇: a click opens the editor at once. */
    more: boolean;
    /** Pressed on the card's ＋: a click opens the child menu (new sim or adopt). */
    baby: boolean;
    /** The ♥ on the card's side that was pressed, if any. */
    partner?: 'left' | 'right';
    /** Shift-click, or any click in Select: a click adds the sim to the selection or takes them out. */
    toggle: boolean;
  } | null>(null);
  const legendRef = useRef<HTMLDivElement>(null);
  const movedRef = useRef(false);
  const lastClickRef = useRef<{ id: string; t: number } | null>(null);
  const hhDragRef = useRef<{
    gid: string;
    sx: number;
    sy: number;
    originX: number;
    originY: number;
    lastDx: number;
    lastDy: number;
    ids: string[];
    base: Record<string, { ox: number; oy: number }>;
    px: number;
    py: number;
    armed: boolean;
  } | null>(null);
  const worldDragRef = useRef<{
    world: string;
    sx: number;
    sy: number;
    originX: number;
    originY: number;
    lastDx: number;
    lastDy: number;
    ids: string[];
    base: Record<string, { ox: number; oy: number }>;
    px: number;
    py: number;
    armed: boolean;
  } | null>(null);
  const marqueeRef = useRef<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    px: number;
    py: number;
    armed: boolean;
  } | null>(null);
  const multiDragRef = useRef<{
    sel: BoardMultiSel;
    ids: string[];
    sx: number;
    sy: number;
    originX: number;
    originY: number;
    lastDx: number;
    lastDy: number;
    base: Record<string, { ox: number; oy: number }>;
    px: number;
    py: number;
    armed: boolean;
    /** Pressed with Shift (or in Select) on a selected sim: a click without a drag takes them out. */
    toggleId?: string;
  } | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{
    dist: number;
    worldX: number;
    worldY: number;
    k: number;
  } | null>(null);
  const leftoverRef = useRef<number | null>(null);
  const connectTapRef = useRef(false);
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wbRef = useRef(wb);
  wbRef.current = wb;
  const sceneRef = useRef<SVGGElement>(null);
  const guidesHostRef = useRef<SVGGElement>(null);
  const viewportLiveRef = useRef(wb.viewport);
  const minZoomRef = useRef(wb.minZoom);
  minZoomRef.current = wb.minZoom;
  const viewportGestureRef = useRef(false);
  const navDepthRef = useRef(0);
  const panFrameRef = useRef(0);
  const pinchFrameRef = useRef(0);
  const wheelIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragFrameRef = useRef(0);
  const beginMultiDragRef = useRef<
    (
      sel: BoardMultiSel,
      wx: number,
      wy: number,
      ev: ReactPointerEvent,
    ) => boolean
  >(() => false);
  const dragPreviewRef = useRef<{
    origins: Record<string, { x: number; y: number }>;
    gids: string[];
    worlds: string[];
    dx: number;
    dy: number;
  } | null>(null);

  const { tx, ty, k } = wb.viewport;
  /**
   * Board type is sub-pixel below this zoom, so it is not drawn at all.
   * `viewFitted` keeps the very first render label-free: it runs at the
   * placeholder `INITIAL_VIEW` zoom, before the stage has been measured and
   * fitted, so any type it drew would be laid out and thrown away one frame
   * later — and shaping a few thousand `<text>` nodes is the single most
   * expensive thing on the board.
   */
  const labels = wb.boardExporting || (viewFitted && k >= LABEL_MIN_K);
  /** The zoom the tags are sized for: a picture of the whole tree draws them at their own size. */
  const layerK = wb.boardExporting ? 1 : k;

  /**
   * Re-centre the render window once the (live) view nears its edge. A jump
   * past the overscan (minimap click, hard fling) mounts the new cards before
   * the browser paints, so the board never flashes empty.
   */
  const refreshCull = useCallback(
    (vp: { tx: number; ty: number; k: number }, inCommit: boolean) => {
      const { w, h } = stageSizeRef.current;
      const cur = cullWinRef.current;
      if (cur && !cullWindowStale(cur, vp, w, h)) return;
      const next = cullWindow(vp, w, h);
      cullWinRef.current = next;
      const v = viewportWorldRect(vp, w, h);
      const uncovered =
        !!cur && (v.l < cur.l || v.t < cur.t || v.r > cur.r || v.b > cur.b);
      if (uncovered && !inCommit) flushSync(() => setCullWin(next));
      else setCullWin(next);
    },
    [],
  );

  /**
   * By generation, the rows' names stand in a column on the screen's left
   * edge (the cards pass under it as the board pans): each name at its row's
   * top, kept in view while any of its row is, in one short line when the
   * rows are close, and gone when they are too close to read. Set straight
   * on the elements, like the scene's own transform, so it follows a pan
   * frame by frame.
   */
  const genRailRef = useRef<SVGGElement>(null);
  const pinGenRail = useCallback((vp: { tx: number; ty: number; k: number }) => {
    const host = genRailRef.current;
    if (!host) return;
    // A row's room on screen: its cards, and the rest of the gap below them (the rule sits in the gap above).
    const room = (CARD_H + GEN_ROW_GAP / 2) * vp.k;
    host.dataset.mode = genRailShown(vp.k) ? 'on' : 'none';
    if (!genRailShown(vp.k)) return;
    const names = host.querySelectorAll<SVGGElement>('g[data-y]');
    // Every name in full (with its count) while the tallest fits, else every one in its short line.
    const full = [...names].every((g) => Number(g.dataset.bh) <= room);
    names.forEach((g) => {
      g.dataset.lod = full ? 'full' : 'short';
      const top = vp.ty + Number(g.dataset.y) * vp.k;
      const end = vp.ty + (Number(g.dataset.y) + Number(g.dataset.h)) * vp.k;
      const h = full ? Number(g.dataset.bh) : 16;
      const y = Math.max(top + 2, Math.min(12, end - h));
      g.setAttribute('transform', `translate(12 ${Math.round(y)})`);
    });
    host.querySelectorAll<SVGLineElement>('line[data-ry]').forEach((l) => {
      l.setAttribute('transform', `translate(0 ${Math.round(vp.ty + Number(l.dataset.ry) * vp.k)})`);
    });
  }, []);

  const applyVp = useCallback(
    (vp: { tx: number; ty: number; k: number }, inCommit = false) => {
      applySceneTransform(sceneRef.current, vp);
      viewportLiveRef.current = vp;
      refreshCull(vp, inCommit);
      pinGenRail(vp);
    },
    [refreshCull, pinGenRail],
  );
  useLayoutEffect(() => {
    pinGenRail(viewportLiveRef.current);
  }, [wb.genRows, wb.boardExporting, stageSize, pinGenRail]);

  useEffect(() => {
    refreshCull(viewportLiveRef.current, false);
  }, [stageSize, refreshCull]);

  const setNavigating = useCallback((active: boolean) => {
    const stage = stageRef.current;
    if (!stage) return;
    if (active) {
      navDepthRef.current += 1;
      if (navDepthRef.current === 1) stage.classList.add('stage--navigating');
    } else {
      navDepthRef.current = Math.max(0, navDepthRef.current - 1);
      if (navDepthRef.current === 0) {
        stage.classList.remove('stage--navigating');
      }
    }
  }, [stageRef]);

  const endNavigation = useCallback(() => {
    navDepthRef.current = 0;
    stageRef.current?.classList.remove('stage--navigating');
  }, [stageRef]);

  const setDragging = useCallback(
    (active: boolean) => {
      stageRef.current?.classList.toggle('stage--dragging', active);
    },
    [stageRef],
  );

  /**
   * Space held over the board is the hand: presses pan in every mode until it
   * is let go (a quasimode, like Figma or Miro). Typing keeps its spaces, and
   * a button or field in a menu or the editor keeps Space for itself.
   */
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const set = (on: boolean) => {
      spaceHandRef.current = on;
      stage.classList.toggle('stage--hand', on);
    };
    const keepsSpace = (t: EventTarget | null) =>
      t instanceof HTMLElement &&
      (t.isContentEditable ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) ||
        (stage.contains(t) && !t.closest('svg')));
    const down = (ev: KeyboardEvent) => {
      if (ev.code !== 'Space' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (!spaceHandRef.current && (keepsSpace(ev.target) || !stage.matches(':hover'))) return;
      // No page scroll, and the toolbar button that still has focus is not pressed.
      ev.preventDefault();
      if (!spaceHandRef.current) set(true);
    };
    const up = (ev: KeyboardEvent) => {
      if (ev.code !== 'Space' || !spaceHandRef.current) return;
      ev.preventDefault();
      set(false);
    };
    const off = () => {
      if (spaceHandRef.current) set(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', off);
    };
  }, [stageRef]);

  const readLiveViewport = useCallback(() => viewportLiveRef.current, []);

  const commitLiveViewport = useCallback(() => {
    wbRef.current.setViewport(viewportLiveRef.current);
    if (panRef.current?.armed || pinchRef.current) return;
    viewportGestureRef.current = false;
    endNavigation();
  }, [endNavigation]);

  const liveCamera = useMemo<LiveCamera>(
    () => ({
      read: readLiveViewport,
      apply: (vp) => {
        applyVp(vp);
      },
      commit: commitLiveViewport,
      beginNav: () => {
        viewportGestureRef.current = true;
        setNavigating(true);
      },
    }),
    [applyVp, commitLiveViewport, readLiveViewport, setNavigating],
  );

  /** The live camera for a glide, read when it starts: one glide per shift. */
  const cameraRef = useRef(liveCamera);
  cameraRef.current = liveCamera;

  const flushPanTransform = useCallback(() => {
    panFrameRef.current = 0;
    const p = panRef.current;
    if (!p?.armed) return;
    applyVp({
      k: p.k,
      tx: p.tx + (p.lastX - p.x),
      ty: p.ty + (p.lastY - p.y),
    });
  }, [applyVp]);

  const schedulePanTransform = useCallback(() => {
    if (panFrameRef.current) return;
    panFrameRef.current = requestAnimationFrame(flushPanTransform);
  }, [flushPanTransform]);

  useLayoutEffect(() => {
    if (viewportGestureRef.current) return;
    applyVp(wb.viewport, true);
  }, [wb.viewport, applyVp]);

  /**
   * The board's pan after an edit (wb.viewShift): a long one glides on the
   * live camera, so you see where the cards went, and settles into state at
   * the end; a short one, or any with reduced motion, happens at once. Your
   * own pan or zoom takes over from a glide on its next frame.
   */
  useEffect(() => {
    const shift = wb.viewShift;
    if (!shift) return;
    const from = viewportLiveRef.current;
    const dist = Math.hypot(shift.dx, shift.dy);
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (dist < GLIDE_MIN || reduce) {
      wbRef.current.setViewport(glideAt(from, shift.dx, shift.dy, 1));
      return;
    }
    const camera = cameraRef.current;
    const ms = glideMs(dist);
    let last = from;
    let raf = 0;
    let settled = false;
    const t0 = performance.now();
    camera.beginNav();
    const step = (t: number) => {
      // A gesture of yours moved the camera: it is yours now.
      if (viewportLiveRef.current !== last) {
        settled = true;
        return;
      }
      const p = (t - t0) / ms;
      last = glideAt(from, shift.dx, shift.dy, p);
      camera.apply(last);
      if (p < 1) raf = requestAnimationFrame(step);
      else {
        settled = true;
        camera.commit();
      }
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      // Cut short by the next pan: keep what is on screen, as a gesture would.
      if (!settled) camera.commit();
    };
  }, [wb.viewShift]);

  /* Only select-mode is React-owned. Navigating/dragging stay on classList in
     gesture handlers so a mid-gesture commit cannot flash-hide the SVG. */
  useLayoutEffect(() => {
    stageRef.current?.classList.toggle('stage--select', wb.selectMode);
  }, [wb.selectMode, stageRef]);

  const scheduleWheelViewport = useCallback(
    (vp: { tx: number; ty: number; k: number }) => {
      applyVp(vp);
      viewportGestureRef.current = true;
      setNavigating(true);
      if (wheelIdleTimerRef.current) clearTimeout(wheelIdleTimerRef.current);
      wheelIdleTimerRef.current = setTimeout(() => {
        wheelIdleTimerRef.current = null;
        commitLiveViewport();
      }, 150);
    },
    [applyVp, setNavigating, commitLiveViewport],
  );

  useEffect(() => {
    return () => {
      if (wheelIdleTimerRef.current) clearTimeout(wheelIdleTimerRef.current);
      if (panFrameRef.current) cancelAnimationFrame(panFrameRef.current);
      if (pinchFrameRef.current) cancelAnimationFrame(pinchFrameRef.current);
      if (dragFrameRef.current) cancelAnimationFrame(dragFrameRef.current);
    };
  }, []);

  const toWorld = useCallback(
    (sx: number, sy: number) => {
      const { tx: ltx, ty: lty, k: lk } = viewportLiveRef.current;
      const r = svgRef.current!.getBoundingClientRect();
      return [(sx - r.left - ltx) / lk, (sy - r.top - lty) / lk] as [
        number,
        number,
      ];
    },
    [svgRef],
  );

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const sync = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setStageSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [stageRef]);

  const positionEditor = useCallback(() => {
    if (!wb.editNodeId || !wb.byid[wb.editNodeId]) return;
    const n = wb.byid[wb.editNodeId]!;
    const r = svgRef.current!.getBoundingClientRect();
    const pad = 8;
    const gap = 12;
    const ew = editorRef.current?.offsetWidth ?? 272;
    // Room for the editor's tallest tab (SimEditor sets data-reserve), so
    // switching tabs leaves it where it is.
    const eh = Math.min(
      Number(editorRef.current?.dataset.reserve) || editorRef.current?.offsetHeight || 420,
      window.innerHeight - 16,
    );
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const { tx: ltx, ty: lty, k: lk } = viewportLiveRef.current;
    const nx = r.left + ltx + n.x * lk;
    const ny = r.top + lty + n.y * lk;
    const nw = n.w * lk;

    let left = nx + nw + gap;
    if (left + ew > vw - pad) left = nx - ew - gap;
    if (left + ew > vw - pad) left = vw - ew - pad;
    if (left < pad) left = pad;

    let top = ny;
    if (top + eh > vh - pad) top = vh - eh - pad;
    if (top < pad) top = pad;

    setEditorPos({ left, top });
  }, [wb.editNodeId, wb.byid, svgRef]);

  useEffect(() => {
    positionEditor();
  }, [positionEditor, wb.viewport, wb.editNodeId]);

  useEffect(() => {
    const el = editorRef.current;
    if (!el || !wb.editNodeId) return;
    const ro = new ResizeObserver(() => positionEditor());
    ro.observe(el);
    return () => ro.disconnect();
  }, [wb.editNodeId, positionEditor]);

  useEffect(() => {
    if (!wb.editNodeId) return;
    const onResize = () => positionEditor();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [wb.editNodeId, positionEditor]);

  useEffect(() => {
    if (!wb.editNodeId) return;
    const onPointer = (ev: PointerEvent) => {
      const t = ev.target as Node;
      if (editorRef.current?.contains(t)) return;
      // Another popup open beside it (a highlight's list, a panel): it comes to the front, the editor stays (usePopupFront).
      if (t instanceof Element && t.closest(FLOATING_POPUPS)) return;
      // A drawer on a narrow screen folds to its bar instead (useSheet): typed edits stay.
      if (editorRef.current?.hasAttribute('data-detent')) return;
      const active = document.activeElement;
      if (
        active &&
        editorRef.current?.contains(active) &&
        active.tagName === 'SELECT'
      ) {
        return;
      }
      wb.setEditNodeId(null);
    };
    document.addEventListener('pointerdown', onPointer, true);
    return () => document.removeEventListener('pointerdown', onPointer, true);
  }, [wb.editNodeId, wb.setEditNodeId]);

  // Drop the rubber-band line as soon as the link is confirmed, cancelled, or
  // the type menu takes over; otherwise it stays frozen on the last cursor spot.
  useEffect(() => {
    if (!wb.connSrc || wb.connectMenu) setTempLine(null);
  }, [wb.connSrc, wb.connectMenu]);

  useEffect(() => {
    const onWheel = (ev: WheelEvent) => {
      if (!onBoardSvg(svgRef.current, ev.target)) {
        // Over a panel: it scrolls, or nothing happens. A pinch (a wheel
        // with Ctrl) never zooms the page or the board from there.
        if (ev.ctrlKey) ev.preventDefault();
        return;
      }
      ev.preventDefault();
      const r = svgRef.current!.getBoundingClientRect();
      const next = wheelViewport(
        viewportLiveRef.current,
        ev,
        r,
        minZoomRef.current(r.width, r.height),
      );
      if (next === viewportLiveRef.current) return;
      scheduleWheelViewport(next);
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [svgRef, scheduleWheelViewport]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    // A finger on a panel scrolls it natively; only the board's own touches
    // are taken over (pan, pinch, drag).
    const onTouchStart = (ev: TouchEvent) => {
      if (!onBoardSvg(svgRef.current, ev.target)) return;
      ev.preventDefault();
    };
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    return () => el.removeEventListener('touchstart', onTouchStart);
  }, [stageRef, svgRef]);

  useEffect(() => {
    type SafariGestureEvent = Event & {
      scale: number;
      clientX: number;
      clientY: number;
    };
    let gscale = 1;
    // Safari's pinch: it zooms the board only when it starts over the board.
    // Over a panel nothing zooms, not the page either.
    let onBoard = false;
    const onStart = (ev: Event) => {
      ev.preventDefault();
      onBoard = onBoardSvg(svgRef.current, ev.target);
      gscale = (ev as SafariGestureEvent).scale || 1;
    };
    const onChange = (ev: Event) => {
      ev.preventDefault();
      if (!onBoard || pointersRef.current.size >= 2) return;
      const gev = ev as SafariGestureEvent;
      const s = gev.scale || 1;
      if (gscale > 0) {
        const r = svgRef.current?.getBoundingClientRect();
        if (r) {
          const next = zoomViewportAt(
            viewportLiveRef.current,
            Math.pow(s / gscale, 3.2),
            gev.clientX,
            gev.clientY,
            r,
            minZoomRef.current(r.width, r.height),
          );
          scheduleWheelViewport(next);
        }
      }
      gscale = s;
    };
    const onEnd = (ev: Event) => ev.preventDefault();
    window.addEventListener('gesturestart', onStart, { passive: false });
    window.addEventListener('gesturechange', onChange, { passive: false });
    window.addEventListener('gestureend', onEnd, { passive: false });
    return () => {
      window.removeEventListener('gesturestart', onStart);
      window.removeEventListener('gesturechange', onChange);
      window.removeEventListener('gestureend', onEnd);
    };
  }, [svgRef, scheduleWheelViewport]);

  // Fit exactly once, as soon as the stage has been laid out. This must not
  // depend on wb.fit: that identity changes on every node edit, and observing
  // again would refit mid-drag (ResizeObserver fires on observe) and throw away
  // whatever the user had zoomed or panned to.
  const fitRef = useRef(wb.startView);
  fitRef.current = wb.startView;
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    // Measuring here with getBoundingClientRect() would force a synchronous
    // full-document layout of the whole board before the first paint. The
    // observer reports the same box off the browser's own layout pass.
    const ro = new ResizeObserver(([entry]) => {
      const r = entry?.contentRect;
      if (!r?.width || !r.height) return;
      ro.disconnect();
      fitRef.current(r.width, r.height);
      setViewFitted(true);
    });
    ro.observe(svg);
    return () => ro.disconnect();
  }, [svgRef]);

  const userEdgeIds = useRef(new Set<string>());
  userEdgeIds.current = new Set(wb.edges.filter(isUserE).map((e) => e.id));
  const edgeEndsById = useMemo(() => {
    const m = new Map<string, readonly [string, string]>();
    for (const e of wb.edges) m.set(e.id, [e.a, e.b]);
    return m;
  }, [wb.edges]);
  /** Links inside the render window, plus any a live drag is carrying. */
  const mountedEdges = useMemo(() => {
    const ed = wb.edgeData;
    if (!cullWin) return ed;
    const moving = dragUnit?.ids;
    const carried = (ends: readonly string[]) =>
      !!moving && ends.length > 0 && ends.every((id) => moving.has(id));
    const bloodEnds = (ids: string[] | undefined) =>
      (ids ?? []).flatMap((id) => edgeEndsById.get(id) ?? []);
    // Keep each mounted path's index in the full list: hop arcs are matched
    // against that list, and keys stay stable as paths scroll in and out.
    const bloodIdx: number[] = [];
    ed.blood.forEach((p, i) => {
      if (pathInCull(p.pts, cullWin) || carried(bloodEnds(p.ids))) bloodIdx.push(i);
    });
    return {
      ...ed,
      blood: bloodIdx.map((i) => ed.blood[i]!),
      bloodIdx,
      unions: ed.unions.filter(
        (u) => pathInCull(parsePointList(u.pts), cullWin) || carried([u.a, u.b]),
      ),
      customs: ed.customs.filter(
        (c) => pathInCull(c.pts, cullWin) || carried([c.a, c.b]),
      ),
      secrets: ed.secrets?.filter(
        (m) => pathInCull([m.at], cullWin) || carried(bloodEnds(m.ids)),
      ),
    };
  }, [wb.edgeData, cullWin, dragUnit, edgeEndsById]);
  const { worldById, gidById } = useMemo(() => {
    const worldById = new Map<string, string>();
    const gidById = new Map<string, string>();
    for (const n of wb.nodes) {
      if (n.world) worldById.set(n.id, n.world);
      if (n.gid) gidById.set(n.id, n.gid);
    }
    return { worldById, gidById };
  }, [wb.nodes]);

  const updateTemp = useCallback(
    (clientX: number, clientY: number) => {
      const [wx, wy] = toWorld(clientX, clientY);
      const cs = wb.connSrc;
      if (!cs) {
        setTempLine(null);
        return;
      }
      if (typeof cs === 'object' && 'union' in cs) {
        const A = wb.byid[cs.union[0]];
        const B = wb.byid[cs.union[1]];
        if (!A || !B) return;
        // From the pill as drawn: a line routed round cards moves its pill.
        const drawn = wb.edgeData.unions.find(
          (u) => (u.a === A.id && u.b === B.id) || (u.a === B.id && u.b === A.id),
        );
        const g0 = drawn ?? unionGeom(A, B);
        setTempLine({ x1: g0.rx, y1: g0.ry, x2: wx, y2: wy });
        return;
      }
      const s = wb.byid[cs];
      if (!s) return;
      const p = border(s, wx, wy);
      setTempLine({ x1: p[0], y1: p[1], x2: wx, y2: wy });
    },
    [toWorld, wb],
  );

  const flushDragPreview = useCallback(() => {
    dragFrameRef.current = 0;
    const p = dragPreviewRef.current;
    const scene = sceneRef.current;
    if (!p || !scene) return;
    applyNodeTranslates(scene, p.origins, p.dx, p.dy);
    applyEdgeTranslates(scene, Object.keys(p.origins), p.dx, p.dy);
    // Chrome last: intra-world / intra-household ink is tagged data-world /
    // data-gid so it rides the same live translate as frames (WebKit-safe).
    applyChromeTranslates(scene, p.gids, p.worlds, p.dx, p.dy);
  }, []);

  const scheduleDragPreview = useCallback(
    (
      dx: number,
      dy: number,
      chrome?: {
        guides: { gx: number[]; gy: number[] } | null;
        placement: { x: number; y: number; w: number; h: number } | null;
        snap: boolean;
      },
    ) => {
      const p = dragPreviewRef.current;
      if (p) {
        p.dx = dx;
        p.dy = dy;
      }
      if (chrome) paintDragChrome(guidesHostRef.current, chrome);
      if (dragFrameRef.current) return;
      dragFrameRef.current = requestAnimationFrame(flushDragPreview);
    },
    [flushDragPreview],
  );

  const gidsForIds = useCallback((ids: string[]) => {
    const gids = new Set<string>();
    const byid = wbRef.current.byid;
    for (const id of ids) {
      const gid = byid[id]?.gid;
      if (gid) gids.add(gid);
    }
    return [...gids];
  }, []);

  const beginDragPreview = useCallback((
    ids: string[],
    chrome?: { gids?: string[]; worlds?: string[] },
  ) => {
    const wbNow = wbRef.current;
    const origins: Record<string, { x: number; y: number }> = {};
    for (const id of ids) {
      const n = wbNow.byid[id];
      if (n) origins[id] = { x: n.x, y: n.y };
    }
    dragPreviewRef.current = {
      origins,
      gids: chrome?.gids ?? [],
      worlds: chrome?.worlds ?? [],
      dx: 0,
      dy: 0,
    };
    setDragUnit({
      ids: new Set(ids),
      gids: new Set([...(chrome?.gids ?? []), ...gidsForIds(ids)]),
    });
    setDragging(true);
  }, [setDragging, gidsForIds]);

  const endDragPreview = useCallback(() => {
    if (dragFrameRef.current) {
      cancelAnimationFrame(dragFrameRef.current);
      dragFrameRef.current = 0;
    }
    const p = dragPreviewRef.current;
    const scene = sceneRef.current;
    if (p && scene) {
      restoreNodeTranslates(scene, p.origins);
      restoreChromeTranslates(scene, p.gids, p.worlds);
      restoreEdgeTranslates(scene);
    }
    dragPreviewRef.current = null;
    clearDragChrome(guidesHostRef.current);
    setDragUnit(null);
    setDragging(false);
  }, [setDragging]);

  const clearLongPress = () => {
    if (longPressRef.current != null) {
      clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  };

  const captureSvg = (pointerId: number) => {
    try {
      svgRef.current?.setPointerCapture(pointerId);
    } catch {
      /* setPointerCapture can throw if the pointer is already gone */
    }
  };

  const rememberPointer = (ev: ReactPointerEvent) => {
    pointersRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  };

  const forgetPointer = (pointerId: number) => {
    pointersRef.current.delete(pointerId);
  };

  const cancelObjectDrags = () => {
    clearLongPress();
    dragRef.current = null;
    hhDragRef.current = null;
    worldDragRef.current = null;
    marqueeRef.current = null;
    multiDragRef.current = null;
    panRef.current = null;
    movedRef.current = false;
    endDragPreview();
    setMarqueeBox(null);
  };

  const beginPinch = () => {
    cancelObjectDrags();
    leftoverRef.current = null;
    connectTapRef.current = false;
    const pts = [...pointersRef.current.values()];
    if (pts.length < 2) {
      pinchRef.current = null;
      return;
    }
    const a = pts[0]!;
    const b = pts[1]!;
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (dist < 1) return;
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const [worldX, worldY] = toWorld(midX, midY);
    pinchRef.current = {
      dist,
      worldX,
      worldY,
      k: viewportLiveRef.current.k,
    };
    viewportGestureRef.current = true;
    setNavigating(true);
  };

  const updatePinch = () => {
    const pinch = pinchRef.current;
    const svg = svgRef.current;
    if (!pinch || !svg) return;
    const pts = [...pointersRef.current.values()];
    if (pts.length < 2) return;
    const a = pts[0]!;
    const b = pts[1]!;
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (dist < 1) return;
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const r = svg.getBoundingClientRect();
    const floor = Math.min(minZoomRef.current(r.width, r.height), pinch.k);
    const nk = Math.min(ZOOM_MAX, Math.max(floor, pinch.k * (dist / pinch.dist)));
    applyVp({
      k: nk,
      tx: midX - r.left - pinch.worldX * nk,
      ty: midY - r.top - pinch.worldY * nk,
    });
  };

  const schedulePinchTransform = () => {
    if (pinchFrameRef.current) return;
    pinchFrameRef.current = requestAnimationFrame(() => {
      pinchFrameRef.current = 0;
      updatePinch();
    });
  };

  const pastSlop = (sx: number, sy: number, x: number, y: number) =>
    Math.hypot(x - sx, y - sy) >= DRAG_SLOP_PX;

  const beginMultiDrag = (
    sel: BoardMultiSel,
    wx: number,
    wy: number,
    ev: ReactPointerEvent,
  ) => {
    const ids = idsForMultiSel(sel, wb.nodes);
    if (!ids.length) return false;
    const members = ids
      .map((id) => wb.byid[id])
      .filter((n): n is SimNode => !!n);
    const base: Record<string, { ox: number; oy: number }> = {};
    for (const id of ids) {
      const n = wb.byid[id];
      if (n) base[id] = { ox: n.ox ?? 0, oy: n.oy ?? 0 };
    }
    multiDragRef.current = {
      sel,
      ids,
      sx: wx,
      sy: wy,
      originX: members.length ? Math.min(...members.map((n) => n.x)) : 0,
      originY: members.length ? Math.min(...members.map((n) => n.y)) : 0,
      lastDx: 0,
      lastDy: 0,
      base,
      px: ev.clientX,
      py: ev.clientY,
      armed: false,
    };
    return true;
  };
  beginMultiDragRef.current = beginMultiDrag;

  const onSvgPointerDown = (ev: ReactPointerEvent) => {
    if (ev.button !== 0) return;
    rememberPointer(ev);
    captureSvg(ev.pointerId);

    if (pointersRef.current.size >= 2) {
      beginPinch();
      return;
    }
    if (leftoverRef.current != null) return;

    const t = ev.target as Element;
    if (
      t.closest('.node') ||
      t.closest('.edge') ||
      t.closest('.hhandle') ||
      t.closest('.hh-ageup') ||
      t.closest('.hh-add') ||
      t.closest('.whandle')
    )
      return;
    // Connect links sims with clicks, so a drag on empty board is free to
    // pan to the second sim; a tap there still cancels the link.
    if (wb.connectMode) connectTapRef.current = true;
    else if (wb.infantHouseMenu) wb.setInfantHouseMenu(null);
    setLotMenu(null);

    const wantMarquee = !wb.connectMode && (wb.selectMode || ev.shiftKey);
    if (wantMarquee) {
      const [wx, wy] = toWorld(ev.clientX, ev.clientY);
      marqueeRef.current = {
        x0: wx,
        y0: wy,
        x1: wx,
        y1: wy,
        px: ev.clientX,
        py: ev.clientY,
        armed: false,
      };
      setMarqueeBox(null);
      return;
    }

    // Pan — keep link/node selection until an empty click (unarmed pan up).
    beginPan(ev, false);
  };

  const beginPan = (ev: ReactPointerEvent, hand: boolean) => {
    const vp = viewportLiveRef.current;
    panRef.current = {
      x: ev.clientX,
      y: ev.clientY,
      lastX: ev.clientX,
      lastY: ev.clientY,
      tx: vp.tx,
      ty: vp.ty,
      k: vp.k,
      armed: false,
      hand,
    };
  };

  /**
   * Hold Space, or press the middle button, and any press pans — on a sim,
   * a tag or empty board, in every mode, Select and Connect included. Caught
   * on the way down, before the sim, tag or link under the pointer sees it.
   */
  const onSvgPointerDownCapture = (ev: ReactPointerEvent) => {
    const hand = ev.button === 1 || (ev.button === 0 && spaceHandRef.current);
    if (!hand) return;
    ev.stopPropagation();
    ev.preventDefault();
    rememberPointer(ev);
    captureSvg(ev.pointerId);
    if (pointersRef.current.size >= 2) {
      beginPinch();
      return;
    }
    if (leftoverRef.current != null) return;
    beginPan(ev, true);
  };

  const onSvgPointerMove = (ev: ReactPointerEvent) => {
    if (pointersRef.current.has(ev.pointerId)) {
      pointersRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    }
    if (pinchRef.current && pointersRef.current.size >= 2) {
      schedulePinchTransform();
      return;
    }
    if (leftoverRef.current != null) return;

    if (marqueeRef.current) {
      const m = marqueeRef.current;
      if (!m.armed) {
        if (!pastSlop(m.px, m.py, ev.clientX, ev.clientY)) return;
        m.armed = true;
      }
      const [wx, wy] = toWorld(ev.clientX, ev.clientY);
      m.x1 = wx;
      m.y1 = wy;
      setMarqueeBox(normalizeRect(m.x0, m.y0, m.x1, m.y1));
      return;
    }

    // By generation, cards keep their rows: a press is a click, never a move.
    if (wbRef.current.genView && (multiDragRef.current || dragRef.current)) return;

    if (multiDragRef.current) {
      const d = multiDragRef.current;
      if (!d.armed) {
        if (!pastSlop(d.px, d.py, ev.clientX, ev.clientY)) return;
        d.armed = true;
        beginDragPreview(
          d.ids,
          d.sel.kind === 'households'
            ? { gids: d.sel.gids }
            : d.sel.kind === 'worlds'
              ? { worlds: d.sel.worlds, gids: gidsForIds(d.ids) }
              : undefined,
        );
      }
      const [wx, wy] = toWorld(ev.clientX, ev.clientY);
      const dx = wx - d.sx;
      const dy = wy - d.sy;
      const snapped = wb.snapHouseholdDrag(d.originX, d.originY, dx, dy);
      const ndx = snapped?.dx ?? dx;
      const ndy = snapped?.dy ?? dy;
      d.lastDx = ndx;
      d.lastDy = ndy;
      scheduleDragPreview(ndx, ndy, {
        guides: snapped?.guides ?? null,
        placement: null,
        snap: wb.snap,
      });
      return;
    }

    if (worldDragRef.current) {
      const d = worldDragRef.current;
      if (!d.armed) {
        if (!pastSlop(d.px, d.py, ev.clientX, ev.clientY)) return;
        d.armed = true;
        beginDragPreview(d.ids, {
          worlds: [d.world],
          gids: gidsForIds(d.ids),
        });
      }
      const [wx, wy] = toWorld(ev.clientX, ev.clientY);
      const dx = wx - d.sx;
      const dy = wy - d.sy;
      const snapped = wb.snapHouseholdDrag(d.originX, d.originY, dx, dy);
      const ndx = snapped?.dx ?? dx;
      const ndy = snapped?.dy ?? dy;
      d.lastDx = ndx;
      d.lastDy = ndy;
      scheduleDragPreview(ndx, ndy, {
        guides: snapped?.guides ?? null,
        placement: null,
        snap: wb.snap,
      });
      return;
    }
    if (hhDragRef.current) {
      const d = hhDragRef.current;
      if (!d.armed) {
        if (!pastSlop(d.px, d.py, ev.clientX, ev.clientY)) return;
        d.armed = true;
        beginDragPreview(d.ids, { gids: [d.gid] });
      }
      const [wx, wy] = toWorld(ev.clientX, ev.clientY);
      const dx = wx - d.sx;
      const dy = wy - d.sy;
      const snapped = wb.snapHouseholdDrag(d.originX, d.originY, dx, dy);
      const ndx = snapped?.dx ?? dx;
      const ndy = snapped?.dy ?? dy;
      d.lastDx = ndx;
      d.lastDy = ndy;
      scheduleDragPreview(ndx, ndy, {
        guides: snapped?.guides ?? null,
        placement: null,
        snap: wb.snap,
      });
      return;
    }
    if (dragRef.current) {
      const d = dragRef.current;
      if (!d.armed) {
        if (!pastSlop(d.sx, d.sy, ev.clientX, ev.clientY)) return;
        d.armed = true;
        clearLongPress();
        beginDragPreview([d.n.id]);
      }
      const [wx, wy] = toWorld(ev.clientX, ev.clientY);
      const rawX = wx - d.dx;
      const rawY = wy - d.dy;
      if (wb.snap) {
        const t = tileSnapOrigin(rawX, rawY);
        d.lastX = t.x;
        d.lastY = t.y;
        scheduleDragPreview(t.x - d.originX, t.y - d.originY, {
          guides: {
            gx: [t.x, t.x + (d.n.w || CARD_MIN_W)],
            gy: [t.y, t.y + (d.n.h || CARD_H)],
          },
          placement: {
            x: t.x,
            y: t.y,
            w: d.n.w || CARD_MIN_W,
            h: d.n.h || CARD_H,
          },
          snap: true,
        });
      } else {
        const snapped = wb.snapDragPosition(d.n, rawX, rawY, d.sticky);
        d.sticky = snapped.sticky;
        d.lastX = snapped.x;
        d.lastY = snapped.y;
        scheduleDragPreview(snapped.x - d.originX, snapped.y - d.originY, {
          guides: null,
          placement: null,
          snap: false,
        });
      }
      movedRef.current = true;
      return;
    }
    if (panRef.current) {
      const p = panRef.current;
      if (!p.armed) {
        if (!pastSlop(p.x, p.y, ev.clientX, ev.clientY)) return;
        p.armed = true;
        viewportGestureRef.current = true;
        setNavigating(true);
      }
      p.lastX = ev.clientX;
      p.lastY = ev.clientY;
      schedulePanTransform();
    }
    if (wb.connSrc) updateTemp(ev.clientX, ev.clientY);
  };

  const finishNodePointer = (
    wasMoved: boolean,
    n: SimNode,
    more = false,
    toggle = false,
    baby = false,
    partner?: 'left' | 'right',
    ev?: ReactPointerEvent,
  ) => {
    // The drop already wrote the snapped spot via moveNodesByIds. wb.byid is
    // still the pre-drag render, so snapping it here put the sim back.
    if (wasMoved) return;
    if (partner) {
      // The ♥ on a card's side: plan a partner, typed or clicked on the board.
      lastClickRef.current = null;
      const sr = stageRef.current?.getBoundingClientRect();
      const x = ev && sr ? ev.clientX - sr.left : 0;
      const y = ev && sr ? ev.clientY - sr.top : 0;
      wb.openPartnerMenu(n.id, partner, x + (partner === 'right' ? 14 : -14), y);
      return;
    }
    if (baby && n.species) {
      // A pet's ＋: a planned kitten, puppy or foal of theirs; no adoption to choose.
      lastClickRef.current = null;
      wb.requestInfantOfSim(n.id);
      return;
    }
    if (baby) {
      // The ＋ on the card's foot: a new sim (a planned baby) or one to adopt.
      lastClickRef.current = null;
      const sr = stageRef.current?.getBoundingClientRect();
      const x = ev && sr ? ev.clientX - sr.left : 0;
      const y = ev && sr ? ev.clientY - sr.top : 0;
      wb.openChildMenu([n.id], x, y + 14);
      return;
    }
    if (toggle) {
      lastClickRef.current = null;
      wb.toggleSimInSelection(n.id);
      return;
    }
    if (more) {
      lastClickRef.current = null;
      wb.selectNode(n.id);
      wb.setEditNodeId(n.id);
      positionEditor();
      return;
    }
    const now = performance.now();
    if (
      lastClickRef.current?.id === n.id &&
      now - lastClickRef.current.t < 380
    ) {
      lastClickRef.current = null;
      wb.setEditNodeId(n.id);
      positionEditor();
    } else {
      lastClickRef.current = { id: n.id, t: now };
      wb.selectNode(n.id);
    }
  };

  const onSvgPointerUp = (ev: ReactPointerEvent) => {
    const known =
      pointersRef.current.has(ev.pointerId) ||
      leftoverRef.current === ev.pointerId ||
      dragRef.current != null ||
      panRef.current != null ||
      pinchRef.current != null ||
      hhDragRef.current != null ||
      worldDragRef.current != null ||
      marqueeRef.current != null ||
      multiDragRef.current != null;
    if (!known) return;

    forgetPointer(ev.pointerId);
    clearLongPress();

    if (pinchRef.current) {
      if (pointersRef.current.size >= 2) {
        beginPinch();
        return;
      }
      pinchRef.current = null;
      leftoverRef.current =
        pointersRef.current.size === 1
          ? ([...pointersRef.current.keys()][0] ?? null)
          : null;
      if (pinchFrameRef.current) {
        cancelAnimationFrame(pinchFrameRef.current);
        pinchFrameRef.current = 0;
        updatePinch();
      }
      commitLiveViewport();
      cancelObjectDrags();
      return;
    }

    if (leftoverRef.current === ev.pointerId) {
      leftoverRef.current = null;
      return;
    }

    if (marqueeRef.current) {
      const m = marqueeRef.current;
      marqueeRef.current = null;
      setMarqueeBox(null);
      if (m.armed) {
        const rect = normalizeRect(m.x0, m.y0, m.x1, m.y1);
        const next = resolveMarqueeSelection(rect, {
          nodes: wb.nodes,
          groups: wb.groups,
          worlds: wb.worlds,
          zoom: viewportLiveRef.current.k,
          packVis: wb.nodeVis,
          showWorlds: wb.show.worlds,
          showGroups: wb.show.groups,
        });
        wb.clearSel();
        wb.setMultiSel(next);
        if (next && next.kind !== 'worlds') {
          // The selection bar says what is picked and what to do with it.
          wb.setStatus('');
        } else if (next) {
          const n = next.worlds.length;
          wb.setStatus(`Selected ${n} world${n === 1 ? '' : 's'} — drag to move`);
        } else {
          wb.setStatus(
            wb.selectMode
              ? selectModeTip()
              : '',
          );
        }
      } else if (wb.selectMode) {
        // Tap empty canvas in select mode clears the multi-selection.
        wb.clearMultiSel();
        wb.clearSel();
      }
      return;
    }

    if (multiDragRef.current) {
      const d = multiDragRef.current;
      if (d.armed) {
        endDragPreview();
        wb.moveNodesByIds(d.ids, d.lastDx, d.lastDy, d.base, d.sel.kind === 'worlds' ? d.sel.worlds : []);
      } else if (d.toggleId) {
        wb.toggleSimInSelection(d.toggleId);
      }
      multiDragRef.current = null;
      return;
    }

    if (hhDragRef.current || worldDragRef.current) {
      const hh = hhDragRef.current;
      const world = worldDragRef.current;
      if (hh?.armed) {
        endDragPreview();
        wb.moveNodesByGid(hh.gid, hh.lastDx, hh.lastDy, hh.base);
      } else if (world?.armed) {
        endDragPreview();
        wb.moveNodesByWorld(world.world, world.lastDx, world.lastDy, world.base);
      } else if (hh && ev.type === 'pointerup') {
        // A click on a household's name, not a drag: open its plan.
        wb.setBriefGid(hh.gid);
      } else if (world && ev.type === 'pointerup' && ev.pointerType !== 'mouse') {
        // A tap on a world's tag, not a drag: no hover on a touch screen, so the tap shows its tip.
        const tag = svgRef.current?.querySelector(`.whandle[data-world="${CSS.escape(world.world)}"]`);
        if (tag) boardTipPin.open(tag);
      }
      hhDragRef.current = null;
      worldDragRef.current = null;
    }
    if (dragRef.current) {
      const d = dragRef.current;
      const n = d.n;
      const wasMoved = movedRef.current;
      if (wasMoved) {
        endDragPreview();
        wb.moveNodesByIds(
          [n.id],
          d.lastX - d.originX,
          d.lastY - d.originY,
          d.base,
        );
      }
      dragRef.current = null;
      finishNodePointer(wasMoved, n, d.more, d.toggle, d.baby, d.partner, ev);
      return;
    }
    if (panRef.current) {
      const p = panRef.current;
      panRef.current = null;
      if (p.armed) {
        if (panFrameRef.current) {
          cancelAnimationFrame(panFrameRef.current);
          panFrameRef.current = 0;
        }
        applyVp({
          k: p.k,
          tx: p.tx + (p.lastX - p.x),
          ty: p.ty + (p.lastY - p.y),
        });
        commitLiveViewport();
        // A pan in Connect keeps the half-made link.
        connectTapRef.current = false;
      } else if (!p.hand && !wb.connectMode) {
        wb.clearSel();
        wb.clearMultiSel();
      }
    }
    if (connectTapRef.current && pointersRef.current.size === 0) {
      connectTapRef.current = false;
      wb.cancelConnect();
    }
  };

  const onNodePointerDown = useCallback(
    (ev: ReactPointerEvent, n: SimNode) => {
      ev.stopPropagation();
      rememberPointer(ev);
      captureSvg(ev.pointerId);
      const wbNow = wbRef.current;

      if (pointersRef.current.size >= 2) {
        beginPinch();
        return;
      }
      // The partner menu is open: a click on another sim picks them.
      const pm = wbNow.partnerMenu;
      if (pm && !pm.picked && n.id !== pm.id && !wbNow.connectMode) {
        wbNow.pickPartner(n.id);
        return;
      }
      // Its co-parent picked: a click on another sim makes them the two's child.
      if (pm?.coparent && pm.picked && n.id !== pm.id && n.id !== pm.picked && !wbNow.connectMode) {
        wbNow.partnerChild(n.id);
        return;
      }
      // A card's ＋ is finding the other parent: a click on another sim is them.
      const cm = wbNow.childMenu;
      if (cm?.step === 'parent' && n.id !== cm.parents[0] && !wbNow.connectMode) {
        wbNow.pickOtherParent(n.id);
        return;
      }
      if (wbNow.connectMode) {
        const [wx, wy] = toWorld(ev.clientX, ev.clientY);
        const union = unionAtPoint(wx, wy, wbNow.edgeData.unions);
        if (union) {
          wbNow.handleConnectUnion(union.a, union.b);
          return;
        }
        const sr = stageRef.current!.getBoundingClientRect();
        wbNow.handleConnectClick(n, ev.clientX, ev.clientY, sr);
        return;
      }
      const [wx, wy] = toWorld(ev.clientX, ev.clientY);
      const more = !!(ev.target as Element).closest?.('.node__more');
      const baby = !!(ev.target as Element).closest?.('.node__baby');
      const partnerSide = (ev.target as Element).closest?.('.node__partner')?.getAttribute('data-side');
      const partner = partnerSide === 'left' || partnerSide === 'right' ? partnerSide : undefined;
      // Shift (⌘ or Ctrl too) picks sims one by one; in Select any click does.
      const toggle =
        !more && !baby && !partner && (ev.shiftKey || ev.metaKey || ev.ctrlKey || wbNow.selectMode);
      if (multiSelContainsNode(wbNow.multiSel, n.id) && wbNow.multiSel) {
        beginMultiDragRef.current(wbNow.multiSel, wx, wy, ev);
        if (toggle && multiDragRef.current) multiDragRef.current.toggleId = n.id;
        return;
      }
      if (!toggle) wbNow.clearMultiSel();
      dragRef.current = {
        n,
        dx: wx - n.x,
        dy: wy - n.y,
        sticky: { x: null, y: null },
        sx: ev.clientX,
        sy: ev.clientY,
        originX: n.x,
        originY: n.y,
        lastX: n.x,
        lastY: n.y,
        base: { [n.id]: { ox: n.ox ?? 0, oy: n.oy ?? 0 } },
        armed: false,
        more,
        baby,
        partner,
        toggle,
      };
      movedRef.current = false;
      clearLongPress();
      if (ev.pointerType !== 'mouse' && !baby && !partner) {
        longPressRef.current = setTimeout(() => {
          longPressRef.current = null;
          if (!dragRef.current || dragRef.current.armed) return;
          const node = dragRef.current.n;
          dragRef.current = null;
          wbRef.current.setEditNodeId(node.id);
          positionEditor();
        }, LONG_PRESS_MS);
      }
    },
    [toWorld, positionEditor, stageRef],
  );

  const onAgeUp = useCallback(
    (gid: string) => {
      wbRef.current.ageUpHousehold(gid);
    },
    [],
  );

  /** A household's "⚠ 9 of 8" and a Needs a home box's "Choose a home": menus where they were clicked. */
  const onOpenLimit = useCallback((gid: string, ev: { clientX: number; clientY: number }) => {
    const sr = stageRef.current?.getBoundingClientRect();
    wbRef.current.setLimitMenu({ gid, x: ev.clientX - (sr?.left ?? 0), y: ev.clientY - (sr?.top ?? 0) + 14 });
  }, [stageRef]);
  const onChooseHome = useCallback((gid: string, ev: { clientX: number; clientY: number }) => {
    const sr = stageRef.current?.getBoundingClientRect();
    wbRef.current.setHomeMenu({ gid, x: ev.clientX - (sr?.left ?? 0), y: ev.clientY - (sr?.top ?? 0) + 14 });
  }, [stageRef]);

  /** A sim added with a household's + opens to its name, ready to type. */
  const [nameFocusId, setNameFocusId] = useState<string | null>(null);
  const onAddSim = useCallback((gid: string, ev: { clientX: number; clientY: number }) => {
    const w = wbRef.current;
    // Who joins is always asked: a baby, a sim moving in (their stage and gender), or a pet.
    const sr = stageRef.current?.getBoundingClientRect();
    w.setAddMenu({ gid, x: ev.clientX - (sr?.left ?? 0), y: ev.clientY - (sr?.top ?? 0) + 14 });
  }, [stageRef]);

  /** Who has passed away: a couple with a partner who passed is over (endedByPassing), drawn faded. */
  const deadIds = useMemo(() => new Set(wb.nodes.filter((n) => n.state === DECEASED_STATE).map((n) => n.id)), [wb.nodes]);
  /** A couple link a passing ended: no divorce or breakup to plan for it. */
  const widowedEdge = (id: string) => {
    const e = wb.edges.find((x) => x.id === id);
    return !!e && edgeSourceOf(e) !== 'planned' && endedByPassing(e, (x) => deadIds.has(x));
  };

  /**
   * By generation, with one sim picked, what everyone else is to them: a
   * tab across each relative's card (relationsFrom). None with more than
   * one sim picked, or by household.
   */
  const relationOf = !wb.genView
    ? null
    : wb.multiSel?.kind === 'nodes'
      ? wb.multiSel.ids.length === 1
        ? wb.multiSel.ids[0]!
        : null
      : wb.sel?.type === 'node'
        ? wb.sel.id
        : null;
  const relations = useMemo(
    () => (relationOf ? relationsFrom(relationOf, wb.nodes, wb.edges) : null),
    [relationOf, wb.nodes, wb.edges],
  );

  /** The marks the board shows now, for the key to explain. */
  const marksShown = useMemo(() => {
    const out = keyMarks({
      nodes: wb.visibleNodes,
      edges: wb.shownEdges,
      freeLots: wb.show.groups && wb.freeLots.size > 0,
      offPlan: wb.offPlan.sims.size > 0 || wb.offPlan.edges.size > 0,
      closing: [...wb.planTally.values()].some((t) => !!t.closing),
      householdWarn: wb.show.groups && (wb.overLimit.size > 0 || wb.visibleNodes.some((n) => needsHome(n.gid))),
    });
    if (relations && wb.visibleNodes.some((n) => relations.has(n.id))) out.add('relationTabs');
    return out;
  }, [wb.visibleNodes, wb.shownEdges, wb.show.groups, wb.freeLots, wb.offPlan, wb.planTally, wb.overLimit, relations]);

  // The board's labels some sim on it carries: the Key explains those.
  const markersShown = useMemo(() => markersInUse(wb.visibleNodes, wb.markers), [wb.visibleNodes, wb.markers]);
  // How many sims carry each label, for the editor's suggestions.
  const labelCounts = useMemo(() => markerCounts(wb.nodes), [wb.nodes]);

  // What of the board is on screen, for new sims to land where you can see
  // them: the stage, less the legend column beside it.
  wb.visibleAreaRef.current = () => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return null;
    const lg = legendRef.current?.getBoundingClientRect();
    const right = !compact && lg && lg.width ? Math.max(0, Math.min(r.width, r.right - lg.left + 12)) : 0;
    return { w: r.width - right, h: r.height };
  };

  /** A free lot clicked on the board: who moves in, asked beside it. */
  const [lotMenu, setLotMenu] = useState<{ lot: GameLot; x: number; y: number; picked: string[] } | null>(null);
  const onPickLot = useCallback((lot: GameLot, clientX: number, clientY: number) => {
    const sr = stageRef.current?.getBoundingClientRect();
    const w = wbRef.current;
    // Sims picked on the board move in, to start with.
    const picked = w.multiSel && w.multiSel.kind !== 'worlds' ? idsForMultiSel(w.multiSel, w.nodes) : w.sel?.type === 'node' ? [w.sel.id] : [];
    setLotMenu({ lot, x: sr ? clientX - sr.left + 12 : 0, y: sr ? clientY - sr.top + 12 : 0, picked });
  }, [stageRef]);

  const onHandlePointer = (ev: ReactPointerEvent) => {
    rememberPointer(ev);
    captureSvg(ev.pointerId);
    if (pointersRef.current.size >= 2) beginPinch();
  };

  // Whole worlds are for dragging only; picked sims and households can move house.
  const selectedSims =
    wb.multiSel && wb.multiSel.kind !== 'worlds'
      ? idsForMultiSel(wb.multiSel, wb.nodes)
          .map((id) => wb.byid[id])
          .filter((n): n is SimNode => !!n)
      : [];
  const keepIds = new Set<string>(dragUnit?.ids ?? []);
  if (wb.sel?.type === 'node') keepIds.add(wb.sel.id);
  if (wb.multiSel?.kind === 'nodes') wb.multiSel.ids.forEach((id) => keepIds.add(id));
  if (wb.editNodeId) keepIds.add(wb.editNodeId);
  if (typeof wb.connSrc === 'string') keepIds.add(wb.connSrc);
  else if (wb.connSrc) wb.connSrc.union.forEach((id) => keepIds.add(id));
  const sortedNodes = cullWin
    ? wb.visibleNodes.filter((n) => keepIds.has(n.id) || nodeInCull(n, cullWin))
    : [...wb.visibleNodes];
  if (wb.sel?.type === 'node') {
    const selId = wb.sel.id;
    const idx = sortedNodes.findIndex((n) => n.id === selId);
    if (idx >= 0) {
      const [n] = sortedNodes.splice(idx, 1);
      sortedNodes.push(n!);
    }
  }

  const editNode = wb.editNodeId ? wb.byid[wb.editNodeId] : null;
  // The open household plan (HouseholdBrief): its tag, or one made from a card when it has none.
  const briefCard = wb.briefGid ? wb.nodes.find((n) => n.gid === wb.briefGid) : undefined;
  const briefGroup = wb.briefGid
    ? (wb.groups.find((g) => g.gid === wb.briefGid) ??
      (briefCard
        ? { gid: briefCard.gid, hh: briefCard.hh, world: briefCard.world, nb: briefCard.nb, color: briefCard.color, x: 0, y: 0, w: 0, h: 0 }
        : undefined))
    : undefined;
  const nameOfSim = (id: string) => {
    const n = wb.byid[id];
    return n ? cardName(n) : 'someone';
  };
  const hhOf = (gid: string) => householdName(gid, wb.groups, wb.nodes);
  /** Every household, free lot and world, for the where-they-live picker. */
  const homePlaceList = useMemo(
    () =>
      homePlaces({
        groups: wb.groups,
        sizes: wb.homeSizes,
        freeLots: wb.freeLots,
        worlds: wb.worlds.map((w) => w.name),
      }),
    [wb.groups, wb.homeSizes, wb.freeLots, wb.worlds],
  );
  /** The world filling the view, whose places the picker lists first. */
  const worldInView = () => {
    const r = svgRef.current?.getBoundingClientRect();
    return dominantWorldInViewport(wb.nodes, wb.groups, wb.nodeVis, wb.viewport, r?.width ?? 800, r?.height ?? 600);
  };
  /**
   * Couples together now (a romance or a marriage, its story's last step),
   * both living sims, one of them living there: "A child" offers each as a
   * quick pick for its parents, never picked for you.
   */
  const joiningCouples = (gid: string): ParentPair[] => {
    const dead = (id: string) => wb.byid[id]?.state === DECEASED_STATE;
    const out: ParentPair[] = [];
    for (const e of wb.edges) {
      if (!isOngoingCouple(e, wb.edges) || endedByPassing(e, dead)) continue;
      const a = wb.byid[e.a];
      const b = wb.byid[e.b];
      if (!a || !b || a.species || b.species || (a.gid !== gid && b.gid !== gid)) continue;
      out.push({ a: a.id, b: b.id, names: `${shortName(a)} ＋ ${shortName(b)}` });
    }
    return out;
  };
  const pickSim = (id: string) => {
    const r = svgRef.current?.getBoundingClientRect();
    wb.focusSim(id, r?.width ?? 800, r?.height ?? 600);
  };
  /** An unnamed planned child's parents or adopters, for its card; "Parents not on the board" for one planned with none. */
  const plannedParentsOf = (id: string) => {
    const list = (wb.plannedParents.get(id) ?? []).map((p) => wb.byid[p]).filter((p): p is SimNode => !!p);
    const adopted = wb.plannedAdoptedIds.has(id);
    return plannedChildLines(list, adopted, adopted || wb.plannedChildIds.has(id));
  };
  /** "no heir" when the sim's dynasty is at risk; nothing for the deceased or one planned to leave it. */
  const dynastyRiskOf = (n: SimNode) => simDynastyRisk(n, wb.dynastyRisks);
  /**
   * A couple just linked who live apart can also move together onto a free
   * lot, as a new household named after the first to start with; offered
   * when some world on the board has one. `after` closes the menu.
   */
  const coupleLots = (aId: string, bId: string, after: () => void): (CoupleLots & { who: string }) | undefined => {
    const a = wb.byid[aId];
    const b = wb.byid[bId];
    if (!a || !b) return undefined;
    const choices = coupleLotChoices(wb.worlds.map((w) => w.name), wb.homes, [a.world, b.world], wb.lotCatalog);
    if (!choices.length) return undefined;
    return {
      choices,
      who: `${cardName(a)} and ${cardName(b)}`,
      suggested: a.sur.trim() || a.hh,
      // A household only the two live in empties as they go: no twin is left behind.
      twin: (world, name) =>
        householdNamed(wb.groups, wb.nodes.filter((n) => n.id !== a.id && n.id !== b.id), world, name)?.hh,
      onMove: (lot, name) => {
        wb.moveIntoLot([a.id, b.id], lot, name);
        after();
      },
    };
  };
  /** The sim a card is planned as heir after, named; none when they are gone from the board. */
  const heirAfterOf = (n: SimNode) => {
    const before = n.heirAfter ? wb.byid[n.heirAfter] : undefined;
    return before ? { first: before.first.trim(), full: cardName(before) } : undefined;
  };
  const oneHousehold = wb.multiSel?.kind === 'households' && wb.multiSel.gids.length === 1 ? wb.multiSel.gids[0] : undefined;
  const menu = wb.connectMenu;
  const connHighlight =
    typeof wb.connSrc === 'string' ? wb.connSrc : null;
  const selectedWorlds =
    wb.multiSel?.kind === 'worlds' ? new Set(wb.multiSel.worlds) : undefined;
  const selectedGids =
    wb.multiSel?.kind === 'households' ? new Set(wb.multiSel.gids) : undefined;
  const selectedNodeIds =
    wb.multiSel?.kind === 'nodes' ? new Set(wb.multiSel.ids) : undefined;
  /**
   * Every picked link a couple the game has, with no end planned: Delete
   * plans that end. Not one a passing ended: there is no end to plan.
   */
  const gameCoupleIntact = (ids: string[]) => {
    const picked = wb.edges.filter((e) => ids.includes(e.id));
    return (
      picked.length > 0 &&
      picked.every(
        (e) =>
          (e.type === 'marriage' || e.type === 'romance') &&
          edgeSourceOf(e) !== 'planned' &&
          !e.ending &&
          !endedByPassing(e, (id) => deadIds.has(id)),
      )
    );
  };
  /** The one couple picked, by its line or badge: its badge is drawn above the cards. */
  const pickedId = wb.sel?.type === 'link' && wb.sel.ids.length === 1 ? wb.sel.ids[0] : undefined;
  const pickedUnion = pickedId ? wb.edgeData.unions.find((u) => u.edgeId === pickedId) : undefined;
  /** A couple's line or badge pressed: Connect links to it, otherwise it's picked. */
  const onUnionClick = (a: string, b: string, ev: ReactPointerEvent, edgeId: string) => {
    onHandlePointer(ev);
    if (pinchRef.current || pointersRef.current.size >= 2) return;
    if (wb.connectMode) wb.handleConnectUnion(a, b);
    // The link drawn where you pressed: a planned marriage over the
    // save's romance is the marriage, so Delete cancels the plan.
    else wb.selectLink([edgeId]);
  };
  /** The couple's ＋: a new sim, or one they adopt together. */
  const onAddInfant = (u: UnionRender, ev: ReactPointerEvent) => {
    onHandlePointer(ev);
    if (pinchRef.current || pointersRef.current.size >= 2) return;
    const sr = stageRef.current?.getBoundingClientRect();
    wb.openChildMenu([u.a, u.b], ev.clientX - (sr?.left ?? 0), ev.clientY - (sr?.top ?? 0) + 14, { rx: u.rx, ry: u.ry });
  };
  const linkChip =
    wb.sel?.type === 'link'
      ? describeLinkSelection(
          wb.sel.ids,
          wb.shownEdges,
          wb.byid,
          wb.edgeData,
          wb.pairIndex,
        )
      : null;

  /**
   * The picked couple's story for its label: each step (a bin on the planned
   * ones, the Log's own cancel) and what can come next. Nothing to plan
   * while looking back.
   */
  const pickedStoryProps = () => {
    const picked = pickedId ? wb.edges.find((e) => e.id === pickedId) : undefined;
    if (!picked || !isUnionEdge(picked)) return {};
    const links = wb.coupleStories.get(uKey(picked.a, picked.b)) ?? [];
    const steps = storySteps(links, (e) => edgeSourceOf(e) === 'planned');
    const last = links[links.length - 1];
    const editing = wb.lookBackAt === null;
    const nexts = editing ? nextSteps(last, !!last && widowedEdge(last.id)) : [];
    const sourceOf = new Map(links.map((e) => [e.id, edgeSourceOf(e)]));
    return {
      story: {
        steps: steps.map((st) => ({ ...st, planned: st.planned && editing, from: sourceOf.get(st.edgeId) ?? 'planned' })),
        onCancel: (step: StoryStep) => {
          const entry = wb.connectionLog.find((x) =>
            step.part === 'end' ? x.id === `end:${step.edgeId}` : x.kind !== 'end' && x.edgeIds.includes(step.edgeId),
          );
          if (entry) wb.cancelPlan(entry);
          else if (step.part === 'end') wb.setEnding(step.edgeId, false);
          // The label follows the couple to the step they're at now.
          if (step.part === 'start') {
            const rest = links.filter((e) => e.id !== step.edgeId);
            const now = rest[rest.length - 1];
            if (now) wb.selectLink([now.id]);
          }
        },
      },
      next: nexts.map((step) => ({
        step,
        label: nextStepLabel(step, steps),
        onClick: (button: HTMLElement) => {
          const sr = stageRef.current?.getBoundingClientRect();
          const br = button.getBoundingClientRect();
          wb.planCoupleStep(picked.a, picked.b, step, { x: br.left - (sr?.left ?? 0), y: br.bottom - (sr?.top ?? 0) + 6 });
        },
      })),
    };
  };

  /**
   * The one couple picked, when its line has a ＋ for a baby (not a couple a
   * passing ended): the chip offers the same, so it's in reach at any zoom.
   */
  const chipUnion =
    linkChip && pickedUnion && (pickedUnion.isUser || !endedByPassing(pickedUnion, (x) => deadIds.has(x)))
      ? pickedUnion
      : undefined;
  const adoptDisabledReason = chipUnion
    ? [wb.byid[chipUnion.a], wb.byid[chipUnion.b]].map((sim) => {
        const why = sim && whyCantAdopt(sim);
        return why ? `${sim.first}: ${why}` : undefined;
      }).find(Boolean)
    : undefined;

  const linkChipObstacles: ChipObstacle[] = [];
  if (linkChip) {
    for (const n of wb.nodes) {
      if (!wb.nodeVis(n)) continue;
      linkChipObstacles.push({
        l: n.x,
        t: n.y,
        r: n.x + n.w,
        b: n.y + n.h,
      });
    }
    if (wb.show.groups) {
      for (const g0 of wb.groups) {
        const mem = wb.nodes.filter((n) => n.gid === g0.gid && wb.nodeVis(n));
        const chrome = householdChrome(mem, g0);
        if (!chrome) continue;
        // Name pill + Age up — the interactive household chrome band.
        linkChipObstacles.push({
          l: chrome.headerX,
          t: chrome.headerY,
          r: chrome.headerX + chrome.labelW,
          b: chrome.ageY + chrome.pillH,
        });
      }
    }
  }

  const onHouseholdDragStart = (
    gid: string,
    sx: number,
    sy: number,
    base: Record<string, { ox: number; oy: number }>,
    ev: ReactPointerEvent,
  ) => {
    onHandlePointer(ev);
    if (pinchRef.current || pointersRef.current.size >= 2) return;
    if (multiSelContainsGid(wb.multiSel, gid) && wb.multiSel) {
      beginMultiDrag(wb.multiSel, sx, sy, ev);
      return;
    }
    wb.clearMultiSel();
    const members = wb.nodes.filter((n) => n.gid === gid);
    const ids = members.map((n) => n.id);
    hhDragRef.current = {
      gid,
      sx,
      sy,
      originX: members.length ? Math.min(...members.map((n) => n.x)) : 0,
      originY: members.length ? Math.min(...members.map((n) => n.y)) : 0,
      lastDx: 0,
      lastDy: 0,
      ids,
      base,
      px: ev.clientX,
      py: ev.clientY,
      armed: false,
    };
  };

  return (
    <div id="stage" ref={stageRef} className={wb.lookBackAt !== null ? 'stage--past' : undefined}>
      <svg
        id="svg"
        ref={svgRef}
        onPointerDownCapture={onSvgPointerDownCapture}
        onPointerDown={onSvgPointerDown}
        // The middle button pans; stop the browser's autoscroll on it.
        onMouseDown={(ev) => {
          if (ev.button === 1) ev.preventDefault();
        }}
        onPointerMove={onSvgPointerMove}
        onPointerUp={onSvgPointerUp}
        onPointerCancel={onSvgPointerUp}
        onLostPointerCapture={onSvgPointerUp}
      >
        <defs>
          <BlankHatchPattern />
          <filter id="softGlow" x="-10%" y="-10%" width="120%" height="120%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
          <clipPath id="tagclip">
            <rect x={0} y={0} width={CARD_MIN_W} height={CARD_H} rx={11} />
          </clipPath>
          <pattern
            id="tilegrid"
            width={TILE}
            height={TILE}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${TILE} 0 L 0 0 0 ${TILE}`}
              fill="none"
              stroke="#b4bfcc"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          </pattern>
        </defs>
        <g id="scene" ref={sceneRef} transform={sceneTransformAttr({ tx, ty, k })}>
          {wb.snap && !wb.boardExporting && (
            <rect
              className="stage-tilegrid"
              {...tileGridRect(cullWin)}
              fill="url(#tilegrid)"
              pointerEvents="none"
            />
          )}
          {wb.genRows && (
            // By generation: a rule between rows; the rows' names stand in their own column (pinGenRail).
            <g className="genrows" aria-hidden="true" style={{ pointerEvents: 'none' }}>
              {wb.genRows.map((r) =>
                r.rule === 'none' ? null : (
                  <line
                    key={`rule${r.y}`}
                    x1={-80}
                    x2={r.x2}
                    y1={r.y - (r.rule === 'solid' ? 110 : 75)}
                    y2={r.y - (r.rule === 'solid' ? 110 : 75)}
                    stroke={r.rule === 'solid' ? '#9aa7b6' : '#c9d1db'}
                    strokeWidth={r.rule === 'solid' ? 4 : 2}
                    strokeDasharray={r.rule === 'solid' ? undefined : '10 8'}
                  />
                ),
              )}
              {/* A picture of the tree has no screen edge: the names stand to the left of the rows. */}
              {wb.boardExporting &&
                wb.genRows.map((r) => (
                  <text key={`name${r.y}`} x={-60} y={r.y + 62} textAnchor="end" fontSize={48} fontWeight={800} fill="#3b4757">
                    {`${r.label} · ${r.count} ${r.count === 1 ? (r.kind === 'pets' ? 'pet' : 'sim') : r.kind === 'pets' ? 'pets' : 'sims'}`}
                  </text>
                ))}
            </g>
          )}
          <WorldLayer
            mode="frames"
            nodes={wb.nodes}
            groups={wb.groups}
            worlds={wb.worlds}
            show={wb.show.worlds && !wb.genView}
            zoom={layerK}
            packVis={wb.nodeVis}
            selectedWorlds={selectedWorlds}
            buckets={wb.nodeBuckets}
            lotBoxes={wb.lotBoxes}
          />
          <GroupLayer
            mode="frames"
            groups={wb.groups}
            nodes={wb.nodes}
            show={wb.show.groups && !wb.genView}
            labels={labels}
            packVis={wb.nodeVis}
            selectedGids={selectedGids}
            buckets={wb.nodeBuckets}
            cull={cullWin}
            keepGids={dragUnit?.gids}
            onHouseholdDragStart={onHouseholdDragStart}
            onAgeUp={onAgeUp}
            lastPlayedGid={wb.saveGame?.lastPlayedGid}
            // The row of buttons, for a box wide enough to hold it.
            tallies={wb.planTally}
            onOpenPlan={wb.setBriefGid}
            overLimit={wb.overLimit}
            householdLimit={wb.householdLimit}
            onOpenLimit={onOpenLimit}
            funds={wb.show.funds ? wb.funds : undefined}
          />
          <EdgeLayer
            blood={mountedEdges.blood}
            bloodIdx={'bloodIdx' in mountedEdges ? mountedEdges.bloodIdx : undefined}
            bloodVerts={wb.bloodVerts}
            hopD={wb.hopD}
            unions={mountedEdges.unions}
            customs={mountedEdges.customs}
            secrets={mountedEdges.secrets}
            endsById={edgeEndsById}
            worldById={worldById}
            gidById={gidById}
            focusEdgeIds={wb.family?.edgeIds}
            offPlanEdgeIds={wb.offPlan.edges}
            deadIds={deadIds}
            userEdgeIds={userEdgeIds.current}
            isSelLink={wb.isSelLink}
            connectMode={wb.connectMode}
            hitStroke={EDGE_HIT_SCREEN_PX / k}
            selStroke={EDGE_SEL_SCREEN_PX / k}
            liftedUnionId={pickedUnion?.edgeId}
            storySteps={wb.storyStepCounts}
            onLinkClick={(ids, ev) => {
              onHandlePointer(ev);
              if (pinchRef.current || pointersRef.current.size >= 2) return;
              wb.selectLink(ids);
            }}
            onUnionClick={onUnionClick}
            onAddInfant={onAddInfant}
          />
          <g id="lTemp">
            {tempLine && (
              <line
                x1={tempLine.x1}
                y1={tempLine.y1}
                x2={tempLine.x2}
                y2={tempLine.y2}
                stroke="#1b6cd6"
                strokeWidth={2}
                strokeDasharray="5 5"
                pointerEvents="none"
              />
            )}
            {marqueeBox && (
              <rect
                className="marquee"
                x={marqueeBox.l}
                y={marqueeBox.t}
                width={marqueeBox.r - marqueeBox.l}
                height={marqueeBox.b - marqueeBox.t}
                fill="#1b6cd61a"
                stroke="#1b6cd6"
                strokeWidth={1.5}
                strokeDasharray="6 4"
                pointerEvents="none"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </g>
          <g id="lGuides" ref={guidesHostRef} pointerEvents="none" />
          <g id="lNodes">
            {sortedNodes.map((n) => (
              <SimNodeView
                key={n.id}
                node={wb.past ? pastNode(n, wb.past) : n}
                {...(PARKED.markers ? {} : { markerDefs: wb.markers })}
                {...(wb.photoOf(n) ? { photo: wb.photoOf(n)! } : {})}
                {...(() => {
                  const key = n.dynasty && n.dynastyPlan !== 'member' ? dynastyKey(n) : undefined;
                  const crest = key ? wb.saveGame?.dynastyStanding?.[key]?.crest : undefined;
                  return crest ? { crest } : {};
                })()}
                celebrate={wb.celebrateIds.has(n.id)}
                {...(() => {
                  const relation = relations?.get(n.id);
                  if (!relation) return {};
                  // Zoomed past the words, the mark keeps RELATION_MARK_MIN_PX on screen.
                  return labels ? { relation } : { relation, relationScale: Math.max(1, RELATION_MARK_MIN_PX / (18 * k)) };
                })()}
                selected={
                  (wb.sel?.type === 'node' && wb.sel.id === n.id) ||
                  !!selectedNodeIds?.has(n.id)
                }
                groupSelected={
                  !!(
                    (selectedWorlds &&
                      n.world &&
                      selectedWorlds.has(n.world)) ||
                    (selectedGids && selectedGids.has(n.gid))
                  )
                }
                labels={labels}
                connectHighlight={connHighlight === n.id}
                hiAges={wb.hiAges}
                hiSingle={wb.hiSingle}
                offPlan={wb.offPlan.sims.get(n.id)}
                notYet={
                  isPlannedSim(n) ? notYetText(wb.plannedChildIds.has(n.id)) : undefined
                }
                plannedMoveIn={isPlannedSim(n) && !wb.plannedChildIds.has(n.id) && !wb.plannedAdoptedIds.has(n.id)}
                parents={n.first.trim() ? undefined : plannedParentsOf(n.id)}
                dynastyTag={n.dynasty ? wb.dynastyNames.get(dynastyKey(n) ?? '')?.tag : undefined}
                dynastyRisk={dynastyRiskOf(n)}
                heirAfter={heirAfterOf(n)}
                babyPlus={!wb.connectMode && n.state !== DECEASED_STATE && (!n.species || !isPlannedSim(n))}
                partnerPlus={!wb.connectMode && !n.species && n.state !== DECEASED_STATE}
                highlightSets={wb.highlightSets}
                bloodlineIds={wb.bloodlineIds}
                familyIds={wb.briefHover ?? wb.dynastyFocusIds ?? wb.familyIds}
                generation={generationTitle(wb.dynastyGens.get(n.id))}
                years={wb.cardYears?.get(n.id)}
                onPointerDown={onNodePointerDown}
              />
            ))}
          </g>
          {/* Household name / Age up above edges so a selected link does not
              steal drags from tags the path crosses. */}
          {pickedUnion && (
            <PickedUnionBadge
              u={pickedUnion}
              scale={Math.max(1, SEL_BADGE_MIN_SCREEN_PX / (PILL_H * k))}
              deadIds={deadIds}
              offPlan={wb.offPlan.edges.has(pickedUnion.edgeId)}
              steps={wb.storyStepCounts.get(pickedUnion.edgeId)}
              worldById={worldById}
              gidById={gidById}
              onUnionClick={onUnionClick}
              onAddInfant={onAddInfant}
            />
          )}
          <GroupLayer
            mode="handles"
            groups={wb.groups}
            nodes={wb.nodes}
            show={wb.show.groups && !wb.genView}
            labels={labels}
            packVis={wb.nodeVis}
            selectedGids={selectedGids}
            buckets={wb.nodeBuckets}
            cull={cullWin}
            keepGids={dragUnit?.gids}
            onHouseholdDragStart={onHouseholdDragStart}
            onAgeUp={onAgeUp}
            onAddSim={onAddSim}
            tallies={wb.planTally}
            onOpenPlan={wb.setBriefGid}
            homes={wb.homes}
            lastPlayedGid={wb.saveGame?.lastPlayedGid}
            overLimit={wb.overLimit}
            householdLimit={wb.householdLimit}
            onOpenLimit={onOpenLimit}
            onChooseHome={onChooseHome}
            funds={wb.show.funds ? wb.funds : undefined}
            fundsWhen={fundsWhen}
          />
          <LotLayer
            boxes={wb.lotBoxes}
            worlds={wb.worlds}
            show={wb.show.groups && !wb.genView}
            labels={labels}
            cull={cullWin}
            onPickLot={onPickLot}
            k={layerK}
            onMoveBox={wb.moveLotBox}
          />
          {/* World chips last so they paint above household tags + sim cards. */}
          <WorldLayer
            mode="handles"
            nodes={wb.nodes}
            groups={wb.groups}
            worlds={wb.worlds}
            show={wb.show.worlds && !wb.genView}
            zoom={layerK}
            packVis={wb.nodeVis}
            selectedWorlds={selectedWorlds}
            buckets={wb.nodeBuckets}
            lotBoxes={wb.lotBoxes}
            onWorldDragStart={(world, sx, sy, base, ev) => {
              onHandlePointer(ev);
              if (pinchRef.current || pointersRef.current.size >= 2) return;
              if (multiSelContainsWorld(wb.multiSel, world) && wb.multiSel) {
                beginMultiDrag(wb.multiSel, sx, sy, ev);
                return;
              }
              wb.clearMultiSel();
              const members = wb.nodes.filter((n) => n.world === world);
              worldDragRef.current = {
                world,
                sx,
                sy,
                originX: members.length ? Math.min(...members.map((n) => n.x)) : 0,
                originY: members.length ? Math.min(...members.map((n) => n.y)) : 0,
                lastDx: 0,
                lastDy: 0,
                ids: members.map((n) => n.id),
                base,
                px: ev.clientX,
                py: ev.clientY,
                armed: false,
              };
            }}
          />
        </g>
        {wb.genRows && !wb.boardExporting && (
          // By generation: the rows' names in a column of their own on the screen's left edge (pinGenRail).
          <g className="genrail" ref={genRailRef} aria-hidden="true">
            <rect className="genrail__bg" x={0} y={0} width={genRailWidth(stageSize.w)} height="100%" />
            <line className="genrail__edge" x1={genRailWidth(stageSize.w) - 0.5} x2={genRailWidth(stageSize.w) - 0.5} y1={0} y2="100%" />
            {wb.genRows.map((r) =>
              r.rule === 'none' ? null : (
                <line
                  key={`rule${r.y}`}
                  className={r.rule === 'solid' ? 'genrail__rule genrail__rule--solid' : 'genrail__rule'}
                  data-ry={r.y - (r.rule === 'solid' ? 110 : 75)}
                  x1={0}
                  x2={genRailWidth(stageSize.w) - 1}
                  y1={0}
                  y2={0}
                />
              ),
            )}
            {wb.genRows.map((r) => {
              const { lines, short } = genRailLines(r);
              const pets = r.kind === 'pets';
              const count = `${r.count} ${r.count === 1 ? (pets ? 'pet' : 'sim') : pets ? 'pets' : 'sims'}`;
              return (
                <g key={`rail${r.y}`} data-y={r.y} data-h={r.h} data-bh={lines.length * 18 + 18}>
                  <text className="genrail__title">
                    {lines.map((l, i) => (
                      <tspan key={l} x={0} y={14 + i * 18}>
                        {l}
                      </tspan>
                    ))}
                  </text>
                  <text className="genrail__count" x={0} y={lines.length * 18 + 13}>
                    {count}
                  </text>
                  <text className="genrail__short" x={0} y={12}>
                    {short}
                  </text>
                </g>
              );
            })}
          </g>
        )}
      </svg>
      {/* Select's own tip steps aside once sims are picked: the selection bar says it there. */}
      {wb.status && !(selectedSims.length > 0 && wb.status === selectModeTip()) && (
        <div id="status" role="status" aria-live="polite" style={{ display: 'block' }}>
          <StepText text={wb.status} />
        </div>
      )}
      {linkChip && (
        <LinkSelectionChip
          key={JSON.stringify(linkChip.noteTarget.edgeIds)}
          info={linkChip}
          tx={tx}
          ty={ty}
          k={k}
          stageW={stageSize.w}
          stageH={stageSize.h}
          obstacles={linkChipObstacles}
          onSaveNote={wb.lookBackAt === null ? (text) => wb.setNote({ kind: 'link', ...linkChip.noteTarget }, text) : undefined}
          onGoToSim={(id) => {
            const r = svgRef.current?.getBoundingClientRect();
            wb.focusSim(id, r?.width ?? 800, r?.height ?? 600);
          }}
          {...(chipUnion
            ? {
                adoptDisabledReason,
                onChildMenu: (button: HTMLElement, step: 'new' | 'adopt') => {
                  const sr = stageRef.current?.getBoundingClientRect();
                  const br = button.getBoundingClientRect();
                  const x = br.left - (sr?.left ?? 0);
                  const y = br.bottom - (sr?.top ?? 0) + 6;
                  if (step === 'new') {
                    wb.closeChildMenu();
                    wb.requestInfantOfCouple(chipUnion.a, chipUnion.b, chipUnion.rx, chipUnion.ry, x, y);
                    return;
                  }
                  wb.openChildMenu(
                    [chipUnion.a, chipUnion.b],
                    x,
                    y,
                    { rx: chipUnion.rx, ry: chipUnion.ry },
                    step,
                  );
                },
              }
            : {})}
          {...pickedStoryProps()}
          // Delete takes the link off, except a couple the game has: for that
          // one Delete plans its end, which the action above already offers.
          onDelete={wb.sel?.type === 'link' && !gameCoupleIntact(wb.sel.ids) ? wb.deleteSelected : undefined}
        />
      )}
      {/* What is happening now, at the top of the free board: one banner, looking back, a box selection. */}
      <div className="topstack">
      {/* One banner at a time; a stale tab matters more than the bloodline view. */}
      {wb.staleTab ? (
        <StaleTabBanner onReload={wb.reloadBoard} onSaveJson={wb.saveJson} />
      ) : wb.bloodlineId && listOf !== 'bloodline' && (
        <BloodlineBanner
          node={wb.byid[wb.bloodlineId]}
          reach={wb.bloodlineReach}
          count={[...(wb.bloodlineIds ?? [])].filter((id) => id !== wb.bloodlineId && wb.byid[id] && wb.nodeVis(wb.byid[id]!)).length}
          onReach={wb.setBloodlineReach}
          onList={() => onList?.('bloodline')}
          onClear={() => wb.setBloodlineId(null)}
        />
      )}
      {!wb.staleTab &&
        !wb.bloodlineId &&
        !wb.familyFocus &&
        !wb.dynastyFocusIds &&
        !wb.agesOpen &&
        listOf !== 'highlight' &&
        highlightActive(wb.hiAges, wb.hiSingle) && (
          <HighlightBanner
            {...(onList ? { onList: () => onList('highlight') } : {})}
            summary={highlightSummary({
              nodes: wb.nodes,
              shown: wb.nodeVis,
              hi: wb.hiAges,
              hiSingle: wb.hiSingle,
              ...wb.highlightSets,
            })}
            onChange={() => {
              wb.setGamesOpen(false);
              wb.setPlayOpen(false);
              wb.setLogOpen(false);
              wb.setAgesOpen(true);
            }}
            onClear={() => {
              wb.setHiAges(new Set());
              wb.setHiSingle(false);
            }}
          />
        )}
      {!wb.staleTab && wb.dynastyFocusIds && listOf !== 'dynasty' && (
        <DynastyBanner
          {...(onList ? { onList: () => onList('dynasty') } : {})}
          ids={wb.dynastyFocusIds}
          byid={wb.byid}
          phrase={(() => {
            const d = wb.dynastyFocus ? wb.dynastyNames.get(wb.dynastyFocus) : undefined;
            return d ? dynastyPhrase(d) : undefined;
          })()}
          onShowAll={() => {
            const r = svgRef.current?.getBoundingClientRect();
            wb.frameSims(wb.dynastyFocusIds ?? [], r?.width ?? 800, r?.height ?? 600);
          }}
          onDone={() => wb.setDynastyFocus(null)}
        />
      )}
      {!wb.staleTab && wb.genFamily && (
        <GenFamilyBanner
          id={wb.genFamily.id}
          ids={wb.genFamily.ids}
          byid={wb.byid}
          generations={(wb.genRows ?? []).filter((r) => r.kind === 'gen').length}
          onShowAll={() => {
            const r = svgRef.current?.getBoundingClientRect();
            wb.frameSims(wb.genFamily?.ids ?? [], r?.width ?? 800, r?.height ?? 600);
          }}
          onDone={() => {
            const r = svgRef.current?.getBoundingClientRect();
            wb.showEveryone({ w: r?.width ?? 800, h: r?.height ?? 600 });
          }}
        />
      )}
      {wb.familyFocus && listOf !== 'family' && (
        <FamilyBanner
          {...(onList ? { onList: () => onList('family') } : {})}
          family={wb.family}
          byid={wb.byid}
          shown={wb.nodeVis}
          scope={wb.familyScope}
          onScope={wb.setFamilyScope}
          onDone={() => wb.setFamilyFocus(false)}
        />
      )}
      {selectedSims.length > 0 && wb.multiSel && (
        <SelectionBar
          sims={selectedSims}
          {...(selectedSims.some((n) => !isPet(n))
            ? {
                labels: (onClose: () => void) => (
                  <BulkLabels wb={wb} sims={selectedSims} title={(n) => (n === 1 ? 'Label this sim' : `Label ${n} sims`)} onClose={onClose} />
                ),
              }
            : {})}
          households={wb.multiSel.kind === 'households' ? wb.multiSel.gids.length : undefined}
          selectMode={wb.selectMode}
          worlds={wb.worlds}
          groups={wb.groups}
          nodes={wb.nodes}
          lotCatalog={wb.lotCatalog}
          onMove={(world, house, name) => {
            const ids = selectedSims.map((n) => n.id);
            const done = wb.moveSimsToHousehold(ids, world, house, name);
            if (!done) return;
            // They stay picked where they landed: a nudge is one drag away.
            wb.setMultiSel({ kind: 'nodes', ids });
            const { dest, moved, back } = done;
            const where = `the ${dest.hh} household in ${dest.world}`;
            const cancels = back
              ? ` ${back === moved ? 'Back' : `${back} of them back`} where your game has them: a new step in your plan. To drop the earlier move instead, use the bin on it in the Log.`
              : '';
            wb.flashStatus(
              moved === 0
                ? `They already live in ${where}.`
                : `Moved ${moved === 1 ? '1 sim' : `${moved} sims`} to ${where}${dest.isNew ? ' (new)' : ''}.${cancels} Undo with ⌘Z.`,
            );
          }}
          onClear={() => wb.clearMultiSel()}
          onPlan={oneHousehold ? () => wb.setBriefGid(oneHousehold) : undefined}
          onDelete={wb.multiSel.kind !== 'worlds' ? wb.deleteSelected : undefined}
        />
      )}
      {wb.lookBackAt !== null && wb.chronicle.length >= 2 && (
        <LookBackBar
          entries={wb.chronicle}
          at={Math.min(wb.lookBackAt, wb.chronicle.length - 1)}
          onAt={wb.setLookBackAt}
          onNow={() => wb.setLookBackAt(null)}
          calendar={wb.calendar}
        />
      )}
      </div>
      {menu && wb.byid[menu.a] && wb.byid[menu.b] && (
        <ConnectMenu
          key={`${menu.a}|${menu.b}`}
          a={wb.byid[menu.a]!}
          b={wb.byid[menu.b]!}
          left={menu.x}
          top={menu.y}
          {...(menu.together ? { together: true } : {})}
          nodes={wb.nodes}
          edges={wb.edges}
          saveGame={wb.saveGame}
          unborn={wb.plannedChildIds}
          cycle={wb.parentCycleReason}
          onBack={wb.connectBack}
          onNewBaby={wb.babyTogether}
          onPickChild={wb.pickChildTogether}
          ask={
            menu.linked
              ? {
                  done: `✓ ${PARTNER_LABEL[menu.linked]}: ${cardName(wb.byid[menu.a]!)} and ${cardName(wb.byid[menu.b]!)}`,
                  // The second sim clicked moves in with the first, then the other way.
                  moves: moveInChoices(wb.byid[menu.a]!, wb.byid[menu.b]!),
                  lots: coupleLots(menu.a, menu.b, () => wb.setConnectMenu(null)),
                }
              : undefined
          }
          onMove={(mover, host) => {
            // The view stays with the second sim clicked, where the menu
            // opened, wherever they go.
            wb.moveInWith(mover, host, 'right', menu.b);
            wb.setConnectMenu(null);
          }}
          options={connectOptions({
            a: wb.byid[menu.a]!,
            b: wb.byid[menu.b]!,
            edges: wb.edges,
            unborn: wb.plannedChildIds,
            cycle: {
              parent: wb.parentCycleReason(menu.a, menu.b) ?? undefined,
              childof: wb.parentCycleReason(menu.b, menu.a) ?? undefined,
            },
            hideSibling: siblingsShareParents(menu.a, menu.b, wb.edges),
            secrets: wb.hasGame(ROYALTY_AND_LEGACY),
          })}
          onConfirm={(type) => {
            if (type === 'divorce' || type === 'breakup') {
              // Planned on the couple's link, as from the link chip or Delete:
              // the last of their story, where they are now.
              const want = type === 'divorce' ? 'marriage' : 'romance';
              const story = storiesByPair(wb.edges).get(uKey(menu.a, menu.b)) ?? [];
              const last = story[story.length - 1];
              const link = last?.type === want ? last : undefined;
              // Reset Connect first, so the plan's own message is the one shown.
              wb.cancelConnect();
              if (link) wb.setEnding(link.id, !link.ending);
              return;
            }
            wb.confirmConnect(type);
          }}
          onCancel={() => {
            wb.setConnectMenu(null);
            // Kept apart, the link stays made and its "Linked ✓" stays to be read.
            if (!menu.linked) wb.cancelConnect();
          }}
        />
      )}
      {wb.partnerMenu && (
        <PartnerMenu
          key={`${wb.partnerMenu.id}|${wb.partnerMenu.side}`}
          menu={wb.partnerMenu}
          nodes={wb.nodes}
          byid={wb.byid}
          edges={wb.edges}
          saveGame={wb.saveGame}
          markers={PARKED.markers ? [] : wb.markers}
          onChoice={wb.setPartnerChoice}
          onPick={wb.pickPartner}
          secrets={wb.hasGame(ROYALTY_AND_LEGACY)}
          cycle={wb.parentCycleReason}
          onBack={wb.partnerBack}
          onNewBaby={wb.partnerBaby}
          onPickChild={wb.partnerChild}
          lots={wb.partnerMenu.picked ? coupleLots(wb.partnerMenu.id, wb.partnerMenu.picked, wb.closePartnerMenu) : undefined}
          onMove={(mover, host) => {
            const me = wb.partnerMenu?.id;
            // The view stays with the sim whose ♥ you clicked, wherever they go.
            wb.moveInWith(mover, host, host === me ? wb.partnerMenu!.side : 'right', me ?? host);
            wb.closePartnerMenu();
          }}
          onClose={wb.closePartnerMenu}
          hideSecrets={wb.hideSecrets}
          onHover={(ids) => wb.setBriefHover(ids ? new Set(ids) : null)}
        />
      )}
      {wb.addMenu && (
        <AddKindMenu
          key={wb.addMenu.gid ?? 'board'}
          x={wb.addMenu.x}
          y={wb.addMenu.y}
          title={wb.addMenu.gid ? `Who’s joining ${hhOf(wb.addMenu.gid)}?` : 'Add to the board'}
          kinds={wb.petKinds}
          {...(wb.addMenu.gid
            ? {
                child: {
                  household: householdParents(wb.nodes, wb.addMenu.gid),
                  members: wb.nodes.filter((n) => n.gid === wb.addMenu!.gid),
                  home: hhOf(wb.addMenu.gid),
                  hh: wb.groups.find((g) => g.gid === wb.addMenu!.gid)?.hh ?? '',
                  nodes: wb.nodes,
                  whenOf: wb.whenLineOf,
                  pairs: joiningCouples(wb.addMenu.gid),
                  cards: { dynasties: wb.dynastyNames, risks: wb.dynastyRisks },
                  onAdd: (choice) => {
                    const gid = wb.addMenu!.gid!;
                    wb.setAddMenu(null);
                    wb.addChildToHousehold(gid, choice);
                  },
                  onAdoptExisting: (adopters) => {
                    const at = wb.addMenu!;
                    wb.setAddMenu(null);
                    wb.openChildMenu(adopters, at.x, at.y, undefined, 'adopt');
                  },
                },
              }
            : {})}
          {...(wb.addMenu.gid ? {} : { where: { places: homePlaceList, inView: worldInView(), limit: wb.householdLimit } })}
          onSim={(choice, to) => {
            const at = wb.addMenu!;
            wb.setAddMenu(null);
            if (at.gid) setNameFocusId(wb.addSimToHousehold(at.gid, undefined, choice));
            else {
              const r = svgRef.current?.getBoundingClientRect();
              const id = wb.addSimWhere(r?.width ?? 800, r?.height ?? 600, undefined, choice, to ?? { kind: 'none' });
              if (id) {
                wb.setEditNodeId(id);
                setNameFocusId(id);
              }
            }
          }}
          onPet={(species, to) => {
            const at = wb.addMenu!;
            wb.setAddMenu(null);
            if (at.gid) setNameFocusId(wb.addSimToHousehold(at.gid, species));
            else {
              const r = svgRef.current?.getBoundingClientRect();
              const id = wb.addSimWhere(r?.width ?? 800, r?.height ?? 600, species, undefined, to ?? { kind: 'none' });
              if (id) {
                wb.setEditNodeId(id);
                setNameFocusId(id);
              }
            }
          }}
          onClose={() => wb.setAddMenu(null)}
        />
      )}
      {wb.homeMenu && (() => {
        const at = wb.homeMenu;
        const ids = wb.nodes.filter((n) => n.gid === at.gid).map((n) => n.id);
        const first = ids[0] ? wb.byid[ids[0]] : undefined;
        return (
          <HomeMenu
            key={at.gid}
            x={at.x}
            y={at.y}
            who={ids.length === 1 && first ? cardName(first) : `${ids.length} sims`}
            count={ids.length}
            places={homePlaceList}
            inView={first?.world ?? null}
            limit={wb.householdLimit}
            onPick={(to) => {
              wb.setHomeMenu(null);
              wb.placeSims(ids, to);
            }}
            onClose={() => wb.setHomeMenu(null)}
          />
        );
      })()}
      {wb.limitMenu && (() => {
        const at = wb.limitMenu;
        const size = wb.overLimit.get(at.gid) ?? wb.homeSizes.get(at.gid) ?? 0;
        return (
          <LimitMenu
            key={at.gid}
            x={at.x}
            y={at.y}
            household={hhOf(at.gid)}
            size={size}
            limit={wb.householdLimit}
            onMoveOut={() => {
              wb.setLimitMenu(null);
              wb.setSelectMode(true);
              wb.flashStatus('Click who moves out, then choose Move to household… in the bar.');
            }}
            onLimit={wb.setHouseholdLimit}
            onClose={() => wb.setLimitMenu(null)}
          />
        );
      })()}
      {wb.childMenu && (
        <ChildMenu
          key={wb.childMenu.parents.join('|')}
          menu={wb.childMenu}
          nodes={wb.nodes}
          byid={wb.byid}
          edges={wb.edges}
          saveGame={wb.saveGame}
          unborn={wb.plannedChildIds}
          readyWhen={wb.readyWhenOf}
          onNewSim={() => {
            const { parents, couple, x, y } = wb.childMenu!;
            wb.closeChildMenu();
            // A couple's baby may ask which household; it asks where this menu was.
            // Two parents, a couple's or a card's sim and the other parent picked.
            if (parents.length === 2) {
              wb.requestInfantOfCouple(parents[0]!, parents[1]!, couple?.rx ?? 0, couple?.ry ?? 0, x, y);
            } else wb.requestInfantOfSim(parents[0]!);
          }}
          onAdoptStep={wb.setChildMenuStep}
          onOtherParent={wb.pickOtherParent}
          onDropOtherParent={wb.dropOtherParent}
          onAdopt={(child) => wb.adoptChild(wb.childMenu!.parents, child)}
          onMoveIn={(child, host) => {
            wb.moveInWith(child, host, null);
            wb.closeChildMenu();
          }}
          onClose={wb.closeChildMenu}
        />
      )}
      {wb.recap && wb.recapOpen && !wb.chronicleView && (
        <RecapPanel
          recap={wb.recap}
          offPlan={wb.planIssues.length}
          onGoToSim={(id) => {
            const r = svgRef.current?.getBoundingClientRect();
            wb.focusSim(id, r?.width ?? 800, r?.height ?? 600);
          }}
          onClose={() => wb.setRecapOpen(false)}
        />
      )}
      {wb.chronicleView && (
        <ChroniclePanel
          tabs={<StoryTabs wb={wb} />}
          // A new story opened starts on whose it is.
          key={`${wb.chronicleView.label}|${wb.chronicleView.ids?.length ?? 'all'}`}
          entries={wb.chronicle}
          calendar={wb.calendar}
          label={wb.chronicleView.label}
          ids={wb.chronicleView.ids}
          {...(wb.chronicleView.dynasties ? { dynasties: wb.chronicleView.dynasties } : {})}
          onGoToSim={(id) => {
            const r = svgRef.current?.getBoundingClientRect();
            wb.focusSim(id, r?.width ?? 800, r?.height ?? 600);
          }}
          onClose={() => wb.setChronicleView(null)}
        />
      )}
      {lotMenu && (
        <LotMoveInMenu
          key={lotKey(lotMenu.lot)}
          lot={lotMenu.lot}
          left={lotMenu.x}
          top={lotMenu.y}
          nodes={wb.nodes}
          picked={lotMenu.picked}
          onMove={(ids, name) => {
            wb.moveIntoLot(ids, lotMenu.lot, name);
            setLotMenu(null);
          }}
          onClose={() => setLotMenu(null)}
        />
      )}
      {wb.infantHouseMenu && (
        <InfantHouseMenu
          left={wb.infantHouseMenu.x}
          top={wb.infantHouseMenu.y}
          {...wb.infantHouseChoices}
          onPick={wb.confirmInfantHouse}
          onCancel={() => wb.setInfantHouseMenu(null)}
        />
      )}
      <Legend
        ref={legendRef}
        worlds={wb.worlds}
        liveWorlds={wb.liveWorlds}
        totals={wb.boardTotals}
        marks={marksShown}
        markers={PARKED.markers ? [] : markersShown}
        onStats={() => wb.setWorldStatsOpen(true)}
        hidden={!!briefGroup}
        onPickWorld={(world) => {
          const r = svgRef.current?.getBoundingClientRect();
          const lg = legendRef.current?.getBoundingClientRect();
          const inset =
            !compact && r && lg ? Math.max(r.right - lg.left, 0) : 0;
          const worldSlug = slug(world);
          if (worldSlug) trackAction(`/action/world/${worldSlug}`);
          wb.zoomToWorld(world, r?.width ?? 800, r?.height ?? 600, inset);
        }}
      />
      {/* Your board in one panel, bottom left: its save, its map and its view. It keeps its corner and size whatever opens. */}
      <div ref={panelRef} className="boardpanel" role="group" aria-label="Your board">
        <div className="boardpanel__head">
          <span className="boardpanel__line">
            <span className="autosave-cue__label">{wb.staleTab ? 'Autosave paused' : 'Autosave on'}</span>
            <span className="autosave-cue__sep" aria-hidden="true">
              {' · '}
            </span>
            <span
              className={wb.sourceFileName ? 'autosave-cue__file' : 'autosave-cue__file autosave-cue__file--muted'}
              title={wb.boardSourceLabel}
            >
              {wb.boardSourceLabel}
            </span>
          </span>
          {/* The tips button sits here; its tips open above the panel. */}
          <span ref={setTipsSlot} className="boardpanel__tips" />
          {wb.saveGame ? (
            <span className="boardpanel__save">
              <SaveStatus
                game={wb.saveGame}
                limit={wb.householdLimit}
                onLimit={wb.setHouseholdLimit}
                calendar={wb.planner.calendar ?? null}
                onCalendar={wb.setCalendar}
                onStageLengths={wb.setStageLengths}
                onRecap={wb.recap ? () => wb.setRecapOpen(true) : undefined}
                onStory={() => {
                  wb.setRecapOpen(false);
                  wb.setChronicleView({ label: 'your board', ids: null });
                }}
              />
            </span>
          ) : (
            onOpenSave && (
              <span className="boardpanel__save">
                {/* The step that makes the board theirs, in reach until a save is on it. */}
                <button type="button" className="autosave-cue__open" onClick={onOpenSave}>
                  Upload your save
                </button>
              </span>
            )
          )}
        </div>
        <Minimap wb={wb} svgRef={svgRef} camera={liveCamera} />
        <ViewControls wb={wb} svgRef={svgRef} />
      </div>
      <Hint introReady={tipsReady} iconSlot={tipsSlot} />
      <BoardTip />
      {briefGroup && (
        <HouseholdBrief
          key={briefGroup.gid}
          group={briefGroup}
          items={itemsFor(wb.planItems, briefGroup.gid)}
          unblocks={unblockedBy(wb.planItems, briefGroup.gid)}
          notInGame={wb.notInGame.get(briefGroup.gid)}
          lot={wb.homes.get(briefGroup.gid)?.name}
          room={homeRoom({
            gid: briefGroup.gid,
            nodes: wb.nodes,
            edges: wb.edges,
            lot: wb.homes.get(briefGroup.gid),
            free: freeLotsIn(briefGroup.world, wb.homes, wb.lotCatalog),
          })}
          onMoveToLot={(l) =>
            wb.moveIntoLot(
              wb.nodes.filter((n) => n.gid === briefGroup.gid).map((n) => n.id),
              l,
              briefGroup.hh,
            )
          }
          elders={eldersOf(wb.nodes, briefGroup.gid, wb.saveGame)}
          nameOf={nameOfSim}
          hhOf={hhOf}
          colorOf={(gid) => wb.groups.find((g) => g.gid === gid)?.color}
          fromSave={!!wb.saveGame}
          game={wb.saveGame}
          {...(onPoster ? { onPoster: () => onPoster(briefGroup.gid) } : {})}
          {...(wb.chronicle.length
            ? {
                onStory: () => {
                  wb.setRecapOpen(false);
                  wb.setChronicleView({
                    label: `the ${briefGroup.hh} household`,
                    ids: wb.nodes.filter((n) => n.gid === briefGroup.gid).map((n) => n.id),
                  });
                },
              }
            : {})}
          onHover={(ids) => wb.setBriefHover(ids ? new Set(ids) : null)}
          onPick={(item) => {
            const first = item.sims[0];
            if (!first) return;
            pickSim(first);
            // What the game did instead is settled in the sim's editor.
            if (item.state === 'offPlan') wb.setEditNodeId(first);
          }}
          onPickSim={pickSim}
          onClose={() => wb.setBriefGid(null)}
          {...(() => {
            const funds = wb.funds.get(briefGroup.gid);
            return funds
              ? {
                  money: {
                    funds,
                    when: fundsWhen,
                    prices: wb.lotPrices,
                    onPrice: (lot: GameLot, price: number | undefined) => wb.setLotPrice(lotKey(lot), lot.name, price),
                  },
                }
              : {};
          })()}
          fundsOf={(gid) => wb.funds.get(gid)}
          move={
            isUnhousedGid(briefGroup.gid) || !wb.nodes.some((n) => n.gid === briefGroup.gid)
              ? undefined
              : {
                  worlds: wb.worlds,
                  groups: wb.groups,
                  nodes: wb.nodes,
                  lotCatalog: wb.lotCatalog,
                  onMove: (world, house) => wb.moveHouseholdToWorld(briefGroup.gid, world, house),
                }
          }
        />
      )}
      {editNode && (
        <SimEditor
          // One editor per sim: opening another resets the fields to theirs.
          key={editNode.id}
          node={editNode}
          worlds={wb.worlds}
          groups={wb.groups}
          nodes={wb.nodes}
          lotCatalog={wb.lotCatalog}
          edges={wb.edges}
          saveGame={wb.saveGame}
          generations={wb.dynastyGens}
          familyGenerations={wb.familyGens}
          bloodline={(() => {
            if (isPet(editNode)) return undefined;
            const text = generationCounts(bloodlineOf(editNode.id, wb.shownEdges, 'descendants', { adopted: wb.bloodlineAdopted }));
            if (!text) return undefined;
            const lit = wb.bloodlineId === editNode.id;
            return { text, lit, onToggle: () => (lit ? wb.setBloodlineId(null) : wb.showBloodline(editNode.id)) };
          })()}
          onPlanPartner={() => {
            // The ♥ finder opens where the editor was, as from beside their card.
            const sr = stageRef.current?.getBoundingClientRect();
            const er = editorRef.current?.getBoundingClientRect();
            const x = er && sr ? er.left - sr.left : 0;
            const y = er && sr ? er.top - sr.top : 0;
            wb.setEditNodeId(null);
            wb.openPartnerMenu(editNode.id, 'right', x, y);
          }}
          left={editorPos.left}
          top={editorPos.top}
          editorRef={editorRef}
          onLayout={positionEditor}
          markerDefs={wb.markers}
          markerCounts={labelCounts}
          onEditLabels={() => wb.setLabelsOpen('other')}
          onSetMarkers={wb.setMarkers}
          crestOf={(key) => wb.saveGame?.dynastyStanding?.[key]?.crest}
          onDeclareParent={wb.setDeclaredParent}
          {...(PARKED.photos
            ? {}
            : {
                ...(wb.photoUrls.get(editNode.id) ? { photoUrl: wb.photoUrls.get(editNode.id)! } : {}),
                onPhoto: (file: File) => wb.setPhoto(editNode.id, file),
                onRemovePhoto: () => wb.removePhoto(editNode.id),
              })}
          onSave={({ genRoot, withDescendants, ...patch }) => {
            wb.pushUndo(`Edit ${named(cardName(editNode))}`);
            wb.updateNode(editNode.id, patch);
            // Their descendants join their dynasty too: the same undo step.
            if (withDescendants) wb.joinDescendantsOf(editNode.id, patch);
            if (genRoot) wb.setDynastyGenRoot(genRoot.key, genRoot.id, { undo: false });
            wb.setEditNodeId(null);
          }}
          onMove={(world, houseGid, newName) => {
            wb.moveSimToHousehold(editNode.id, world, houseGid, newName);
          }}
          onMoveHousehold={(world, house) => {
            if (wb.moveHouseholdToWorld(editNode.gid, world, house)) wb.setEditNodeId(null);
          }}
          onClose={() => wb.setEditNodeId(null)}
          {...(isPet(editNode)
            ? {}
            : {
                onFamilyByGeneration: () => {
                  wb.setEditNodeId(null);
                  const r = svgRef.current?.getBoundingClientRect();
                  wb.showFamilyByGeneration(editNode.id, { w: r?.width ?? 800, h: r?.height ?? 600 });
                },
              })}
          onDelete={() => wb.deleteSims([editNode.id])}
          onDeleteLink={(edgeId) => wb.deleteLinks([edgeId])}
          focusName={nameFocusId === editNode.id}
          planIssues={wb.planIssues}
          plannedChild={wb.plannedChildIds.has(editNode.id)}
          onResolvePlan={(edgeId, choice) => wb.resolvePlanItem(edgeId, choice)}
          onLinkPlanned={(realId) => {
            wb.linkPlanned(editNode.id, realId);
            wb.setEditNodeId(null);
          }}
          onUnlinkPlanned={() => wb.unlinkPlanned(editNode.id)}
          onOpenPlan={() => {
            wb.setEditNodeId(null);
            wb.setBriefGid(editNode.gid);
          }}
          onRenameDynasty={wb.renameDynasty}
          onLinkParent={(p, c) => wb.addEdge(p, c, 'parent')}
          onPlanYoung={(ids) => {
            wb.setEditNodeId(null);
            wb.planPetYoung(ids);
          }}
          petKinds={wb.petKinds}
          hasGame={wb.hasGame}
          whenOf={(stage) => wb.whenLineOf(editNode, stage)}
          calendar={wb.calendar}
          unions={wb.unions}
          {...(wb.deaths.get(editNode.id) ? { death: wb.deaths.get(editNode.id)! } : {})}
          onAddTry={(t: BabyTry) => wb.addBabyTry(editNode.id, t)}
          onRemoveTry={(i: number) => wb.removeBabyTry(editNode.id, i)}
          {...(() => {
            const f = wb.funds.get(editNode.gid);
            return f ? { funds: `${money(f.amount)} in funds${f.shares.length > 1 ? ', together' : ''}` } : {};
          })()}
          {...(wb.chronicle.length
            ? {
                onStory: () => {
                  wb.setEditNodeId(null);
                  wb.setRecapOpen(false);
                  wb.setChronicleView({ label: cardName(editNode), ids: [editNode.id] });
                },
              }
            : {})}
        />
      )}
    </div>
  );
}
