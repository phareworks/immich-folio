/**
 * Image proxy route — serves Immich assets to the browser
 * without exposing the Immich server or API key.
 *
 * Usage: GET /api/image/:token?size=thumbnail|preview
 *        GET /api/image/:token?size=preview&w=1440  (next/image loader, lib/imageSize.ts)
 * The :token is an encoded asset ID (not a raw UUID).
 */

import { NextRequest, NextResponse } from 'next/server';
import { immich, ImmichUnavailableError } from '@/lib/immich';
import { diskImageCache } from '@/lib/diskCache';
import { resolveImageSize } from '@/lib/imageSize';
import { checkAssetAccess } from '@/lib/publishedAssets';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { decodeAssetId } from '@/lib/tokens';
import { getConfig } from '@/lib/config';
import { gatePhotoIds } from '@/lib/gate';
import { env } from '@/lib/env';
import { checkRateLimit, getClientIp, retryAfterSeconds } from '@/lib/rate-limit';
import { siteLockResponse } from '@/lib/auth';
import { acquireImageStreamSlot, guardMediaStream } from '@/lib/mediaStreamGuard';

/**
 * Bumping this changes every rendition's ETag, so a revalidating cache fetches
 * fresh bytes instead of replaying a pre-fix copy. Browsers hold these URLs as
 * `immutable` and will not revalidate at all, so a real rollout also needs
 * IMAGE_CACHE_VERSION bumped — that changes the URL itself.
 */
const STRIP_VERSION = 's1';

/** The shape of lib/urls.ts editMarker(): a base-36 timestamp. */
const EDIT_MARKER = /^[0-9a-z]{1,16}$/;
const CACHE_VERSION_RE = /^[A-Za-z0-9._%-]{1,64}$/;

