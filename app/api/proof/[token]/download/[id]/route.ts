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
import { resolveProofAccess } from '@/lib/proofAccess';
import { downloadsRemaining } from '@/lib/proofSessions';
import { decodeAssetId } from '@/lib/tokens';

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

  let result;
  try {
    result = await immich.streamAsset(assetId, 'original', asset.isEdited === true);
  } catch (error) {
    if (error instanceof ImmichUnavailableError) {
      return NextResponse.json(
        { error: 'Immich is currently unavailable' },
        { status: 503, headers: { 'Retry-After': '30', ...NO_STORE } },
      );
    }
    throw error;
  }
  if (!result) return notFound();

  let scrubbed;
  try {
    scrubbed = await scrubLocationStream(result.stream as ReadableStream<Uint8Array>);
  } catch (error) {
    console.error(`[ProofDownload] Reading original ${assetId} failed:`, error);
    return NextResponse.json(
      { error: 'Immich is currently unavailable' },
      { status: 503, headers: { 'Retry-After': '30', ...NO_STORE } },
    );
  }
  if (!scrubbed.ok) {
    console.warn(
      `[ProofDownload] Refused original ${assetId}: its location metadata could not be removed (${scrubbed.reason}).`,
    );
    return notFound();
  }

  const hasKnownLocation = asset.exifInfo?.latitude != null || asset.exifInfo?.longitude != null;
  if (scrubbed.format === 'passthrough' && hasKnownLocation) {
    await scrubbed.stream.cancel().catch(() => {});
    console.warn(
      `[ProofDownload] Refused ${assetId}: non-scrubbable format (${result.contentType || 'unknown'}) has GPS coordinates.`,
    );
    return notFound();
  }

  if (asset.isEdited === true && scrubbed.format === 'passthrough') {
    await scrubbed.stream.cancel().catch(() => {});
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

  return new NextResponse(scrubbed.stream, { headers });
}
