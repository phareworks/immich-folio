import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  installed: false,
  validToken: true,
  rlSuccess: true,
}));

vi.mock('@/lib/install', () => ({
  isInstalled: () => mocks.installed,
  validateSetupToken: (token: string | null) => mocks.validToken && token === 'valid-tok',
  resolveInstallConnection: (apiUrl: string, apiKey: string) => ({
    apiUrl: apiUrl.trim(),
    apiKey: apiKey.trim(),
  }),
  normalizeApiBase: (url: string) =>
    url.startsWith('http://') || url.startsWith('https://') ? `${url.replace(/\/+$/, '')}/api` : '',
}));

vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: vi.fn(() => ({ success: mocks.rlSuccess, resetAt: Date.now() + 5000 })),
  getClientIp: () => '127.0.0.1',
  retryAfterSeconds: () => 5,
}));

import { POST as fetchAlbums } from '../albums/route';
import { POST as fetchThumbnail } from '../thumbnail/route';

describe('install albums & thumbnail routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.installed = false;
    mocks.validToken = true;
    mocks.rlSuccess = true;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('includes thumbnailAssetId in POST /api/install/albums', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify([
              {
                id: 'alb-1',
                albumName: 'Alps',
                assetCount: 4,
                description: '',
                albumThumbnailAssetId: '11111111-1111-4111-8111-111111111111',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );

    const res = await fetchAlbums(
      new NextRequest('http://localhost/api/install/albums', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-setup-token': 'valid-tok' },
        body: JSON.stringify({ apiUrl: 'https://photos.example.com', apiKey: 'key' }),
      }),
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.albums).toEqual([
      {
        id: 'alb-1',
        albumName: 'Alps',
        assetCount: 4,
        description: '',
        thumbnailAssetId: '11111111-1111-4111-8111-111111111111',
      },
    ]);
  });

  it('rejects invalid token, installed state, and invalid assetId on POST /api/install/thumbnail', async () => {
    mocks.installed = true;
    const installedRes = await fetchThumbnail(
      new NextRequest('http://localhost/api/install/thumbnail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-setup-token': 'valid-tok' },
        body: JSON.stringify({
          apiUrl: 'https://photos.example.com',
          apiKey: 'key',
          assetId: '11111111-1111-4111-8111-111111111111',
        }),
      }),
    );
    expect(installedRes.status).toBe(403);

    mocks.installed = false;
    const badUuidRes = await fetchThumbnail(
      new NextRequest('http://localhost/api/install/thumbnail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-setup-token': 'valid-tok' },
        body: JSON.stringify({
          apiUrl: 'https://photos.example.com',
          apiKey: 'key',
          assetId: '../etc/passwd',
        }),
      }),
    );
    expect(badUuidRes.status).toBe(400);
  });

  it('streams thumbnail image bytes with private no-store cache headers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(new Uint8Array([1, 2, 3]), {
            status: 200,
            headers: { 'Content-Type': 'image/webp' },
          }),
      ),
    );

    const res = await fetchThumbnail(
      new NextRequest('http://localhost/api/install/thumbnail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-setup-token': 'valid-tok' },
        body: JSON.stringify({
          apiUrl: 'https://photos.example.com',
          apiKey: 'key',
          assetId: '11111111-1111-4111-8111-111111111111',
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/webp');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });
});
