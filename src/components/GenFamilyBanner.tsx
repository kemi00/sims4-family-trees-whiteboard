import { simName } from '../lib/connectionLog.ts';
import type { SimNode } from '../types/whiteboard.ts';

type Props = {
  /** Whose family tree is shown, and everyone in it. */
  id: string;
  ids: ReadonlySet<string>;
  byid: Record<string, SimNode>;
  /** How many generations its rows run. */
  generations: number;
  onShowAll: () => void;
  onDone: () => void;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Says whose family tree the board shows by generation, with everyone else
 * hidden, and brings everyone back.
 */
export function GenFamilyBanner({ id, ids, byid, generations, onShowAll, onDone }: Props) {
  const node = byid[id];
  return (
    <div className="bloodline-banner family-banner" role="status" onPointerDown={(e) => e.stopPropagation()}>
      <p>
        {node ? `${simName(node)}’s family` : 'One family'} by generation: <b>{plural(ids.size, 'sim')}</b> in{' '}
        <b>{plural(generations, 'generation')}</b>
        <span className="family-banner__roles">
          Their blood relatives and everyone who married in. The rest of the board is hidden.
        </span>
      </p>
      <button type="button" className="banner__alt" onClick={onShowAll}>
        Fit on screen
      </button>
      <button type="button" className="banner__end" onClick={onDone}>
        Show everyone
      </button>
    </div>
  );
}
