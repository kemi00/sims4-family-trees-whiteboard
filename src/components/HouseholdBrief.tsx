import type { HomeRoom } from '../lib/homeRoom.ts';
import { CloseButton, IconButton } from './CloseButton.tsx';
import { HOUSEHOLD_MAX } from '../lib/homeRoom.ts';
import { lotKey, lotKindLabel, lotRoomsLabel, lotSizeLabel, type GameLot, type LotCatalog } from '../lib/places.ts';
import { homesSold, money, moveMoney, togetherText, type BoxFunds } from '../lib/funds.ts';
import { fold, theHousehold } from '../lib/utils.ts';
import { useRef, useState } from 'react';
import { useLightDismiss } from '../hooks/useLightDismiss.ts';
import { usePanelSheet } from '../hooks/usePanelSheet.ts';
import { useSheet } from '../hooks/useSheet.ts';
import { SheetGrabber } from './SheetGrabber.tsx';
import { livingPlace } from '../lib/connectionLog.ts';
import { thenText, waitText, type ElderTime, type MovePlace, type PlanItem, type PlanState, type PlanTrack, type PlanWait } from '../lib/householdPlan.ts';
import { daysText, oldAgeSoonText, wholeDaysText } from '../lib/lifeClock.ts';
import { windowText, type PlanWindow } from '../lib/matchClock.ts';
import type { Group, SaveGameInfo, SimNode, World } from '../types/whiteboard.ts';
import { WorldMoveForm } from './WorldMoveForm.tsx';
import {
  ArrowLeft,
  ArrowRight,
  BabyCarriage,
  BookOpenText,
  CaretDown,
  CaretUp,
  Crown,
  HandHeart,
  Heart,
  HeartBreak,
  Hourglass,
  ImageSquare,
  MagnifyingGlass,
  SuitcaseRolling,
  Warning,
  type Icon,
} from '../icons.ts';
import { NEEDS_HOME_LABEL } from '../lib/constants.ts';
import { needsHome } from '../lib/whereTheyLive.ts';

type Props = {
  group: Group;
  /** The plan items this household's sims are in. */
  items: PlanItem[];
  /** Other households' items that playing this one helps along. */
  unblocks: PlanItem[];
  /** The sims to move in before the game has this household (householdsNotInGame). */
  notInGame?: string[];
  /** The game lot it lives on, named before its neighbourhood. */
  lot?: string;
  /** Room on that lot for everyone, planned babies too (homeRoom). */
  room?: HomeRoom | null;
  /** The whole household moves to a free lot that fits. */
  onMoveToLot?: (lot: GameLot) => void;
  elders: ElderTime[];
  nameOf: (id: string) => string;
  /** "the Munch household". */
  hhOf: (gid: string) => string;
  /** A save was imported, so ages and countdowns come from it. */
  fromSave: boolean;
  /** The last save's clock and calendar, for the matchmaking clock's days. */
  game?: SaveGameInfo | null;
  /** Sims to glow on the board while a line is hovered or focused; null to stop. */
  onHover: (ids: string[] | null) => void;
  /** A line was clicked: show its sims. */
  onPick: (item: PlanItem) => void;
  onPickSim: (id: string) => void;
  onClose: () => void;
  /** Make a poster of the household. */
  onPoster?: () => void;
  /** Open the Chronicle on the household's story; absent while the story is empty. */
  onStory?: () => void;
  /**
   * The household's money from the last save, when it has some: the funds,
   * when the save had them, lot prices typed from the game and setting one.
   */
  money?: {
    funds: BoxFunds;
    when: string;
    prices: Readonly<Record<string, number>>;
    onPrice: (lot: GameLot, price: number | undefined) => void;
  };
  /** Any household's money: a whole household moving in brings its funds along. */
  fundsOf?: (gid: string) => BoxFunds | undefined;
  /** A household's colour, for the dot beside its name in a move. */
  colorOf?: (gid: string) => string | undefined;
  /** Set when the household can move to another world: the board's worlds and households. */
  move?: {
    worlds: World[];
    groups: Group[];
    nodes: SimNode[];
    lotCatalog: LotCatalog;
    onMove: (world: string, house?: string) => void;
  };
};

