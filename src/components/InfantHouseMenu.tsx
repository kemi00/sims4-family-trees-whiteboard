import { SheetGrabber } from './SheetGrabber.tsx';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CloseButton } from './CloseButton.tsx';
import { useFitMenuInStage } from '../hooks/useFitMenuInStage.ts';
import type { InfantChoices } from '../hooks/useWhiteboard.ts';
import { useLightDismiss } from '../hooks/useLightDismiss.ts';

type Props = InfantChoices & {
  left: number;
  top: number;
  onPick: (gid: string, sur: string, dynasty?: string | null) => void;
  onCancel: () => void;
};

/**
 * A couple's new baby, when there is something to settle first: where it
 * lives, when the parents live apart; which last name it takes, when
 * theirs differ; and which dynasty it joins, when they are in two (the
 * game asks that at birth), or none. One question: a click on an answer
 * plans the baby. More: pick one of each, then "Plan the baby".
 */
export function InfantHouseMenu({ left, top, title, homes, surnames, surFor, dynasties, onPick, onCancel }: Props) {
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
  const pickHome = (g: string) => (both ? setGid(g) : onPick(g, surFor[g] ?? ''));
  const pickSur = (s: string) => (both ? setSur(s) : onPick(homes[0]!.gid, s));
  const pickDyn = (k: string) => (both ? setDyn(k) : onPick(homes[0]!.gid, surFor[homes[0]!.gid] ?? '', k));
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
      {askHome && (
        <div role={both ? 'radiogroup' : 'group'} aria-label="Where will the baby live?">
          <p className="pmenu__ask">Where will the baby live?</p>
          {homes.map((h, i) => (
            <button
              key={h.gid}
              ref={i === 0 ? firstRef : undefined}
              type="button"
              className="cmenu__pick"
              {...(both ? { role: 'radio', 'aria-checked': gid === h.gid } : {})}
              onClick={() => pickHome(h.gid)}
            >
              <span className="cmenu__title">{h.title}</span>
              <span className="cmenu__sub">{h.sub}</span>
            </button>
          ))}
        </div>
      )}
      {askSur && (
        <div role={both ? 'radiogroup' : 'group'} aria-label="Which last name will the baby have?">
          <p className="pmenu__ask">Which last name will the baby have?</p>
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
        <div role={both ? 'radiogroup' : 'group'} aria-label="Which dynasty will the baby join?">
          <p className="pmenu__ask">Which dynasty will the baby join?</p>
          {dynasties.map((d, i) => (
            <button
              key={d.key || 'none'}
              ref={i === 0 && !askHome && !askSur ? firstRef : undefined}
              type="button"
              className="cmenu__pick"
              {...(both ? { role: 'radio', 'aria-checked': dyn === d.key } : {})}
              onClick={() => pickDyn(d.key)}
            >
              <span className="cmenu__title">{d.title}</span>
              <span className="cmenu__sub">{d.sub}</span>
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
            onPick(g, sur ?? surFor[g] ?? '', dyn);
          }}
        >
          Plan the baby
        </button>
      )}
      <p className="pmenu__hint">The baby is part of your plan until a save shows them.</p>
    </div>
  );
}
