import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';

const { streamAssetMock, getAlbumMock, invalidateAlbumMock, invalidateAllMock, envMock } =
  vi.hoisted(() => ({
    streamAssetMock: vi.fn(),
    getAlbumMock: vi.fn(),
    invalidateAlbumMock: vi.fn(),
    invalidateAllMock: vi.fn(),
    envMock: {
      WEBHOOK_SECRET: 'test-webhook-secret',
      IMAGE_CACHE_VERSION: '',
      CACHE_DIR: undefined as string | undefined,
      CACHE_MAX_MB: 500,
    },
  }));

vi.mock('@/lib/env', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/env')>();
  return {
    ...actual,
    env: new Proxy(actual.env, {
      get(target, prop) {
        if (prop in envMock) return envMock[prop as keyof typeof envMock];
        return target[prop as keyof typeof target];
      },
    }),
  };
});

vi.mock('@/lib/immich', () => ({
  immich: {
    streamAsset: streamAssetMock,
    getAlbum: getAlbumMock,
    invalidateAlbum: invalidateAlbumMock,
    invalidateAll: invalidateAllMock,
  },
}));

vi.mock('@/lib/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/config')>();
  return {
    ...actual,
    getConfig: () => ({
      albums: ['alb-1'],
      subpages: [],
      heroImages: ['hero-1'],
      albumSettings: {},
      authSecret: 'unit-test-secret-for-tokens-0123456789',
      cacheTtl: 300,
    }),
  };
});

vi.mock('@/lib/admin/journal-service', () => ({
  listJournalEntries: async () => [],
  readJournalEntry: async () => null,
}));

import { diskImageCache } from '@/lib/diskCache';
import {
  enqueuePrewarmAssets,
  flushPrewarm,
  getPrewarmStatus,
  resetPrewarmForTest,
  schedulePrewarmAlbum,
} from '@/lib/diskCachePrewarm';
import { encodeAssetId } from '@/lib/tokens';
import { editMarker } from '@/lib/urls';
import { POST as webhookPOST } from '@/app/api/webhook/route';

function makeStream(bytes: Uint8Array, contentType = 'image/jpeg') {
  return {
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }),
    contentType,
    contentLength: String(bytes.byteLength),
  };
}

function signWebhook(body: string): NextRequest {
  const sig = crypto.createHmac('sha256', envMock.WEBHOOK_SECRET).update(body).digest('hex');
  return new NextRequest('http://localhost/api/webhook', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-immich-signature': sig,
    },
    body,
  });
}

