'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useWakeLock } from '@/hooks/useWakeLock';
import { nextSlideshowSpeed, pickRandomNextIndex, type SlideshowSpeed } from '@/lib/slideshow';

export interface UseSlideshowOptions {
  assetCount: number;
  currentIndex: number;
  isVideo: boolean;
  /** Paused, not stopped, while zoomed so the timer resumes on unzoom. */
  paused: boolean;
  initialActive?: boolean;
  onNext: () => void;
  onJumpTo?: (index: number) => void;
  formatStopped: string;
  formatSpeed: (seconds: number) => string;
}

/**
 * Slideshow timing, speed cycling toast, shuffle advance, and Wake Lock (#611).
 */
export function useSlideshow({
  assetCount,
  currentIndex,
  isVideo,
  paused,
  initialActive = false,
  onNext,
  onJumpTo,
  formatStopped,
  formatSpeed,
}: UseSlideshowOptions) {
  const [seconds, setSeconds] = useState<SlideshowSpeed>(() =>
    initialActive && assetCount > 1 ? 5 : null,
  );
  const [shuffle, setShuffle] = useState(false);
  const [speedToast, setSpeedToast] = useState<string | null>(null);
  const speedToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Keep the screen awake on tablets/TVs while the slideshow is running. */
  useWakeLock(seconds !== null);

  useEffect(
    () => () => {
      if (speedToastTimerRef.current !== null) clearTimeout(speedToastTimerRef.current);
    },
    [],
  );

  const cycleSpeed = useCallback(() => {
    const next = nextSlideshowSpeed(seconds);
    setSeconds(next);
    setSpeedToast(next === null ? formatStopped : formatSpeed(next));
    if (speedToastTimerRef.current !== null) clearTimeout(speedToastTimerRef.current);
    speedToastTimerRef.current = setTimeout(() => setSpeedToast(null), 1800);
  }, [seconds, formatStopped, formatSpeed]);

  const toggle = useCallback(() => {
    setSeconds((speed) => (speed === null ? 5 : null));
  }, []);

  const stop = useCallback(() => {
    setSeconds(null);
  }, []);

  const advance = useCallback(() => {
    if (shuffle && assetCount > 1 && onJumpTo) {
      onJumpTo(pickRandomNextIndex(currentIndex, assetCount));
      return;
    }
    onNext();
  }, [shuffle, assetCount, onJumpTo, currentIndex, onNext]);

  useEffect(() => {
    if (seconds === null || paused || isVideo) return;
    const timer = setInterval(advance, seconds * 1000);
    return () => clearInterval(timer);
  }, [seconds, advance, paused, isVideo]);

  return {
    seconds,
    shuffle,
    speedToast,
    setSeconds,
    setShuffle,
    cycleSpeed,
    toggle,
    stop,
    advance,
  };
}
