import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/admin/auth', () => ({
  isAdminEnabled: () => true,
  isAdminAuthenticated: async () => true,
  COOKIE_NAME: 'folio_admin_session',
}));

vi.mock('@/lib/config', () => ({
  getConfig: vi.fn(() => ({
    needsCredentials: false,
    immich: { apiUrl: 'http://immich.test/api', apiKey: 'key' },
  })),
}));

import { cache } from '@/lib/cache';
import { GET } from '../assets/route';

type Item = { id: string; originalFileName: string; fileCreatedAt: string; isFavorite: boolean };
const item = (id: string): Item => ({
  id,
  originalFileName: `${id}.jpg`,
  fileCreatedAt: '2024-05-17T10:00:00.000Z',
  isFavorite: false,
});

/** Searches only; the album list is answered separately, from `albums`. */
let fetchMock: ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;
let albums: () => Response;
let albumCalls: Array<RequestInit | undefined>;
const shareAlbums = (...ids: string[]) => {
  albums = () =>
    new Response(
      JSON.stringify([
        ...ids.map((id) => ({ id, shared: true })),
        { id: 'private-album', shared: false },
      ]),
      { status: 200 },
    );
};
function stubFetch() {
  cache.clear();
  fetchMock = vi.fn();
  albumCalls = [];
  shareAlbums();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('/albums')) return fetchMock(url, init);
    albumCalls.push(init);
    return albums();
  });
}
const bodies = () =>
  fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string));

function respond(
  ...pages: Array<{ items: Item[]; nextPage?: string | null; nextCursor?: string | null }>
) {
  for (const p of pages) {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ assets: p }), { status: 200 }));
  }
}

async function get(query: string) {
  const res = await GET(new NextRequest(`http://localhost/api/admin/assets?${query}`));
  return { status: res.status, body: await res.json() };
}

