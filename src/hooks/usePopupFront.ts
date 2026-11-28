import { useEffect } from 'react';

/** The popups that float over the board and can be open side by side: the sim editor, the bar's panels, the household brief. */
export const FLOATING_POPUPS = '.editor, .barpanel, .gpanel, .brief';
const FLOATING = FLOATING_POPUPS;

/**
 * The popup you press, or move the keyboard into, comes to the front of
 * the others open beside it (`data-front`, App.css): the sim editor over
 * a highlight's list, then the list over the editor again. A press
 * anywhere else (the board, the bar) puts them back in their own order,
 * so a popup that opens next opens in front, as it always has. Sheets on
 * a phone keep their place: the CSS leaves them out.
 */
export function usePopupFront(): void {
  useEffect(() => {
    let front: Element | null = null;
    const raise = (target: EventTarget | null) => {
      const el = target instanceof Element ? target.closest(FLOATING) : null;
      if (el === front) return;
      front?.removeAttribute('data-front');
      el?.setAttribute('data-front', '');
      front = el;
    };
    const onDown = (e: PointerEvent) => raise(e.target);
    const onFocus = (e: FocusEvent) => {
      // Focus moving into a popup raises it; focus leaving for the page does not undo a press.
      if (e.target instanceof Element && e.target.closest(FLOATING)) raise(e.target);
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('focusin', onFocus, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('focusin', onFocus, true);
    };
  }, []);
}
