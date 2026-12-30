'use client';

import { useState, useEffect, useRef, useCallback, type SetStateAction } from 'react';
import { useWakeLock } from '@/hooks/useWakeLock';
import { nextSlideshowSpeed, pickRandomNextIndex, type SlideshowSpeed } from '@/lib/slideshow';

export interface UseSlideshowOptions {
  assetCount: number;
  currentIndex: number;
  isVideo: boolean;
  /** Paused, not stopped, while zoomed so the timer resumes on unzoom. */
  paused: boolean;
  initialActive?: boolean;
  initialSpeed?: Exclude<SlideshowSpeed, null>;
  initialShuffle?: boolean;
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
  initialSpeed = 5,
  initialShuffle = false,
  onNext,
  onJumpTo,
  formatStopped,
  formatSpeed,
}: UseSlideshowOptions) {
  const [seconds, setSeconds] = useState<SlideshowSpeed>(() =>
    initialActive && assetCount > 1 ? initialSpeed : null,
  );
  const [shuffle, setShuffleState] = useState(initialShuffle);
  const [shuffleRand, setShuffleRand] = useState(() => Math.random());
  const [speedToast, setSpeedToast] = useState<string | null>(null);
  const speedToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const upcomingIndex =
    shuffle && assetCount > 1
      ? pickRandomNextIndex(currentIndex, assetCount, () => shuffleRand)
      : null;

  const assetCountRef = useRef(assetCount);
  const currentIndexRef = useRef(currentIndex);
  const shuffleRef = useRef(shuffle);
  const shuffleRandRef = useRef(shuffleRand);
  const secondsRef = useRef(seconds);
  const onNextRef = useRef(onNext);
  const onJumpToRef = useRef(onJumpTo);
  const formatStoppedRef = useRef(formatStopped);
  const formatSpeedRef = useRef(formatSpeed);

  useEffect(() => {
    assetCountRef.current = assetCount;
    currentIndexRef.current = currentIndex;
    shuffleRef.current = shuffle;
    shuffleRandRef.current = shuffleRand;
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

  const setShuffle = useCallback((value: SetStateAction<boolean>) => {
    const prev = shuffleRef.current;
    const next = typeof value === 'function' ? value(prev) : value;
    shuffleRef.current = next;
    setShuffleState(next);
    if (next && !prev) {
      const rand = Math.random();
      shuffleRandRef.current = rand;
      setShuffleRand(rand);
    }
  }, []);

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
      const nextIndex = pickRandomNextIndex(
        currentIndexRef.current,
        assetCountRef.current,
        () => shuffleRandRef.current,
      );
      const nextRand = Math.random();
      shuffleRandRef.current = nextRand;
      setShuffleRand(nextRand);
      onJumpToRef.current(nextIndex);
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
    upcomingIndex,
    speedToast,
    setSeconds,
    setShuffle,
    cycleSpeed,
    toggle,
    stop,
    advance,
  };
}
