import { describe, expect, it, vi } from 'vitest';
import { withAdmin } from '../admin/withAdmin';

vi.mock('../admin/auth', () => ({
  isAdminEnabled: () => true,
  isAdminAuthenticated: async () => true,
}));

vi.mock('@/lib/env', () => ({ env: { TRUSTED_PROXY_HOPS: 1 } }));

describe('admin write protection', () => {
  const url = 'https://folio.example/api/admin/reload';
  const route = withAdmin((request: Request) => new Response(request.method));

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'blocks cross-site %s before the handler',
    async (method) => {
      const handler = vi.fn(() => new Response());
      const noArgsRoute: (request: Request) => Promise<Response> = withAdmin(handler);
      const request = new Request(url, { method, headers: { 'Sec-Fetch-Site': 'cross-site' } });
      expect((await noArgsRoute(request)).status).toBe(403);
      expect(handler).not.toHaveBeenCalled();
    },
  );

  it.each(['https://other.example', 'http://folio.example', 'https://folio.example:8443', 'null'])(
    'rejects an Origin of %s even without fetch metadata',
    async (origin) => {
      const request = new Request(url, { method: 'POST', headers: { origin } });
      expect((await route(request)).status).toBe(403);
    },
  );

  it('rejects same-site requests from another origin', async () => {
    const request = new Request(url, {
      method: 'POST',
      headers: { 'Sec-Fetch-Site': 'same-site' },
    });
    expect((await route(request)).status).toBe(403);
  });

  it('accepts the public origin behind a trusted proxy', async () => {
    const request = new Request('http://localhost:3000/api/admin/reload', {
      method: 'POST',
      headers: {
        origin: 'https://folio.example',
        'Sec-Fetch-Site': 'same-origin',
        'X-Forwarded-Host': 'folio.example',
        'X-Forwarded-Proto': 'https',
      },
    });
    expect((await route(request)).status).toBe(200);
  });

  it('allows CLI writes without browser headers', async () => {
    expect((await route(new Request(url, { method: 'POST' }))).status).toBe(200);
  });

  it.each(['GET', 'HEAD'])('allows cross-site %s reads', async (method) => {
    const request = new Request(url, { method, headers: { 'Sec-Fetch-Site': 'cross-site' } });
    expect((await route(request)).status).toBe(200);
  });
});
