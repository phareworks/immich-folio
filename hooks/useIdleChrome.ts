'use client';

import { useState, useEffect } from 'react';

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
    const resetIdle = () => {
      setIdle(false);
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => setIdle(true), delayMs);
    };

    idleTimer = window.setTimeout(() => setIdle(true), delayMs);
    window.addEventListener('pointermove', resetIdle);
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
