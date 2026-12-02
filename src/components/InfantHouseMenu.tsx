import { SheetGrabber } from './SheetGrabber.tsx';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CloseButton } from './CloseButton.tsx';
import { useFitMenuInStage } from '../hooks/useFitMenuInStage.ts';
import type { InfantChoices } from '../hooks/useWhiteboard.ts';
import { useLightDismiss } from '../hooks/useLightDismiss.ts';
import { sizeOfLimit } from '../lib/whereTheyLive.ts';
import { Crown, Warning } from '../icons.ts';
import { CountStepper, Prams } from './BabyCount.tsx';
import { Crest } from './Crest.tsx';
import { hasCrest } from '../lib/crests.ts';

type Props = InfantChoices & {
  left: number;
  top: number;
  onPick: (gid: string, sur: string, dynasty: string | null | undefined, count: number) => void;
  onCancel: () => void;
};

/**
 * A couple's new baby, or several, when there is something to settle
 * first: where they live, when the parents live apart; which last name
 * they take, when theirs differ; and which dynasty they join, when the
 * parents are in two (the game asks that at birth), or none. Asked once
 * for every baby: the count (from the ＋ menu) can change here too, and
 * each home says how many will live there with them, amber past the
 * household limit. One question: a click on an answer plans them. More:
 * pick one of each, then "Plan". Nothing here changes size as the count
 * does: the questions say "they" for any number.
 */
export function InfantHouseMenu({ left, top, title, homes, surnames, surFor, dynasties, count: asked, limit, onPick, onCancel }: Props) {
  const { compact, ref, style, sheet } = useFitMenuInStage(left, top);
  useLightDismiss(ref, onCancel);
  const firstRef = useRef<HTMLButtonElement>(null);
  const askHome = homes.length > 1;
  const askSur = surnames.length > 1;
  const askDyn = dynasties.length > 1;
  /** More than one question: each is picked, then "Plan the baby". */
  const both = [askHome, askSur, askDyn].filter(Boolean).length > 1;
  const [gid, setGid] = useState<string | null>(askHome ? null : (homes[0]?.gid ?? null));
  const [sur, setSur] = useState<string | null>(null);
  /** The dynasty picked ('' for none), null till one is. */
  const [dyn, setDyn] = useState<string | null>(null);
  const [count, setCount] = useState(asked);
  useEffect(() => {
    // A frame later: the menu is hidden while it measures where it fits.
    const f = requestAnimationFrame(() => firstRef.current?.focus());
    return () => cancelAnimationFrame(f);
  }, []);
  const close = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    // Esc closes this menu, not the panel or selection behind it.
    e.stopPropagation();
    onCancel();
  };
  const pickHome = (g: string) => (both ? setGid(g) : onPick(g, surFor[g] ?? '', undefined, count));
  const pickSur = (s: string) => (both ? setSur(s) : onPick(homes[0]!.gid, s, undefined, count));
  const pickDyn = (k: string) => (both ? setDyn(k) : onPick(homes[0]!.gid, surFor[homes[0]!.gid] ?? '', k, count));
  const ready = (!askHome || !!gid) && (!askSur || !!sur) && (!askDyn || dyn !== null);
  return (
    <div
      ref={ref}
      id="menu"
      className={compact ? 'menu menu--sheet pmenu' : 'menu pmenu'}
      role="dialog"
      aria-label={title}
      style={style}
      onKeyDown={close}
    >
      <SheetGrabber sheet={sheet} what="the menu" />
      <div className="pmenu__head">
        <b>{title}</b>
        <CloseButton label="Close" onClick={onCancel} />
      </div>
      <div className="babycount">
        <Prams count={count} />
        <CountStepper count={count} onChange={setCount} what="babies" />
      </div>
      {askHome && (
        <div role={both ? 'radiogroup' : 'group'} aria-label="Where will they live?">
          <p className="pmenu__ask">Where will they live?</p>
          {homes.map((h, i) => {
            const after = h.size === undefined ? null : h.size + count;
            const over = after !== null && limit !== null && after > limit;
            return (
              <button
                key={h.gid}
                ref={i === 0 ? firstRef : undefined}
                type="button"
                className="cmenu__pick cmenu__pick--row"
                {...(both ? { role: 'radio', 'aria-checked': gid === h.gid } : {})}
                onClick={() => pickHome(h.gid)}
              >
                {/* The world's picture, the neighbourhood's icon on its corner, as the game's map shows them. */}
                <span className="cmenu__lead" aria-hidden="true">
                  {h.worldIcon ? <img className="cmenu__world" src={h.worldIcon} alt="" width={32} height={32} /> : <span className="cmenu__blank" />}
                  {h.nbIcon && <img className="cmenu__nb" src={h.nbIcon} alt="" width={18} height={18} />}
                </span>
                <span className="cmenu__text">
                  <span className="cmenu__title">{h.title}</span>
                  <span className="cmenu__sub">{h.sub}</span>
                </span>
                {after !== null && (
                  <span
                    className={over ? 'cmenu__size cmenu__size--over' : 'cmenu__size'}
                    data-tip={
                      over
                        ? `With them, ${after} would live there: past your household limit of ${limit}`
                        : `With them, ${after} would live there`
                    }
                  >
                    {over && <Warning aria-hidden="true" weight="fill" />}
                    {sizeOfLimit(after, limit)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      {askSur && (
        <div role={both ? 'radiogroup' : 'group'} aria-label="Which last name will they have?">
          <p className="pmenu__ask">Which last name will they have?</p>
          {surnames.map((s, i) => (
            <button
              key={s.sur}
              ref={i === 0 && !askHome ? firstRef : undefined}
              type="button"
              className="cmenu__pick"
              {...(both ? { role: 'radio', 'aria-checked': sur === s.sur } : {})}
              onClick={() => pickSur(s.sur)}
            >
              <span className="cmenu__title">{s.sur}</span>
              <span className="cmenu__sub">{s.sub}</span>
            </button>
          ))}
        </div>
      )}
      {askDyn && (
        <div role={both ? 'radiogroup' : 'group'} aria-label="Which dynasty will they join?">
          <p className="pmenu__ask">Which dynasty will they join?</p>
          {dynasties.map((d, i) => (
            <button
              key={d.key || 'none'}
              ref={i === 0 && !askHome && !askSur ? firstRef : undefined}
              type="button"
              className="cmenu__pick cmenu__pick--row"
              {...(both ? { role: 'radio', 'aria-checked': dyn === d.key } : {})}
              onClick={() => pickDyn(d.key)}
            >
              {/* The dynasty's crest from the save; a crown when the board can't draw it; an empty ring for none. */}
              <span className="cmenu__lead" aria-hidden="true">
                {!d.key ? (
                  <span className="cmenu__blank" />
                ) : hasCrest(d.crest) ? (
                  <Crest crest={d.crest} size={32} />
                ) : (
                  <span className="cmenu__crown">
                    <Crown weight="fill" />
                  </span>
                )}
              </span>
              <span className="cmenu__text">
                <span className="cmenu__title">{d.title}</span>
                <span className="cmenu__sub">{d.sub}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {both && (
        <button
          type="button"
          className="pmenu__move pmenu__move--first"
          disabled={!ready}
          onClick={() => {
            const g = gid ?? homes[0]?.gid;
            if (!ready || !g) return;
            onPick(g, sur ?? surFor[g] ?? '', dyn, count);
          }}
        >
          {count === 1 ? 'Plan the baby' : `Plan ${count} babies`}
        </button>
      )}
      <p className="pmenu__hint">Every baby gets these answers, planned until a save shows them. Change one later in their editor.</p>
    </div>
  );
}
