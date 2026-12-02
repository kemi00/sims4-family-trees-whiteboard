import { SheetGrabber } from './SheetGrabber.tsx';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useFitMenuInStage } from '../hooks/useFitMenuInStage.ts';
import { CaretRight } from '../icons.ts';
import type { ConnectChoice, Edge, SaveGameInfo, SimNode } from '../types/whiteboard.ts';
import type { ConnectOption, connectOptions } from '../lib/connectOptions.ts';
import { cardName } from '../lib/plan.ts';
import { youngWord } from '../lib/pets.ts';
import { CloseButton } from './CloseButton.tsx';
import { LinkMark, type LinkMarkKind } from './LinkMark.tsx';
import { MoveInAsk } from './MoveInAsk.tsx';
import type { CoupleLots } from './MoveToLotForm.tsx';
import { TogetherChild } from './TogetherChild.tsx';
import { useLightDismiss } from '../hooks/useLightDismiss.ts';

type Props = {
  a: SimNode;
  b: SimNode;
  left: number;
  top: number;
  /** What to offer, from connectOptions. */
  options: ReturnType<typeof connectOptions>;
  /** "A child together" is open: their child to pick, or a new baby. */
  together?: boolean;
  /** For the child page: who could be their child. */
  nodes: SimNode[];
  edges: Edge[];
  saveGame?: SaveGameInfo | null;
  unborn: ReadonlySet<string>;
  cycle: (parent: string, child: string) => string | null;
  onConfirm: (type: ConnectChoice) => void;
  /** Back from the child page to the links. */
  onBack: () => void;
  /** Plan `count` new babies of the two. */
  onNewBaby: (count: number) => void;
  onPickChild: (child: string) => void;
  /**
   * Set once a marriage or a romance is made between two who live apart:
   * the menu asks whether one moves in with the other, as the ♥ menu does.
   */
  ask?: { done: string; moves: { mover: SimNode; host: SimNode }[]; lots?: CoupleLots & { who: string } };
  /** One of the two moves into the other's household. */
  onMove: (mover: string, host: string) => void;
  /** Close, or keep them apart once asked. */
  onCancel: () => void;
};

/** One tile: the link it makes, what it draws, and why it's off (the switch's word, or the link's own). */
type Tile = { key: string; opt?: ConnectOption; mark: LinkMarkKind; label: string; switchOff?: string };

const NOT_SECRET = 'Only partners, parents and children can be secret';
const NOT_ADOPTED = 'Only parents and children are adopted';
/** Where the two are a couple now (connectOptions' `now`): their child is no co-parents'. */
const COUPLE_NOW = new Set(['married', 'in a romance', 'secret lovers']);

const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "Married", "Married and Partners", "Parent, Child and Sibling". */
const andList = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

function TileButton({ tile, onConfirm }: { tile: Tile; onConfirm: (type: ConnectChoice) => void }) {
  const off = tile.switchOff ?? tile.opt?.why;
  return (
    <button
      type="button"
      className="cnx__tile"
      aria-disabled={off ? true : undefined}
      data-tip={off}
      onClick={() => {
        if (!off && tile.opt) onConfirm(tile.opt.choice);
      }}
    >
      <LinkMark kind={tile.mark} />
      <span>{tile.label}</span>
    </button>
  );
}

/**
 * Connect's menu for two sims, in tiles that show what each link draws on
 * the board: the couple they are, then family ("Francine is Mary’s"
 * Parent, Child or Sibling), with Secret and Adopted switches that turn
 * Partners, Parent and Child into their secret or adopted links. A tile
 * that's off says why under the tiles. A couple's end is planned here as
 * on the board (connectOptions). "A child together" opens a page of its
 * own: a new baby of the two, or their child picked from a list or the
 * board (TogetherChild). A marriage or a romance between two who live
 * apart then asks about one household (MoveInAsk).
 */
