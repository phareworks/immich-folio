import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/proofAccess', () => ({
  resolveProofAccess: vi.fn(),
}));

vi.mock('@/lib/immich', () => ({
  ImmichUnavailableError: class ImmichUnavailableError extends Error {},
  immich: {
    streamAsset: vi.fn(),
  },
}));

vi.mock('@/lib/tokens', () => ({
  decodeAssetId: vi.fn((tok: string) => (tok === 'tok-1' ? 'asset-1' : null)),
}));

vi.mock('@/lib/locationScrub', () => ({
  scrubLocationStream: vi.fn(),
}));

import { GET } from '../[token]/download/[id]/route';
import { resolveProofAccess } from '@/lib/proofAccess';
import { immich } from '@/lib/immich';
import { scrubLocationStream } from '@/lib/locationScrub';

const mockAccess = resolveProofAccess as unknown as ReturnType<typeof vi.fn>;
const mockStream = immich.streamAsset as unknown as ReturnType<typeof vi.fn>;
const mockScrub = scrubLocationStream as unknown as ReturnType<typeof vi.fn>;

function req() {
  return new NextRequest('http://localhost/api/proof/tok/download/tok-1');
}

describe('GET /api/proof/[token]/download/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('streams scrubbed original when download is album', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array([1, 2, 3]));
        c.close();
      },
    });
    mockAccess.mockResolvedValueOnce({
      session: { download: 'album', selection: [] },
      assets: [{ id: 'asset-1', originalFileName: 'photo.jpg', type: 'IMAGE' }],
    });
    mockStream.mockResolvedValueOnce({
      stream: body,
      contentType: 'image/jpeg',
      contentLength: '3',
    });
    mockScrub.mockResolvedValueOnce({ ok: true, format: 'jpeg', stream: body });

    const res = await GET(req(), {
      params: Promise.resolve({ token: 'tok', id: 'tok-1' }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('content-disposition')).toContain('photo.jpg');
  });

  it('returns 404 when session disables downloads', async () => {
    mockAccess.mockResolvedValueOnce({
      session: { download: 'none', selection: [] },
      assets: [{ id: 'asset-1', originalFileName: 'photo.jpg', type: 'IMAGE' }],
    });

    const res = await GET(req(), {
      params: Promise.resolve({ token: 'tok', id: 'tok-1' }),
    });

    expect(res.status).toBe(404);
    expect(mockStream).not.toHaveBeenCalled();
  });

  it('returns 404 in selection mode when asset is not selected', async () => {
    mockAccess.mockResolvedValueOnce({
      session: { download: 'selection', selection: ['other-asset'] },
      assets: [{ id: 'asset-1', originalFileName: 'photo.jpg', type: 'IMAGE' }],
    });

    const res = await GET(req(), {
      params: Promise.resolve({ token: 'tok', id: 'tok-1' }),
    });

    expect(res.status).toBe(404);
    expect(mockStream).not.toHaveBeenCalled();
  });
});
