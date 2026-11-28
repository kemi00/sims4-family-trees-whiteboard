import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CalendarBlank, CaretLeft, CaretUp, Flower, Leaf, Snowflake, Sun } from '../icons.ts';
import { HouseholdLimitControl } from './HouseholdLimitControl.tsx';
import { trackAction } from '../lib/analytics.ts';
import {
  agingSummary,
  clockText,
  dayOf,
  dayText,
  playedAgingText,
  saveChipText,
  seasonNow,
  yearOf,
  yearText,
} from '../lib/lifeClock.ts';
import type { PlannerCalendar, SaveGameInfo, StageLengths } from '../types/whiteboard.ts';
import { CalendarControl, CalendarRow } from './CalendarControl.tsx';
import { IconButton } from './CloseButton.tsx';
import { StageLengthsControl, StageLengthsRow } from './StageLengthsControl.tsx';

/** "Nov 7, 12:10 AM" for when the board read the save. */
function readAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** The calendar's rows: the season and when the next begins, or days alone without Seasons. */
function seasonRows(game: SaveGameInfo): [string, string][] {
  const s = seasonNow(game);
  if (s) {
    return [
      ['Season', `${s.season}, day ${s.day} of ${s.of}`],
      ['Next', `${s.next} in ${s.nextIn === 1 ? '1 day' : `${s.nextIn} days`}`],
      ['Season Length', `${s.of} days (a year is ${s.of * 4} days)`],
    ];
  }
  if (game.calendar === 'days') return [['Calendar', 'Days only: no Seasons in this save']];
  return [['Season Length', game.seasonDays ? `${game.seasonDays} days (a year is ${game.seasonDays * 4} days)` : 'Not in this save']];
}

/** The chip's icon: the season's, or a calendar without Seasons. */
const SEASON_ICON = { Spring: Flower, Summer: Sun, Fall: Leaf, Winter: Snowflake } as const;

/**
 * What the board knows of the save it last read: the game time, then the
 * options that decide ages. Read only: they change in the game.
 */
