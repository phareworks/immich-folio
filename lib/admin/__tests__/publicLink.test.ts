import { describe, expect, it, vi, beforeEach } from 'vitest';
import { buildPublicLink, resolvePublicBaseUrl } from '../publicLink';

const {
  getConfigOrNullMock,
  listSessionsMock,
  loadAlbumsMock,
  toAdminSessionMock,
  webhookUrlMock,
} = vi.hoisted(() => ({
  getConfigOrNullMock: vi.fn(),
  listSessionsMock: vi.fn(),
  loadAlbumsMock: vi.fn(),
  toAdminSessionMock: vi.fn(),
  webhookUrlMock: vi.fn(),
}));

vi.mock('@/lib/config', () => ({ getConfigOrNull: getConfigOrNullMock }));
vi.mock('@/lib/admin/withAdmin', () => ({
  withAdmin: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));
vi.mock('@/lib/proofSessions', () => ({
  createSession: vi.fn(),
  listSessions: listSessionsMock,
  ProofError: class ProofError extends Error {},
  sessionInputSchema: { safeParse: vi.fn() },
}));
vi.mock('@/lib/admin/proofing-view', () => ({
  loadAlbums: loadAlbumsMock,
  toAdminSession: toAdminSessionMock,
}));
vi.mock('@/lib/proofWebhook', () => ({ webhookUrl: webhookUrlMock }));

import { GET } from '@/app/api/admin/proofing/route';

beforeEach(() => {
  vi.clearAllMocks();
  listSessionsMock.mockResolvedValue([]);
  loadAlbumsMock.mockResolvedValue(new Map());
  webhookUrlMock.mockReturnValue(null);
});

describe('publicLink helpers (#922)', () => {
  it('trims whitespace and trailing slashes from configured siteUrl', () => {
    expect(
      resolvePublicBaseUrl('  https://gallery.example.com///  ', 'http://localhost:7211'),
    ).toBe('https://gallery.example.com');
  });

  it('preserves a configured subpath when building a public link', () => {
    expect(buildPublicLink('https://example.com/photos/', '/proof/abc123')).toBe(
      'https://example.com/photos/proof/abc123',
    );
    expect(buildPublicLink('https://example.com/photos/', 'my-album')).toBe(
      'https://example.com/photos/my-album',
    );
  });

  it('falls back to fallbackOrigin when siteUrl is empty or missing', () => {
    expect(buildPublicLink('', '/my-album', 'http://192.168.1.10:7211/')).toBe(
      'http://192.168.1.10:7211/my-album',
    );
    expect(buildPublicLink(null, '/proof/tok', 'http://localhost:7211')).toBe(
      'http://localhost:7211/proof/tok',
    );
  });

  it('handles an empty fallback origin cleanly', () => {
    expect(buildPublicLink(undefined, '/my-album', '')).toBe('/my-album');
  });
});

describe('GET /api/admin/proofing siteUrl (#922)', () => {
  it('returns the configured siteUrl alongside sessions', async () => {
    getConfigOrNullMock.mockReturnValue({ siteUrl: 'https://gallery.example.com' });
    const res = await GET();
    expect(await res.json()).toEqual({
      sessions: [],
      webhookConfigured: false,
      siteUrl: 'https://gallery.example.com',
      guestUploadsEnabled: false,
      uploadSharedAlbums: [],
    });
  });

  it('returns null when no siteUrl is configured', async () => {
    getConfigOrNullMock.mockReturnValue({ siteUrl: '' });
    const res = await GET();
    expect(await res.json()).toEqual({
      sessions: [],
      webhookConfigured: false,
      siteUrl: null,
      guestUploadsEnabled: false,
      uploadSharedAlbums: [],
    });
  });
});
