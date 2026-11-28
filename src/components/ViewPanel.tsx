import type { WhiteboardApi } from '../hooks/useWhiteboard.ts';
import { trackAction } from '../lib/analytics.ts';
import type { LinksView } from '../lib/family.ts';
import type { GenMode } from '../lib/generationView.ts';
import { Coins, Globe, House, ImageSquare, MagicWand, User } from '../icons.ts';
import { BarPanel } from './BarPanel.tsx';
import { ToggleRow } from './ToggleRow.tsx';
import { PARKED } from '../lib/parked.ts';

const LINKS: { view: LinksView; label: string; note: string }[] = [
  { view: 'all', label: 'All', note: 'Every parent, partner and sibling line' },
  { view: 'inside', label: 'In households', note: 'Lines between households hide' },
  { view: 'none', label: 'None', note: 'Only a highlighted family’s lines show' },
];
const GEN_ONE: { mode: GenMode; label: string; note: string }[] = [
  { mode: 'sims', label: 'Oldest sims', note: 'Sims your game had, living or passed away. Names only in the family tree sit above Gen 1.' },
  { mode: 'known', label: 'Oldest in the tree', note: 'The oldest ancestors on the board are Gen 1, family-tree names too.' },
];

/** One choice of a few, side by side: the one picked stands out white. */
function Choice<T extends string | null>({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onPick: (v: T) => void;
}) {
  return (
    <div className="seg seg--wide vw__seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value ?? 'none'}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className="seg__opt"
          onClick={() => o.value !== value && onPick(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * View, in the bar's panel like Highlight and Filters: how the cards are
 * arranged, which family lines show, the household and world boxes, and
 * what cards show. Choices apply at once. Boxes are greyed by generation,
 * where none are drawn.
 */
export function ViewPanel({ wb, onClose, onOrganise }: { wb: WhiteboardApi; onClose: () => void; onOrganise: () => void }) {
  const gen = wb.genView;
  const arrange = (mode: GenMode | null) => {
    trackAction(mode ? `/action/generations/${mode}` : '/action/generations/off');
    wb.setGenView(mode);
  };
  const links = LINKS.find((l) => l.view === wb.linksView) ?? LINKS[0]!;
  return (
    <BarPanel id="view" className="gpanel fpanel" title="View" description="How the board is arranged, and what it shows" onClose={onClose}>
      <h3 className="fpanel__title">Arrange</h3>
      <Choice
        label="Arrange the cards"
        value={gen ? 'gen' : 'board'}
        options={[
          { value: 'board', label: 'By household' },
          { value: 'gen', label: 'By generation' },
        ]}
        onPick={(v) => arrange(v === 'gen' ? 'sims' : null)}
      />
      {gen ? (
        <>
          <div className="vw__sub">
            <span className="vw__label" aria-hidden="true">
              Gen 1 is the
            </span>
            <Choice label="Gen 1 is the" value={gen} options={GEN_ONE.map((g) => ({ value: g.mode, label: g.label }))} onPick={(v) => arrange(v)} />
          </div>
          <p className="vw__note">{GEN_ONE.find((g) => g.mode === gen)!.note}</p>
        </>
      ) : (
        <div className="fpanel__list vw__after">
          <button type="button" className="fpanel__row" data-tip="Arranges households and worlds like the starter board" onClick={onOrganise}>
            <MagicWand aria-hidden="true" />
            <span className="fpanel__text">
              Organise the board
              <small>Like the starter board</small>
            </span>
          </button>
        </div>
      )}
      <h3 className="fpanel__title">Family links</h3>
      <Choice label="Family links" value={wb.linksView} options={LINKS.map((l) => ({ value: l.view, label: l.label }))} onPick={(v) => wb.setLinksView(v)} />
      <p className="vw__note">{links.note}</p>
      <h3 className="fpanel__title">
        Boxes
        {gen && <span className="vw__headnote">Only by household</span>}
      </h3>
      <div className="fpanel__list">
        <ToggleRow icon={House} label="Households" on={wb.show.groups} disabled={!!gen} onClick={() => wb.toggleShow('groups')} />
        <ToggleRow icon={Globe} label="Worlds" on={wb.show.worlds} disabled={!!gen} onClick={() => wb.toggleShow('worlds')} />
        {/* Beside each household's tag; its plan has it either way. */}
        <ToggleRow icon={Coins} label="Household funds" on={wb.show.funds} disabled={!!gen} onClick={() => wb.toggleShow('funds')} />
      </div>
      {/* Photos are parked: no photos or silhouettes to show. */}
      {!PARKED.photos && (
        <>
        <h3 className="fpanel__title">On cards</h3>
        <div className="fpanel__list">
          <ToggleRow
            icon={ImageSquare}
            label="Photos"
            note={wb.photoUrls.size ? `${wb.photoUrls.size} in this browser` : 'Add one in a sim’s editor'}
            on={wb.show.photos}
            onClick={() => wb.toggleShow('photos')}
          />
          {/* Only while photos show: in place of an infant's to a teen's photo. */}
          <ToggleRow
            icon={User}
            label="Silhouettes until young adult"
            note="Infants to teens, instead of a photo"
            on={wb.show.silhouettes && wb.show.photos}
            disabled={!wb.show.photos}
            onClick={() => wb.toggleShow('silhouettes')}
          />
        </div>
        </>
      )}
    </BarPanel>
  );
}
