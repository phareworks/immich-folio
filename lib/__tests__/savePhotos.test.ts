// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  filenameFromDisposition,
  fetchDownloadBatch,
  shareFilesToPhotos,
  supportsNativeFileShare,
} from '../savePhotos';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('filenameFromDisposition', () => {
  it('prefers RFC 5987 filename* and falls back cleanly', () => {
    expect(
      filenameFromDisposition(
        `attachment; filename="IMG_1.jpg"; filename*=UTF-8''Nord%20Ost.jpg`,
        'fallback.jpg',
      ),
    ).toBe('Nord Ost.jpg');
    expect(filenameFromDisposition(`attachment; filename="IMG_0042.HEIC"`, 'fallback.jpg')).toBe(
      'IMG_0042.HEIC',
    );
    expect(filenameFromDisposition(null, 'fallback.jpg')).toBe('fallback.jpg');
  });
});

describe('supportsNativeFileShare', () => {
  it('returns true only when share and canShare({ files }) succeed', () => {
    vi.stubGlobal('navigator', {
      share: vi.fn(),
      canShare: vi.fn(() => true),
    });
    expect(supportsNativeFileShare()).toBe(true);

    vi.stubGlobal('navigator', {
      share: vi.fn(),
      canShare: vi.fn(() => false),
    });
    expect(supportsNativeFileShare()).toBe(false);

    vi.stubGlobal('navigator', {});
    expect(supportsNativeFileShare()).toBe(false);
  });
});

describe('fetchDownloadBatch', () => {
  it('fetches files in order and reports progress', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const name = url.endsWith('/1') ? 'one.jpg' : 'two.jpg';
        return new Response(new Blob(['abc'], { type: 'image/jpeg' }), {
          status: 200,
          headers: {
            'Content-Type': 'image/jpeg',
            'Content-Disposition': `attachment; filename="${name}"`,
          },
        });
      }),
    );

    const progress: [number, number][] = [];
    const files = await fetchDownloadBatch(
      [
        { url: '/dl/1', fallbackName: 'f1.jpg' },
        { url: '/dl/2', fallbackName: 'f2.jpg' },
      ],
      (done, total) => progress.push([done, total]),
    );

    expect(files.map((f) => f.name)).toEqual(['one.jpg', 'two.jpg']);
    expect(progress[0]).toEqual([0, 2]);
    expect(progress[progress.length - 1]).toEqual([2, 2]);
  });
});

describe('shareFilesToPhotos', () => {
  const sampleFile = new File(['data'], 'pic.jpg', { type: 'image/jpeg' });

  it('maps outcomes including AbortError and NotAllowedError', async () => {
    vi.stubGlobal('navigator', {
      canShare: vi.fn(() => true),
      share: vi.fn(async () => {}),
    });
    expect(await shareFilesToPhotos([sampleFile])).toBe('shared');

    vi.stubGlobal('navigator', {
      canShare: vi.fn(() => true),
      share: vi.fn(async () => {
        throw new DOMException('cancelled', 'AbortError');
      }),
    });
    expect(await shareFilesToPhotos([sampleFile])).toBe('cancelled');

    vi.stubGlobal('navigator', {
      canShare: vi.fn(() => true),
      share: vi.fn(async () => {
        throw new DOMException('gesture expired', 'NotAllowedError');
      }),
    });
    expect(await shareFilesToPhotos([sampleFile])).toBe('gesture-required');

    vi.stubGlobal('navigator', {
      canShare: vi.fn(() => false),
      share: vi.fn(),
    });
    expect(await shareFilesToPhotos([sampleFile])).toBe('unsupported');
  });
});
