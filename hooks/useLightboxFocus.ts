'use client';

import { useState, useEffect, useRef, type RefObject } from 'react';
import { trapTabKey } from '@/lib/focusTrap';

export interface UseLightboxFocusOptions {
  overlayRef: RefObject<HTMLElement | null>;
  closeBtnRef: RefObject<HTMLElement | null>;
  currentIndex: number;
  mounted: boolean;
}

/**
 * Keeps keyboard focus inside the Lightbox while open and restores it to the
 * last viewed grid tile (or the original opener) on unmount (#696, #900, #611).
 */
export function useLightboxFocus({
  overlayRef,
  closeBtnRef,
  currentIndex,
  mounted,
}: UseLightboxFocusOptions): void {
  // Capture the opener during the initial render pass before any effect inside
  // the dialog moves focus to the close button (#900).
  const [opener] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );

  const indexRef = useRef(currentIndex);
  useEffect(() => {
    indexRef.current = currentIndex;
  }, [currentIndex]);

  useEffect(() => {
    const onTab = (e: KeyboardEvent) => {
      if (overlayRef.current) trapTabKey(overlayRef.current, e);
    };
    document.addEventListener('keydown', onTab);
    return () => {
      document.removeEventListener('keydown', onTab);
      const group = opener?.closest('[data-lightbox-group]');
      const tile = group?.querySelector<HTMLElement>(`[data-lightbox-index="${indexRef.current}"]`);
      const target = tile ?? opener;
      if (target?.isConnected) target.focus();
    };
  }, [overlayRef, opener]);

  // Auto-focus the close button when the modal mounts.
  useEffect(() => {
    if (mounted) {
      closeBtnRef.current?.focus();
    }
  }, [closeBtnRef, mounted]);
}
