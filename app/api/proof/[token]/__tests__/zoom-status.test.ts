import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { encodeAssetId } from '@/lib/tokens';
import type { ImmichAsset } from '@/lib/immich';

const { resolveProofAccessMock, serveZoomAssetMock } = vi.hoisted(() => ({
  resolveProofAccessMock: vi.fn(),
  serveZoomAssetMock: vi.fn(),
}));

vi.mock('@/lib/proofAccess', () => ({ resolveProofAccess: resolveProofAccessMock }));
vi.mock('@/lib/zoomResponse', () => ({ serveZoomAsset: serveZoomAssetMock }));

import { GET as zoomGET } from '../zoom/[id]/route';
import { GET as statusGET } from '../status/route';
import { toPhotoItems } from '@/app/[...path]/photoItems';

const ASSET_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const TOKEN = 'k'.repeat(32);

const makeAsset = (id: string): ImmichAsset =>
  ({
    id,
    type: 'IMAGE',
    originalMimeType: 'image/jpeg',
    originalFileName: 'IMG_0001.JPG',
    width: 4000,
    height: 3000,
    exifInfo: { exifImageWidth: 4000, exifImageHeight: 3000 },
  }) as ImmichAsset;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('proof token zoom & status routes (#932)', () => {
  it('streams zoom for an asset when allowZoom is enabled on the proofing session', async () => {
    const asset = makeAsset(ASSET_ID);
    resolveProofAccessMock.mockResolvedValue({
      session: {
        token: TOKEN,
        submittedAt: null,
        download: 'none',
        downloadLimit: null,
        allowZoom: true,
      },
      albumName: 'Wedding',
      assets: [asset],
    });
    serveZoomAssetMock.mockResolvedValue(new NextResponse('ok', { status: 200 }));

    const res = await zoomGET(
      new NextRequest(`http://localhost/api/proof/${TOKEN}/zoom/${encodeAssetId(ASSET_ID)}`),
      { params: Promise.resolve({ token: TOKEN, id: encodeAssetId(ASSET_ID) }) },
    );

    expect(res.status).toBe(200);
    expect(serveZoomAssetMock).toHaveBeenCalledWith(asset, {
      ip: expect.any(String),
      signal: expect.any(AbortSignal),
    });
  });

  it('refuses zoom when download is none and zoom is not enabled', async () => {
    const asset = makeAsset(ASSET_ID);
    resolveProofAccessMock.mockResolvedValue({
      session: { token: TOKEN, submittedAt: null, download: 'none', downloadLimit: null },
      albumName: 'Wedding',
      assets: [asset],
    });

    const res = await zoomGET(
      new NextRequest(`http://localhost/api/proof/${TOKEN}/zoom/${encodeAssetId(ASSET_ID)}`),
      { params: Promise.resolve({ token: TOKEN, id: encodeAssetId(ASSET_ID) }) },
    );

    expect(res.status).toBe(404);
    expect(serveZoomAssetMock).not.toHaveBeenCalled();
  });

  it('refuses zoom for an asset outside the proofing session album', async () => {
    resolveProofAccessMock.mockResolvedValue({
      session: {
        token: TOKEN,
        submittedAt: null,
        download: 'album',
        downloadLimit: null,
        allowZoom: true,
      },
      albumName: 'Wedding',
      assets: [makeAsset(ASSET_ID)],
    });

    const res = await zoomGET(
      new NextRequest(`http://localhost/api/proof/${TOKEN}/zoom/${encodeAssetId(OTHER_ID)}`),
      { params: Promise.resolve({ token: TOKEN, id: encodeAssetId(OTHER_ID) }) },
    );

    expect(res.status).toBe(404);
    expect(serveZoomAssetMock).not.toHaveBeenCalled();
  });

  it('returns submitted state and downloadsRemaining from status route', async () => {
    resolveProofAccessMock.mockResolvedValue({
      session: {
        token: TOKEN,
        submittedAt: '2026-12-01T10:00:00.000Z',
        download: 'album',
        downloadLimit: 5,
        downloadsUsed: 1,
      },
      albumName: 'Wedding',
      assets: [],
    });

    const res = await statusGET(new NextRequest(`http://localhost/api/proof/${TOKEN}/status`), {
      params: Promise.resolve({ token: TOKEN }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ submitted: true, downloadsRemaining: 4 });
  });

  it('toPhotoItems points zoomUrl at /api/proof/:token/zoom/:id when proofZoomToken is passed', () => {
    const [item] = toPhotoItems([makeAsset(ASSET_ID)], false, false, undefined, undefined, TOKEN);
    expect(item.zoomUrl).toBe(`/api/proof/${TOKEN}/zoom/${encodeAssetId(ASSET_ID)}`);
    expect(item.zoomWidth).toBe(4000);
    expect(item.zoomHeight).toBe(3000);
  });
});
