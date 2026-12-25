import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DiskImageCache } from '@/lib/diskCache';

function bytesStream(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
}

async function readAllBytes(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) parts.push(value);
  }
  return Buffer.concat(parts);
}

describe('DiskImageCache (#490)', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-disk-cache-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('stays inert when disabled (no dir configured)', async () => {
    const cache = new DiskImageCache();
    expect(cache.isEnabled()).toBe(false);
    const key = cache.keyFor({ token: 'tok-1', size: 'preview' });
    expect(await cache.get(key, 'preview')).toBeNull();

    const original = bytesStream([new Uint8Array([1, 2, 3])]);
    const returned = cache.teeAndStore(key, 'preview', original, 'image/jpeg');
    expect(returned).toBe(original);
    expect(await readAllBytes(returned)).toEqual(Buffer.from([1, 2, 3]));
    expect((await cache.stats()).enabled).toBe(false);
  });

  it('generates deterministic, collision-free, non-leaking SHA-256 keys', () => {
    const cache = new DiskImageCache({ dir: tempDir });
    const token = 'v2:secret-token-abc';
    const base = cache.keyFor({ token, size: 'preview' });
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    expect(base).not.toContain('secret');
    expect(cache.keyFor({ token, size: 'preview' })).toBe(base);
    expect(cache.keyFor({ token, size: 'thumbnail' })).not.toBe(base);
    expect(cache.keyFor({ token, size: 'preview', edit: 'm1abc' })).not.toBe(base);
    expect(cache.keyFor({ token, size: 'preview', cacheVersion: '2' })).not.toBe(base);
    expect(cache.keyFor({ token: 'v2:other', size: 'preview' })).not.toBe(base);
  });

  it('tees a response stream to both client and disk and serves exact bytes on hit', async () => {
    const cache = new DiskImageCache({ dir: tempDir, maxBytes: 1024 * 1024 });
    const key = cache.keyFor({ token: 'tok-tee', size: 'preview' });
    const payload = Buffer.from('hello-immich-preview-bytes-1234567890');

    const clientStream = cache.teeAndStore(
      key,
      'preview',
      bytesStream([payload.subarray(0, 12), payload.subarray(12)]),
      'image/webp',
    );

    const clientBytes = await readAllBytes(clientStream);
    expect(clientBytes).toEqual(payload);
    await cache.flush();

    const hit = await cache.get(key, 'preview');
    expect(hit).not.toBeNull();
    expect(hit!.contentType).toBe('image/webp');
    expect(hit!.contentLength).toBe(payload.byteLength);
    expect(await readAllBytes(hit!.stream)).toEqual(payload);

    const stats = await cache.stats();
    expect(stats.enabled).toBe(true);
    expect(stats.entries).toBe(1);
    expect(stats.hits).toBe(1);
    expect(stats.misses).toBe(0);
    expect(stats.bytes).toBeGreaterThan(payload.byteLength);
  });

  it('round-trips putBuffer across thumbnail and preview tiers independently', async () => {
    const cache = new DiskImageCache({ dir: tempDir, maxBytes: 1024 * 1024 });
    const thumbKey = cache.keyFor({ token: 'tok-1', size: 'thumbnail' });
    const prevKey = cache.keyFor({ token: 'tok-1', size: 'preview' });
    const thumbData = Buffer.from('thumb-bytes');
    const prevData = Buffer.from('preview-bytes-larger');

    expect(await cache.putBuffer(thumbKey, 'thumbnail', thumbData, 'image/webp')).toBe(true);
    expect(await cache.putBuffer(prevKey, 'preview', prevData, 'image/jpeg')).toBe(true);

    const thumbHit = await cache.get(thumbKey, 'thumbnail');
    const prevHit = await cache.get(prevKey, 'preview');
    expect(thumbHit?.contentType).toBe('image/webp');
    expect(await readAllBytes(thumbHit!.stream)).toEqual(thumbData);
    expect(prevHit?.contentType).toBe('image/jpeg');
    expect(await readAllBytes(prevHit!.stream)).toEqual(prevData);
    expect(await cache.get(thumbKey, 'preview')).toBeNull();
  });

  it('evicts the least-recently-used entry when maxBytes is exceeded', async () => {
    // Each entry is 900 bytes payload + 17 bytes header ("IFDC\x01" + uint16 + "image/jpeg") = 917 bytes.
    // maxBytes = 2000 holds 2 entries (1834 bytes) but evicts one when a 3rd arrives (2751 bytes).
    const cache = new DiskImageCache({ dir: tempDir, maxBytes: 2000 });
    const k1 = cache.keyFor({ token: 'tok-1', size: 'preview' });
    const k2 = cache.keyFor({ token: 'tok-2', size: 'preview' });
    const k3 = cache.keyFor({ token: 'tok-3', size: 'preview' });
    const chunk = Buffer.alloc(900, 0x41);

    await cache.putBuffer(k1, 'preview', chunk, 'image/jpeg');
    await cache.putBuffer(k2, 'preview', chunk, 'image/jpeg');

    // Touch k1 so k2 becomes the least-recently-used entry.
    const hit1 = await cache.get(k1, 'preview');
    expect(hit1).not.toBeNull();
    await readAllBytes(hit1!.stream);

    await cache.putBuffer(k3, 'preview', chunk, 'image/jpeg');
    await cache.flush();

    const stats = await cache.stats();
    expect(stats.evictions).toBeGreaterThanOrEqual(1);
    expect(stats.bytes).toBeLessThanOrEqual(2000);
    expect(await cache.get(k2, 'preview')).toBeNull();

    const still1 = await cache.get(k1, 'preview');
    const still3 = await cache.get(k3, 'preview');
    expect(still1).not.toBeNull();
    expect(still3).not.toBeNull();
    await readAllBytes(still1!.stream);
    await readAllBytes(still3!.stream);
  });

  it('hydrates existing entries across restarts and cleans up orphaned .tmp files', async () => {
    const first = new DiskImageCache({ dir: tempDir, maxBytes: 1024 * 1024 });
    const key = first.keyFor({ token: 'tok-restart', size: 'preview' });
    const payload = Buffer.from('persisted-across-restart');
    expect(await first.putBuffer(key, 'preview', payload, 'image/jpeg')).toBe(true);

    const shardDir = path.join(tempDir, 'preview', key.slice(0, 2));
    const orphanPath = path.join(shardDir, '.tmp-orphan-file');
    await fs.writeFile(orphanPath, 'partial');

    const second = new DiskImageCache({ dir: tempDir, maxBytes: 1024 * 1024 });
    const stats = await second.stats();
    expect(stats.entries).toBe(1);
    expect(stats.bytes).toBeGreaterThan(payload.byteLength);
    await expect(fs.stat(orphanPath)).rejects.toThrow();

    const hit = await second.get(key, 'preview');
    expect(hit).not.toBeNull();
    expect(await readAllBytes(hit!.stream)).toEqual(payload);
  });

  it('treats corrupt files as misses and removes them from disk', async () => {
    const cache = new DiskImageCache({ dir: tempDir, maxBytes: 1024 * 1024 });
    const key = cache.keyFor({ token: 'tok-corrupt', size: 'thumbnail' });
    const shardDir = path.join(tempDir, 'thumbnail', key.slice(0, 2));
    const binPath = path.join(shardDir, `${key}.bin`);
    await fs.mkdir(shardDir, { recursive: true });
    await fs.writeFile(binPath, Buffer.from('not-a-valid-cache-header'));

    expect(await cache.get(key, 'thumbnail')).toBeNull();
    await expect(fs.stat(binPath)).rejects.toThrow();
    expect((await cache.stats()).misses).toBe(1);
  });

  it('streams oversized entries to the client without storing them on disk', async () => {
    const cache = new DiskImageCache({ dir: tempDir, maxBytes: 2048 });
    const key = cache.keyFor({ token: 'tok-big', size: 'preview' });
    const big = Buffer.alloc(4096, 0x55);

    const clientStream = cache.teeAndStore(key, 'preview', bytesStream([big]), 'image/jpeg');
    expect(await readAllBytes(clientStream)).toEqual(big);
    await cache.flush();

    expect((await cache.stats()).entries).toBe(0);
    expect(await cache.get(key, 'preview')).toBeNull();
  });

  it('deduplicates concurrent teeAndStore writes for the same key', async () => {
    const cache = new DiskImageCache({ dir: tempDir, maxBytes: 1024 * 1024 });
    const key = cache.keyFor({ token: 'tok-dup', size: 'preview' });
    const payload = Buffer.from('same-asset-payload');

    const s1 = cache.teeAndStore(key, 'preview', bytesStream([payload]), 'image/jpeg');
    const s2 = cache.teeAndStore(key, 'preview', bytesStream([payload]), 'image/jpeg');

    const [b1, b2] = await Promise.all([readAllBytes(s1), readAllBytes(s2)]);
    await cache.flush();

    expect(b1).toEqual(payload);
    expect(b2).toEqual(payload);
    expect((await cache.stats()).entries).toBe(1);
  });

  it('clear() removes cached files while preserving the cache root directory', async () => {
    const cache = new DiskImageCache({ dir: tempDir, maxBytes: 1024 * 1024 });
    const k1 = cache.keyFor({ token: 'tok-c1', size: 'thumbnail' });
    const k2 = cache.keyFor({ token: 'tok-c2', size: 'preview' });
    await cache.putBuffer(k1, 'thumbnail', Buffer.from('thumb'), 'image/webp');
    await cache.putBuffer(k2, 'preview', Buffer.from('prev'), 'image/jpeg');
    await cache.get(k1, 'thumbnail');

    await cache.clear();

    const rootStat = await fs.stat(tempDir);
    expect(rootStat.isDirectory()).toBe(true);
    const stats = await cache.stats();
    expect(stats).toMatchObject({
      enabled: true,
      entries: 0,
      bytes: 0,
      hits: 0,
      misses: 0,
      evictions: 0,
    });
    expect(await cache.get(k1, 'thumbnail')).toBeNull();
    expect(await cache.get(k2, 'preview')).toBeNull();
  });

  it('keeps hot entries accessed during cold hydration at the MRU end', async () => {
    const writer = new DiskImageCache({ dir: tempDir, maxBytes: 10 * 1024 });
    const kHot = writer.keyFor({ token: 'tok-hot', size: 'preview' });
    const kCold = writer.keyFor({ token: 'tok-cold', size: 'preview' });
    const payload = Buffer.alloc(900, 0x42);

    await writer.putBuffer(kHot, 'preview', payload, 'image/jpeg');
    await writer.putBuffer(kCold, 'preview', payload, 'image/jpeg');

    // Make kCold appear newer on disk so a naive hydration would place it after kHot.
    const now = Date.now() / 1000;
    await fs.utimes(
      path.join(tempDir, 'preview', kHot.slice(0, 2), `${kHot}.bin`),
      now - 100,
      now - 100,
    );
    await fs.utimes(
      path.join(tempDir, 'preview', kCold.slice(0, 2), `${kCold}.bin`),
      now - 10,
      now - 10,
    );

    // Cold instance with budget for only 1 entry: reading kHot before hydration finishes
    // must keep kHot and evict kCold.
    const reader = new DiskImageCache({ dir: tempDir, maxBytes: 1200 });
    const hit = await reader.get(kHot, 'preview');
    expect(hit).not.toBeNull();
    await readAllBytes(hit!.stream);
    await reader.flush();

    expect(await reader.has(kHot, 'preview')).toBe(true);
    expect(await reader.has(kCold, 'preview')).toBe(false);
  });

  it('aborts a stalled storeStream when readTimeoutMs expires and returns false', async () => {
    const cache = new DiskImageCache({ dir: tempDir, maxBytes: 1024 * 1024 });
    const key = cache.keyFor({ token: 'tok-stall', size: 'preview' });
    const stalled = new ReadableStream<Uint8Array>({
      start() {
        // Never enqueue or close.
      },
    });

    const ok = await cache.storeStream(key, 'preview', stalled, 'image/jpeg', {
      readTimeoutMs: 40,
    });
    expect(ok).toBe(false);
    expect(await cache.has(key, 'preview')).toBe(false);
  });
});
