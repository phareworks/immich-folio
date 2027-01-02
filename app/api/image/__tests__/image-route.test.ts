import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { GET } from '../[id]/route';
import { encodeAssetId } from '@/lib/tokens';
import { immich, ImmichUnavailableError } from '@/lib/immich';
import { diskImageCache } from '@/lib/diskCache';
import {
  MAX_IMAGE_STREAMS_PER_IP,
  __imageStreamsInFlight,
  __resetMediaStreamsForTests,
  acquireImageStreamSlot,
} from '@/lib/mediaStreamGuard';
import type { GateConfig } from '@/lib/config/schema';

const published = vi.hoisted(() => ({
  value: true,
  asked: [] as string[],
  admin: false,
  sitePassword: undefined as string | undefined,
  locked: false,
  gate: { layout: 'card', image: 'stock' } as GateConfig,
  heroImages: [] as string[],
}));
vi.mock('@/lib/publishedAssets', () => ({
  isPublishedAsset: async (id: string) => {
    published.asked.push(id);
    return published.value;
  },
  checkAssetAccess: async (id: string) => {
    published.asked.push(id);
    return { allowed: published.value, isPublic: published.value && !published.sitePassword };
  },
}));
vi.mock('@/lib/admin/auth', () => ({
  isAdminAuthenticated: async () => published.admin,
}));
vi.mock('@/lib/auth', () => ({
  siteLockResponse: () =>
    published.locked ? Response.json({ error: 'locked' }, { status: 401 }) : null,
}));
vi.mock('@/lib/config', async () => {
  const actual = await vi.importActual<typeof import('@/lib/config')>('@/lib/config');
  return {
    ...actual,
    getConfig: () => ({
      ...actual.getConfig(),
      sitePassword: published.sitePassword,
      gate: published.gate,
      heroImages: published.heroImages,
    }),
  };
});

vi.mock('@/lib/immich', async () => {
  const actual = await vi.importActual<typeof import('@/lib/immich')>('@/lib/immich');
  return {
    // Keep the real error class — the route branches on `instanceof`.
    ImmichUnavailableError: actual.ImmichUnavailableError,
    immich: { streamAsset: vi.fn() },
  };
});

const mockStream = immich.streamAsset as unknown as ReturnType<typeof vi.fn>;

const ASSET_ID = '11111111-2222-3333-4444-555555555555';

/** Stream stub — the route only forwards the body, it never reads it. */
function fakeBody(contentType: string) {
  return {
    stream: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.close();
      },
    }),
    contentType,
    contentLength: '3',
  };
}

function call(token: string, query = '', headers?: Record<string, string>) {
  const req = new NextRequest(`http://localhost/api/image/${token}${query}`, { headers });
  return GET(req, { params: Promise.resolve({ id: token }) });
}

