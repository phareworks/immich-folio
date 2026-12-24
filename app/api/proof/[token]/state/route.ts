/**
 * GET /api/proof/:token/state?since=<rev> — lightweight state polling endpoint
 * so concurrent reviewers see each other's votes, flags, and comments.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getConfig } from '@/lib/config';
import { resolveProofAccess } from '@/lib/proofAccess';
import { buildClientProofSnapshot } from '@/lib/proofSessions';
import { encodeAssetId } from '@/lib/tokens';

export const dynamic = 'force-dynamic';

const STATE_RPM = 120;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const access = await resolveProofAccess(request, token, 'proof-state', STATE_RPM);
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

  const snapshot = buildClientProofSnapshot(access.session, access.assets, encodeAssetId);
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
