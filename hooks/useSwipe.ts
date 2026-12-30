import { useRef, useCallback, useState } from 'react';

interface UseSwipeProps {
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
  onSwipeDown?: () => void;
  threshold?: number;
  dismissThreshold?: number;
  dismissVelocity?: number;
  /**
   * False while a swipe must not navigate — the lightbox while zoomed, where
   * one finger pans the photo (#467). Read when the touch starts and when it
   * ends, so a gesture that began zoomed never turns into a swipe.
   */
  enabled?: boolean;
  /**
   * False while a downward swipe must not dismiss (e.g. an info or comment
   * panel is open). Defaults to `enabled`.
   */
  dismissEnabled?: boolean;
}

const AXIS_LOCK_PX = 10;
const AXIS_RATIO = 1.15;
const QUICK_FLICK_MIN_PX = 45;
const INTERACTIVE_SELECTOR = 'button, a, input, textarea, [data-swipe-ignore]';

/**
 * A one-finger horizontal swipe (and optional downward swipe-to-dismiss).
 *
 * Anything with a second finger is not a swipe: a pinch that drifts sideways
 * used to be read as one and jump to the next photo, because only the first
 * touch was ever looked at. Once a second finger lands, the whole touch
 * sequence is ignored, up to the moment the last finger lifts.
 */
export function useSwipe({
  onSwipeLeft,
  onSwipeRight,
  onSwipeDown,
  threshold = 60,
  dismissThreshold = 90,
  dismissVelocity = 0.45,
  enabled = true,
  dismissEnabled,
}: UseSwipeProps) {
  const effectiveDismissEnabled = dismissEnabled ?? enabled;
  const touchStartX = useRef<number>(0);
  const touchStartY = useRef<number>(0);
  const touchStartTime = useRef<number>(0);
  /** The current touch sequence is out: multi-touch, or started while disabled. */
  const ignored = useRef(false);
  const axis = useRef<'x' | 'y' | null>(null);
  const canDismissRef = useRef(false);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const resetDrag = useCallback(() => {
    axis.current = null;
    canDismissRef.current = false;
    setIsDragging(false);
    setDragY(0);
  }, []);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent | TouchEvent) => {
      if (e.touches.length > 1) {
        ignored.current = true;
        resetDrag();
        return;
      }
      ignored.current = !enabled;
      axis.current = null;
      touchStartX.current = e.touches[0].clientX;
      touchStartY.current = e.touches[0].clientY;
      touchStartTime.current = Date.now();
      const target = e.target instanceof Element ? e.target : null;
      const inInteractive = Boolean(target?.closest(INTERACTIVE_SELECTOR));
      canDismissRef.current = Boolean(onSwipeDown && effectiveDismissEnabled && !inInteractive);
    },
    [enabled, effectiveDismissEnabled, onSwipeDown, resetDrag],
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent | TouchEvent) => {
      if (e.touches.length > 1) {
        ignored.current = true;
        resetDrag();
        return;
      }
      if (ignored.current || !enabled || !canDismissRef.current) return;

      const dx = e.touches[0].clientX - touchStartX.current;
      const dy = e.touches[0].clientY - touchStartY.current;

      if (axis.current === null) {
        if (Math.hypot(dx, dy) < AXIS_LOCK_PX) return;
        if (dy > 0 && dy > Math.abs(dx) * AXIS_RATIO) {
          axis.current = 'y';
          setIsDragging(true);
        } else {
          axis.current = 'x';
          return;
        }
      }

      if (axis.current === 'y') {
        setDragY(Math.max(0, dy));
      }
    },
    [enabled, resetDrag],
  );

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent | TouchEvent) => {
      // Fingers still down: the sequence is not over yet.
      if (e.touches.length > 0) return;
      const wasAxis = axis.current;
      const wasCanDismiss = canDismissRef.current;
      const skip = ignored.current || !enabled;
      ignored.current = false;
      resetDrag();
      if (skip) return;

      const dx = e.changedTouches[0].clientX - touchStartX.current;
      const dy = e.changedTouches[0].clientY - touchStartY.current;
      const elapsed = Math.max(1, Date.now() - touchStartTime.current);
      const velocity = dy / elapsed;

      if (wasAxis === 'y') {
        if (
          wasCanDismiss &&
          (dy >= dismissThreshold || (dy >= QUICK_FLICK_MIN_PX && velocity >= dismissVelocity))
        ) {
          onSwipeDown?.();
        }
        return;
      }

      if (Math.abs(dx) > threshold && Math.abs(dx) > Math.abs(dy)) {
        if (dx > 0) onSwipeRight();
        else onSwipeLeft();
      } else if (wasCanDismiss && dy >= dismissThreshold && dy > Math.abs(dx) * AXIS_RATIO) {
        onSwipeDown?.();
      }
    },
    [
      onSwipeLeft,
      onSwipeRight,
      onSwipeDown,
      threshold,
      dismissThreshold,
      dismissVelocity,
      enabled,
      resetDrag,
    ],
  );

  const handleTouchCancel = useCallback(() => {
    ignored.current = false;
    resetDrag();
  }, [resetDrag]);

  return {
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
    handleTouchCancel,
    dragY,
    isDragging,
  };
}
