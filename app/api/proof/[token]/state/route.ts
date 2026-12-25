/**
 * GET /api/proof/:token/state?since=<rev> — lightweight state polling endpoint
 * so concurrent reviewers see each other's votes, flags, and comments.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getConfig } from '@/lib/config';
import { immich, ImmichUnavailableError } from '@/lib/immich';
import { proofError, resolveProofAccess } from '@/lib/proofAccess';
import { buildClientProofSnapshot } from '@/lib/proofSessions';
import { encodeAssetId } from '@/lib/tokens';

export const dynamic = 'force-dynamic';

const STATE_RPM = 120;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const access = await resolveProofAccess(request, token, 'proof-state', STATE_RPM, {
    skipAlbum: true,
  });
  if ('error' in access) return access.error;

  const sinceParam = request.nextUrl.searchParams.get('since');
  const since = sinceParam !== null ? Number(sinceParam) : NaN;
  const currentRevision = access.session.revision ?? 0;

  if (Number.isInteger(since) && since >= 0 && currentRevision <= since) {
    return NextResponse.json(
      { unchanged: true, revision: currentRevision },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  let merged;
  try {
    merged = await immich.getProofingSessionAlbum(access.session);
  } catch (error) {
    if (error instanceof ImmichUnavailableError) {
      return proofError(503, 'Immich is currently unavailable', { 'Retry-After': '30' });
    }
    throw error;
  }
  if (!merged) return proofError(404, 'Not found');

  const assets = merged.album.assets.filter((a) => a.type === 'IMAGE' || a.type === 'VIDEO');
  const snapshot = buildClientProofSnapshot(access.session, assets, encodeAssetId);
  return NextResponse.json(
    {
      unchanged: false,
      ...snapshot,
      uploadTargets: getConfig().proofing?.allowGuestUploads === true ? snapshot.uploadTargets : [],
      reviewer: access.reviewer,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
