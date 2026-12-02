import type { Ref } from 'react';
import { MAX_BABIES } from '../lib/constants.ts';
import { BabyCarriage, Minus, PawPrint, Plus } from '../icons.ts';

/**
 * How many babies, as a row of prams (paw prints for young animals): one
 * for each, in a strip that keeps its height and room from the first, so
 * nothing around it moves as the count changes.
 */
export function Prams({ count, pet = false }: { count: number; pet?: boolean }) {
  const Icon = pet ? PawPrint : BabyCarriage;
  return (
    <span className="prams" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <Icon key={i} weight="fill" />
      ))}
    </span>
  );
}

/**
 * − n ＋: how many babies, 1 to MAX_BABIES, on two rounded squares (the
 * user's pick over circles and a capsule). Its width never changes, so the
 * buttons stay under the pointer while you count.
 */
export function CountStepper({ count, onChange, what }: { count: number; onChange: (count: number) => void; what: string }) {
  return (
    <span className="countstep" role="group" aria-label={`How many ${what}`}>
      <button type="button" aria-label="One fewer" disabled={count <= 1} onClick={() => onChange(Math.max(1, count - 1))}>
        <Minus aria-hidden="true" weight="bold" />
      </button>
      <span className="countstep__n" aria-live="polite">
        {count}
      </span>
      <button type="button" aria-label="One more" disabled={count >= MAX_BABIES} onClick={() => onChange(Math.min(MAX_BABIES, count + 1))}>
        <Plus aria-hidden="true" weight="bold" />
      </button>
    </span>
  );
}

/**
 * The ＋ menus' New baby: one click plans them, the count beside it plans
 * several of the same parents at once ("New babies", a pram each). The row
 * keeps its size whatever the count.
 */
export function NewBabyRow({
  count,
  onCount,
  onPlan,
  young = 'baby',
  youngs = 'babies',
  pet = false,
  firstRef,
}: {
  count: number;
  onCount: (count: number) => void;
  onPlan: () => void;
  /** "baby", or a young animal's word: "kitten". */
  young?: string;
  /** The same, for several: "babies", "kittens". */
  youngs?: string;
  pet?: boolean;
  firstRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <div className="babynew">
      <button ref={firstRef} type="button" className="babynew__go" onClick={onPlan}>
        <span className="babynew__title">
          <Plus aria-hidden="true" weight="bold" />
          {count === 1 ? `New ${young}` : `New ${youngs}`}
        </span>
        <Prams count={count} pet={pet} />
      </button>
      <CountStepper count={count} onChange={onCount} what={youngs} />
    </div>
  );
}
