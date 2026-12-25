// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { usePreloadNeighbors, type PreloadableAsset } from '@/hooks/usePreloadNeighbors';

function Harness({ assets, currentIndex }: { assets: PreloadableAsset[]; currentIndex: number }) {
  usePreloadNeighbors(assets, currentIndex);
  return null;
}

const ASSETS: PreloadableAsset[] = [
  { type: 'image', previewUrl: '/api/image/a0?size=preview' },
  { type: 'image', previewUrl: '/api/image/a1?size=preview' },
  { type: 'video', previewUrl: '/api/image/v2?size=preview' },
  { type: 'image', previewUrl: '/api/image/a3?size=preview' },
];

let createdSrcs: string[] = [];
const OriginalImage = globalThis.Image;

beforeEach(() => {
  createdSrcs = [];
  class MockImage {
    set src(value: string) {
      createdSrcs.push(value);
    }
  }
  globalThis.Image = MockImage as unknown as typeof Image;
});

afterEach(() => {
  globalThis.Image = OriginalImage;
  vi.restoreAllMocks();
});

describe('usePreloadNeighbors', () => {
  it('preloads only the in-bounds next image at index 0', () => {
    const { unmount } = render(<Harness assets={ASSETS} currentIndex={0} />);
    expect(createdSrcs).toEqual(['/api/image/a1?size=preview&w=1440']);
    unmount();
  });

  it('skips video neighbours and preloads image neighbours', () => {
    const { unmount } = render(<Harness assets={ASSETS} currentIndex={1} />);
    expect(createdSrcs).toEqual(['/api/image/a0?size=preview&w=1440']);
    unmount();
  });

  it('preloads new neighbours when currentIndex advances and ignores out-of-bounds', () => {
    const { rerender, unmount } = render(<Harness assets={ASSETS} currentIndex={2} />);
    expect(createdSrcs).toEqual([
      '/api/image/a3?size=preview&w=1440',
      '/api/image/a1?size=preview&w=1440',
    ]);

    createdSrcs = [];
    rerender(<Harness assets={ASSETS} currentIndex={3} />);
    expect(createdSrcs).toEqual([]);
    unmount();
  });
});