describe('GET /api/image/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetMediaStreamsForTests();
    published.value = true;
    published.admin = false;
    published.sitePassword = undefined;
    published.locked = false;
    published.gate = { layout: 'card', image: 'stock' };
    published.heroImages = [];
  });

  describe('on a locked site', () => {
    const OTHER_ID = '99999999-2222-3333-4444-555555555555';

    beforeEach(() => {
      published.locked = true;
      published.sitePassword = 'secret';
      published.heroImages = [ASSET_ID];
      mockStream.mockResolvedValue(fakeBody('image/jpeg'));
    });

    it('refuses a hero photo while the page shows the stock picture', async () => {
      expect((await call(encodeAssetId(ASSET_ID))).status).toBe(401);
      expect(mockStream).not.toHaveBeenCalled();
    });

    it('serves a hero photo when the password page shows it, uncached', async () => {
      published.gate = { layout: 'card', image: 'hero' };
      const res = await call(encodeAssetId(ASSET_ID));
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    });

    it('serves the one photo picked for the page, and the hero photos no more', async () => {
      published.gate = { layout: 'card', image: 'photo', photo: OTHER_ID };
      expect((await call(encodeAssetId(OTHER_ID))).status).toBe(200);
      expect((await call(encodeAssetId(ASSET_ID))).status).toBe(401);
    });

    it('still refuses every other photo and an invalid token', async () => {
      published.gate = { layout: 'card', image: 'hero' };
      expect((await call(encodeAssetId(OTHER_ID))).status).toBe(401);
      expect((await call('not-a-token')).status).toBe(401);
      expect(mockStream).not.toHaveBeenCalled();
    });
  });

  it('rejects a raw Immich UUID instead of an encoded token', async () => {
    const res = await call(ASSET_ID);
    expect(res.status).toBe(400);
    expect(mockStream).not.toHaveBeenCalled();
  });

  it('rejects a syntactically broken token', async () => {
    const res = await call('v2:not-valid-base64url!!');
    expect(res.status).toBe(400);
    expect(mockStream).not.toHaveBeenCalled();
  });

  it('refuses an asset the site no longer shows, without caching the refusal', async () => {
    published.value = false;
    try {
      const res = await call(encodeAssetId(ASSET_ID));
      expect(res.status).toBe(404);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(mockStream).not.toHaveBeenCalled();
    } finally {
      published.value = true;
    }
  });

  it('serves a valid token', async () => {
    mockStream.mockResolvedValue(fakeBody('image/jpeg'));
    const res = await call(encodeAssetId(ASSET_ID));
    expect(res.status).toBe(200);
    expect(mockStream).toHaveBeenCalledWith(ASSET_ID, 'preview', true);
  });

  it('serves more than 6 simultaneous uncached requests from the same IP and enforces the image ceiling', async () => {
    const token = encodeAssetId(ASSET_ID);
    const pendingControllers: Array<ReadableStreamDefaultController<Uint8Array>> = [];
    mockStream.mockImplementation(async () => ({
      stream: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3]));
          pendingControllers.push(controller);
        },
      }),
      contentType: 'image/jpeg',
      contentLength: '3',
    }));

    const responses = await Promise.all(
      Array.from({ length: 12 }, (_, idx) =>
        call(token, `?size=thumbnail&v=${idx + 1}`, { 'x-forwarded-for': '203.0.113.10' }),
      ),
    );
    for (const res of responses) {
      expect(res.status).toBe(200);
    }
    expect(__imageStreamsInFlight()).toBe(12);

    // Close and drain the 12 in-flight streams cleanly.
    for (const controller of pendingControllers) {
      controller.close();
    }
    await Promise.all(responses.map((res) => res.arrayBuffer()));
    expect(__imageStreamsInFlight()).toBe(0);

    // Exhaust the dedicated per-IP image pool and confirm 429 with Retry-After.
    const releases: Array<() => void> = [];
    for (let i = 0; i < MAX_IMAGE_STREAMS_PER_IP; i++) {
      releases.push(acquireImageStreamSlot('unknown')!);
    }
    const throttled = await call(token, '?size=thumbnail');
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get('Retry-After')).toBe('2');
    expect(throttled.headers.get('Cache-Control')).toBe('no-store');
    releases.forEach((release) => release());
    expect(__imageStreamsInFlight()).toBe(0);
  });

  describe('photos edited in Immich (#831)', () => {
    beforeEach(() => {
      published.asked = [];
    });

    it('asks Immich for the edit when the URL carries the edit marker', async () => {
      mockStream.mockResolvedValue(fakeBody('image/jpeg'));
      const res = await call(encodeAssetId(ASSET_ID), '?size=preview&e=mf3k2abc');
      expect(res.status).toBe(200);
      expect(mockStream).toHaveBeenCalledWith(ASSET_ID, 'preview', true);
    });

    it('asks for the edited thumbnail too', async () => {
      mockStream.mockResolvedValue(fakeBody('image/webp'));
      await call(encodeAssetId(ASSET_ID), '?size=thumbnail&e=mf3k2abc');
      expect(mockStream).toHaveBeenCalledWith(ASSET_ID, 'thumbnail', true);
    });

    it('shows the edit to a URL stripped of its marker: the server decides, not the URL', async () => {
      // Review of #832: with the marker as the switch, dropping `&e=` from a
      // URL brought back what the photographer had cropped out.
      mockStream.mockResolvedValue(fakeBody('image/jpeg'));
      await call(encodeAssetId(ASSET_ID), '?size=preview&w=1440');
      expect(mockStream).toHaveBeenCalledWith(ASSET_ID, 'preview', true);
      mockStream.mockResolvedValue(fakeBody('image/webp'));
      await call(encodeAssetId(ASSET_ID), '?size=thumbnail');
      expect(mockStream).toHaveBeenCalledWith(ASSET_ID, 'thumbnail', true);
      expect(mockStream).not.toHaveBeenCalledWith(ASSET_ID, expect.anything(), false);
    });

    it('is still gated by the published-asset check, which goes by the asset alone', async () => {
      mockStream.mockResolvedValue(fakeBody('image/jpeg'));
      const res = await call(encodeAssetId(ASSET_ID), '?size=preview&e=mf3k2abc&w=1440');
      expect(res.status).toBe(200);
      expect(published.asked).toEqual([ASSET_ID]);

      published.value = false;
      try {
        const refused = await call(encodeAssetId(ASSET_ID), '?size=preview&e=mf3k2abc');
        expect(refused.status).toBe(404);
      } finally {
        published.value = true;
      }
    });

    it('gives the edited rendition its own ETag', async () => {
      mockStream.mockResolvedValue(fakeBody('image/jpeg'));
      const token = encodeAssetId(ASSET_ID);
      const plain = (await call(token, '?size=preview')).headers.get('ETag');
      mockStream.mockResolvedValue(fakeBody('image/jpeg'));
      const edited = (await call(token, '?size=preview&e=mf3k2abc')).headers.get('ETag');
      mockStream.mockResolvedValue(fakeBody('image/jpeg'));
      const reEdited = (await call(token, '?size=preview&e=mf9zz001')).headers.get('ETag');
      expect(new Set([plain, edited, reEdited]).size).toBe(3);
    });

    it('ignores a marker that is not one, and keeps it out of the ETag', async () => {
      mockStream.mockResolvedValue(fakeBody('image/jpeg'));
      const token = encodeAssetId(ASSET_ID);
      const res = await call(token, `?size=preview&e=${encodeURIComponent('"x", W/"y')}`);
      expect(mockStream).toHaveBeenCalledWith(ASSET_ID, 'preview', true);
      expect(res.headers.get('ETag')).not.toContain('y');
    });
  });

  // Regression guard for the stored-XSS fix in c2fa8e7. An SVG served as
  // image/svg+xml executes script in the browser under our own origin.
  // This logic lives in the route and cannot be extracted the way
  // lib/imageSize.ts was, so a route-level test is the only way to pin it.
  it.each([
    ['image/svg+xml', 'application/octet-stream'],
    ['text/xml', 'application/octet-stream'],
    ['text/html', 'application/octet-stream'],
    ['application/octet-stream', 'image/jpeg'],
    ['image/jpeg', 'image/jpeg'],
    ['image/webp', 'image/webp'],
  ])('rewrites upstream Content-Type %s to %s', async (upstream, expected) => {
    mockStream.mockResolvedValue(fakeBody(upstream));
    const res = await call(encodeAssetId(ASSET_ID));
    expect(res.headers.get('Content-Type')).toBe(expected);
  });

  it('returns 304 with no body when the ETag matches', async () => {
    mockStream.mockResolvedValue(fakeBody('image/jpeg'));
    const token = encodeAssetId(ASSET_ID);

    const first = await call(token);
    const etag = first.headers.get('ETag');
    expect(etag).toBeTruthy();

    const res = await call(token, '', { 'if-none-match': etag as string });
    expect(res.status).toBe(304);
    expect(await res.text()).toBe('');
  });

  it('never leaks the raw asset UUID in response headers', async () => {
    mockStream.mockResolvedValue(fakeBody('image/jpeg'));
    const res = await call(encodeAssetId(ASSET_ID));
    const headerDump = JSON.stringify([...res.headers.entries()]);
    expect(headerDump).not.toContain(ASSET_ID);
  });

  it('404s when the asset is genuinely gone', async () => {
    mockStream.mockResolvedValue(null);
    const res = await call(encodeAssetId(ASSET_ID));
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('503s when Immich is unavailable, and does not let it be cached', async () => {
    mockStream.mockRejectedValue(new ImmichUnavailableError('upstream down'));
    const res = await call(encodeAssetId(ASSET_ID));
    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Retry-After')).toBeTruthy();
  });

  describe('Cache-Control protection', () => {
    it('serves public immutable headers for unrestricted published assets', async () => {
      mockStream.mockResolvedValue(fakeBody('image/jpeg'));
      const res = await call(encodeAssetId(ASSET_ID));
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
      expect(res.headers.get('Vary')).toBeNull();
    });

    it('uses private, no-store and Vary: Cookie when sitePassword is active (200 and 304)', async () => {
      published.sitePassword = 'secret';
      mockStream.mockResolvedValue(fakeBody('image/jpeg'));
      const token = encodeAssetId(ASSET_ID);
      const res = await call(token);
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
      expect(res.headers.get('Vary')).toBe('Cookie');

      const etag = res.headers.get('ETag')!;
      const notModified = await call(token, '', { 'if-none-match': etag });
      expect(notModified.status).toBe(304);
      expect(notModified.headers.get('Cache-Control')).toBe('private, no-store');
      expect(notModified.headers.get('Vary')).toBe('Cookie');
    });

    it('uses private, no-store and Vary: Cookie for admin previews of unpublished assets (200 and 304)', async () => {
      published.value = false;
      published.admin = true;
      mockStream.mockResolvedValue(fakeBody('image/jpeg'));
      const token = encodeAssetId(ASSET_ID);
      const res = await call(token);
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
      expect(res.headers.get('Vary')).toBe('Cookie');

      const etag = res.headers.get('ETag')!;
      const notModified = await call(token, '', { 'if-none-match': etag });
      expect(notModified.status).toBe(304);
      expect(notModified.headers.get('Cache-Control')).toBe('private, no-store');
      expect(notModified.headers.get('Vary')).toBe('Cookie');
    });
  });

  describe('Persistent disk image cache (#490)', () => {
    let cacheDir: string;

    beforeEach(async () => {
      cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-img-route-cache-'));
      diskImageCache.configure({ dir: cacheDir, maxBytes: 1024 * 1024 });
    });

    afterEach(async () => {
      await diskImageCache.flush();
      diskImageCache.configure({ dir: undefined });
      await fs.rm(cacheDir, { recursive: true, force: true });
    });

    it('serves subsequent requests from disk without calling Immich again', async () => {
      const token = encodeAssetId(ASSET_ID);
      mockStream.mockResolvedValue(fakeBody('image/jpeg'));

      const first = await call(token, '?size=preview');
      expect(first.status).toBe(200);
      expect(first.headers.get('X-Folio-Cache')).toBe('MISS');
      const firstBody = Buffer.from(await first.arrayBuffer());
      await diskImageCache.flush();

      const second = await call(token, '?size=preview');
      expect(second.status).toBe(200);
      expect(second.headers.get('X-Folio-Cache')).toBe('HIT');
      expect(second.headers.get('Content-Type')).toBe('image/jpeg');
      expect(Buffer.from(await second.arrayBuffer())).toEqual(firstBody);
      expect(mockStream).toHaveBeenCalledTimes(1);
    });

    it('still refuses an unpublished asset even after it was cached on disk', async () => {
      const token = encodeAssetId(ASSET_ID);
      mockStream.mockResolvedValue(fakeBody('image/jpeg'));
      const first = await call(token, '?size=preview');
      await first.arrayBuffer();
      await diskImageCache.flush();

      published.value = false;
      const refused = await call(token, '?size=preview');
      expect(refused.status).toBe(404);
      expect(refused.headers.get('Cache-Control')).toBe('no-store');
    });

    it('keeps private, no-store and Vary: Cookie headers on a disk cache HIT when sitePassword is set', async () => {
      published.sitePassword = 'secret';
      const token = encodeAssetId(ASSET_ID);
      mockStream.mockResolvedValue(fakeBody('image/webp'));

      const miss = await call(token, '?size=thumbnail');
      expect(miss.headers.get('X-Folio-Cache')).toBe('MISS');
      await miss.arrayBuffer();
      await diskImageCache.flush();

      const hit = await call(token, '?size=thumbnail');
      expect(hit.status).toBe(200);
      expect(hit.headers.get('X-Folio-Cache')).toBe('HIT');
      expect(hit.headers.get('Cache-Control')).toBe('private, no-store');
      expect(hit.headers.get('Vary')).toBe('Cookie');
      expect(mockStream).toHaveBeenCalledTimes(1);
    });

    it('keeps thumbnail vs preview and distinct edit markers in separate cache entries', async () => {
      const token = encodeAssetId(ASSET_ID);
      mockStream
        .mockResolvedValueOnce(fakeBody('image/webp'))
        .mockResolvedValueOnce(fakeBody('image/jpeg'))
        .mockResolvedValueOnce(fakeBody('image/png'));

      const rThumb = await call(token, '?size=thumbnail');
      await rThumb.arrayBuffer();
      const rPrev = await call(token, '?size=preview');
      await rPrev.arrayBuffer();
      const rEdited = await call(token, '?size=preview&e=mf3k2abc');
      await rEdited.arrayBuffer();
      await diskImageCache.flush();

      expect(rThumb.headers.get('X-Folio-Cache')).toBe('MISS');
      expect(rPrev.headers.get('X-Folio-Cache')).toBe('MISS');
      expect(rEdited.headers.get('X-Folio-Cache')).toBe('MISS');
      expect(mockStream).toHaveBeenCalledTimes(3);

      const hPrev = await call(token, '?size=preview');
      const hEdited = await call(token, '?size=preview&e=mf3k2abc');
      expect(hPrev.headers.get('X-Folio-Cache')).toBe('HIT');
      expect(hPrev.headers.get('Content-Type')).toBe('image/jpeg');
      expect(hEdited.headers.get('X-Folio-Cache')).toBe('HIT');
      expect(hEdited.headers.get('Content-Type')).toBe('image/png');
    });

    it('sanitizes invalid ?v= query values and keys disk cache only by server IMAGE_CACHE_VERSION', async () => {
      const token = encodeAssetId(ASSET_ID);
      mockStream.mockImplementation(async () => fakeBody('image/jpeg'));

      for (const q of [
        '?size=preview&v=%F0%9F%98%80',
        '?size=preview&v=a%0d%0ab',
        '?size=preview&v=%22',
      ]) {
        const res = await call(token, q);
        expect(res.status).toBe(200);
        await res.arrayBuffer();
        await diskImageCache.flush();
        expect(res.headers.get('ETag')).toBe(`W/"${token}-preview-s1"`);
      }

      const r1 = await call(token, '?size=preview&v=1');
      await r1.arrayBuffer();
      const r2 = await call(token, '?size=preview&v=2');
      await r2.arrayBuffer();
      expect(r1.headers.get('X-Folio-Cache')).toBe('HIT');
      expect(r2.headers.get('X-Folio-Cache')).toBe('HIT');
      expect(mockStream).toHaveBeenCalledTimes(1);
    });

    it('never persists unpublished admin previews to the disk cache', async () => {
      published.value = false;
      published.admin = true;
      const token = encodeAssetId(ASSET_ID);
      mockStream.mockImplementation(async () => fakeBody('image/jpeg'));

      const first = await call(token, '?size=preview');
      expect(first.status).toBe(200);
      await first.arrayBuffer();
      await diskImageCache.flush();

      const second = await call(token, '?size=preview');
      expect(second.status).toBe(200);
      expect(second.headers.get('X-Folio-Cache')).not.toBe('HIT');
      expect(mockStream).toHaveBeenCalledTimes(2);
    });
  });
});
