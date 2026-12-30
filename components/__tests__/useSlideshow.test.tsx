// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { useSlideshow, type UseSlideshowOptions } from '@/hooks/useSlideshow';

vi.mock('@/hooks/useWakeLock', () => ({ useWakeLock: vi.fn() }));

type Result = ReturnType<typeof useSlideshow>;

function Harness({
  options,
  onState,
}: {
  options: UseSlideshowOptions;
  onState: (state: Result) => void;
}) {
  const state = useSlideshow(options);
  onState(state);
  return null;
}

const baseOptions = (overrides: Partial<UseSlideshowOptions> = {}): UseSlideshowOptions => ({
  assetCount: 4,
  currentIndex: 0,
  isVideo: false,
  paused: false,
  initialActive: false,
  onNext: vi.fn(),
  onJumpTo: vi.fn(),
  formatStopped: 'Stopped',
  formatSpeed: (s) => `${s}s`,
  ...overrides,
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useSlideshow', () => {
  it('starts at 5s only when initialActive and assetCount > 1', () => {
    let latest!: Result;
    const multi = render(
      <Harness options={baseOptions({ initialActive: true })} onState={(s) => (latest = s)} />,
    );
    expect(latest.seconds).toBe(5);
    multi.unmount();

    const single = render(
      <Harness
        options={baseOptions({ initialActive: true, assetCount: 1 })}
        onState={(s) => (latest = s)}
      />,
    );
    expect(latest.seconds).toBeNull();
    single.unmount();
  });

  it('auto-advances via onNext every seconds * 1000 ms', () => {
    let latest!: Result;
    const onNext = vi.fn();
    const { unmount } = render(
      <Harness
        options={baseOptions({ initialActive: true, onNext })}
        onState={(s) => (latest = s)}
      />,
    );

    expect(latest.seconds).toBe(5);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onNext).toHaveBeenCalledTimes(2);
    unmount();
  });

  it('uses onJumpTo with a different index when shuffle is enabled', () => {
    let latest!: Result;
    const onNext = vi.fn();
    const onJumpTo = vi.fn();
    const { unmount } = render(
      <Harness
        options={baseOptions({ initialActive: true, currentIndex: 1, onNext, onJumpTo })}
        onState={(s) => (latest = s)}
      />,
    );

    act(() => latest.setShuffle(true));
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(onNext).not.toHaveBeenCalled();
    expect(onJumpTo).toHaveBeenCalledTimes(1);
    expect(onJumpTo.mock.calls[0][0]).not.toBe(1);
    unmount();
  });

  it('pauses while zoomed or on video without clearing seconds, then resumes', () => {
    let latest!: Result;
    const onNext = vi.fn();
    const opts = baseOptions({ initialActive: true, onNext });
    const { rerender, unmount } = render(<Harness options={opts} onState={(s) => (latest = s)} />);

    rerender(<Harness options={{ ...opts, paused: true }} onState={(s) => (latest = s)} />);
    act(() => vi.advanceTimersByTime(10_000));
    expect(onNext).not.toHaveBeenCalled();
    expect(latest.seconds).toBe(5);

    rerender(<Harness options={{ ...opts, isVideo: true }} onState={(s) => (latest = s)} />);
    act(() => vi.advanceTimersByTime(10_000));
    expect(onNext).not.toHaveBeenCalled();
    expect(latest.seconds).toBe(5);

    rerender(<Harness options={opts} onState={(s) => (latest = s)} />);
    act(() => vi.advanceTimersByTime(5_000));
    expect(onNext).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('cycles speed, shows toast for 1800ms, toggles, stops, and clears timer on unmount', () => {
    let latest!: Result;
    const { unmount } = render(<Harness options={baseOptions()} onState={(s) => (latest = s)} />);

    act(() => latest.toggle());
    expect(latest.seconds).toBe(5);

    act(() => latest.cycleSpeed());
    expect(latest.seconds).not.toBeNull();
    expect(latest.speedToast).toBeTruthy();

    act(() => vi.advanceTimersByTime(1800));
    expect(latest.speedToast).toBeNull();

    act(() => latest.stop());
    expect(latest.seconds).toBeNull();

    act(() => latest.cycleSpeed());
    expect(latest.speedToast).toBeTruthy();
    unmount();
    act(() => vi.advanceTimersByTime(2000));
  });

  it('ignores cycleSpeed and toggle for single-photo albums', () => {
    let latest!: Result;
    const { unmount } = render(
      <Harness options={baseOptions({ assetCount: 1 })} onState={(s) => (latest = s)} />,
    );
    act(() => latest.toggle());
    expect(latest.seconds).toBeNull();
    act(() => latest.cycleSpeed());
    expect(latest.seconds).toBeNull();
    expect(latest.speedToast).toBeNull();
    unmount();
  });

  it('does not reset the running interval when onNext changes identity', () => {
    let latest!: Result;
    const firstOnNext = vi.fn();
    const secondOnNext = vi.fn();
    const { rerender, unmount } = render(
      <Harness
        options={baseOptions({ initialActive: true, onNext: firstOnNext })}
        onState={(s) => (latest = s)}
      />,
    );

    act(() => vi.advanceTimersByTime(3_000));
    rerender(
      <Harness
        options={baseOptions({ initialActive: true, onNext: secondOnNext })}
        onState={(s) => (latest = s)}
      />,
    );
    act(() => vi.advanceTimersByTime(2_000));
    expect(firstOnNext).not.toHaveBeenCalled();
    expect(secondOnNext).toHaveBeenCalledTimes(1);
    expect(latest.seconds).toBe(5);
    unmount();
  });

  it('respects initialSpeed and initialShuffle and exposes a different upcomingIndex', () => {
    let latest!: Result;
    const onJumpTo = vi.fn();
    const { unmount } = render(
      <Harness
        options={baseOptions({
          initialActive: true,
          initialSpeed: 10,
          initialShuffle: true,
          currentIndex: 2,
          onJumpTo,
        })}
        onState={(s) => (latest = s)}
      />,
    );

    expect(latest.seconds).toBe(10);
    expect(latest.shuffle).toBe(true);
    expect(latest.upcomingIndex).not.toBeNull();
    expect(latest.upcomingIndex).not.toBe(2);

    const expectedNext = latest.upcomingIndex;
    act(() => vi.advanceTimersByTime(10_000));
    expect(onJumpTo).toHaveBeenCalledWith(expectedNext);
    unmount();
  });
});
