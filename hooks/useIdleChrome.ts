'use client';

import { useState, useEffect } from 'react';

const RESET_THROTTLE_MS = 150;

/**
 * Marks viewer chrome idle after `delayMs` of inactivity while `canHide` is true (#611).
 *
 * Returning `canHide && idle` avoids setting state synchronously when `canHide`
 * flips to false; the cleanup resets `idle` for the next activation.
 */
export function useIdleChrome(canHide: boolean, delayMs = 3000): boolean {
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    if (!canHide) return;

    let idleTimer: number;
    let isIdle = false;
    let lastResetAt = 0;
    const schedule = () => {
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        isIdle = true;
        setIdle(true);
      }, delayMs);
    };
    const resetIdle = () => {
      const now = Date.now();
      if (!isIdle && now - lastResetAt < RESET_THROTTLE_MS) return;
      lastResetAt = now;
      isIdle = false;
      setIdle(false);
      schedule();
    };

    schedule();
    window.addEventListener('pointermove', resetIdle, { passive: true });
    window.addEventListener('pointerdown', resetIdle);
    window.addEventListener('keydown', resetIdle);
    window.addEventListener('touchstart', resetIdle, { passive: true });

    return () => {
      window.clearTimeout(idleTimer);
      window.removeEventListener('pointermove', resetIdle);
      window.removeEventListener('pointerdown', resetIdle);
      window.removeEventListener('keydown', resetIdle);
      window.removeEventListener('touchstart', resetIdle);
      setIdle(false);
    };
  }, [canHide, delayMs]);

  return canHide && idle;
}