export function ConnectMenu(props: Props) {
  const { a, b, left, top, options, together, onConfirm, ask, onMove, onCancel } = props;
  // On the child page a sim's card is a pick: clicking one on the board makes them the child.
  const { compact, ref, style, sheet } = useFitMenuInStage(left, top, together ? { keep: '.node' } : {});
  useLightDismiss(ref, onCancel, together ? { keep: '.node' } : {});
  const firstMoveRef = useRef<HTMLButtonElement>(null);
  const [secret, setSecret] = useState(false);
  const [adopted, setAdopted] = useState(false);
  const asking = !!ask;
  useEffect(() => {
    if (!asking) return;
    // A frame later, as the ♥ menu does: the menu settles where it fits first.
    const f = requestAnimationFrame(() => firstMoveRef.current?.focus());
    return () => cancelAnimationFrame(f);
  }, [asking]);
  const shell = (label: string, body: ReactNode, cls = '') => (
    <div
      ref={ref}
      id="menu"
      className={`${compact ? 'menu menu--sheet pmenu' : 'menu pmenu'}${cls}`}
      role="dialog"
      aria-label={label}
      style={style}
    >
      <SheetGrabber sheet={sheet} what="the menu" />
      {body}
    </div>
  );

  if (ask) {
    return shell(
      `Move ${b.first} and ${a.first} into one household?`,
      <MoveInAsk
        done={ask.done}
        ask="They live apart. Will one move in with the other?"
        moves={ask.moves}
        {...(ask.lots ? { lots: ask.lots } : {})}
        firstRef={firstMoveRef}
        onMove={onMove}
        onKeep={onCancel}
      />,
    );
  }

  const couple = !!options.now && COUPLE_NOW.has(options.now);
  if (together) {
    return shell(
      `A child of ${a.first} and ${b.first}`,
      <TogetherChild
        a={a}
        b={b}
        couple={couple}
        nodes={props.nodes}
        edges={props.edges}
        saveGame={props.saveGame}
        unborn={props.unborn}
        cycle={props.cycle}
        compact={compact}
        onBack={props.onBack}
        onNewBaby={props.onNewBaby}
        onPick={props.onPickChild}
        onClose={onCancel}
      />,
      ' cnx',
    );
  }

  const all = new Map(options.sections.flatMap((s) => s.options).map((o) => [o.choice, o]));
  const pets = options.pets;
  const kin = !options.notKin;
  const canSecret = !pets && (all.has('secretromance') || all.has('secretparent'));
  const sw = secret ? NOT_SECRET : adopted ? NOT_ADOPTED : undefined;

  const coupleTiles: Tile[] = [];
  if (!pets && kin) {
    coupleTiles.push({ key: 'marriage', opt: all.get('marriage'), mark: 'married', label: 'Married', ...(sw ? { switchOff: sw } : {}) });
    coupleTiles.push(
      secret
        ? { key: 'romance', opt: all.get('secretromance'), mark: 'secretlovers', label: 'Secret lovers' }
        : { key: 'romance', opt: all.get('romance'), mark: 'partners', label: 'Partners', ...(adopted ? { switchOff: NOT_ADOPTED } : {}) },
    );
    const divorce = all.get('divorce');
    coupleTiles.push(
      divorce
        ? { key: 'divorce', opt: divorce, mark: 'divorced', label: divorce.cancel ? 'Cancel divorce' : 'Plan divorce', ...(sw ? { switchOff: sw } : {}) }
        : { key: 'divorced', opt: all.get('divorced'), mark: 'divorced', label: 'Divorced', ...(sw ? { switchOff: sw } : {}) },
    );
    const breakup = all.get('breakup');
    if (breakup) {
      coupleTiles.push({
        key: 'breakup',
        opt: breakup,
        mark: 'partners',
        label: breakup.cancel ? 'Cancel breakup' : 'Plan breakup',
        ...(sw ? { switchOff: sw } : {}),
      });
    }
  }
  const familyTiles: Tile[] = [];
  if (kin) {
    familyTiles.push(
      adopted
        ? { key: 'parent', opt: all.get('adoptive'), mark: 'parent', label: 'Adoptive parent' }
        : secret
          ? { key: 'parent', opt: all.get('secretparent'), mark: 'secretparent', label: 'Secret parent' }
          : { key: 'parent', opt: all.get('parent'), mark: 'parent', label: 'Parent' },
      adopted
        ? { key: 'child', opt: all.get('adoptedby'), mark: 'child', label: 'Adopted child' }
        : secret
          ? { key: 'child', opt: all.get('secretchildof'), mark: 'secretchild', label: 'Secret child' }
          : { key: 'child', opt: all.get('childof'), mark: 'child', label: 'Child' },
    );
    if (all.has('sibling')) familyTiles.push({ key: 'sibling', opt: all.get('sibling'), mark: 'sibling', label: 'Sibling', ...(sw ? { switchOff: sw } : {}) });
  }
  // Why the tiles shown are off, each reason once with the tiles it holds
  // back ("Married and Partners: Married already."); a switch's word is its tip.
  const byWhy = new Map<string, string[]>();
  for (const t of [...coupleTiles, ...familyTiles]) {
    if (t.switchOff || !t.opt?.why) continue;
    byWhy.set(t.opt.why, [...(byWhy.get(t.opt.why) ?? []), t.label]);
  }
  const whys = [...byWhy].map(([why, labels]) => `${andList(labels)}: ${sentence(why)}`);
  if (options.notKin) whys.unshift(sentence(options.notKin));
  const young = pets ? youngWord(a.species) : 'baby';

  return shell(
    `Link ${a.first} and ${b.first}`,
    <>
      <div className="pmenu__head cnx__head">
        <b className="cnx__pair">
          <span className="cnx__name">{cardName(a)}</span>
          <span>{' and '}</span>
          <span className="cnx__name">{cardName(b)}</span>
        </b>
        <CloseButton label="Close" onClick={onCancel} />
      </div>
      <p className="cnx__now">{options.now ? sentence(upperFirst(options.now)) : 'Not linked yet.'}</p>
      {coupleTiles.length > 0 && (
        <div role="group" aria-label="Couple">
          <p className="cnx__label">Couple</p>
          <div className="cnx__tiles" style={{ gridTemplateColumns: `repeat(${coupleTiles.length}, minmax(0, 1fr))` }}>
            {coupleTiles.map((t) => (
              <TileButton key={t.key} tile={t} onConfirm={onConfirm} />
            ))}
          </div>
        </div>
      )}
      {familyTiles.length > 0 && (
        <div role="group" aria-label={`Family: ${a.first} is ${b.first}’s`}>
          <p className="cnx__label">{`Family: ${a.first} is ${b.first}’s`}</p>
          <div className="cnx__tiles" style={{ gridTemplateColumns: `repeat(${familyTiles.length}, minmax(0, 1fr))` }}>
            {familyTiles.map((t) => (
              <TileButton key={t.key} tile={t} onConfirm={onConfirm} />
            ))}
          </div>
        </div>
      )}
      {kin && !pets && (
        <div className="cnx__switches">
          {canSecret && (
            <button
              type="button"
              role="switch"
              aria-checked={secret}
              className="cnx__switch"
              data-tip="Secret lovers, a secret parent or a secret child"
              onClick={() => {
                setSecret(!secret);
                setAdopted(false);
              }}
            >
              <span className="switch" aria-hidden="true" />
              Secret
            </button>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={adopted}
            className="cnx__switch"
            data-tip="An adoptive parent or an adopted child"
            onClick={() => {
              setAdopted(!adopted);
              setSecret(false);
            }}
          >
            <span className="switch" aria-hidden="true" />
            Adopted
          </button>
        </div>
      )}
      {whys.length > 0 && (
        <p className="cnx__why">
          {whys.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </p>
      )}
      {kin && (
        <button type="button" className="cnx__together" onClick={() => onConfirm('coparents')}>
          <LinkMark kind="together" />
          <span className="cnx__text">
            <span className="cnx__title">A child together</span>
            <span className="cnx__sub">
              {couple ? `Their child: a new ${young}, or one on the board` : `Co-parents, not a couple: a new ${young}, or one on the board`}
            </span>
          </span>
          <CaretRight className="cnx__go" aria-hidden="true" />
        </button>
      )}
      <button type="button" className="cnx__other" onClick={() => onConfirm('custom')}>
        <LinkMark kind="other" />
        <span>Other link</span>
      </button>
    </>,
    ' cnx',
  );
}