export function SaveDetails({
  game,
  onRecap,
  onStory,
  limit,
  onLimit,
  calendar,
  onOpenCalendar,
  onOpenStageLengths,
}: {
  game: SaveGameInfo;
  onRecap?: () => void;
  onStory?: () => void;
  /** The household limit the board warns past: a game rule a mod may change, so the player sets it here. */
  limit?: number | null;
  onLimit?: (n: number | null) => void;
  /** The board's calendar years, summed up in a row that opens their panel (CalendarRow). */
  calendar?: PlannerCalendar | null;
  onOpenCalendar?: () => void;
  /** The player's own stage lengths, summed up in a row that opens their panel (StageLengthsRow). */
  onOpenStageLengths?: () => void;
}) {
  const day = dayOf(game.clock);
  // An option the save didn't keep is the game's default: said so beside it.
  const byDefault = (k: NonNullable<SaveGameInfo['optionDefaults']>[number], v: string) =>
    game.optionDefaults?.includes(k) ? `${v} · game default` : v;
  const rows: [string, string][] = [
    ['Game time', `${clockText(game.clock)}${game.seasonDays ? ` · ${yearText(yearOf(day, game.seasonDays))}` : ''}`],
    ['Sim Lifespan', game.lifespan ? byDefault('lifespan', game.lifespan) : 'Not in this save'],
    ...seasonRows(game).map(([k, v]): [string, string] => [k, k === 'Season Length' ? byDefault('seasonDays', v) : v]),
    ['Auto Age (Played)', game.playedAging ? byDefault('playedAging', playedAgingText(game.playedAging)) : playedAgingText(undefined)],
    [
      'Auto Age (Unplayed)',
      game.unplayedAging === undefined ? 'Not in this save' : byDefault('unplayedAging', game.unplayedAging ? 'On' : 'Off'),
    ],
  ];
  // Where the player was when the game saved: maybe not who they play next.
  if (game.activeHousehold) rows.push(['Last played', game.activeHousehold]);
  if (game.allAgingSince !== undefined) rows.push(['Everyone ages since', dayText(dayOf(game.allAgingSince))]);
  const who = agingSummary(game);
  const read = readAt(game.importedAt);
  return (
    <>
      <div className="pop__head">From your save</div>
      {onRecap && (
        <button type="button" className="savechip__recap" onClick={onRecap}>
          ✨ What happened since your last save
        </button>
      )}
      {onStory && (
        <button type="button" className="savechip__recap" onClick={onStory}>
          📖 Your story so far
        </button>
      )}
      <dl className="savechip__list">
        {rows.map(([k, v]) => (
          <div key={k} className="savechip__row">
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {!!game.optionDefaults?.length && (
        <p className="savechip__note">
          This save doesn’t keep its game options yet: a new game writes them only once you change one in Game Options.
          Until then it plays by the game’s defaults, and so does the board.
        </p>
      )}
      <p className="savechip__note">
        {who ? `In this save ${who}. ` : ''}Ages in the sim editor come from{' '}
        {game.fileName ?? 'this save'}
        {read ? `, read ${read}` : ''}. To change these options, use Game Options in the game,
        then load the save again.
      </p>
      {(onLimit || onOpenCalendar || onOpenStageLengths) && (
        <div className="savechip__board">
          <div className="pop__head">On the board</div>
          {onLimit && (
            <>
              <HouseholdLimitControl limit={limit ?? null} onLimit={onLimit} />
              <p className="savechip__note">
                The board warns when a household has more sims and pets than this. Raised it with a mod like MCCC? Set
                its number.
              </p>
            </>
          )}
          {onOpenCalendar && <CalendarRow calendar={calendar ?? null} onOpen={onOpenCalendar} />}
          {onOpenStageLengths && <StageLengthsRow game={game} onOpen={onOpenStageLengths} />}
        </div>
      )}
    </>
  );
}

/** What Your save shows: its details, or one of its board settings opened inside it. */
export type SaveView = 'details' | 'calendar' | 'lengths';

/**
 * Your save's popup, wherever it opens (the board's corner, a phone's More):
 * the save's details, and its board settings opened in place, with a way
 * back, so a setting never jumps to another side of the window.
 */
export function SavePopupBody({
  view,
  onView,
  game,
  onRecap,
  onStory,
  limit,
  onLimit,
  calendar,
  onCalendar,
  onStageLengths,
}: {
  view: SaveView;
  onView: (view: SaveView) => void;
  game: SaveGameInfo;
  onRecap?: () => void;
  onStory?: () => void;
  limit?: number | null;
  onLimit?: (n: number | null) => void;
  calendar?: PlannerCalendar | null;
  onCalendar?: (cal: PlannerCalendar | null) => void;
  onStageLengths?: (lengths: StageLengths, off: boolean) => void;
}) {
  if (view === 'calendar' && onCalendar) {
    return (
      <SaveSettingView title="Calendar years" onBack={() => onView('details')}>
        <CalendarControl calendar={calendar ?? null} onCalendar={onCalendar} game={game} />
      </SaveSettingView>
    );
  }
  if (view === 'lengths' && onStageLengths) {
    return (
      <SaveSettingView title="Life stage lengths" onBack={() => onView('details')}>
        <StageLengthsControl game={game} onStageLengths={onStageLengths} />
      </SaveSettingView>
    );
  }
  return (
    <SaveDetails
      game={game}
      {...(onLimit ? { limit: limit ?? null, onLimit } : {})}
      {...(onCalendar ? { calendar: calendar ?? null, onOpenCalendar: () => onView('calendar') } : {})}
      {...(onStageLengths ? { onOpenStageLengths: () => onView('lengths') } : {})}
      {...(onRecap ? { onRecap } : {})}
      {...(onStory ? { onStory } : {})}
    />
  );
}

/** A board setting inside Your save: its name, a way back to the save, then the setting. */
function SaveSettingView({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  return (
    <div className="savesetting">
      <div className="savesetting__head">
        <IconButton label="Back to Your save" onClick={onBack}>
          <CaretLeft aria-hidden="true" />
        </IconButton>
        <b>{title}</b>
      </div>
      {children}
    </div>
  );
}

/**
 * The save's lifespan and season length in the status bar, beside Autosave:
 * status about the board, not an action, so it lives with the board's other
 * status rather than in the top bar. Opens the save details above it.
 */
export function SaveStatus({
  game,
  onRecap,
  onStory,
  limit,
  onLimit,
  calendar,
  onCalendar,
  onStageLengths,
}: {
  game: SaveGameInfo;
  onRecap?: () => void;
  onStory?: () => void;
  limit?: number | null;
  onLimit?: (n: number | null) => void;
  calendar?: PlannerCalendar | null;
  onCalendar?: (cal: PlannerCalendar | null) => void;
  onStageLengths?: (lengths: StageLengths, off: boolean) => void;
}) {
  const [open, setOpenState] = useState(false);
  const [view, setView] = useState<SaveView>('details');
  const popRef = useRef<HTMLDivElement>(null);
  /** Closing starts the next opening at the save's details. */
  const setOpen = (next: boolean) => {
    setOpenState(next);
    if (!next) setView('details');
  };
  const showView = (next: SaveView) => {
    setView(next);
    popRef.current?.scrollTo({ top: 0 });
  };
  const ref = useRef<HTMLSpanElement>(null);
  /** How tall the details may grow above the chip and stay under the top bar: past it, they scroll. */
  const [room, setRoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const fit = () => {
      const chip = ref.current?.getBoundingClientRect();
      if (!chip) return;
      const bar = document.querySelector('.appbar')?.getBoundingClientRect().bottom ?? 0;
      setRoom(Math.max(160, chip.top - 10 - bar - 8));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onPointer = (ev: PointerEvent) => {
      if (!ref.current?.contains(ev.target as Node)) setOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.stopPropagation();
      // A setting opened inside goes back to the save first.
      if (view !== 'details') showView('details');
      else setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, view]);
  return (
    <span className="savestatus" ref={ref}>
      <button
        type="button"
        className="savestatus__btn"
        title={`Your save: ${clockText(game.clock)}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (!open) trackAction('/action/save-details');
          setOpen(!open);
        }}
      >
        {(() => {
          const Icon = game.season && game.calendar === 'seasons' ? SEASON_ICON[game.season] : CalendarBlank;
          return <Icon aria-hidden="true" className={game.season ? `savestatus__season savestatus__season--${game.season.toLowerCase()}` : undefined} />;
        })()}
        {saveChipText(game)}
        <CaretUp className="savestatus__caret" weight="bold" aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={popRef}
          className="pop pop--save savestatus__pop"
          role="dialog"
          aria-label="Your save"
          style={room !== null ? { maxHeight: room } : undefined}
        >
          <SavePopupBody
            view={view}
            onView={showView}
            game={game}
            {...(onLimit ? { limit: limit ?? null, onLimit } : {})}
            {...(onCalendar ? { calendar: calendar ?? null, onCalendar } : {})}
            {...(onStageLengths ? { onStageLengths } : {})}
            {...(onRecap
              ? {
                  onRecap: () => {
                    setOpen(false);
                    onRecap();
                  },
                }
              : {})}
            {...(onStory
              ? {
                  onStory: () => {
                    setOpen(false);
                    onStory();
                  },
                }
              : {})}
          />
        </div>
      )}
    </span>
  );
}