/** "Elsa Bjergsen", "Elsa Bjergsen and Joaquin Le Chien", "Elsa, Joaquin and Hugo". */
function listNames(names: string[]): string {
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const SECTIONS: { state: PlanState; title: string }[] = [
  { state: 'ready', title: 'Ready to do' },
  { state: 'waiting', title: 'Waiting' },
  { state: 'offPlan', title: 'Off plan' },
];

/** Waiting plans shown before the rest fold away (user, Nov 29). */
const WAITING_SHOWN = 2;

/** What kind of step a plan is, at a glance. */
function iconOf(i: PlanItem): Icon {
  if (i.state === 'offPlan') return Warning;
  if (i.kind === 'move') return !i.moving ? SuitcaseRolling : ArrowRight;
  if (i.kind === 'couple') return i.id.startsWith('end:') ? HeartBreak : Heart;
  if (i.kind === 'baby') return i.text.includes(' adopt') ? HandHeart : BabyCarriage;
  if (i.kind === 'find') return MagnifyingGlass;
  return Crown;
}

/**
 * What a waiting plan waits for, in a few words for its chip: "in 17
 * days", "17 days of play", "a birth first". The longest of its waits
 * on time, else the first that isn't.
 */
function waitChip(waits: PlanWait[]): string | null {
  const timed = waits.filter((w) => w.why === 'tooYoung' && w.days !== null && w.move !== 'ageUp');
  const last = timed.sort((a, b) => b.days! - a.days!)[0];
  if (last) return last.move === 'time' ? `in ${wholeDaysText(last.days!)}` : `${wholeDaysText(last.days!)} of play`;
  const w = waits[0];
  if (!w) return null;
  if (w.why === 'notBorn') return 'a birth first';
  if (w.why === 'notInGame') return 'find them first';
  if (w.why === 'notHead') return 'a new head first';
  return w.move === 'ageUp' ? 'an age-up first' : 'grows up first';
}

/**
 * One household's plan, for the household you feel like playing: what
 * you can do today, what waits and on whom, what the game did instead,
 * how long its elders have, and what playing it helps along elsewhere.
 * Only the verdict: who the sims are is on the board, and hovering a line
 * lights them up there.
 */
export function HouseholdBrief({
  group,
  items,
  unblocks,
  notInGame,
  lot,
  room,
  onMoveToLot,
  elders,
  nameOf,
  hhOf,
  fromSave,
  game,
  onHover,
  onPick,
  onPickSim,
  onClose,
  onPoster,
  onStory,
  money: cash,
  fundsOf,
  colorOf,
  move,
}: Props) {
  const sheet = usePanelSheet();
  const ref = useRef<HTMLElement>(null);
  const drawer = useSheet(ref, { enabled: sheet, head: '.brief__head', keep: '.menu' });
  // Its own lot menu ("Move to a lot") is part of it.
  useLightDismiss(ref, onClose, { keep: '.menu' });
  const [moveOpen, setMoveOpen] = useState(false);
  const [allWaiting, setAllWaiting] = useState(false);
  const place = [lot, livingPlace(group.nb, group.world)].filter(Boolean).join(', ');
  /** The board's box for sims with no home yet: titled for what it waits on, in the ⚠ chips' amber. */
  const homeless = needsHome(group.gid);
  const whose = homeless ? 'the sims who need a home' : `the ${group.hh} household`;
  const hover = (ids: string[]) => ({
    onMouseEnter: () => onHover(ids),
    onMouseLeave: () => onHover(null),
    onFocus: () => onHover(ids),
    onBlur: () => onHover(null),
  });
  /** A household's name with its colour dot, and its world when the move changes worlds. */
  const hhTag = (p: MovePlace) => (
    <span className="brief__hh">
      <span className="brief__hhdot" style={{ background: colorOf?.(p.gid) ?? 'var(--rule)' }} aria-hidden="true" />
      {p.hh}
      {p.world ? `, ${p.world}` : ''}
    </span>
  );
  /** A sim's move as seen from this household: moving out to one, or in from one. */
  const moveTitle = (i: PlanItem) => {
    const m = i.moving!;
    const who = nameOf(m.sim);
    if (m.to.gid === group.gid) return m.from ? <>{who} moves in from {hhTag(m.from)}</> : <>{who} moves in</>;
    if (m.from?.gid === group.gid || !m.from) return <>{who} moves to {hhTag(m.to)}</>;
    return <>{who} moves from {hhTag(m.from)} to {hhTag(m.to)}</>;
  };
  const line = (i: PlanItem, card = false) => {
    const Ico = i.moving && i.moving.to.gid === group.gid ? ArrowLeft : iconOf(i);
    const chip = i.state === 'waiting' ? waitChip(i.waits) : null;
    // The track shows when the one waited on grows up: their wait needs no line of its own.
    const waits = i.track ? i.waits.filter((w) => w.sim !== i.then?.waiter) : i.waits;
    return (
      <li key={i.id}>
        <button
          type="button"
          className={`brief__row brief__row--${i.state}${card ? ' brief__row--card' : ''}`}
          aria-label={[i.text, chip].filter(Boolean).join(', ')}
          {...hover(i.sims)}
          onClick={() => onPick(i)}
        >
          <span className="brief__ico" aria-hidden="true">
            <Ico weight="bold" />
          </span>
          <span className="brief__body">
            <span className="brief__top">
              <span className="brief__text">{i.moving ? moveTitle(i) : i.text}</span>
              {chip && <span className="brief__chip">{chip}</span>}
            </span>
            {waits.map((w) => (
              <span key={`${w.sim}|${w.why}`} className="brief__why">
                {waitText(w, nameOf, hhOf)}
              </span>
            ))}
            {i.track && <Track t={i.track} nameOf={nameOf} />}
            {i.then && <span className="brief__why">{thenText(i.then, nameOf, hhOf)}</span>}
            {i.window && <WindowLine w={i.window} babies={i.kind === 'baby'} nameOf={nameOf} hhOf={hhOf} game={game} />}
            {i.note && <span className="brief__note">{i.note}</span>}
            {i.joins && togetherText(fundsOf?.(i.joins.to)) && (
              <span className="brief__money">{togetherText(fundsOf?.(i.joins.to))}</span>
            )}
            {i.yourNote && <span className="brief__yours">{i.yourNote}</span>}
          </span>
        </button>
      </li>
    );
  };

  return (
    <aside
      ref={ref}
      className={sheet ? 'brief brief--sheet' : 'brief'}
      role="dialog"
      aria-label={homeless ? 'The plan for the sims who need a home' : `The ${group.hh} household’s plan`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <SheetGrabber sheet={drawer} what="the plan" />
      <header className="brief__head">
        <span className="brief__dot" style={{ background: homeless ? 'var(--warn-strong)' : group.color }} aria-hidden />
        <div className="brief__title">
          <b className={homeless ? 'brief__warn' : undefined}>{homeless ? NEEDS_HOME_LABEL : group.hh}</b>
          {place && <span>{place}</span>}
        </div>
        {onStory && (
          <IconButton
            label={`The story of ${whose}`}
            title="Story: what happened to this household in your saves"
            onClick={onStory}
          >
            <BookOpenText aria-hidden="true" />
          </IconButton>
        )}
        {onPoster && (
          <IconButton
            label={`Make a poster of ${whose}`}
            title="Poster: a picture of this household to keep or share"
            onClick={onPoster}
          >
            <ImageSquare aria-hidden="true" />
          </IconButton>
        )}
        <CloseButton label="Close the household plan" onClick={onClose} />
      </header>
      {room && <HomeSection room={room} world={group.world} onMoveToLot={onMoveToLot} cash={cash} hh={group.hh} />}
      {!room && cash && <FundsLine funds={cash.funds} when={cash.when} />}
      {move && (
        <>
          <button
            type="button"
            className="brief__movebtn"
            aria-expanded={moveOpen}
            aria-controls="briefMove"
            onClick={() => setMoveOpen((o) => !o)}
          >
            ↪ Move to another world
          </button>
          {moveOpen && (
            <div id="briefMove" className="brief__moveform">
              <WorldMoveForm
                idPrefix="briefMove"
                group={group}
                worlds={move.worlds}
                groups={move.groups}
                nodes={move.nodes}
                lotCatalog={move.lotCatalog}
                onMove={move.onMove}
              />
            </div>
          )}
        </>
      )}
      {notInGame && (
        <p className="brief__away">
          <b>Not in your game yet.</b> Move {listNames(notInGame.map(nameOf))} in, then upload your save: until then there’s no
          household to play.
        </p>
      )}
      {!items.length && (
        <p className="brief__empty">
          Nothing planned for this household yet. Plan a sim with the + on its tag, a baby with the + under a couple or a sim, or a
          couple with Connect.
        </p>
      )}
      {SECTIONS.map(({ state, title }) => {
        const list = items.filter((i) => i.state === state);
        if (!list.length) return null;
        // Waiting plans are cards; the first few show, the rest fold.
        const cards = state === 'waiting';
        const folds = cards && list.length > WAITING_SHOWN + 1;
        const shown = folds && !allWaiting ? list.slice(0, WAITING_SHOWN) : list;
        return (
          <section key={state} className="brief__section">
            <h3>
              {title} <span className="brief__count">{list.length}</span>
            </h3>
            {state === 'offPlan' && (
              <p className="brief__hint">The game went another way. Open one of these sims to follow the game or keep your plan.</p>
            )}
            <ul className={cards ? 'brief__cards' : 'brief__rows'}>{shown.map((i) => line(i, cards))}</ul>
            {folds && (
              <button type="button" className="brief__more" aria-expanded={allWaiting} onClick={() => setAllWaiting((o) => !o)}>
                {allWaiting ? <CaretUp weight="bold" aria-hidden="true" /> : <CaretDown weight="bold" aria-hidden="true" />}
                <span>{allWaiting ? 'Show fewer' : `${list.length - WAITING_SHOWN} more waiting`}</span>
              </button>
            )}
          </section>
        );
      })}
      {elders.length > 0 && (
        <section className="brief__section">
          <h3>Elders</h3>
          <ul className="brief__rows">
            {elders.map((e) => (
              <li key={e.id}>
                <button type="button" className="brief__row brief__row--elder" {...hover([e.id])} onClick={() => onPickSim(e.id)}>
                  <span className="brief__ico" aria-hidden="true">
                    <Hourglass weight="bold" />
                  </span>
                  <span className="brief__body">
                    <span className="brief__text">{nameOf(e.id)}</span>
                    <span className="brief__why">
                      Elder for {daysText(e.elderDays)} · {oldAgeSoonText(e.oldAgeIn)}
                      {e.frozen ? ' of aging' : ''}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {unblocks.length > 0 && (
        <section className="brief__section">
          <h3>Also helps</h3>
          <p className="brief__hint">
            Playing {hhOf(group.gid)} also helps {unblocks.length === 1 ? 'this plan' : `these ${unblocks.length} plans`} in
            other households:
          </p>
          <ul className="brief__rows">{unblocks.map((i) => line(i))}</ul>
        </section>
      )}
      <p className="brief__foot">
        {fromSave
          ? 'Ages come from the last save you uploaded. Upload a newer save to refresh them.'
          : 'No save uploaded yet: countdowns appear once you upload one.'}
      </p>
    </aside>
  );
}

/** "3 bed · 2 bath · 40×30", what a lot is. */
function lotFacts(l: GameLot): string {
  return [
    l.venue === 'rental' || l.venue === 'tiny' || l.kind === 'empty' ? lotKindLabel(l) : null,
    lotRoomsLabel(l),
    lotSizeLabel(l),
  ].filter(Boolean).join(' · ');
}

/**
 * Their home and whether it fits them: the lot's bedrooms against who lives
 * there and who is planned, and the game's limit of eight. When it doesn't
 * fit, the free lots in their world that would, to move the household to.
 */
function HomeSection({
  room,
  world,
  onMoveToLot,
  cash,
  hh,
}: {
  room: HomeRoom;
  world: string;
  onMoveToLot?: (lot: GameLot) => void;
  cash?: Props['money'];
  hh: string;
}) {
  const { lot } = room;
  const people = room.sims + room.planned;
  const [lotsOpen, setLotsOpen] = useState(false);
  const who = [
    room.sims ? `${room.sims} ${room.sims === 1 ? 'sim' : 'sims'}` : '',
    room.planned ? `${room.planned} planned` : '',
    room.pets ? `${room.pets} ${room.pets === 1 ? 'pet' : 'pets'}` : '',
  ].filter(Boolean);
  return (
    <section className="brief__home" aria-label="Their home">
      <p className="brief__homelot">
        <span aria-hidden="true">🏠</span> <b>{lot.name}</b> <span className="brief__homefacts">{lotFacts(lot)}</span>
      </p>
      <p
        className="brief__homewho"
        title="Roughly one bedroom for each couple and one for everyone else, babies too."
      >
        {who.join(', ')}
        {lot.kind === 'house' && people > 0 && <>: about {room.rooms === 1 ? '1 bedroom' : `${room.rooms} bedrooms`} needed</>}
      </p>
      {cash && <FundsLine funds={cash.funds} when={cash.when} />}
      {cash && movingTo(cash.funds, lot) && <MovePrice lot={lot} hh={hh} cash={cash} />}
      {room.overCap && (
        <p className="brief__homewarn">
          <Warning weight="bold" aria-hidden="true" />
          <span>
            {people + room.pets} in one household: the game allows {HOUSEHOLD_MAX}. Someone has to move out before everyone
            planned is born.
          </span>
        </p>
      )}
      {room.short && (
        <p className="brief__homewarn">
          <Warning weight="bold" aria-hidden="true" />
          <span>
            The house has {lot.beds === 1 ? '1 bedroom' : `${lot.beds} bedrooms`}: build on, or move to a lot with more.
          </span>
        </p>
      )}
      {lot.kind === 'empty' && (
        <p className="brief__homewarn">
          <Warning weight="bold" aria-hidden="true" />
          <span>An empty lot: build them a home with about {room.rooms} bedrooms.</span>
        </p>
      )}
      {room.fits.length > 0 && (
        <>
          {/* Folded until asked for (user, Nov 29): a suggestion, not the home's story. */}
          <button
            type="button"
            className="brief__more brief__homefit"
            aria-expanded={lotsOpen}
            aria-controls="briefFreeLots"
            title={`Free in ${world}, with room for everyone, planned babies too`}
            onClick={() => setLotsOpen((o) => !o)}
          >
            {lotsOpen ? <CaretUp weight="bold" aria-hidden="true" /> : <CaretDown weight="bold" aria-hidden="true" />}
            <span>{`${room.fits.length === 1 ? '1 free lot' : `${room.fits.length} free lots`} with room for them`}</span>
          </button>
          {lotsOpen && (
            <ul id="briefFreeLots" className="brief__homelots">
              {room.fits.map((l) => (
                <li key={l.name}>
                  <span className="brief__lot">
                    <b>{l.name}</b>
                    <span>{l.nb}</span>
                    <span>{lotFacts(l)}</span>
                  </span>
                  {onMoveToLot && (
                    <button type="button" aria-label={`Move here: ${l.name}, ${l.nb}`} onClick={() => onMoveToLot(l)}>
                      Move here
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}


/** "Young Adult" as it fits a short stretch of track. */
const SHORT_STAGE: Record<string, string> = { 'Young Adult': 'YA' };

/** About how wide a lane's stages are in the 300px panel. */
const TRACK_PX = 196;

/**
 * Two sims' lives on the days ahead, one lane each (user, Nov 29): their
 * stages, the day the plan can happen and the day the one who could carry
 * turns Elder. The sentences under it say the same in words.
 */
function Track({ t, nameOf }: { t: PlanTrack; nameOf: (id: string) => string }) {
  const pct = (d: number) => `${(Math.min(d, t.days) / t.days) * 100}%`;
  /** Room for a stage's name, on a track about TRACK_PX wide: its whole name, a short one, or none. */
  const label = (stage: string, share: number) => {
    const room = share * TRACK_PX;
    if (room >= stage.length * 5.6 + 6) return stage;
    const short = SHORT_STAGE[stage] ?? stage;
    return room >= short.length * 5.6 + 6 ? short : '';
  };
  const grown = (stage: string) => stage === 'Young Adult' || stage === 'Adult';
  const elderLate = t.elder && t.elder.day <= t.days;
  /** Where the ready day falls along the track: its label keeps inside it. */
  const share = Math.min(t.ready, t.days) / t.days;
  return (
    <span className="brief__track" aria-hidden="true">
      <span className="brief__lanes">
        {t.lanes.map((l) => (
          <span key={l.sim} className="brief__lane">
            <span className="brief__lanename">{nameOf(l.sim).split(' ')[0]}</span>
            <span className="brief__segs">
              {l.segs.map((s) => (
                <span
                  key={s.stage}
                  className={`brief__seg${grown(s.stage) ? ' brief__seg--grown' : s.stage === 'Elder' ? ' brief__seg--elder' : ''}`}
                  style={{ left: pct(s.from), width: `calc(${pct(s.to)} - ${pct(s.from)})` }}
                  title={s.stage}
                >
                  {label(s.stage, (s.to - s.from) / t.days)}
                </span>
              ))}
            </span>
          </span>
        ))}
        <span className="brief__marks">
          <span className="brief__mark brief__mark--ready" style={{ left: pct(t.ready) }} />
          {elderLate && <span className="brief__mark brief__mark--elder" style={{ left: pct(t.elder!.day) }} />}
        </span>
      </span>
      <span className="brief__axis">
        {share >= 0.3 && <span>Today</span>}
        <span className={`brief__axisready brief__axisready--${share < 0.3 ? 'start' : share > 0.7 ? 'end' : 'mid'}`} style={{ left: pct(t.ready) }}>
          Ready
        </span>
      </span>
    </span>
  );
}

/**
 * A couple's or a baby's matchmaking clock under its plan line: when the
 * one who could carry turns Elder, and whether the one still too young
 * grows up first. Amber when the window is closing.
 */
function WindowLine({
  w,
  babies,
  nameOf,
  hhOf,
  game,
}: {
  w: PlanWindow;
  babies: boolean;
  nameOf: (id: string) => string;
  hhOf: (gid: string) => string;
  game?: SaveGameInfo | null;
}) {
  const t = windowText(w, nameOf, hhOf, game, babies);
  if (!t) return null;
  return (
    <span className={`brief__window brief__window--${t.tone}`}>
      <span aria-hidden="true">⏳ </span>
      {t.text}
    </span>
  );
}

/**
 * The lot they're planned onto is none their households live on in the
 * game: a move to make, with a price the save doesn't keep.
 */
function movingTo(funds: BoxFunds, lot: GameLot): boolean {
  return !funds.shares.some((f) => f.lot && fold(f.lot) === fold(lot.name));
}

/** "§45,500 in funds", from the save; several households' money together, said in full. */
function FundsLine({ funds, when }: { funds: BoxFunds; when: string }) {
  const together = togetherText(funds);
  return (
    <p className="brief__funds" title={when ? `From your save, ${when}` : 'From your save'}>
      <b>{together || `${money(funds.amount)} in funds`}</b>
      {!together && <span>from your save</span>}
    </p>
  );
}

/**
 * A planned move's price, typed as the game shows it, and what it leaves:
 * short by how much (a when: ready once they have it), or what's left. It
 * warns and never blocks. The home a move sells adds its value in the game,
 * which the save doesn't keep either: said, not counted.
 */
function MovePrice({ lot, hh, cash }: { lot: GameLot; hh: string; cash: NonNullable<Props['money']> }) {
  const key = lotKey(lot);
  const saved = cash.prices[key];
  const [draft, setDraft] = useState(saved === undefined ? '' : String(saved));
  const [was, setWas] = useState(saved);
  if (was !== saved) {
    // Undo or another household changed it: show what's kept.
    setWas(saved);
    setDraft(saved === undefined ? '' : String(saved));
  }
  const commit = () => {
    const digits = draft.replace(/[^0-9]/g, '');
    const price = digits ? Number(digits) : undefined;
    setDraft(price === undefined ? '' : String(price));
    if (price !== saved) cash.onPrice(lot, price);
  };
  const sold = homesSold(cash.funds, lot.name);
  const sale = sold.length === 1 ? sold[0]! : sold.length ? 'their homes' : '';
  const who = theHousehold(hh);
  const id = `briefPrice-${key}`;
  const verdict = (() => {
    if (saved === undefined) {
      return {
        tone: 'say',
        text: `They have ${money(cash.funds.amount)}. Your save doesn’t keep lot prices: the game shows this one when they move in.`,
      };
    }
    const m = moveMoney(cash.funds, saved);
    if (m.short !== undefined) {
      return {
        tone: 'short',
        text: `⚠ ${money(m.short)} short. Ready when ${who} has ${money(saved)}.${sale ? ` Selling ${sale} adds ${sold.length === 1 ? 'its' : 'their'} value too: the game pays it when they move.` : ''}`,
      };
    }
    return { tone: 'left', text: `${money(m.left!)} left after the move${sale ? `, before selling ${sale}` : ''}.` };
  })();
  return (
    <div className="brief__price">
      <label htmlFor={id}>
        <span>Price in the game</span>
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          placeholder="§ as the game shows it"
          value={draft ? money(Number(draft.replace(/[^0-9]/g, '') || 0)) : ''}
          onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ''))}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              commit();
            }
          }}
        />
      </label>
      <p className={`brief__verdict brief__verdict--${verdict.tone}`} role="status">
        {verdict.text}
      </p>
    </div>
  );
}
