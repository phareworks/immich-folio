/**
 * Admin API: browse and search Immich assets for the asset picker.
 * Supports pagination, favourites and a free-text search (#602).
 *
 * Without `favorites`, the photos in albums shared with the API key's user are
 * included. Favourites stay limited to the user's own: Immich never reports
 * another user's stars.
 *
 * Read-only against Immich: `GET /albums` and `POST /search/*`, queries despite
 * the verb.
 */

import { NextRequest, NextResponse } from 'next/server';
import { withAdmin } from '@/lib/admin/withAdmin';
import { cache } from '@/lib/cache';
import { getConfig, type AppConfig } from '@/lib/config';
import { libraryFilter, understandsFilter } from '@/lib/admin/assetSearch';

interface ImmichSearchResult {
  assets: {
    items: Array<{
      id: string;
      type: string;
      originalFileName: string;
      thumbhash: string | null;
      fileCreatedAt: string;
      isFavorite: boolean;
    }>;
    nextCursor?: string | null;
    nextPage: string | null;
  };
}

class ImmichStatusError extends Error {
  constructor(readonly status: number) {
    super(`Immich API returned ${status}`);
  }
}

const PAGE_SIZE = 50;
/** Far beyond any real scroll depth; keeps a crafted `page` away from Immich. */
const MAX_PAGE = 1000;
/** Longer than any filename or description fragment anybody types. */
const MAX_QUERY_LENGTH = 100;

/**
 * A query that is a date — `2024`, `2024-05` or `2024-05-17` — searches by the
 * year, month or day the photo was taken instead of by text. Null for anything
 * else, including impossible dates such as `2024-13` or `2024-02-31`.
 */
function dateRange(q: string): { takenAfter: string; takenBefore: string } | null {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(q);
  if (!m) return null;
  const year = Number(m[1]);
  const month = m[2] ? Number(m[2]) : null;
  const day = m[3] ? Number(m[3]) : null;
  if (month !== null && (month < 1 || month > 12)) return null;
  const start = new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1));
  // Date.UTC rolls 2024-02-31 over into March; refuse rather than guess.
  if (day !== null && start.getUTCDate() !== day) return null;
  const end = new Date(start);
  if (day !== null) end.setUTCDate(end.getUTCDate() + 1);
  else if (month !== null) end.setUTCMonth(end.getUTCMonth() + 1);
  else end.setUTCFullYear(end.getUTCFullYear() + 1);
  return { takenAfter: start.toISOString(), takenBefore: end.toISOString() };
}

/** Long enough for a scroll or a typed query, short enough to notice a new share. */
const SHARED_ALBUMS_TTL_MS = 60_000;

/**
 * Albums other people can see, which includes those shared with this user.
 * Cached, since every scrolled page and typed query asks for them. When the
 * list cannot be read the last known one is used, or none: the user's own
 * photos still work then.
 */
