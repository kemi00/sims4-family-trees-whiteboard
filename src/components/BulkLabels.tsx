import { useMemo } from 'react';
import type { WhiteboardApi } from '../hooks/useWhiteboard.ts';
import { markerCounts } from '../lib/markers.ts';
import { isPet } from '../lib/utils.ts';
import type { SimNode } from '../types/whiteboard.ts';
import { LabelPicker } from './LabelPicker.tsx';

const simsWord = (n: number) => (n === 1 ? '1 sim' : `${n} sims`);

/**
 * The label picker for many sims on the board: the ones selected, or
 * everyone in a highlight's list. Pets take no labels, so they are left out
 * and said so. Each label given or taken off is one undo step, and the board
 * says what changed ("Gave Outlaw to 3 more sims; 2 had it already").
 */
export function BulkLabels({ wb, sims, title, onClose }: { wb: WhiteboardApi; sims: readonly SimNode[]; title: (n: number) => string; onClose: () => void }) {
  const targets = sims.filter((n) => !isPet(n));
  const pets = sims.length - targets.length;
  const counts = useMemo(() => markerCounts(wb.nodes), [wb.nodes]);
  return (
    <LabelPicker
      title={title(targets.length)}
      {...(pets ? { note: `${pets === 1 ? '1 pet is' : `${pets} pets are`} left out: labels are for sims.` } : {})}
      sims={targets}
      defs={wb.markers}
      counts={counts}
      onClose={onClose}
      onSet={(d, on, isNew) => {
        const change = isNew ? targets : targets.filter((n) => !!n.markers?.includes(d.id) !== on);
        if (!change.length) return;
        const n = change.length;
        wb.setSimsMarker(
          change.map((x) => x.id),
          d.id,
          on,
          on ? `Label ${simsWord(n)} ${d.label}` : `Take ${d.label} off ${simsWord(n)}`,
          isNew ? d : undefined,
        );
        const had = targets.length - n;
        wb.flashStatus(
          !on ? `Took ${d.label} off ${simsWord(n)}` : had > 0 ? `Gave ${d.label} to ${n} more; ${had} had it already` : `Labelled ${simsWord(n)} ${d.label}`,
        );
      }}
    />
  );
}
