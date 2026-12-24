/**
 * GET /api/proof/:token/status — lightweight state check for a client proofing
 * link so the UI updates `downloadsRemaining` and `submitted` from the server
 * instead of decrementing optimistically before an archive download starts (#932).
 */

import { NextRequest, NextResponse } from 'next/server';
import { resolveProofAccess } from '@/lib/proofAccess';
import { downloadsRemaining } from '@/lib/proofSessions';

export const dynamic = 'force-dynamic';

const STATUS_RPM = 60;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const access = await resolveProofAccess(request, token, 'proof-status', STATUS_RPM);
  if ('error' in access) return access.error;

  const { session } = access;
  return NextResponse.json(
    {
      submitted: Boolean(session.submittedAt),
      downloadsRemaining: downloadsRemaining(session),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
