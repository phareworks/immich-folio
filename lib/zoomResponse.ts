import { NextResponse } from 'next/server';
import { immich, ImmichUnavailableError, type ImmichAsset } from '@/lib/immich';
import { scrubLocationStream } from '@/lib/locationScrub';
import { ZOOM_CONTENT_TYPES, zoomSourceFor } from '@/lib/zoomSource';
import {
  acquireMediaStreamSlot,
  guardMediaStream,
  MEDIA_SLOT_RETRY_AFTER,
} from '@/lib/mediaStreamGuard';

const NO_STORE = { 'Cache-Control': 'no-store' };

const zoomNotFound = () =>
  NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });

const zoomUnavailable = () =>
  NextResponse.json(
    { error: 'Immich is currently unavailable' },
    { status: 503, headers: { ...NO_STORE, 'Retry-After': '30' } },
  );

export interface ServeZoomOptions {
  ip?: string;
  signal?: AbortSignal;
}

/**
 * Stream a scrubbed full-resolution image for lightbox 1:1 zoom (#467, #932).
 *
 * Callers must perform all route-specific authorization checks first:
 * - `/api/zoom/[album]/[id]` checks album allowlist, password gates, zoom flag,
 *   and published asset membership.
 * - `/api/proof/[token]/zoom/[id]` checks the proofing session token, expiry,
 *   site lock, and album membership.
 */
export async function serveZoomAsset(
  asset: ImmichAsset,
  options?: ServeZoomOptions,
): Promise<NextResponse> {
  const source = zoomSourceFor(asset);
  if (!source) return zoomNotFound();

  const releaseSlot = options?.ip ? acquireMediaStreamSlot(options.ip) : () => {};
  if (!releaseSlot) {
    return NextResponse.json(
      { error: 'Too many concurrent streams' },
      { status: 429, headers: { ...NO_STORE, 'Retry-After': String(MEDIA_SLOT_RETRY_AFTER) } },
    );
  }

  let handedOver = false;
  try {
    let result;
    try {
      // An edited photo (#831) is zoomed into Immich's edited full-size
      // rendition, never its original, which is the unedited file. Redirects
      // are not followed here either: should Immich send one, it would be to a
      // smaller rendition, which must not pass for full resolution.
      result =
        source === 'original'
          ? await immich.streamAsset(asset.id, 'original', false, options?.signal)
          : await immich.streamFullsize(asset.id, source === 'edited', options?.signal);
    } catch (error) {
      if (error instanceof ImmichUnavailableError) return zoomUnavailable();
      throw error;
    }
    // For `fullsize` this is the common "Immich has no rendition" case.
    if (!result) return zoomNotFound();

    const contentType = result.contentType.toLowerCase().split(';')[0].trim();
    if (!ZOOM_CONTENT_TYPES.has(contentType)) {
      await (result.stream as ReadableStream).cancel().catch(() => {});
      console.warn(`[Zoom] Refused ${asset.id}: Immich sent ${contentType || 'no type'}.`);
      return zoomNotFound();
    }

    let scrubbed;
    try {
      scrubbed = await scrubLocationStream(result.stream as ReadableStream<Uint8Array>);
    } catch (error) {
      console.error(`[Zoom] Reading ${source} ${asset.id} failed:`, error);
      return zoomUnavailable();
    }
    if (!scrubbed.ok) {
      console.warn(
        `[Zoom] Refused ${asset.id}: its location metadata could not be removed (${scrubbed.reason}).`,
      );
      return zoomNotFound();
    }
    if (scrubbed.format !== 'jpeg' && scrubbed.format !== 'heif') {
      // Labelled JPEG/AVIF, but not a JPEG or HEIF-family file.
      await scrubbed.stream.cancel().catch(() => {});
      console.warn(`[Zoom] Refused ${asset.id}: not a JPEG or HEIF-family file.`);
      return zoomNotFound();
    }

    const headers: Record<string, string> = {
      'Content-Type': contentType,
      // Shown in the page, never saved by a click.
      'Content-Disposition': 'inline',
      // Private: the answer depends on this visitor's cookies or proof token, so
      // a shared cache must not hand it to the next one. An hour in the
      // visitor's own cache makes a second zoom into the same photo free.
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    };
    // Scrubbing overwrites in place, so the upstream length still holds.
    if (result.contentLength) headers['Content-Length'] = result.contentLength;

    handedOver = true;
    const guarded = guardMediaStream(scrubbed.stream, releaseSlot, { signal: options?.signal });
    return new NextResponse(guarded, { headers });
  } finally {
    if (!handedOver) releaseSlot();
  }
}
