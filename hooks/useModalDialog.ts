import { useEffect, useRef } from 'react';
import { focusableIn, trapTabKey } from '@/lib/focusTrap';
import { useScrollLock } from './useScrollLock';

/**
 * Turns a plain overlay `<div>` into something that behaves like a dialog:
 *
 *   1. Locks background body scroll (reference-counted for nested dialogs).
 *   2. Escape closes (only the innermost dialog; respects expanded comboboxes
 *      and keyboard-active dnd-kit items).
 *   3. Focus moves into the dialog when it opens (`[autofocus]` or first
 *      focusable element from `focusableIn`).
 *   4. Tab and Shift+Tab wrap inside the dialog via `trapTabKey`.
 *   5. On close, focus returns to the previously focused element.
 */

/** Open dialogs, innermost last. */
const openDialogs: object[] = [];

const ESCAPE_OWNERS = '[aria-expanded="true"], [aria-roledescription][aria-pressed="true"]';

export function useModalDialog(onClose: () => void, active = true) {
  const cardRef = useRef<HTMLDivElement>(null);
  useScrollLock(active);

  // Kept in a ref so a new `onClose` identity does not re-run the effect.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const card = cardRef.current;
    if (!active || !card) return;

    const previous = document.activeElement as HTMLElement | null;
    const token = {};
    openDialogs.push(token);

    // React has already applied `autoFocus` by the time the effect runs, so
    // an existing focus inside the card is respected rather than overridden.
    if (!card.contains(document.activeElement)) {
      (card.querySelector<HTMLElement>('[autofocus]') ?? focusableIn(card)[0])?.focus();
    }

    function onKeyDown(e: KeyboardEvent) {
      if (openDialogs[openDialogs.length - 1] !== token) return;
      if (e.key === 'Escape') {
        const activeEl = document.activeElement;
        if (activeEl && card?.contains(activeEl) && activeEl.matches(ESCAPE_OWNERS)) return;
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (card) trapTabKey(card, e);
    }

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      openDialogs.splice(openDialogs.indexOf(token), 1);
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [active]);

  return cardRef;
}
