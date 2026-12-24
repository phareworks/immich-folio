import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const ID = '11111111-1111-4111-8111-111111111111';

vi.mock('@/lib/admin/withAdmin', () => ({
  withAdmin: (handler: unknown) => handler,
}));

vi.mock('@/lib/config', () => ({
  getConfig: () => ({
    needsCredentials: false,
    immich: { apiUrl: 'http://immich.test/api', apiKey: 'key' },
  }),
}));

import { GET } from '../route';

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () => new Response('img', { status: 200, headers: { 'content-type': 'image/jpeg' } }),
    ),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GET /api/admin/thumbnail/[id]', () => {
  it('forwards size=preview when requested and falls back to thumbnail otherwise', async () => {
    await GET(new NextRequest(`http://localhost/api/admin/thumbnail/${ID}?size=preview`), {
      params: Promise.resolve({ id: ID }),
    });
    expect(vi.mocked(fetch).mock.calls[0][0]).toContain('size=preview&edited=true');

    await GET(new NextRequest(`http://localhost/api/admin/thumbnail/${ID}?size=huge`), {
      params: Promise.resolve({ id: ID }),
    });
    expect(vi.mocked(fetch).mock.calls[1][0]).toContain('size=thumbnail&edited=true');
  });
});
