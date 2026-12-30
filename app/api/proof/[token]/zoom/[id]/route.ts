/**
 * GET /api/proof/:token/zoom/:id — full-resolution image for 1:1 sharpness
 * zoom on a client proofing link (#932).
 *
 * Uses `resolveProofAccess()` rather than the public `/api/zoom` allowlist so
 * unpublished proofing albums can still zoom into their photos safely.
 */

import { NextRequest, NextResponse } from 'next/server';
import { resolveProofAccess } from '@/lib/proofAccess';
import { isProofZoomAllowed } from '@/lib/proofSessions';
import { getConfigOrNull } from '@/lib/config';
import { getClientIp } from '@/lib/rate-limit';
import { decodeAssetId } from '@/lib/tokens';
import { serveZoomAsset } from '@/lib/zoomResponse';

export const dynamic = 'force-dynamic';

/** Same per-IP budget as `/api/zoom/[album]/[id]`. */
const ZOOM_RPM = 20;

const NO_STORE = { 'Cache-Control': 'no-store' };

const notFound = () =>
  NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string; id: string }> },
) {
  const { token, id: assetToken } = await params;
  const access = await resolveProofAccess(request, token, 'proof-zoom', ZOOM_RPM);
  if ('error' in access) return access.error;

  const siteZoom = getConfigOrNull()?.zoom === true;
  if (!isProofZoomAllowed(access.session, siteZoom)) return notFound();

  const assetId = decodeAssetId(assetToken);
  if (!assetId) return notFound();

  const asset = access.assets.find((candidate) => candidate.id === assetId);
  if (!asset) return notFound();

  return serveZoomAsset(asset, { ip: getClientIp(request), signal: request.signal });
}
