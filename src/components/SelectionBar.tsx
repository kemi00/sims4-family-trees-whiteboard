import { useEffect, useState, type ReactNode } from 'react';
import { CloseButton } from './CloseButton.tsx';
import { commonWorld } from '../lib/householdMove.ts';
import { cardName } from '../lib/plan.ts';
import type { LotCatalog } from '../lib/places.ts';
import { Tag, Trash } from '../icons.ts';
import type { Group, SimNode, World } from '../types/whiteboard.ts';
import { HouseholdMoveForm } from './HouseholdMoveForm.tsx';

type Props = {
  /** The sims a move would take: the ones picked, or everyone in the picked households. */
  sims: SimNode[];
  /** Set when whole households were picked: how many. */
  households?: number;
  /** Select is on: a plain click picks sims, not just Shift-click. */
  selectMode: boolean;
  worlds: World[];
  groups: Group[];
  nodes: SimNode[];
  lotCatalog: LotCatalog;
  onMove: (world: string, houseGid: string, newName: string) => void;
  onClear: () => void;
  /** Set when one household is picked: open its plan. */
  onPlan?: () => void;
  /** Take the picked sims off the board (also the Delete key). */
  onDelete?: () => void;
  /** The label picker for the picked sims (BulkLabels), shown under the bar; unset when no sim can take a label. */
  labels?: (onClose: () => void) => ReactNode;
};

const NAMES_SHOWN = 3;

/** "Bella Goth, Planned (3) Capp and 2 more", as their cards name them. */
function namesOf(sims: SimNode[]): string {
  const names = sims.map((n) => cardName(n));
  if (names.length <= NAMES_SHOWN) {
    return names.length < 2
      ? (names[0] ?? '')
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  }
  return `${names.slice(0, NAMES_SHOWN - 1).join(', ')} and ${names.length - NAMES_SHOWN + 1} more`;
}

/**
 * What is selected, and what can be done with it, in one place: who the
 * selection holds, by name, so a stray pick shows before anything moves;
 * then the move itself, opened from here and closed again once it is done.
 */
export function SelectionBar({
  sims,
  households,
  selectMode,
  worlds,
  groups,
  nodes,
  lotCatalog,
  onMove,
  onClear,
  onPlan,
  onDelete,
  labels,
}: Props) {
  /** The one form open under the bar: the move, or the labels. */
  const [form, setForm] = useState<null | 'move' | 'labels'>(null);
  const open = form === 'move';
  const setOpen = (on: boolean | ((was: boolean) => boolean)) => setForm((f) => ((typeof on === 'function' ? on(f === 'move') : on) ? 'move' : f === 'move' ? null : f));
  const count = sims.length;
  // A touch screen taps, in the tip's words.
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const key = sims.map((n) => n.id).join(',');
  // A different pick starts with the forms closed; labelling keeps its picker
  // open, as the same sims stay picked.
  useEffect(() => setForm((f) => (f === 'labels' ? f : null)), [key]);
  if (!count) return null;

  const gids = new Set(sims.map((n) => n.gid));
  const home = gids.size === 1 ? [...gids][0] : undefined;
  const who = count === 1 ? sims[0]!.first || 'this sim' : `${count} sims`;

  return (
    <div
      className="selbar"
      role="region"
      aria-label="Selected sims"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="selbar__row">
        <p className="selbar__what">
          {households ? (
            <>
              <b>
                {households} household{households === 1 ? '' : 's'}
              </b>{' '}
              selected, {count} sim{count === 1 ? '' : 's'}
            </>
          ) : (
            <>
              <b>
                {count} sim{count === 1 ? '' : 's'}
              </b>{' '}
              selected: {namesOf(sims)}
            </>
          )}
        </p>
        {onPlan && (
          <button type="button" className="selbar__alt" onClick={onPlan}>
            See its plan
          </button>
        )}
        {labels && (
          <button
            type="button"
            className="selbar__alt selbar__label"
            aria-expanded={form === 'labels'}
            aria-controls="selLabels"
            onClick={() => setForm((f) => (f === 'labels' ? null : 'labels'))}
          >
            <Tag aria-hidden="true" />
            <span>Label</span>
          </button>
        )}
        <button
          type="button"
          className="selbar__go"
          aria-expanded={open}
          aria-controls="selMove"
          onClick={() => setOpen((o) => !o)}
        >
          Move to household…
        </button>
        {onDelete && (
          <button
            type="button"
            className="selbar__del"
            aria-label={count === 1 ? `Delete ${who} from the board` : `Delete the ${count} selected sims from the board`}
            title={`${count === 1 ? `Delete ${who}` : `Delete these ${count} sims`} from the board (Delete key). Undo takes it back.`}
            onClick={onDelete}
          >
            <Trash aria-hidden="true" />
            <span>Delete</span>
          </button>
        )}
        <CloseButton label="Clear the selection" title="Clear the selection (Esc)" onClick={onClear} />
      </div>
      {open && (
        <div id="selMove" className="selbar__form">
          <HouseholdMoveForm
            idPrefix="selMove"
            worlds={worlds}
            groups={groups}
            nodes={nodes}
            lotCatalog={lotCatalog}
            initialWorld={commonWorld(sims, worlds)}
            exclude={home}
            submitLabel={`Move ${who} here`}
            suggestedName={sims[0]?.sur}
            onMove={(world, house, name) => {
              onMove(world, house, name);
              setOpen(false);
            }}
          />
        </div>
      )}
      {form === 'labels' && labels && (
        <div id="selLabels" className="selbar__form selbar__labels">
          {labels(() => setForm(null))}
        </div>
      )}
      {!form && !households && (
        <p className="selbar__tip">
          {touch
            ? 'Tap a sim to add or remove them. Drag the selected cards to move them.'
            : `${selectMode ? 'Click' : 'Shift-click'} a sim to add or remove them. Drag the selected cards to move them.`}
        </p>
      )}
    </div>
  );
}
