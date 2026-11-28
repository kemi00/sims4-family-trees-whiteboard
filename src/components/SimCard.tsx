import { Fragment } from 'react';
import { Prohibit } from '../icons.ts';
import { simCardLines, type SimCardOptions } from '../lib/simCard.ts';
import type { SimNode } from '../types/whiteboard.ts';

type Props = SimCardOptions & {
  sim: SimNode;
  /** When they're grown for the plan being made, in grey: a date, not a problem ("Young Adult in 10 days of playing the Goth household"). */
  when?: string | null;
};

/**
 * One sim in any list, the same everywhere (Possible partners, the ♥ and
 * adoption menus, a highlight's list, Move in): their dynasty role's mark
 * and name; what they are and where they live; then what to weigh, in
 * amber, with "at risk" after a dynasty that could die out, set apart and
 * explained on hover as on the board. Only the inside of the card: each
 * list wraps it in its own `button.simcard` in a `ul.simcards`.
 */
export function SimCard({ sim, when, ...opts }: Props) {
  const { mark, name, meta, flags, riskTitle } = simCardLines(sim, opts);
  return (
    <>
      <span className="simcard__name">
        <span>
          {mark ? `${mark} ` : ''}
          {name}
        </span>
        {opts.forbidden && (
          <span className="simcard__no" role="img" aria-label={opts.forbidden} data-tip={opts.forbidden}>
            <Prohibit weight="bold" aria-hidden="true" />
          </span>
        )}
      </span>
      <span className="simcard__meta">{meta}</span>
      {flags.length > 0 && (
        <span className="simcard__flags" title={riskTitle}>
          {flags.map((f, i) => (
            <Fragment key={i}>
              {i > 0 && ' · '}
              {f.risk ? <span className="simcard__risk">{f.text}</span> : f.text}
            </Fragment>
          ))}
        </span>
      )}
      {when && <span className="simcard__when">{when}</span>}
    </>
  );
}

