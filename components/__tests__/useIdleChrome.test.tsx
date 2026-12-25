// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { useIdleChrome } from '@/hooks/useIdleChrome';

function Harness({ canHide, onState }: { canHide: boolean; onState: (hidden: boolean) => void }) {
  onState(useIdleChrome(canHide, 3000));
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useIdleChrome', () => {
  it('stays false while canHide is false', () => {
    let hidden = false;
    const { unmount } = render(<Harness canHide={false} onState={(v) => (hidden = v)} />);
    act(() => vi.advanceTimersByTime(10_000));
    expect(hidden).toBe(false);
    unmount();
  });

  it('hides after 3000ms and resets on pointer, key, and touch activity', () => {
    let hidden = false;
    const { unmount } = render(<Harness canHide onState={(v) => (hidden = v)} />);

    act(() => vi.advanceTimersByTime(2999));
    expect(hidden).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(hidden).toBe(true);

    for (const eventName of ['pointermove', 'pointerdown', 'keydown', 'touchstart']) {
      act(() => {
        window.dispatchEvent(new Event(eventName));
      });
      expect(hidden).toBe(false);
      act(() => vi.advanceTimersByTime(2999));
      expect(hidden).toBe(false);
      act(() => vi.advanceTimersByTime(1));
      expect(hidden).toBe(true);
    }

    unmount();
  });

  it('resets immediately when canHide flips to false and restarts cleanly when re-enabled', () => {
    let hidden = false;
    const { rerender, unmount } = render(<Harness canHide onState={(v) => (hidden = v)} />);

    act(() => vi.advanceTimersByTime(3000));
    expect(hidden).toBe(true);

    rerender(<Harness canHide={false} onState={(v) => (hidden = v)} />);
    expect(hidden).toBe(false);

    rerender(<Harness canHide onState={(v) => (hidden = v)} />);
    expect(hidden).toBe(false);
    act(() => vi.advanceTimersByTime(3000));
    expect(hidden).toBe(true);

    unmount();
  });
});
