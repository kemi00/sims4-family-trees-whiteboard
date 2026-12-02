import { Info } from '../icons.ts';
import { CloseButton } from './CloseButton.tsx';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePanelSheet } from '../hooks/usePanelSheet.ts';
import { useSheet } from '../hooks/useSheet.ts';
import { SheetGrabber } from './SheetGrabber.tsx';

/** localStorage key, set once the first-visit Getting around card is dismissed. */
export const NAV_INTRO_SEEN_KEY = 'sims4-family-trees:nav-intro-seen:v2';

function navIntroSeen(): boolean {
  try {
    return localStorage.getItem(NAV_INTRO_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

function markNavIntroSeen(): void {
  try {
    localStorage.setItem(NAV_INTRO_SEEN_KEY, '1');
  } catch {
    // No storage (private window, blocked site data): it shows again next load.
  }
}

/**
 * How to move around the board, by what you want to do. Shown on a first
 * visit and in Quick tips. Phones and tablets get their own gestures.
 */
function NavTips() {
  const touch = window.matchMedia?.('(pointer: coarse)').matches;
  if (touch) {
    return (
      <dl className="navtips">
        <dt>Move around</dt>
        <dd>Drag the board. In Select, drag with two fingers.</dd>
        <dt>Zoom</dt>
        <dd>Pinch.</dd>
        <dt>Edit</dt>
        <dd>Tap a Sim's ⠇, or long-press the Sim.</dd>
        <dt>Delete</dt>
        <dd>
          A Sim: <b>Delete</b> at the foot of its editor. A link: tap it, then{' '}
          <b>Delete link</b>, or take it off on the editor’s Family tab.
          Several Sims: turn on <b>Select</b>, tap them, then <b>Delete</b>.
        </dd>
      </dl>
    );
  }
  return (
    <dl className="navtips">
      <dt>Move around</dt>
      <dd>Drag an empty spot on the board.</dd>
      <dt>Zoom</dt>
      <dd>Scroll, or pinch on a trackpad.</dd>
      <dt>Move a Sim</dt>
      <dd>Drag the Sim.</dd>
      <dt>Select several</dt>
      <dd>
        Drag a box while holding <kbd>Shift</kbd>, or turn on <b>Select</b>.
        <kbd>Shift</kbd>-click a Sim to add or remove them.
      </dd>
      <dt>Move Sims to a household</dt>
      <dd>
        Select them, then choose <b>Move to household…</b> in the bar that
        appears.
      </dd>
      <dt>Delete</dt>
      <dd>
        Select Sims or a link and press <kbd>Delete</kbd>, or use <b>Delete</b>{' '}
        in the bar, the Sim’s editor or the link’s card. A Sim’s links are
        listed on the editor’s Family tab. Undo takes it back.
      </dd>
      <dt>Move around in Select</dt>
      <dd>
        Hold <kbd>Space</kbd> and drag. This also works when you start on a
        Sim.
      </dd>
    </dl>
  );
}

type Props = {
  /**
   * Nothing else is asking for attention (no update notes or import dialog
   * open): a first visit may show the Getting around card now.
   */
  introReady?: boolean;
  /** Where the tips button goes (the board panel's head); in place when absent. */
  iconSlot?: HTMLElement | null;
};

/**
 * Quick tips behind the ⓘ button. On a first visit it opens by itself as a
 * short Getting around card, without taking focus. Like every popup, a press
 * outside it closes it; the tips stay under ⓘ.
 */
export function Hint({ introReady = false, iconSlot }: Props) {
  const [open, setOpen] = useState<false | 'tips' | 'intro'>(false);
  const sheet = usePanelSheet();
  const hintRef = useRef<HTMLDivElement>(null);
  const drawer = useSheet(hintRef, { enabled: sheet && !!open, head: '.hint__head', bind: open });
  const iconRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const wasOpen = useRef(false);
  const introShown = useRef(false);

  useEffect(() => {
    if (!introReady || introShown.current || navIntroSeen()) return;
    introShown.current = true;
    setOpen((o) => o || 'intro');
  }, [introReady]);

  const close = () => {
    markNavIntroSeen();
    setOpen(false);
  };

  useEffect(() => {
    if (!open) {
      if (wasOpen.current) iconRef.current?.focus();
      wasOpen.current = false;
      return;
    }
    wasOpen.current = true;
    if (open === 'tips') closeRef.current?.focus();

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        markNavIntroSeen();
        setOpen(false);
      }
    };
    // A press outside closes it, as it does every popup; the tips stay under ⓘ.
    const onPointer = (ev: PointerEvent) => {
      if (hintRef.current?.contains(ev.target as Node)) return;
      // The tips button toggles them itself.
      if (iconRef.current?.contains(ev.target as Node)) return;
      // A drawer on a narrow screen folds to its bar instead (useSheet).
      if (hintRef.current?.hasAttribute('data-detent')) return;
      markNavIntroSeen();
      setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
    };
  }, [open]);

  // The tips button stays where it is while the tips are open, and closes them.
  const iconButton = (
    <button
      ref={iconRef}
      id="hintIcon"
      type="button"
      title="Quick tips"
      aria-label="Quick tips"
      aria-expanded={!!open}
      aria-haspopup="dialog"
      style={{ display: 'flex' }}
      onClick={(e) => {
        e.stopPropagation();
        markNavIntroSeen();
        setOpen(open ? false : 'tips');
      }}
    >
      <Info aria-hidden="true" />
    </button>
  );
  const icon = iconSlot ? createPortal(iconButton, iconSlot) : iconButton;

  if (open === 'intro') {
    return (
      <>
        {icon}
        <div
          id="hint"
          ref={hintRef}
          className={sheet ? 'hint hint--sheet hint--intro' : 'hint hint--intro'}
          role="dialog"
          aria-labelledby={titleId}
        >
          <SheetGrabber sheet={drawer} what="Getting around" />
          <div className="hint__head">
            <b id={titleId}>Getting around</b>
            <CloseButton ref={closeRef} id="hintClose" label="Close Getting around" onClick={close} />
          </div>
          <NavTips />
          <p className="hint__again">
            These stay in <b>Quick tips</b>, under the <Info aria-hidden="true" /> button.
          </p>
          <div className="hint__actions">
            <button
              type="button"
              onClick={() => {
                markNavIntroSeen();
                setOpen('tips');
              }}
            >
              All tips
            </button>
            <button type="button" className="hint__ok" onClick={close}>
              Got it
            </button>
          </div>
        </div>
      </>
    );
  }

  if (!open) return icon;

  return (
    <>
      {icon}
      <div
        id="hint"
        ref={hintRef}
        className={sheet ? 'hint hint--sheet' : 'hint'}
        role="dialog"
        // A drawer leaves the board in use beside it: modal only as a card.
        aria-modal={drawer.on ? undefined : 'true'}
        aria-labelledby={titleId}
      >
        <SheetGrabber sheet={drawer} what="Quick tips" />
        <div className="hint__head">
          <b id={titleId}>Quick tips</b>
          <CloseButton ref={closeRef} id="hintClose" label="Close tips" onClick={() => setOpen(false)} />
        </div>

        <div className="hint__legend" aria-label="Link colors">
          <span className="hint__chip hint__chip--planned">
            <i aria-hidden="true" />
            Purple = planned link
          </span>
          <span className="hint__chip hint__chip--save">
            <i aria-hidden="true" />
            Gray = in your game save
          </span>
        </div>

        <section className="hint__section">
          <h3 className="hint__heading">Getting around</h3>
          <NavTips />
        </section>

        <section className="hint__section">
          <h3 className="hint__heading">Link Sims</h3>
          <p className="hint__body">
            Tap <b>Connect</b>, then two Sims, and pick Marriage, Romance,
            Divorced, Parent → Child, or Sibling, or a secret: secret lovers or
            a secret parent. Drag the board between the two taps to reach a Sim
            far away. Links you draw stay purple until they also show up in a
            game save.
            <span className="hint__platform">
              {' '}
              On a phone, two-finger drag pans while Connect is on.
            </span>
          </p>
        </section>

        <section className="hint__section">
          <h3 className="hint__heading">Add children</h3>
          <p className="hint__body">
            Tap a couple’s ring or heart on the board, then <b>+</b>, to add a
            baby. For a baby of one Sim, tap them, then the <b>+</b> under their
            card; pick the <b>Other parent</b> there for two Sims who aren’t a
            couple. Or tap a ring/heart link, then a Sim, to make that Sim the
            child of both partners. In Connect, <b>A child together</b> plans a
            new baby of any two Sims, or makes a Sim on the board their child.
          </p>
        </section>

        <section className="hint__section">
          <h3 className="hint__heading">Add and age Sims</h3>
          <p className="hint__body">
            On a household label, <b>+</b> adds a new Sim to that household.{' '}
            <b>Age up</b> advances everyone one life stage
            (Infant → … → Elder → Deceased). Pets and Sims who are already
            deceased stay put. To age one Sim only, open <b>Edit</b> and change
            their age.
          </p>
        </section>

        <section className="hint__section">
          <h3 className="hint__heading">Edit a sim</h3>
          <p className="hint__body">
            Click a Sim's ⠇, or double-click the Sim, to edit it or move it
            to another household. On a phone, tap ⠇ or long-press the Sim.
          </p>
        </section>

        <section className="hint__section">
          <h3 className="hint__heading">Download and upload</h3>
          <p className="hint__body">
            Open the <b>⋮</b> menu: <b>Download the board</b> keeps a copy of it,{' '}
            <b>Upload a board</b> brings back one you downloaded, and <b>Upload your save</b>{' '}
            brings Sims in from your Sims 4 game file without wiping links you
            already drew. Your save is read in your browser and never sent anywhere.
          </p>
        </section>

        <details className="hint__more">
          <summary>More tips</summary>
          <ul className="hint__more-list">
            <li>
              <b>Undo</b> (Ctrl/⌘ Z) reverses the last add, link, move, age-up,
              edit, or delete. Its tip names the change it will take back;
              <b>Redo</b> (Ctrl/⌘ Shift Z) puts it back.
            </li>
            <li>
              <b>Organise</b> lays the whole board out like the starter one:
              worlds in columns by how many households and sims they have, each
              household packed tight, with its pets and horses in a lane of their
              own at its right. Undo puts everything back.
            </li>
            <li>
              The corner <b>map</b> shows the whole board. Click or drag it to
              pan; scroll on it to zoom.
            </li>
            <li>
              The <b>family links</b> button (the tree) shows all links, only
              those inside households, or none. Its <b>Highlight a sim's
              family</b> lights up whoever you select, with how many and in how
              many households. <b>Close</b> family is partners, parents, children
              and siblings; <b>Extended</b> adds grandparents, grandchildren,
              aunts, uncles, first cousins and step-family.
            </li>
            <li>
              Select a Sim, then <b>Filters → Bloodline</b>, to dim everyone
              outside their line: their <b>Children</b>, all their
              <b> Descendants</b>, or <b>Ancestors too</b>, picked on the banner.
              Its <b>List</b> goes generation by generation. Use <b>Clear</b>
              on the banner (or Esc) to end it.
            </li>
            <li>
              <b>By generation</b>, select a Sim to see what everyone is to
              them: a tab on each relative's card says <b>Mother</b>,
              <b> Great-aunt</b> or <b>Mortimer’s aunt</b>, and its tip says
              how. A dot marks family the game counts, a hollow dot family on
              the board only.
            </li>
            <li>
              <b>Log</b> lists planned (purple) links and links confirmed by a
              game save (gray).
            </li>
          </ul>
        </details>
      </div>
    </>
  );
}
