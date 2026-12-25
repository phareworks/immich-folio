import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { getConfig, invalidateConfigCache } from '@/lib/config';
import { cache } from '@/lib/cache';
import { immich } from '@/lib/immich';
import { DEMO_ALBUM_NORDIC, DEMO_ASSET_FILES, isDemoMode } from '@/lib/demoData';
import { resolveAuthSecret } from '@/lib/secret';
import { GET as healthGET } from '@/app/api/health/route';

async function readStream(stream: ReadableStream): Promise<Buffer> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) parts.push(value);
  }
  return Buffer.concat(parts);
}

describe('DEMO_MODE (#494)', () => {
  const prevDemo = process.env.DEMO_MODE;
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSecret = process.env.AUTH_SECRET;

  beforeEach(() => {
    process.env.DEMO_MODE = 'true';
    cache.clear();
    invalidateConfigCache();
  });

  afterEach(() => {
    if (prevDemo === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = prevDemo;
    (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    if (prevSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevSecret;
    cache.clear();
    invalidateConfigCache();
    vi.restoreAllMocks();
  });

  it('parses DEMO_MODE cleanly', () => {
    expect(isDemoMode()).toBe(true);
    process.env.DEMO_MODE = ' TRUE ';
    expect(isDemoMode()).toBe(true);
    process.env.DEMO_MODE = 'false';
    expect(isDemoMode()).toBe(false);
    delete process.env.DEMO_MODE;
    expect(isDemoMode()).toBe(false);
  });

  it('builds a full config without credentials or gallery.yaml', () => {
    const cfg = getConfig();
    expect(cfg.needsSetup).toBe(false);
    expect(cfg.needsCredentials).toBe(false);
    expect(cfg.needsGallery).toBe(false);
    expect(cfg.albums).toHaveLength(3);
    expect(cfg.subpages).toHaveLength(2);
    expect(cfg.map).toBe(true);
    expect(cfg.zoom).toBe(true);
    expect(cfg.sitePassword).toBe('');
  });

  it('allows starting in production without AUTH_SECRET when DEMO_MODE=true', () => {
    delete process.env.AUTH_SECRET;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    const secret = resolveAuthSecret();
    expect(secret.length).toBeGreaterThanOrEqual(32);
  });

  it('shares the same ephemeral fallback AUTH_SECRET across separate module imports', async () => {
    delete process.env.AUTH_SECRET;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    vi.resetModules();
    const { resolveAuthSecret: resolveFirst } = await import('@/lib/secret');
    const first = resolveFirst();
    vi.resetModules();
    const { resolveAuthSecret: resolveSecond } = await import('@/lib/secret');
    const second = resolveSecond();
    expect(second).toBe(first);
    expect(first).not.toBe('test-auth-secret-32-chars-long-min');
    expect(first.length).toBeGreaterThanOrEqual(32);
  });

  it('serves demo albums, assets, and JPEG streams without calling fetch()', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    expect(await immich.ping()).toBe(true);
    const albums = await immich.getAlbums();
    expect(albums).toHaveLength(3);

    const nordic = await immich.getAlbum(DEMO_ALBUM_NORDIC);
    expect(nordic).not.toBeNull();
    expect(nordic!.assets).toHaveLength(2);

    const assetId = nordic!.assets[0].id;
    const info = await immich.getAssetInfo(assetId);
    expect(info?.exifInfo?.city).toBe('Vík');
    expect(info?.thumbhash).toBeTruthy();

    const streamed = await immich.streamAsset(assetId, 'preview', true);
    expect(streamed).not.toBeNull();
    expect(streamed!.contentType).toBe('image/jpeg');
    const bytes = await readStream(streamed!.stream);
    expect(bytes.byteLength).toBeGreaterThan(10_000);
    // JPEG SOI marker
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1]).toBe(0xd8);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('answers /api/health with 200 and demo: true', async () => {
    const res = await healthGET(new NextRequest('http://localhost/api/health'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ status: 'ok', config: 'ok', immich: 'demo', demo: true });
  });

  it('bundles every referenced JPEG in /public/demo', async () => {
    const dir = path.join(process.cwd(), 'public', 'demo');
    for (const file of DEMO_ASSET_FILES) {
      const st = await fs.stat(path.join(dir, file));
      expect(st.isFile()).toBe(true);
      expect(st.size).toBeGreaterThan(10_000);
    }
  });
});
