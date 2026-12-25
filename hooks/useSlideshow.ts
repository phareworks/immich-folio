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

  const assetCountRef = useRef(assetCount);
  const currentIndexRef = useRef(currentIndex);
  const shuffleRef = useRef(shuffle);
  const secondsRef = useRef(seconds);
  const onNextRef = useRef(onNext);
  const onJumpToRef = useRef(onJumpTo);
  const formatStoppedRef = useRef(formatStopped);
  const formatSpeedRef = useRef(formatSpeed);

  useEffect(() => {
    assetCountRef.current = assetCount;
    currentIndexRef.current = currentIndex;
    shuffleRef.current = shuffle;
    secondsRef.current = seconds;
    onNextRef.current = onNext;
    onJumpToRef.current = onJumpTo;
    formatStoppedRef.current = formatStopped;
    formatSpeedRef.current = formatSpeed;
  });

  /** Keep the screen awake on tablets/TVs while the slideshow is running. */
  useWakeLock(seconds !== null && assetCount > 1);

  useEffect(
    () => () => {
      if (speedToastTimerRef.current !== null) clearTimeout(speedToastTimerRef.current);
    },
    [],
  );

  const cycleSpeed = useCallback(() => {
    if (assetCountRef.current <= 1) return;
    const next = nextSlideshowSpeed(secondsRef.current);
    secondsRef.current = next;
    setSeconds(next);
    setSpeedToast(next === null ? formatStoppedRef.current : formatSpeedRef.current(next));
    if (speedToastTimerRef.current !== null) clearTimeout(speedToastTimerRef.current);
    speedToastTimerRef.current = setTimeout(() => setSpeedToast(null), 1800);
  }, []);

  const toggle = useCallback(() => {
    if (assetCountRef.current <= 1) return;
    setSeconds((speed) => (speed === null ? 5 : null));
  }, []);

  const stop = useCallback(() => {
    setSeconds(null);
  }, []);

  const advance = useCallback(() => {
    if (shuffleRef.current && assetCountRef.current > 1 && onJumpToRef.current) {
      onJumpToRef.current(pickRandomNextIndex(currentIndexRef.current, assetCountRef.current));
      return;
    }
    onNextRef.current();
  }, []);

  useEffect(() => {
    if (seconds === null || assetCount <= 1 || paused || isVideo) return;
    const timer = setInterval(advance, seconds * 1000);
    return () => clearInterval(timer);
  }, [seconds, assetCount, advance, paused, isVideo]);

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
