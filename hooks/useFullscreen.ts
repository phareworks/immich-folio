'use client';

import { useState, useEffect, useCallback, useSyncExternalStore, type RefObject } from 'react';

const subscribeNothing = () => () => {};

/**
 * Fullscreen controller for a viewer overlay (#611).
 *
 * `canFullscreen` uses `document.fullscreenEnabled` as the honest gate:
 * iPhone Safari implements the API on `<video>` only, so controls backed by
 * this hook stay hidden there instead of failing silently.
 */
export function useFullscreen(targetRef: RefObject<HTMLElement | null>, active = true) {
  const canFullscreen = useSyncExternalStore(
    subscribeNothing,
    () => !!document.fullscreenEnabled,
    () => false,
  );
  const [isFullscreen, setIsFullscreen] = useState(false);

  const toggleFullscreen = useCallback(() => {
    const el = targetRef.current;
    if (!el) return;
    // Every rejection here is a decision the browser is entitled to make
    // (denied permission, gesture requirement, already exiting) — the state
    // then simply stays where it was.
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void el.requestFullscreen().catch(() => {});
    }
  }, [targetRef]);

  /*
   * The state is derived from the event, never from the click: F11, the browser
   * Esc and the window manager all leave fullscreen without asking us.
   */
  useEffect(() => {
    const syncFullscreen = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  /*
   * Leaving the lightbox by any route — X, backdrop click, Esc, a navigation —
   * unmounts this component while the document is still fullscreen. Without
   * this the visitor is left in a fullscreen *gallery page* with no obvious way
   * back. Only ever exits a fullscreen this component asked for.
   */
  useEffect(() => {
    if (!active) return;
    const el = targetRef.current;
    return () => {
      if (el && document.fullscreenElement === el) {
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, [targetRef, active]);

  return { canFullscreen, isFullscreen, toggleFullscreen };
}
