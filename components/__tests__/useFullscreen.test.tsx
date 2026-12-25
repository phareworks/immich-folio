// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { useRef } from 'react';
import { useFullscreen } from '@/hooks/useFullscreen';

type FullscreenResult = ReturnType<typeof useFullscreen>;

function Harness({
  active = true,
  onState,
  onRef,
}: {
  active?: boolean;
  onState: (state: FullscreenResult) => void;
  onRef?: (el: HTMLDivElement | null) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const state = useFullscreen(ref, active);
  onState(state);
  return (
    <div
      ref={(el) => {
        ref.current = el;
        onRef?.(el);
      }}
    />
  );
}

const origEnabled = Object.getOwnPropertyDescriptor(Document.prototype, 'fullscreenEnabled');
const origElement = Object.getOwnPropertyDescriptor(Document.prototype, 'fullscreenElement');
const origExit = Object.getOwnPropertyDescriptor(Document.prototype, 'exitFullscreen');

function setFullscreenEnabled(value: boolean) {
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => value });
}

function setFullscreenElement(el: Element | null) {
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => el });
}

afterEach(() => {
  delete (document as unknown as Record<string, unknown>).fullscreenEnabled;
  delete (document as unknown as Record<string, unknown>).fullscreenElement;
  delete (document as unknown as Record<string, unknown>).exitFullscreen;
  if (origEnabled) Object.defineProperty(Document.prototype, 'fullscreenEnabled', origEnabled);
  if (origElement) Object.defineProperty(Document.prototype, 'fullscreenElement', origElement);
  if (origExit) Object.defineProperty(Document.prototype, 'exitFullscreen', origExit);
  vi.restoreAllMocks();
});

describe('useFullscreen', () => {
  it('reflects document.fullscreenEnabled', () => {
    let latest!: FullscreenResult;
    setFullscreenEnabled(true);
    const { unmount } = render(<Harness onState={(s) => (latest = s)} />);
    expect(latest.canFullscreen).toBe(true);
    unmount();

    setFullscreenEnabled(false);
    const res = render(<Harness onState={(s) => (latest = s)} />);
    expect(latest.canFullscreen).toBe(false);
    res.unmount();
  });

  it('requests and exits fullscreen and syncs isFullscreen from fullscreenchange', async () => {
    let latest!: FullscreenResult;
    let node: HTMLDivElement | null = null;
    const exitFullscreen = vi.fn(async () => {});
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: exitFullscreen,
    });
    setFullscreenEnabled(true);
    setFullscreenElement(null);

    const { unmount } = render(
      <Harness onState={(s) => (latest = s)} onRef={(el) => (node = el)} />,
    );
    const requestFullscreen = vi.fn(async () => {});
    node!.requestFullscreen = requestFullscreen;

    act(() => latest.toggleFullscreen());
    expect(requestFullscreen).toHaveBeenCalledTimes(1);

    setFullscreenElement(node);
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    expect(latest.isFullscreen).toBe(true);

    act(() => latest.toggleFullscreen());
    expect(exitFullscreen).toHaveBeenCalledTimes(1);

    setFullscreenElement(null);
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    expect(latest.isFullscreen).toBe(false);

    unmount();
  });

  it('exits fullscreen on unmount only when this element owns fullscreen', () => {
    let node: HTMLDivElement | null = null;
    const exitFullscreen = vi.fn(async () => {});
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: exitFullscreen,
    });

    const first = render(<Harness onState={() => {}} onRef={(el) => (node = el)} />);
    setFullscreenElement(node);
    first.unmount();
    expect(exitFullscreen).toHaveBeenCalledTimes(1);

    const other = document.createElement('div');
    const second = render(<Harness onState={() => {}} />);
    setFullscreenElement(other);
    second.unmount();
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('swallows rejected requestFullscreen and exitFullscreen promises', async () => {
    let latest!: FullscreenResult;
    let node: HTMLDivElement | null = null;
    const exitFullscreen = vi.fn(async () => {
      throw new Error('denied');
    });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: exitFullscreen,
    });
    setFullscreenElement(null);

    const { unmount } = render(
      <Harness onState={(s) => (latest = s)} onRef={(el) => (node = el)} />,
    );
    node!.requestFullscreen = vi.fn(async () => {
      throw new Error('denied');
    });

    await act(async () => {
      latest.toggleFullscreen();
    });

    setFullscreenElement(node);
    await act(async () => {
      latest.toggleFullscreen();
    });

    expect(node!.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    unmount();
  });
});