describe('diskCachePrewarm (#890)', () => {
  let tempDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    resetPrewarmForTest();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-prewarm-'));
    diskImageCache.configure({ dir: tempDir, maxBytes: 1024 * 1024 });
  });

  afterEach(async () => {
    await flushPrewarm();
    resetPrewarmForTest();
    diskImageCache.configure({ dir: undefined });
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('is a no-op when diskImageCache is disabled', async () => {
    diskImageCache.configure({ dir: undefined });
    await enqueuePrewarmAssets(['11111111-1111-4111-8111-111111111111'], 'test');
    await flushPrewarm();
    expect(streamAssetMock).not.toHaveBeenCalled();
    expect(getPrewarmStatus().warmed).toBe(0);
  });

  it('warms missing thumbnail and preview tiers and skips already cached ones', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const token = encodeAssetId(id);
    const thumbKey = diskImageCache.keyFor({ token, size: 'thumbnail' });
    await diskImageCache.putBuffer(thumbKey, 'thumbnail', Buffer.from('existing'), 'image/webp');

    streamAssetMock.mockResolvedValue(makeStream(Buffer.from('preview-bytes'), 'image/jpeg'));

    await enqueuePrewarmAssets([id], 'manual');
    await flushPrewarm();

    expect(streamAssetMock).toHaveBeenCalledTimes(1);
    expect(streamAssetMock).toHaveBeenCalledWith(id, 'preview', true);
    const status = getPrewarmStatus();
    expect(status.running).toBe(false);
    expect(status.warmed).toBe(1);
    expect(status.skipped).toBe(1);
    expect(status.failed).toBe(0);
    expect(status.lastRunAt).not.toBeNull();
    expect(status.lastReason).toBe('manual');
  });

  it('caps concurrent Immich streams at 2', async () => {
    let active = 0;
    let peak = 0;
    streamAssetMock.mockImplementation(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 15));
      active--;
      return makeStream(Buffer.from('img'), 'image/jpeg');
    });

    const ids = Array.from({ length: 8 }, (_, i) => `11111111-1111-4111-8111-00000000000${i}`);
    await enqueuePrewarmAssets(ids, 'concurrency-test');
    await flushPrewarm();

    expect(peak).toBeLessThanOrEqual(2);
    expect(peak).toBe(2);
    expect(getPrewarmStatus().warmed).toBe(16);
  });

  it('uses editMarker in cache keys so warmed edited assets match /api/image lookups', async () => {
    const asset = {
      id: '22222222-2222-4222-8222-222222222222',
      isEdited: true,
      updatedAt: '2026-12-01T12:00:00.000Z',
    };
    streamAssetMock.mockImplementation(async () => makeStream(Buffer.from('edited'), 'image/jpeg'));

    await enqueuePrewarmAssets([asset], 'edit-test');
    await flushPrewarm();

    const expectedKey = diskImageCache.keyFor({
      token: encodeAssetId(asset.id),
      size: 'preview',
      edit: editMarker(asset),
    });
    expect(await diskImageCache.has(expectedKey, 'preview')).toBe(true);
  });

  it('counts failed and missing assets without aborting the queue', async () => {
    const badId = '33333333-3333-4333-8333-333333333331';
    const missingId = '33333333-3333-4333-8333-333333333332';
    const goodId = '33333333-3333-4333-8333-333333333333';

    streamAssetMock.mockImplementation(async (id: string) => {
      if (id === badId) throw new Error('network boom');
      if (id === missingId) return null;
      return makeStream(Buffer.from('ok'), 'image/jpeg');
    });

    await enqueuePrewarmAssets([badId, missingId, goodId], 'resilience');
    await flushPrewarm();

    const status = getPrewarmStatus();
    expect(status.warmed).toBe(2);
    expect(status.failed).toBe(4);
    expect(status.running).toBe(false);
  });

  it('triggers pre-warming from POST /api/webhook for album.updated, album.assetAdded, and wildcard, but not album.assetRemoved', async () => {
    const a1 = '44444444-4444-4444-8444-444444444441';
    getAlbumMock.mockResolvedValue({
      id: 'alb-1',
      albumThumbnailAssetId: null,
      assets: [{ id: a1, type: 'IMAGE' }],
    });
    streamAssetMock.mockImplementation(async () => makeStream(Buffer.from('w'), 'image/jpeg'));

    // album.updated → prewarms alb-1
    const r1 = await webhookPOST(
      signWebhook(JSON.stringify({ event: 'album.updated', albumId: 'alb-1' })),
    );
    expect(r1.status).toBe(200);
    await flushPrewarm();
    expect(invalidateAlbumMock).toHaveBeenCalledWith('alb-1');
    expect(getAlbumMock).toHaveBeenCalledWith('alb-1');
    expect(getPrewarmStatus().lastReason).toBe('webhook:album.updated');

    // album.assetRemoved → invalidates only, does NOT pre-warm
    vi.clearAllMocks();
    resetPrewarmForTest();
    const r2 = await webhookPOST(
      signWebhook(JSON.stringify({ event: 'album.assetRemoved', albumId: 'alb-1' })),
    );
    expect(r2.status).toBe(200);
    await flushPrewarm();
    expect(invalidateAlbumMock).toHaveBeenCalledWith('alb-1');
    expect(getAlbumMock).not.toHaveBeenCalled();

    // album.assetAdded → prewarms alb-1
    vi.clearAllMocks();
    resetPrewarmForTest();
    const r3 = await webhookPOST(
      signWebhook(JSON.stringify({ event: 'album.assetAdded', albumId: 'alb-1' })),
    );
    expect(r3.status).toBe(200);
    await flushPrewarm();
    expect(getAlbumMock).toHaveBeenCalledWith('alb-1');

    // wildcard event → invalidates all and schedules published pre-warm
    vi.clearAllMocks();
    resetPrewarmForTest();
    const r4 = await webhookPOST(signWebhook(JSON.stringify({ event: 'asset.updated' })));
    expect(r4.status).toBe(200);
    await flushPrewarm();
    expect(invalidateAllMock).toHaveBeenCalledTimes(1);
    expect(getPrewarmStatus().lastReason).toBe('webhook:asset.updated');
  });

  it('preserves editMarker for edited album cover photos in schedulePrewarmAlbum', async () => {
    const coverAsset = {
      id: '33333333-3333-4333-8333-333333333333',
      type: 'IMAGE',
      isEdited: true,
      updatedAt: '2026-12-05T10:00:00.000Z',
    };
    getAlbumMock.mockResolvedValueOnce({
      id: 'alb-edited',
      albumThumbnailAssetId: coverAsset.id,
      assets: [coverAsset],
    });
    streamAssetMock.mockImplementation(async () => makeStream(Buffer.from('ok'), 'image/jpeg'));

    schedulePrewarmAlbum('alb-edited', 'webhook:album.updated');
    await flushPrewarm();

    const expectedKey = diskImageCache.keyFor({
      token: encodeAssetId(coverAsset.id),
      size: 'preview',
      edit: editMarker(coverAsset),
      cacheVersion: '',
    });
    expect(await diskImageCache.has(expectedKey, 'preview')).toBe(true);
  });
});
