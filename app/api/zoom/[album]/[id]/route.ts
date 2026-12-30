/**
 * The full-resolution image behind the lightbox zoom (#467).
 *
 * Shaped like the download route, and for the same reason: this hands out a
 * file at full resolution, so it re-checks everything instead of treating the
 * asset token as the capability the image proxy does.
 *
 *   - the album must be on the allowlist,
 *   - the visitor must be able to reach it by a route on which zoom resolves
 *     on — album, then subpage, then `zoom` in settings.yaml — with every
 *     password gate on that route satisfied,
 *   - the asset must currently be published and belong to that album, and
 *   - it must have a zoomable source (lib/zoomSource.ts).
 *
 * What it sends:
 *
 *   - JPEG and AVIF originals as they are stored, minus their location: GPS and
 *     sub-city place names are removed in place on the way through
 *     (lib/locationScrub.ts), so the length still holds.
 *   - For formats a browser cannot show (HEIC, RAW, TIFF, …), Immich's
 *     full-size JPEG rendition, through the same scrubber. When Immich has
 *     none — full-size previews switched off, or the asset not yet processed —
 *     the answer is 404 and the lightbox stays on the preview.
 *   - For a photo edited in Immich, whatever its format, the edited full-size
 *     rendition (#831), through the same scrubber, so the zoom shows the crop
 *     and rotation the preview shows.
 *
 * Whatever the source, only a file the scrubber recognised and cleaned goes
 * out, and only as JPEG or AVIF. A format it passes through untouched (a PNG
 * labelled as JPEG, a WebP rendition) is refused rather than sent with
 * whatever metadata it carries.
 */

import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { immich, ImmichUnavailableError } from '@/lib/immich';
import { decodeAssetId } from '@/lib/tokens';
import { getConfig } from '@/lib/config';
import { checkRateLimit, getClientIp, retryAfterSeconds } from '@/lib/rate-limit';
import { isAlbumZoomReachable, siteLockResponse } from '@/lib/auth';
import { isPublishedAsset } from '@/lib/publishedAssets';
import { serveZoomAsset } from '@/lib/zoomResponse';

export const dynamic = 'force-dynamic';

/**
 * Per client IP and minute. A zoom is one deliberate gesture per photo, and
 * each answer is a full-resolution file off the Immich server — 7 MB for a
 * 60 MP JPEG. Twenty a minute is a zoom every three seconds, sustained, which
 * a visitor checking focus does not reach; a script pulling originals does.
 * Below the download route's 30: a download is rarer still, but zooming is
 * offered on whole albums that never opted into downloads.
 */
const ZOOM_RPM = 20;

const NO_STORE = { 'Cache-Control': 'no-store' };

/** One 404 for every refusal, so the response never says which check failed. */
const notFound = () =>
  NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });

const unavailable = () =>
  NextResponse.json(
    { error: 'Immich is currently unavailable' },
    { status: 503, headers: { ...NO_STORE, 'Retry-After': '30' } },
  );

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ album: string; id: string }> },
) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`zoom:${ip}`, ZOOM_RPM);
  if (!rl.success) {
    return NextResponse.json(
      { error: 'Too many requests' },
      {
        status: 429,
        headers: { ...NO_STORE, 'Retry-After': String(retryAfterSeconds(rl.resetAt)) },
      },
    );
  }

  const locked = siteLockResponse(request);
  if (locked) return locked;

  const { album: albumToken, id: assetToken } = await params;
  const albumId = decodeAssetId(albumToken);
  const assetId = decodeAssetId(assetToken);
  if (!albumId || !assetId) return notFound();

  const config = getConfig();
  if (!config.albums.includes(albumId)) return notFound();

  // Zoom on, and a route to the album the visitor could have taken. A route
  // handler is reached without passing through the page, so the page's gates
  // are asked again here.
  const cookieStore = await cookies();
  const getCookie = (name: string) => cookieStore.get(name)?.value;
  if (!isAlbumZoomReachable(albumId, getCookie)) return notFound();

  // Same membership test as the image proxy: an album taken offline or an
  // asset removed from it stops being served at once, not after the cache.
  if (!(await isPublishedAsset(assetId))) return notFound();

  let album;
  try {
    album = await immich.getAlbum(albumId);
  } catch (error) {
    if (error instanceof ImmichUnavailableError) return unavailable();
    throw error;
  }
  if (!album) return notFound();

  // The asset has to be in the album that authorised the zoom.
  const asset = album.assets.find((candidate) => candidate.id === assetId);
  if (!asset) return notFound();

  return serveZoomAsset(asset, { ip, signal: request.signal });
}
