// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSwipe } from '@/hooks/useSwipe';

/**
 * A swipe is one finger (#467). A pinch that drifts sideways used to jump to
 * the next photo, because only the first touch was ever looked at.
 */

type T = { clientX: number; clientY: number };
const at = (x: number, y = 100): T => ({ clientX: x, clientY: y });
const ev = (touches: T[], changedTouches: T[] = [], target?: EventTarget | null) =>
  ({ touches, changedTouches, target }) as unknown as TouchEvent;

function setup(options: { enabled?: boolean; dismissEnabled?: boolean } = {}) {
  const onSwipeLeft = vi.fn();
  const onSwipeRight = vi.fn();
  const onSwipeDown = vi.fn();
  const { result, rerender } = renderHook(
    (props: { enabled: boolean; dismissEnabled?: boolean }) =>
      useSwipe({
        onSwipeLeft,
        onSwipeRight,
        onSwipeDown,
        enabled: props.enabled,
        dismissEnabled: props.dismissEnabled,
      }),
    {
      initialProps: {
        enabled: options.enabled ?? true,
        dismissEnabled: options.dismissEnabled,
      } as { enabled: boolean; dismissEnabled?: boolean },
    },
  );
  return {
    onSwipeLeft,
    onSwipeRight,
    onSwipeDown,
    result,
    handlers: () => result.current,
    rerender,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useSwipe', () => {
  it('turns a one-finger horizontal drag into a swipe', () => {
    const s = setup();
    s.handlers().handleTouchStart(ev([at(300)]));
    s.handlers().handleTouchEnd(ev([], [at(100)]));
    expect(s.onSwipeLeft).toHaveBeenCalledTimes(1);

    s.handlers().handleTouchStart(ev([at(100)]));
    s.handlers().handleTouchEnd(ev([], [at(300)]));
    expect(s.onSwipeRight).toHaveBeenCalledTimes(1);
    expect(s.onSwipeDown).not.toHaveBeenCalled();
  });

  it('ignores a pinch, however far it drifts', () => {
    const s = setup();
    // First finger down, second joins, both drift left, lift one by one.
    s.handlers().handleTouchStart(ev([at(400)]));
    s.handlers().handleTouchStart(ev([at(400), at(500)]));
    s.handlers().handleTouchEnd(ev([at(150)], [at(250)]));
    s.handlers().handleTouchEnd(ev([], [at(100)]));
    expect(s.onSwipeLeft).not.toHaveBeenCalled();
    expect(s.onSwipeRight).not.toHaveBeenCalled();
    expect(s.onSwipeDown).not.toHaveBeenCalled();
  });

  it('counts the next one-finger swipe again after a pinch', () => {
    const s = setup();
    s.handlers().handleTouchStart(ev([at(400), at(500)]));
    s.handlers().handleTouchEnd(ev([], [at(100)]));
    s.handlers().handleTouchStart(ev([at(300)]));
    s.handlers().handleTouchEnd(ev([], [at(100)]));
    expect(s.onSwipeLeft).toHaveBeenCalledTimes(1);
  });

  it('does nothing while disabled (the lightbox is zoomed)', () => {
    const s = setup({ enabled: false });
    s.handlers().handleTouchStart(ev([at(300)]));
    s.handlers().handleTouchEnd(ev([], [at(100)]));
    expect(s.onSwipeLeft).not.toHaveBeenCalled();
    expect(s.onSwipeDown).not.toHaveBeenCalled();
  });

  it('ignores a gesture that started disabled even if it ends enabled', () => {
    // Pinched out to fit and let go: the pan that preceded it is no swipe.
    const s = setup({ enabled: false });
    s.handlers().handleTouchStart(ev([at(300)]));
    s.rerender({ enabled: true });
    s.handlers().handleTouchEnd(ev([], [at(100)]));
    expect(s.onSwipeLeft).not.toHaveBeenCalled();
  });

  it('tracks dragY and calls onSwipeDown when dragged past dismissThreshold', () => {
    vi.useFakeTimers();
    const s = setup();
    act(() => {
      s.handlers().handleTouchStart(ev([at(200, 100)]));
      s.handlers().handleTouchMove(ev([at(204, 210)]));
    });
    expect(s.result.current.isDragging).toBe(true);
    expect(s.result.current.dragY).toBe(110);

    act(() => {
      vi.advanceTimersByTime(400);
      s.handlers().handleTouchEnd(ev([], [at(204, 210)]));
    });
    expect(s.onSwipeDown).toHaveBeenCalledTimes(1);
    expect(s.onSwipeLeft).not.toHaveBeenCalled();
    expect(s.onSwipeRight).not.toHaveBeenCalled();
    expect(s.result.current.dragY).toBe(0);
    expect(s.result.current.isDragging).toBe(false);
  });

  it('snaps back without dismissing after a short slow downward drag', () => {
    vi.useFakeTimers();
    const s = setup();
    act(() => {
      s.handlers().handleTouchStart(ev([at(200, 100)]));
      s.handlers().handleTouchMove(ev([at(200, 160)]));
    });
    expect(s.result.current.dragY).toBe(60);

    act(() => {
      vi.advanceTimersByTime(500);
      s.handlers().handleTouchEnd(ev([], [at(200, 160)]));
    });
    expect(s.onSwipeDown).not.toHaveBeenCalled();
    expect(s.result.current.dragY).toBe(0);
    expect(s.result.current.isDragging).toBe(false);
  });

  it('dismisses on a quick short downward flick', () => {
    vi.useFakeTimers();
    const s = setup();
    act(() => {
      s.handlers().handleTouchStart(ev([at(200, 100)]));
      s.handlers().handleTouchMove(ev([at(200, 155)]));
      vi.advanceTimersByTime(80);
      s.handlers().handleTouchEnd(ev([], [at(200, 155)]));
    });
    expect(s.onSwipeDown).toHaveBeenCalledTimes(1);
    expect(s.result.current.dragY).toBe(0);
  });

  it('ignores upward drags', () => {
    const s = setup();
    act(() => {
      s.handlers().handleTouchStart(ev([at(200, 300)]));
      s.handlers().handleTouchMove(ev([at(200, 120)]));
      s.handlers().handleTouchEnd(ev([], [at(200, 120)]));
    });
    expect(s.onSwipeDown).not.toHaveBeenCalled();
    expect(s.result.current.dragY).toBe(0);
    expect(s.result.current.isDragging).toBe(false);
  });

  it('cancels a downward drag if a second finger lands', () => {
    const s = setup();
    act(() => {
      s.handlers().handleTouchStart(ev([at(200, 100)]));
      s.handlers().handleTouchMove(ev([at(200, 210)]));
    });
    expect(s.result.current.dragY).toBe(110);

    act(() => {
      s.handlers().handleTouchMove(ev([at(200, 210), at(260, 220)]));
    });
    expect(s.result.current.dragY).toBe(0);
    expect(s.result.current.isDragging).toBe(false);

    act(() => {
      s.handlers().handleTouchEnd(ev([], [at(200, 250)]));
    });
    expect(s.onSwipeDown).not.toHaveBeenCalled();
  });

  it('ignores downward dismiss while dismissEnabled is false but keeps horizontal swipes', () => {
    const s = setup({ enabled: true, dismissEnabled: false });
    act(() => {
      s.handlers().handleTouchStart(ev([at(200, 100)]));
      s.handlers().handleTouchMove(ev([at(200, 240)]));
      s.handlers().handleTouchEnd(ev([], [at(200, 240)]));
    });
    expect(s.onSwipeDown).not.toHaveBeenCalled();
    expect(s.result.current.dragY).toBe(0);

    act(() => {
      s.handlers().handleTouchStart(ev([at(300, 100)]));
      s.handlers().handleTouchEnd(ev([], [at(100, 100)]));
    });
    expect(s.onSwipeLeft).toHaveBeenCalledTimes(1);
  });

  it('resets drag state on touchcancel without dismissing', () => {
    const s = setup();
    act(() => {
      s.handlers().handleTouchStart(ev([at(200, 100)]));
      s.handlers().handleTouchMove(ev([at(200, 220)]));
    });
    expect(s.result.current.dragY).toBe(120);

    act(() => {
      s.handlers().handleTouchCancel();
    });
    expect(s.result.current.dragY).toBe(0);
    expect(s.result.current.isDragging).toBe(false);
    expect(s.onSwipeDown).not.toHaveBeenCalled();
  });

  it('ignores swipe-down when starting inside a panel marked data-swipe-ignore', () => {
    const panel = document.createElement('div');
    panel.setAttribute('data-swipe-ignore', '');
    const inner = document.createElement('p');
    panel.appendChild(inner);

    const s = setup();
    act(() => {
      s.handlers().handleTouchStart(ev([at(200, 100)], [], inner));
      s.handlers().handleTouchMove(ev([at(200, 240)], [], inner));
      s.handlers().handleTouchEnd(ev([], [at(200, 240)], inner));
    });
    expect(s.onSwipeDown).not.toHaveBeenCalled();
    expect(s.result.current.dragY).toBe(0);
  });
});