async function sharedAlbumIds(cacheKey: string, config: AppConfig): Promise<string[]> {
  const cached = cache.get<string[]>(cacheKey);
  if (cached) return cached;
  try {
    const res = await fetch(`${config.immich.apiUrl}/albums`, {
      headers: { 'x-api-key': config.immich.apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(config.immichTimeoutMs ?? 15_000),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new ImmichStatusError(res.status);
    }
    const albums = (await res.json()) as Array<{ id: string; shared?: boolean }>;
    const ids = albums.filter((album) => album.shared).map((album) => album.id);
    cache.set(cacheKey, ids, SHARED_ALBUMS_TTL_MS);
    return ids;
  } catch (err) {
    console.error('[Admin] Failed to list shared albums for the asset picker:', err);
    return cache.getStale<string[]>(cacheKey) ?? [];
  }
}

function toPickerAsset(asset: ImmichSearchResult['assets']['items'][number]) {
  return {
    id: asset.id,
    originalFileName: asset.originalFileName,
    fileCreatedAt: asset.fileCreatedAt,
    isFavorite: asset.isFavorite,
  };
}

/** GET: browse (`?page=&favorites=`) or search (`&q=`) the library. */
export const GET = withAdmin(async (request: NextRequest) => {
  const config = getConfig();
  // Credentials, not `needsSetup`: this route is how the operator picks the
  // albums that gallery.yaml is built from, so refusing to run until that file
  // exists is a deadlock (#507).
  if (config.needsCredentials) {
    return NextResponse.json({ error: 'Immich not configured' }, { status: 503 });
  }

  const { searchParams } = new URL(request.url);
  const rawPage = searchParams.get('page') ?? '1';
  const page = /^\d{1,4}$/.test(rawPage) ? Number(rawPage) : NaN;
  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
    return NextResponse.json({ error: 'Invalid page' }, { status: 400 });
  }
  const rawCursor = searchParams.get('cursor');
  const cursor =
    rawCursor !== null &&
    rawCursor.length > 0 &&
    rawCursor.length <= 512 &&
    !/[\r\n\0]/.test(rawCursor)
      ? rawCursor
      : null;
  if (rawCursor !== null && !cursor) {
    return NextResponse.json({ error: 'Invalid cursor' }, { status: 400 });
  }
  const favoritesOnly = searchParams.get('favorites') === 'true';
  const q = (searchParams.get('q') ?? '').trim();
  if (q.length > MAX_QUERY_LENGTH) {
    return NextResponse.json({ error: 'Search query too long' }, { status: 400 });
  }
  const smartRequested = searchParams.get('mode') === 'smart' && q.length > 0;

  const range = q ? dateRange(q) : null;

  let smartFallback = false;
  const sharedKey = `admin-shared-albums:${config.immich.apiUrl}`;
  // A later page without a cursor continues a list from an Immich before 3.2.
  const ownOnly = favoritesOnly || (page > 1 && !cursor);
  const shared = ownOnly ? [] : await sharedAlbumIds(sharedKey, config);
  if (shared.length > 0) {
    const search = async (endpoint: string, body: Record<string, unknown>) => {
      const res = await fetch(`${config.immich.apiUrl}${endpoint}`, {
        method: 'POST',
        headers: {
          'x-api-key': config.immich.apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ ...body, size: PAGE_SIZE, ...(cursor ? { cursor } : {}) }),
        signal: AbortSignal.timeout(config.immichTimeoutMs ?? 15_000),
      });
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        throw new ImmichStatusError(res.status);
      }
      return ((await res.json()) as ImmichSearchResult).assets;
    };

    try {
      let found: ImmichSearchResult['assets'] | null = null;
      if (smartRequested) {
        try {
          // Immich 3.x has no cursor here, so it only offers the best matches.
          found = await search('/search/smart', { query: q, filter: libraryFilter(shared) });
        } catch {
          smartFallback = true;
        }
      }
      found ??= await search('/search/metadata', {
        filter: libraryFilter(shared, range ? { range } : { text: q }),
      });
      if (understandsFilter(found)) {
        const nextCursor = found.nextCursor || null;
        return NextResponse.json({
          assets: found.items.map(toPickerAsset),
          nextPage: nextCursor ? page + 1 : null,
          nextCursor,
          ...(smartFallback ? { smartFallback: true } : {}),
        });
      }
      // Older than 3.2: only the user's own library can be searched, below.
      // Remembered, so the next queries do not try the filter again first.
      cache.set(sharedKey, [], SHARED_ALBUMS_TTL_MS);
      smartFallback = false;
    } catch (err) {
      if (err instanceof ImmichStatusError) {
        return NextResponse.json({ error: `Immich API returned ${err.status}` }, { status: 502 });
      }
      console.error('[Admin] Failed to fetch assets from Immich:', err);
      return NextResponse.json({ error: 'Failed to connect to Immich' }, { status: 502 });
    }
  }

  if (smartRequested) {
    try {
      const smartBody: Record<string, unknown> = {
        query: q,
        type: 'IMAGE',
        size: PAGE_SIZE,
      };
      // Prefer keyset cursor (Immich 4.0+ on /search/smart); fall back to page on 3.x.
      if (cursor) {
        smartBody.cursor = cursor;
      } else if (page > 1) {
        smartBody.page = page;
      }
      if (favoritesOnly) smartBody.isFavorite = true;
      const smartRes = await fetch(`${config.immich.apiUrl}/search/smart`, {
        method: 'POST',
        headers: {
          'x-api-key': config.immich.apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(smartBody),
        signal: AbortSignal.timeout(config.immichTimeoutMs ?? 15_000),
      });
      if (smartRes.ok) {
        const smartData = (await smartRes.json()) as ImmichSearchResult;
        const assets = (smartData.assets?.items ?? []).map(toPickerAsset);
        const nextCursor =
          typeof smartData.assets?.nextCursor === 'string' && smartData.assets.nextCursor.length > 0
            ? smartData.assets.nextCursor
            : null;
        return NextResponse.json({
          assets,
          nextPage: nextCursor || smartData.assets?.nextPage ? page + 1 : null,
          nextCursor,
        });
      }
      await smartRes.body?.cancel().catch(() => {});
      smartFallback = true;
    } catch {
      smartFallback = true;
    }
  }

  const base: Record<string, unknown> = {
    type: 'IMAGE',
    size: PAGE_SIZE,
    order: 'desc',
    isNotInAlbum: false,
  };
  if (favoritesOnly) base.isFavorite = true;

  // Immich's metadata search ANDs its fields, so "filename or description"
  // takes two searches whose pages are merged.
  const bodies: Record<string, unknown>[] = range
    ? [{ ...base, ...range }]
    : q
      ? [
          { ...base, originalFileName: q },
          { ...base, description: q },
        ]
      : [base];

  if (bodies.length === 1) {
    if (cursor) {
      bodies[0].cursor = cursor;
    } else if (page > 1) {
      bodies[0].page = page;
    }
  } else if (page > 1) {
    for (const body of bodies) body.page = page;
  }

  try {
    const results = await Promise.all(
      bodies.map(async (body) => {
        const res = await fetch(`${config.immich.apiUrl}/search/metadata`, {
          method: 'POST',
          headers: {
            'x-api-key': config.immich.apiKey,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(config.immichTimeoutMs ?? 15_000),
        });
        if (!res.ok) {
          await res.body?.cancel().catch(() => {});
          throw new ImmichStatusError(res.status);
        }
        return (await res.json()) as ImmichSearchResult;
      }),
    );

    const seen = new Set<string>();
    const assets = results
      .flatMap((r) => r.assets.items)
      .filter((a) => {
        if (seen.has(a.id)) return false;
        seen.add(a.id);
        return true;
      })
      .map(toPickerAsset);

    const singleCursor =
      bodies.length === 1 &&
      typeof results[0].assets.nextCursor === 'string' &&
      results[0].assets.nextCursor.length > 0
        ? results[0].assets.nextCursor
        : null;
    const hasMore =
      singleCursor !== null ||
      results.some((r) => Boolean(r.assets.nextPage || r.assets.nextCursor));

    return NextResponse.json({
      assets,
      nextPage: hasMore ? page + 1 : null,
      nextCursor: singleCursor,
      ...(smartFallback ? { smartFallback: true } : {}),
    });
  } catch (err) {
    if (err instanceof ImmichStatusError) {
      return NextResponse.json({ error: `Immich API returned ${err.status}` }, { status: 502 });
    }
    console.error('[Admin] Failed to fetch assets from Immich:', err);
    return NextResponse.json({ error: 'Failed to connect to Immich' }, { status: 502 });
  }
});
