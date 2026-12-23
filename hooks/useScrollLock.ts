'use client';

import { useEffect } from 'react';

let lockCount = 0;
let savedOverflow = '';
let savedPaddingRight = '';

/**
 * Freezes the page behind a modal for as long as `active` is true.
 *
 * Uses a shared reference counter so nested dialogs (for example, an asset
 * picker opened inside an album drawer) keep the body locked until the last
 * modal closes, regardless of unmount order.
 */
export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;

    const { body } = document;
    if (lockCount === 0) {
      savedOverflow = body.style.overflow;
      savedPaddingRight = body.style.paddingRight;

      // Hiding the scrollbar widens the viewport and shifts the page under the
      // overlay. Pad by exactly the width it gave up so nothing moves. Overlay
      // scrollbars (most touch devices) measure 0 and need no compensation.
      const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
      if (scrollbarWidth > 0) {
        const current = parseFloat(getComputedStyle(body).paddingRight) || 0;
        body.style.paddingRight = `${current + scrollbarWidth}px`;
      }
      body.style.overflow = 'hidden';
    }
    lockCount += 1;

    return () => {
      lockCount = Math.max(0, lockCount - 1);
      if (lockCount === 0) {
        body.style.overflow = savedOverflow;
        body.style.paddingRight = savedPaddingRight;
      }
    };
  }, [active]);
}
