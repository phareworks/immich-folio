import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({
  adminPassword: 'super-secret-password',
  adminAuthHeader: undefined as string | undefined,
  hops: 1,
  cookieHeader: undefined as string | undefined,
  headers: new Headers(),
}));

vi.mock('@/lib/env', async () => {
  const actual = await vi.importActual<typeof import('@/lib/env')>('@/lib/env');
  return {
    ...actual,
    env: {
      ...actual.env,
      get TRUSTED_PROXY_HOPS() {
        return state.hops;
      },
      get TRUSTED_PROXY_HOPS_EXPLICIT() {
        return true;
      },
      get ADMIN_AUTH_HEADER() {
        return state.adminAuthHeader;
      },
    },
  };
});

vi.mock('@/lib/install', () => ({
  getInstallCredentials: () => ({
    apiUrl: 'http://immich.test',
    apiKey: 'test-key',
    authSecret: 'test-auth-secret-32-chars-long-min',
    adminPassword: state.adminPassword,
  }),
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'folio_admin_session' && state.cookieHeader
        ? { value: state.cookieHeader }
        : undefined,
  }),
  headers: async () => state.headers,
}));

import { GET, POST, DELETE } from '../auth/route';
import { MAX_PASSWORD_LENGTH } from '@/lib/admin/auth';
import { __resetRateLimitForTests } from '@/lib/rate-limit';

let ipSeq = 0;
function nextIp() {
  ipSeq += 1;
  return `198.51.100.${ipSeq}`;
}

function loginReq(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/admin/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('/api/admin/auth', () => {
  beforeEach(() => {
    __resetRateLimitForTests();
    state.adminPassword = 'super-secret-password';
    state.adminAuthHeader = undefined;
    state.hops = 1;
    state.cookieHeader = undefined;
    state.headers = new Headers();
  });

  it('returns 403 on POST and enabled=false on GET when admin is not configured', async () => {
    state.adminPassword = '';
    const postRes = await POST(loginReq({ password: 'any' }, { 'x-forwarded-for': nextIp() }));
    expect(postRes.status).toBe(403);

    const getRes = await GET();
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('cache-control')).toBe('no-store');
    expect(await getRes.json()).toEqual({ authenticated: false, enabled: false });
  });

  it('returns 400 when password is missing or exceeds MAX_PASSWORD_LENGTH', async () => {
    const ip = nextIp();
    const missing = await POST(loginReq({}, { 'x-forwarded-for': ip }));
    expect(missing.status).toBe(400);

    const tooLong = await POST(
      loginReq({ password: 'x'.repeat(MAX_PASSWORD_LENGTH + 1) }, { 'x-forwarded-for': ip }),
    );
    expect(tooLong.status).toBe(400);
  });

  it('returns 401 on wrong password and enforces real 429 rate limiting after 5 attempts', async () => {
    const ip = nextIp();
    for (let i = 0; i < 5; i++) {
      const res = await POST(loginReq({ password: 'wrong' }, { 'x-forwarded-for': ip }));
      expect(res.status).toBe(401);
    }

    const limited = await POST(loginReq({ password: 'wrong' }, { 'x-forwarded-for': ip }));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
  });

  it('fails closed when ADMIN_AUTH_HEADER is set with TRUSTED_PROXY_HOPS=0', async () => {
    state.adminPassword = '';
    state.adminAuthHeader = 'remote-user';
    state.hops = 0;
    state.headers = new Headers({ 'remote-user': 'alice' });

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      // Fresh import so this test has its own rate-limit bucket for `unknown`.
      vi.resetModules();
      const { GET: freshGet, POST: freshPost } = await import('../auth/route');

      const getRes = await freshGet();
      expect(getRes.status).toBe(200);
      expect(await getRes.json()).toEqual({ authenticated: false, enabled: false });

      const postRes = await freshPost(loginReq({ password: 'any' }));
      expect(postRes.status).toBe(403);
    } finally {
      warn.mockRestore();
    }
  });

  it('cannot bypass rate limiting by rotating X-Forwarded-For when TRUSTED_PROXY_HOPS=0', async () => {
    state.hops = 0;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (let i = 0; i < 5; i++) {
        const res = await POST(
          loginReq({ password: 'wrong' }, { 'x-forwarded-for': `203.0.113.${i + 1}` }),
        );
        expect(res.status).toBe(401);
      }
      const sixth = await POST(
        loginReq({ password: 'wrong' }, { 'x-forwarded-for': '203.0.113.99' }),
      );
      expect(sixth.status).toBe(429);
    } finally {
      warn.mockRestore();
    }
  });

  it('logs in with valid password, verifies session on GET, and clears cookie on DELETE', async () => {
    const res = await POST(
      loginReq(
        { password: 'super-secret-password' },
        { 'x-forwarded-for': nextIp(), 'x-forwarded-proto': 'https' },
      ),
    );
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    const match = /folio_admin_session=([^;]+)/.exec(setCookie);
    expect(match).toBeTruthy();

    state.cookieHeader = match![1];
    const getRes = await GET();
    expect(getRes.headers.get('cache-control')).toBe('no-store');
    expect(await getRes.json()).toEqual({ authenticated: true, enabled: true });

    const delRes = await DELETE(
      new NextRequest('http://localhost/api/admin/auth', { method: 'DELETE' }),
    );
    expect(delRes.status).toBe(200);
    expect(delRes.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('authenticates via ADMIN_AUTH_HEADER without ADMIN_PASSWORD when TRUSTED_PROXY_HOPS >= 1', async () => {
    state.adminPassword = '';
    state.adminAuthHeader = 'Remote-User';
    state.hops = 1;
    state.headers = new Headers({ 'remote-user': '  alice  ' });

    const getRes = await GET();
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({
      authenticated: true,
      enabled: true,
      authMethod: 'proxy',
      proxyAuth: true,
      proxyUser: 'alice',
      passwordEnabled: false,
    });

    const postRes = await POST(loginReq({ password: 'any' }, { 'x-forwarded-for': nextIp() }));
    expect(postRes.status).toBe(403);
    expect(await postRes.json()).toEqual({
      error: 'Password login is disabled. Authentication is managed by the reverse proxy.',
    });
  });

  it('reports proxyAuth without passwordEnabled when proxy auth header is missing or blank', async () => {
    state.adminPassword = '';
    state.adminAuthHeader = 'remote-user';
    state.hops = 1;
    state.headers = new Headers({ 'remote-user': '   ' });

    const getRes = await GET();
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({
      authenticated: false,
      enabled: true,
      proxyAuth: true,
      passwordEnabled: false,
    });
  });

  it('supports hybrid mode where password cookie works when proxy header is absent', async () => {
    state.adminAuthHeader = 'remote-user';
    state.hops = 1;
    state.headers = new Headers();

    const login = await POST(
      loginReq({ password: 'super-secret-password' }, { 'x-forwarded-for': nextIp() }),
    );
    expect(login.status).toBe(200);
    const match = /folio_admin_session=([^;]+)/.exec(login.headers.get('set-cookie') ?? '');
    state.cookieHeader = match![1];

    const getRes = await GET();
    expect(await getRes.json()).toEqual({
      authenticated: true,
      enabled: true,
      authMethod: 'password',
      proxyAuth: true,
      passwordEnabled: true,
    });
  });
});
