/**
 * GET /api/proof/:token/download/:id — single original file download on a
 * client proofing or event-collection link.
 *
 * Mirrors `/api/download/[album]/[id]` security checks (rate limit, location
 * metadata scrubbing, non-scrubbable GPS refusal, private no-store headers),
 * authorized via `resolveProofAccess()` so unpublished albums work safely.
 */

import { NextRequest, NextResponse } from 'next/server';
import { contentDisposition, editedDownloadName } from '@/lib/downloadName';
import { immich, ImmichUnavailableError } from '@/lib/immich';
import { scrubLocationStream } from '@/lib/locationScrub';
import { acquireMediaStreamSlot, guardMediaStream } from '@/lib/mediaStreamGuard';
import { resolveProofAccess } from '@/lib/proofAccess';
import { downloadsRemaining } from '@/lib/proofSessions';
import { getClientIp } from '@/lib/rate-limit';
import { decodeAssetId } from '@/lib/tokens';
import { parseContentRange, planPlayback } from '@/lib/videoPlayback';

export const dynamic = 'force-dynamic';

const DOWNLOAD_RPM = 60;
const NO_STORE = { 'Cache-Control': 'no-store' };

const notFound = () =>
  NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string; id: string }> },
) {
  const { token, id: assetToken } = await params;
  const access = await resolveProofAccess(request, token, 'proof-download', DOWNLOAD_RPM);
  if ('error' in access) return access.error;

  if (access.session.download === 'none') return notFound();
  if (downloadsRemaining(access.session) === 0) {
    return NextResponse.json(
      { error: 'Download limit reached' },
      { status: 403, headers: NO_STORE },
    );
  }

  const assetId = decodeAssetId(assetToken);
  if (!assetId) return notFound();

  if (access.session.download === 'selection' && !access.session.selection.includes(assetId)) {
    return notFound();
  }

  const asset = access.assets.find((candidate) => candidate.id === assetId);
  if (!asset) return notFound();

  // Pre-flight video originals via ranged moov inspection so MP4s carrying
  // un-scrubbable timed GPS tracks (GoPro gpmd, Google camm, Sony rtmd) are
  // refused before a single byte is streamed (F-22).
  if (asset.type === 'VIDEO' && typeof immich.streamOriginalRange === 'function') {
    try {
      const videoPlan = await planPlayback(async (start, end) => {
        const res = await immich.streamOriginalRange(assetId, `bytes=${start}-${end}`);
        if (!res) return null;
        const range = parseContentRange(res.contentRange);
        if (res.status !== 206 || !range || range.start !== start || range.total <= 0) {
          await res.stream.cancel().catch(() => {});
          return null;
        }
        const reader = res.stream.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        const wanted = end - start + 1;
        try {
          while (total < wanted) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            total += value.length;
          }
        } finally {
          await reader.cancel().catch(() => {});
        }
        const bytes = new Uint8Array(Math.min(total, wanted));
        let off = 0;
        for (const c of chunks) {
          if (off >= bytes.length) break;
          bytes.set(c.subarray(0, bytes.length - off), off);
          off += c.length;
        }
        return { bytes, total: range.total };
      });
      if (!videoPlan.ok && /timed GPS metadata track/i.test(videoPlan.reason)) {
        console.warn(`[ProofDownload] Refused original video ${assetId}: ${videoPlan.reason}.`);
        return notFound();
      }
    } catch {
      // Fall through to streaming scrubber if ranged inspection is unavailable.
    }
  }

  const releaseSlot = acquireMediaStreamSlot(getClientIp(request));
  if (!releaseSlot) {
    return NextResponse.json(
      { error: 'Too many concurrent media requests' },
      { status: 429, headers: { 'Retry-After': '2', ...NO_STORE } },
    );
  }

  let result;
  try {
    result = await immich.streamAsset(assetId, 'original', asset.isEdited === true);
  } catch (error) {
    releaseSlot();
    if (error instanceof ImmichUnavailableError) {
      return NextResponse.json(
        { error: 'Immich is currently unavailable' },
        { status: 503, headers: { 'Retry-After': '30', ...NO_STORE } },
      );
    }
    throw error;
  }
  if (!result) {
    releaseSlot();
    return notFound();
  }

  let scrubbed;
  try {
    scrubbed = await scrubLocationStream(result.stream as ReadableStream<Uint8Array>);
  } catch (error) {
    releaseSlot();
    console.error(`[ProofDownload] Reading original ${assetId} failed:`, error);
    return NextResponse.json(
      { error: 'Immich is currently unavailable' },
      { status: 503, headers: { 'Retry-After': '30', ...NO_STORE } },
    );
  }
  if (!scrubbed.ok) {
    releaseSlot();
    console.warn(
      `[ProofDownload] Refused original ${assetId}: its location metadata could not be removed (${scrubbed.reason}).`,
    );
    return notFound();
  }

  const hasKnownLocation = asset.exifInfo?.latitude != null || asset.exifInfo?.longitude != null;
  if (scrubbed.format === 'passthrough' && hasKnownLocation) {
    await scrubbed.stream.cancel().catch(() => {});
    releaseSlot();
    console.warn(
      `[ProofDownload] Refused ${assetId}: non-scrubbable format (${result.contentType || 'unknown'}) has GPS coordinates.`,
    );
    return notFound();
  }

  if (asset.isEdited === true && scrubbed.format === 'passthrough') {
    await scrubbed.stream.cancel().catch(() => {});
    releaseSlot();
    console.warn(
      `[ProofDownload] Refused edited asset ${assetId}: Immich sent ${result.contentType || 'no type'}, which is not a scrubbable image format.`,
    );
    return notFound();
  }

  const headers: Record<string, string> = {
    'Content-Type': result.contentType || 'application/octet-stream',
    'Content-Disposition': contentDisposition(
      asset.isEdited === true
        ? editedDownloadName(asset.originalFileName, result.contentType)
        : asset.originalFileName,
    ),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Accel-Buffering': 'no',
  };
  if (result.contentLength) headers['Content-Length'] = result.contentLength;

  return new NextResponse(
    guardMediaStream(scrubbed.stream, releaseSlot, { signal: request.signal }),
    { headers },
  );
}
