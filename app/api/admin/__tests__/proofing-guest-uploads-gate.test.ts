import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/admin/auth', () => ({
  isAdminEnabled: vi.fn(() => true),
  isAdminAuthenticated: vi.fn(async () => true),
  COOKIE_NAME: 'folio_admin_session',
}));

vi.mock('@/lib/config', () => ({
  getConfig: vi.fn(),
}));

vi.mock('@/lib/proofUpload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/proofUpload')>()),
  resolveImmichShareLink: vi.fn(),
  resolveImmichShareById: vi.fn(),
}));

import { POST } from '../proofing/resolve-share/route';
import { getConfig } from '@/lib/config';
import { resolveImmichShareById, resolveImmichShareLink } from '@/lib/proofUpload';

const mockGetConfig = getConfig as unknown as ReturnType<typeof vi.fn>;
const mockResolveShare = resolveImmichShareLink as unknown as ReturnType<typeof vi.fn>;
const mockResolveShareById = resolveImmichShareById as unknown as ReturnType<typeof vi.fn>;

describe('POST /api/admin/proofing/resolve-share guest upload gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects with 403 when proofing.allowGuestUploads is disabled', async () => {
    mockGetConfig.mockReturnValue({
      proofing: { enabled: true, allowMailto: true, allowGuestUploads: false },
    });

    const res = await POST(
      new NextRequest('http://localhost/api/admin/proofing/resolve-share', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ shareInput: 'JuliaKey12345' }),
      }),
    );

    expect(res.status).toBe(403);
    expect(mockResolveShare).not.toHaveBeenCalled();
  });

  it('resolves the share link when proofing.allowGuestUploads is enabled', async () => {
    mockGetConfig.mockReturnValue({
      proofing: { enabled: true, allowMailto: true, allowGuestUploads: true },
    });
    mockResolveShare.mockResolvedValueOnce({
      albumId: '22222222-2222-4222-8222-222222222222',
      albumName: 'Katar 2025 - Julia',
      shareKey: 'JuliaKey12345',
    });

    const res = await POST(
      new NextRequest('http://localhost/api/admin/proofing/resolve-share', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ shareInput: 'JuliaKey12345' }),
      }),
    );

    expect(res.status).toBe(200);
    expect(mockResolveShare).toHaveBeenCalledWith({ kind: 'key', value: 'JuliaKey12345' });
  });

  it('resolves a detected Immich shared album by shareId', async () => {
    mockGetConfig.mockReturnValue({
      proofing: { enabled: true, allowMailto: true, allowGuestUploads: true },
    });
    mockResolveShareById.mockResolvedValueOnce({
      albumId: '22222222-2222-4222-8222-222222222222',
      albumName: 'DK 2026 Silvester Urlaub',
      allowUpload: true,
      shareKey: 'DkKey12345',
    });

    const res = await POST(
      new NextRequest('http://localhost/api/admin/proofing/resolve-share', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ shareId: 'share-dk' }),
      }),
    );

    expect(res.status).toBe(200);
    expect(mockResolveShareById).toHaveBeenCalledWith('share-dk');
  });
});
