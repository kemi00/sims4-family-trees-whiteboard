import type { CSSProperties, Ref } from 'react';
import type { WhiteboardApi } from '../hooks/useWhiteboard.ts';
import { trackAction } from '../lib/analytics.ts';
import type { LinksView } from '../lib/family.ts';
import type { GenMode } from '../lib/generationView.ts';
import { Coins, Globe, House, ImageSquare, MagicWand, User, type Icon } from '../icons.ts';

const LINKS: { view: LinksView; label: string; note: string }[] = [
  { view: 'all', label: 'All', note: 'Every parent, partner and sibling line' },
  { view: 'inside', label: 'In households', note: 'Lines between households hide' },
  { view: 'none', label: 'None', note: 'Only a highlighted family’s lines show' },
];
const GEN_ONE: { mode: GenMode; label: string; note: string }[] = [
  { mode: 'living', label: 'Oldest living', note: 'Ancestors who passed away sit above Gen 1' },
  { mode: 'known', label: 'Oldest known', note: 'The oldest ancestors on the board are Gen 1' },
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

/** Something the board shows or hides: its name, a word on it, and a switch. */
function Switch({ icon: Glyph, label, note, on, disabled, onClick }: { icon: Icon; label: string; note?: string; on: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} className="vw__row" onClick={onClick}>
      <Glyph aria-hidden="true" />
      <span className="vw__text">
        {label}
        {note && <small>{note}</small>}
      </span>
      <span className="vw__switch" aria-hidden="true" />
    </button>
  );
}

/**
 * The View menu: how the cards are arranged, which family lines show, the
 * household and world boxes, and what cards show. Choices apply at once and
 * the menu stays open; a press outside or Esc closes it. Boxes are greyed by
 * generation, where no boxes are drawn.
 */
export function ViewMenu({
  wb,
  fromTabs,
  style,
  onOrganise,
  ref,
}: {
  wb: WhiteboardApi;
  /** Opened from a phone's tabs: a sheet over them. */
  fromTabs: boolean;
  style?: CSSProperties;
  onOrganise: () => void;
  ref?: Ref<HTMLDivElement>;
}) {
  const gen = wb.genView;
  const arrange = (mode: GenMode | null) => {
    trackAction(mode ? `/action/generations/${mode}` : '/action/generations/off');
    wb.setGenView(mode);
  };
  const links = LINKS.find((l) => l.view === wb.linksView) ?? LINKS[0]!;
  return (
    <div ref={ref} className={fromTabs ? 'pop pop--view pop--fromtabs' : 'pop pop--view'} role="dialog" aria-label="View" style={fromTabs ? undefined : style}>
      <section className="vw__sec" aria-labelledby="vw-arrange">
        <h3 id="vw-arrange" className="pop__head">
          Arrange
        </h3>
        <Choice
          label="Arrange the cards"
          value={gen ? 'gen' : 'board'}
          options={[
            { value: 'board', label: 'By household' },
            { value: 'gen', label: 'By generation' },
          ]}
          onPick={(v) => arrange(v === 'gen' ? 'living' : null)}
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
          <button type="button" className="vw__row vw__row--action" data-tip="Arranges households and worlds like the starter board" onClick={onOrganise}>
            <MagicWand aria-hidden="true" />
            <span className="vw__text">Organise the board</span>
          </button>
        )}
      </section>
      <section className="vw__sec" aria-labelledby="vw-links">
        <h3 id="vw-links" className="pop__head">
          Family links
        </h3>
        <Choice label="Family links" value={wb.linksView} options={LINKS.map((l) => ({ value: l.view, label: l.label }))} onPick={(v) => wb.setLinksView(v)} />
        <p className="vw__note">{links.note}</p>
      </section>
      <section className="vw__sec" aria-labelledby="vw-boxes">
        <h3 id="vw-boxes" className="pop__head">
          Boxes
          {gen && <span className="vw__headnote">Only by household</span>}
        </h3>
        <Switch icon={House} label="Households" on={wb.show.groups} disabled={!!gen} onClick={() => wb.toggleShow('groups')} />
        <Switch icon={Globe} label="Worlds" on={wb.show.worlds} disabled={!!gen} onClick={() => wb.toggleShow('worlds')} />
        {/* Beside each household's tag; its plan has it either way. */}
        <Switch icon={Coins} label="Household funds" on={wb.show.funds} disabled={!!gen} onClick={() => wb.toggleShow('funds')} />
      </section>
      <section className="vw__sec" aria-labelledby="vw-cards">
        <h3 id="vw-cards" className="pop__head">
          On cards
        </h3>
        <Switch
          icon={ImageSquare}
          label="Photos"
          note={wb.photoUrls.size ? `${wb.photoUrls.size} in this browser` : 'Add one in a sim’s editor'}
          on={wb.show.photos}
          onClick={() => wb.toggleShow('photos')}
        />
        {/* Only while photos show: in place of an infant's to a teen's photo. */}
        <Switch
          icon={User}
          label="Silhouettes until young adult"
          note="Infants to teens, instead of a photo"
          on={wb.show.silhouettes && wb.show.photos}
          disabled={!wb.show.photos}
          onClick={() => wb.toggleShow('silhouettes')}
        />
      </section>
    </div>
  );
}