describe('GET /api/admin/assets — search (#602)', () => {
  beforeEach(stubFetch);
  afterEach(() => vi.unstubAllGlobals());

  it('browses without a query in one Immich call', async () => {
    respond({ items: [item('a')], nextPage: '2' });
    const { status, body } = await get('page=1&favorites=true');
    expect(status).toBe(200);
    expect(body).toEqual({ assets: [item('a')], nextPage: 2, nextCursor: null });
    expect(bodies()).toEqual([expect.objectContaining({ isFavorite: true })]);
    expect(bodies()[0]).not.toHaveProperty('page');
    expect(bodies()[0]).not.toHaveProperty('cursor');
    expect(bodies()[0]).not.toHaveProperty('originalFileName');
  });

  it('forwards keyset cursor pagination on /search/metadata and falls back to page for 3.x', async () => {
    respond({ items: [item('a')], nextCursor: 'cur-2' });
    const first = await get('page=1&favorites=false');
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ assets: [item('a')], nextPage: 2, nextCursor: 'cur-2' });
    expect(bodies()[0]).not.toHaveProperty('page');
    expect(bodies()[0]).not.toHaveProperty('cursor');

    respond({ items: [item('b')], nextCursor: null, nextPage: null });
    const second = await get('page=2&favorites=false&cursor=cur-2');
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ assets: [item('b')], nextPage: null, nextCursor: null });
    expect(bodies()[1]).toMatchObject({ cursor: 'cur-2' });
    expect(bodies()[1]).not.toHaveProperty('page');

    respond({ items: [item('c')], nextPage: null });
    const legacy = await get('page=2&favorites=false');
    expect(legacy.status).toBe(200);
    expect(bodies()[2]).toMatchObject({ page: 2 });
    expect(bodies()[2]).not.toHaveProperty('cursor');
  });

  it('rejects an invalid cursor before calling Immich', async () => {
    const tooLong = await get(`cursor=${'a'.repeat(513)}`);
    expect(tooLong.status).toBe(400);
    const withNewline = await get('cursor=bad%0Acursor');
    expect(withNewline.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('searches filename and description and merges without duplicates', async () => {
    respond(
      { items: [item('a'), item('b')], nextPage: null },
      { items: [item('b'), item('c')], nextPage: '2' },
    );
    const { body } = await get('page=1&q=%20harbour%20');
    expect(bodies()).toEqual([
      expect.objectContaining({ originalFileName: 'harbour' }),
      expect.objectContaining({ description: 'harbour' }),
    ]);
    expect(body.assets.map((a: Item) => a.id)).toEqual(['a', 'b', 'c']);
    expect(body.nextPage).toBe(2);
  });

  it.each([
    ['2024', '2024-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z'],
    ['2024-02', '2024-02-01T00:00:00.000Z', '2024-03-01T00:00:00.000Z'],
    ['2024-02-29', '2024-02-29T00:00:00.000Z', '2024-03-01T00:00:00.000Z'],
  ])('treats %s as a taken-date range', async (q, after, before) => {
    respond({ items: [], nextPage: null });
    await get(`q=${q}`);
    expect(bodies()).toEqual([expect.objectContaining({ takenAfter: after, takenBefore: before })]);
  });

  it('falls back to text search for an impossible date', async () => {
    respond({ items: [], nextPage: null }, { items: [], nextPage: null });
    await get('q=2023-02-29');
    expect(bodies()[0]).toMatchObject({ originalFileName: '2023-02-29' });
  });

  it.each(['0', '-1', 'abc', '1.5', '99999', '1e3'])('rejects page=%s', async (page) => {
    const { status } = await get(`page=${page}`);
    expect(status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an overlong query before calling Immich', async () => {
    const { status } = await get(`q=${'x'.repeat(101)}`);
    expect(status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps an Immich error to 502', async () => {
    fetchMock.mockResolvedValue(new Response('nope', { status: 500 }));
    const { status } = await get('q=x');
    expect(status).toBe(502);
  });

  it('calls POST /search/smart when mode=smart is requested', async () => {
    respond({ items: [item('clip-1')], nextCursor: 'smart-2' });
    const { status, body } = await get('page=1&favorites=true&q=sunset%20beach&mode=smart');
    expect(status).toBe(200);
    expect(body).toEqual({ assets: [item('clip-1')], nextPage: 2, nextCursor: 'smart-2' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('http://immich.test/api/search/smart');
    expect(bodies()[0]).toEqual({
      query: 'sunset beach',
      type: 'IMAGE',
      size: 50,
      isFavorite: true,
    });

    respond({ items: [item('clip-2')], nextCursor: null });
    const second = await get('page=2&favorites=true&q=sunset%20beach&mode=smart&cursor=smart-2');
    expect(second.status).toBe(200);
    expect(bodies()[1]).toEqual({
      query: 'sunset beach',
      type: 'IMAGE',
      size: 50,
      cursor: 'smart-2',
      isFavorite: true,
    });
  });

  it('falls back to /search/metadata with smartFallback: true when /search/smart fails', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('CLIP unavailable', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ assets: { items: [item('fn')], nextPage: null } }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ assets: { items: [item('desc')], nextPage: null } }), {
          status: 200,
        }),
      );

    const { status, body } = await get('page=1&q=harbour&mode=smart');
    expect(status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe('http://immich.test/api/search/smart');
    expect(fetchMock.mock.calls[1][0]).toBe('http://immich.test/api/search/metadata');
    expect(fetchMock.mock.calls[2][0]).toBe('http://immich.test/api/search/metadata');
    expect(body).toEqual({
      assets: [item('fn'), item('desc')],
      nextPage: null,
      nextCursor: null,
      smartFallback: true,
    });
  });

  it('falls back to /search/metadata when /search/smart throws a network error', async () => {
    fetchMock
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ assets: { items: [item('a')], nextPage: null } }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ assets: { items: [], nextPage: null } }), { status: 200 }),
      );

    const { status, body } = await get('page=1&q=harbour&mode=smart');
    expect(status).toBe(200);
    expect(body.smartFallback).toBe(true);
    expect(body.assets.map((a: Item) => a.id)).toEqual(['a']);
  });
});

