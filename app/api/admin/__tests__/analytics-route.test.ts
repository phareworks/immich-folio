import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
  raw: '{}' as string | Error,
}));

vi.mock('@/lib/admin/withAdmin', () => ({
  withAdmin: (handler: unknown) => handler,
}));

vi.mock('@/lib/config', () => ({
  getConfigOrNull: () => ({ analytics: true }),
}));

vi.mock('fs/promises', () => ({
  default: {
    readFile: vi.fn(async () => {
      if (state.raw instanceof Error) throw state.raw;
      return state.raw;
    }),
  },
}));

import { GET } from '../analytics/route';

describe('GET /api/admin/analytics security regressions (F-26 / F-42)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('safely aggregates pages containing prototype-key names and ignores non-numeric values', async () => {
    state.raw = JSON.stringify({
      summary: { totalViews: 10, lastUpdated: '2026-05-01T00:00:00Z' },
      days: {
        '2026-05-01': {
          pageviews: 10,
          pages: {
            '/': 5,
            toString: 'function toString() { [native code] }1',
            constructor: 3,
            '/bad': null,
          },
          devices: { desktop: 8, mobile: 'corrupt' },
        },
      },
    });

    const res = await (GET as () => Promise<Response>)();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.topPages).toEqual([
      { path: '/', count: 5 },
      { path: 'constructor', count: 3 },
    ]);
    expect(body.devices).toEqual({ desktop: 8, mobile: 0 });
  });

  it('does not leak internal exception messages on 500 errors', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    // Trigger an unexpected throw inside processing via a getter on `days`? Easier:
    // JSON.parse returns `{ days: null }` safely, while a corrupted summary/throw from getConfigOrNull triggers catch.
    state.raw = JSON.stringify({
      summary: { totalViews: 1, lastUpdated: '' },
      days: {},
    });
    // Temporarily force Object.values to throw via Object.defineProperty? Instead pass invalid JSON to hit ENOENT fallback,
    // or verify catch path by making `Object.values` receive a throwing proxy — simplest: spy on `JSON.parse` once.
    const parseSpy = vi.spyOn(JSON, 'parse').mockImplementationOnce(() => ({
      summary: {},
      get days() {
        throw new Error('SENSITIVE_INTERNAL_PATH_/etc/secret');
      },
    }));

    try {
      const res = await (GET as () => Promise<Response>)();
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: 'Failed to fetch analytics' });
      expect(JSON.stringify(body)).not.toContain('SENSITIVE_INTERNAL_PATH');
    } finally {
      parseSpy.mockRestore();
      spy.mockRestore();
    }
  });
});
