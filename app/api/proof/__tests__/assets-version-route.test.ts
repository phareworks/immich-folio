import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

vi.mock('@/lib/proofAccess', () => ({
  resolveProofAccess: vi.fn(),
}));

import { GET } from '../[token]/assets-version/route';
import { resolveProofAccess } from '@/lib/proofAccess';
import { proofAssetSignature } from '@/lib/proofAssetSignature';

const mockAccess = resolveProofAccess as unknown as ReturnType<typeof vi.fn>;

function call() {
  return GET(new NextRequest('http://localhost/api/proof/tok/assets-version'), {
    params: Promise.resolve({ token: 'tok' }),
  });
}

describe('GET /api/proof/[token]/assets-version', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns the asset count and order-independent signature without caching', async () => {
    mockAccess.mockResolvedValueOnce({
      session: {},
      albumName: 'DK',
      reviewer: 'Ralf',
      assets: [{ id: 'b' }, { id: 'a' }],
    });

    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ count: 2, signature: proofAssetSignature(['a', 'b']) });
    expect(mockAccess).toHaveBeenCalledWith(expect.anything(), 'tok', 'proof-assets-version', 30);
  });

  it('passes through access errors (gate, unknown link, Immich unavailable)', async () => {
    for (const status of [401, 404, 503]) {
      mockAccess.mockResolvedValueOnce({
        error: NextResponse.json({ error: 'x' }, { status }),
      });
      const res = await call();
      expect(res.status).toBe(status);
    }
  });
});