function sanitizeImageContentType(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('application/octet-stream')) {
    return 'image/jpeg';
  }
  if (!lower.startsWith('image/') || lower.includes('svg') || lower.includes('xml')) {
    return 'application/octet-stream';
  }
  return lower;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const config = getConfig();
  // ── Rate limiting ──────────────────────────────────
  const ip = getClientIp(request);
  const { success, remaining, resetAt } = checkRateLimit(`image:${ip}`, config.rateLimitRpm);

  if (!success) {
    const retryAfter = retryAfterSeconds(resetAt);
    const userAgent = request.headers.get('user-agent') || 'unknown';
    console.warn(
      `[Image API] ⚠️ Rate limit exceeded for IP: ${ip} (UA: ${userAgent}). Retry after ${retryAfter}s`,
    );
    // Without Retry-After the browser and next/image back off on their own
    // schedule — a retry storm against a server that just said it was
    // overloaded, and one page issues ~50 of these requests. no-store because
    // the success path serves this URL as `immutable`.
    return NextResponse.json(
      { error: 'Too many requests' },
      {
        status: 429,
        headers: { 'Retry-After': String(retryAfter), 'Cache-Control': 'no-store' },
      },
    );
  }

  // The page-level gate does not cover route handlers — without this a locked
  // site would still serve to anyone holding the URL.
  // The photos the operator chose to show on the password page are the one
  // exception.
  const { id: token } = await params;

  // Decode the opaque token back to an Immich asset ID
  const assetId = decodeAssetId(token);
  const locked = siteLockResponse(request);
  if (locked && !(assetId && gatePhotoIds(config).includes(assetId))) return locked;

  if (!assetId) {
    console.error(`[Image API] ❌ Invalid token: ${token.substring(0, 10)}...`);
    return NextResponse.json({ error: 'Invalid token' }, { status: 400 });
  }

  // Only what the site currently shows (GHSA-gfh4-6275-9gqv): a token stays
  // decodable forever, so an unpublished album or a revoked proofing link
  // would otherwise keep serving. Object-level password gates are verified per
  // request; signed-in admins pass for previews with private, no-store.
  const getCookie = (name: string) => request.cookies.get(name)?.value;
  const access = await checkAssetAccess(assetId, getCookie);
  if (!access.allowed && !(await isAdminAuthenticated({ allowProxyHeader: false }))) {
    return NextResponse.json(
      { error: 'Not found' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const isPrivate = Boolean(config.sitePassword) || !access.isPublic;
  const cacheHeaders: Record<string, string> = isPrivate
    ? { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
    : { 'Cache-Control': 'public, max-age=31536000, immutable' };

  const size = resolveImageSize(
    request.nextUrl.searchParams.get('size'),
    request.nextUrl.searchParams.get('w'),
  );

  // Photos edited in Immich (#831) are always served as edited: the server
  // asks for `edited=true` on every request, whatever the URL says, so a URL
  // stripped of its marker cannot bring back what a crop removed. For a photo
  // that is not edited Immich returns the same bytes (measured on 3.2), and
  // the parameter exists in every supported Immich (since 2.5; Folio needs
  // 3.0). The marker `e` that lib/urls.ts writes for edited photos is only a
  // cache key: it gives the edited rendition a URL (and ETag) of its own, so
  // an `immutable` copy of the unedited one is never reused. A value outside
  // the marker's shape is ignored, so it cannot carry anything into the ETag.
  const editParam = request.nextUrl.searchParams.get('e');
  const edit = editParam && EDIT_MARKER.test(editParam) ? editParam : null;

  // ── Browser Cache Optimization ─────────────────────
  // Use the opaque token to generate a safe ETag without leaking Immich UUIDs.
  // IMAGE_CACHE_VERSION participates so that a bump is not defeated by a client
  // replaying the old ETag against the new URL — the response is served
  // `immutable`, so this only matters after expiry or a cache eviction, but a
  // matching ETag across two different URLs would be wrong either way.
  const rawV = request.nextUrl.searchParams.get('v') ?? '';
  const etagVersion = rawV && CACHE_VERSION_RE.test(rawV) ? rawV : '';
  const etag = `W/"${token}-${size}-${STRIP_VERSION}${edit ? `-e${edit}` : ''}${etagVersion ? `-${etagVersion}` : ''}"`;
  if (request.headers.get('if-none-match') === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: etag,
        ...cacheHeaders,
        'X-RateLimit-Remaining': String(remaining),
      },
    });
  }

  const canDiskCache =
    diskImageCache.isEnabled() && access.allowed && (size === 'thumbnail' || size === 'preview');
  const diskKey = canDiskCache
    ? diskImageCache.keyFor({ token, size, edit, cacheVersion: env.IMAGE_CACHE_VERSION })
    : null;

  if (canDiskCache && diskKey) {
    const cached = await diskImageCache.get(diskKey, size);
    if (cached) {
      return new NextResponse(cached.stream, {
        headers: {
          'Content-Type': sanitizeImageContentType(cached.contentType),
          'Content-Length': String(cached.contentLength),
          ...cacheHeaders,
          ETag: etag,
          'X-RateLimit-Remaining': String(remaining),
          'X-Folio-Cache': 'HIT',
        },
      });
    }
  }

  const releaseSlot = acquireImageStreamSlot(ip);
  if (!releaseSlot) {
    return NextResponse.json(
      { error: 'Too many concurrent media requests' },
      { status: 429, headers: { 'Retry-After': '2', 'Cache-Control': 'no-store' } },
    );
  }

  let result;
  try {
    result = await immich.streamAsset(assetId, size, true);
  } catch (error) {
    releaseSlot();
    // An outage must not look like a deleted photo. These URLs are served with
    // `immutable` on success, and a bare 404 is heuristically cacheable — so
    // without no-store the browser can pin a broken image for the whole session.
    if (error instanceof ImmichUnavailableError) {
      console.error(`[Image API] Immich unavailable for ${assetId}:`, error.message);
      return NextResponse.json(
        { error: 'Immich is currently unavailable' },
        { status: 503, headers: { 'Retry-After': '30', 'Cache-Control': 'no-store' } },
      );
    }
    throw error;
  }

  if (!result) {
    releaseSlot();
    console.error(`[Image API] ❌ Asset not found in Immich: ${assetId} (Size: ${size})`);
    return NextResponse.json(
      { error: 'Asset not found' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const contentType = sanitizeImageContentType(result.contentType);

  const headers: Record<string, string> = {
    'Content-Type': contentType,
    ...cacheHeaders,
    ETag: etag,
    'X-RateLimit-Remaining': String(remaining),
  };

  if (result.contentLength) {
    headers['Content-Length'] = result.contentLength;
  }

  if (canDiskCache && diskKey) {
    // Guard against `?e=` cache-thrashing DoS (arbitrary base36 markers causing
    // endless misses and LRU eviction): rate-limit uncached edit-marker misses
    // per IP and cap disk writes per asset.
    if (edit !== null) {
      const editMissRl = checkRateLimit(`image-edit-miss:${ip}`, 30);
      if (!editMissRl.success) {
        await result.stream.cancel().catch(() => {});
        releaseSlot();
        return NextResponse.json(
          { error: 'Too many requests' },
          {
            status: 429,
            headers: {
              'Retry-After': String(retryAfterSeconds(editMissRl.resetAt)),
              'Cache-Control': 'no-store',
            },
          },
        );
      }
      const allowEditWrite = checkRateLimit(`disk-edit:${assetId}`, 3).success;
      if (!allowEditWrite) {
        headers['X-Folio-Cache'] = 'BYPASS';
        return new NextResponse(
          guardMediaStream(result.stream as ReadableStream<Uint8Array>, releaseSlot, {
            signal: request.signal,
          }),
          { headers },
        );
      }
    }
    headers['X-Folio-Cache'] = 'MISS';
    const bodyStream = diskImageCache.teeAndStore(diskKey, size, result.stream, contentType);
    return new NextResponse(
      guardMediaStream(bodyStream as ReadableStream<Uint8Array>, releaseSlot, {
        signal: request.signal,
      }),
      { headers },
    );
  }

  return new NextResponse(
    guardMediaStream(result.stream as ReadableStream<Uint8Array>, releaseSlot, {
      signal: request.signal,
    }),
    { headers },
  );
}