describe('GET /api/admin/assets — photos in shared albums', () => {
  beforeEach(stubFetch);
  afterEach(() => vi.unstubAllGlobals());

  const own = { type: { eq: 'IMAGE' } };
  const inShared = { albumIds: { any: ['s1', 's2'] } };

  it('browses own and shared photos in one call, page by cursor', async () => {
    shareAlbums('s1', 's2');
    respond({ items: [item('a')], nextCursor: 'cur-2' }, { items: [item('b')], nextCursor: null });
    const first = await get('page=1&favorites=false');
    expect(first.body).toEqual({ assets: [item('a')], nextPage: 2, nextCursor: 'cur-2' });
    const second = await get('page=2&favorites=false&cursor=cur-2');
    expect(second.body).toEqual({ assets: [item('b')], nextPage: null, nextCursor: null });

    const filter = { type: { eq: 'IMAGE' }, trashedAt: { eq: null }, or: [own, inShared] };
    // Exact: Immich rejects a filter combined with any of the flat fields.
    expect(bodies()).toEqual([
      { size: 50, filter },
      { size: 50, filter, cursor: 'cur-2' },
    ]);
  });

  it('searches both by date', async () => {
    shareAlbums('s1', 's2');
    respond({ items: [], nextCursor: null });
    await get('q=2025');
    expect(bodies()[0].filter).toMatchObject({
      takenAt: { gte: '2025-01-01T00:00:00.000Z', lte: '2026-01-01T00:00:00.000Z' },
      or: [own, inShared],
    });
  });

  it('searches both by filename or description', async () => {
    shareAlbums('s1', 's2');
    respond({ items: [], nextCursor: null });
    await get('q=harbour');
    expect(bodies()[0].filter.or).toEqual([
      { ...own, originalFileName: { like: 'harbour' } },
      { ...own, description: { like: 'harbour' } },
      { ...inShared, originalFileName: { like: 'harbour' } },
      { ...inShared, description: { like: 'harbour' } },
    ]);
  });

  it('includes both in smart search, and falls back to text', async () => {
    shareAlbums('s1', 's2');
    respond({ items: [item('clip')], nextCursor: null });
    expect((await get('q=cat&mode=smart')).body.assets).toEqual([item('clip')]);
    expect(fetchMock.mock.calls[0][0]).toBe('http://immich.test/api/search/smart');
    expect(bodies()[0]).toMatchObject({ query: 'cat', filter: { or: [own, inShared] } });

    fetchMock.mockResolvedValueOnce(new Response('off', { status: 400 }));
    respond({ items: [item('text')], nextCursor: null });
    const { body } = await get('q=cat&mode=smart');
    expect(body).toMatchObject({ assets: [item('text')], smartFallback: true });
  });

  it('leaves Favorites to the own library', async () => {
    shareAlbums('s1');
    respond({ items: [], nextPage: null });
    await get('favorites=true');
    expect(bodies()[0]).toMatchObject({ isFavorite: true });
    expect(bodies()[0]).not.toHaveProperty('filter');
  });

  it('discards the answer of an Immich too old to know the filter', async () => {
    shareAlbums('s1');
    respond({ items: [item('video')], nextPage: null }, { items: [item('own')], nextPage: null });
    expect((await get('page=1')).body.assets).toEqual([item('own')]);
    expect(bodies()[1]).toMatchObject({ type: 'IMAGE' });
  });

  it('still shows own photos when the album list fails', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    albums = () => new Response('nope', { status: 403 });
    respond({ items: [item('own')], nextPage: null });
    expect((await get('page=1')).body.assets).toEqual([item('own')]);
  });

  it('lists the albums once for a whole scroll or typed query', async () => {
    shareAlbums('s1');
    respond(
      { items: [], nextCursor: 'cur-2' },
      { items: [], nextCursor: null },
      { items: [], nextCursor: null },
    );
    await get('page=1');
    await get('page=2&cursor=cur-2');
    await get('q=har');
    expect(albumCalls).toHaveLength(1);
    expect(bodies().every((body) => 'filter' in body)).toBe(true);
  });

  it('keeps the last known albums when refreshing the list fails', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    try {
      shareAlbums('s1');
      respond({ items: [], nextCursor: 'cur-2' }, { items: [], nextCursor: null });
      await get('page=1');
      vi.setSystemTime(Date.now() + 61_000);
      albums = () => new Response('nope', { status: 500 });
      await get('page=2&cursor=cur-2');
      expect(albumCalls).toHaveLength(2);
      expect(bodies()[1].filter.or[1]).toEqual({ albumIds: { any: ['s1'] } });
    } finally {
      vi.useRealTimers();
    }
  });

  it('tries the filter once on an older Immich, and pages it by number', async () => {
    shareAlbums('s1');
    respond(
      { items: [item('video')], nextPage: '2' },
      { items: [item('own')], nextPage: '2' },
      { items: [item('own-2')], nextPage: null },
    );
    expect((await get('page=1')).body.nextPage).toBe(2);
    cache.clear();
    expect((await get('page=2')).body.assets).toEqual([item('own-2')]);
    expect(bodies().map((body) => 'filter' in body)).toEqual([true, false, false]);
    expect(bodies()[2]).toMatchObject({ page: 2 });
  });

  it('falls back when smart search on an older Immich ignores the filter', async () => {
    shareAlbums('s1');
    // Immich 3.0 and 3.1: no `nextCursor` in the answer at all.
    respond({ items: [item('video')], nextPage: null }, { items: [item('own')], nextPage: null });
    const { body } = await get('q=cat&mode=smart');
    expect(body).toEqual({ assets: [item('own')], nextPage: null, nextCursor: null });
    expect(bodies()[1]).toMatchObject({ query: 'cat', type: 'IMAGE' });
  });

  it('puts the timeout on every call and releases failed answers', async () => {
    shareAlbums('s1');
    const failed = new Response('nope', { status: 500 });
    const cancel = vi.spyOn(failed.body!, 'cancel');
    fetchMock.mockResolvedValueOnce(failed);
    expect((await get('page=1')).status).toBe(502);
    expect(cancel).toHaveBeenCalled();
    expect(albumCalls[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('maps an Immich error to 502', async () => {
    shareAlbums('s1');
    fetchMock.mockResolvedValue(new Response('nope', { status: 500 }));
    expect((await get('q=x')).status).toBe(502);
  });
});
