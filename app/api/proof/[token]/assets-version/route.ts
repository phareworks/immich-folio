/**
 * GET /api/proof/:token/assets-version — cheap "has the album changed?" check
 * for collect sessions. Returns the asset count and an order-independent
 * fingerprint of the asset set so a returning visitor can be offered a
 * "new photos — load" hint without fetching the whole gallery again.
 *
 * Access, site lock, reviewer gate and the cached album load all come from
 * `resolveProofAccess`, exactly like the other public proofing routes.
 */

import { NextRequest, NextResponse } from 'next/server';
import { resolveProofAccess } from '@/lib/proofAccess';
import { proofAssetSignature } from '@/lib/proofAssetSignature';

export const dynamic = 'force-dynamic';

const ASSETS_VERSION_RPM = 30;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const access = await resolveProofAccess(
    request,
    token,
    'proof-assets-version',
    ASSETS_VERSION_RPM,
  );
  if ('error' in access) return access.error;

  const ids = access.assets.map((a) => a.id);
  return NextResponse.json(
    { count: ids.length, signature: proofAssetSignature(ids) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
