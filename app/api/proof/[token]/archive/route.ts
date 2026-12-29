/**
 * GET /api/proof/:token/archive?scope=selection|album — the originals of a
 * client proofing link as a ZIP.
 *
 * What may be downloaded is the session's to say (`download: selection` or
 * `album`), every successful start counts against its `downloadLimit`, and
 * the selection ZIP is built from the saved selection, never from the request.
 * Streaming and the refusal page are shared with the album archive route.
 */

import { NextRequest } from 'next/server';
import { isCrossOriginNavigation, isCrossOriginWrite } from '@/lib/originCheck';
import { resolveProofAccess } from '@/lib/proofAccess';
import { claimDownload, ProofError } from '@/lib/proofSessions';
import { readBodyCapped } from '@/lib/requestBody';
import { decodeAssetId } from '@/lib/tokens';
import { refusal, withArchiveSlot, type ArchiveStreamer } from '@/lib/zipArchive';
import type { ImmichAsset } from '@/lib/immich';

export const dynamic = 'force-dynamic';

/** Same budget as the album archive: a whole album of originals per request. */
const ARCHIVE_RPM = 5;
const MAX_SELECTION_ASSETS = 1000;
const MAX_BODY_BYTES = 256 * 1024;

async function readSelectedTokens(request: NextRequest): Promise<string[] | null> {
  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;

  let text: string;
  try {
    const raw = await readBodyCapped(request, MAX_BODY_BYTES);
    if (raw === null) return null;
    text = raw;
  } catch {
    return null;
  }

  const contentType = request.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      const parsed = JSON.parse(text) as { assets?: unknown };
      if (!Array.isArray(parsed?.assets)) return null;
      return parsed.assets.filter((token): token is string => typeof token === 'string');
    } catch {
      return null;
    }
  }

  const form = new URLSearchParams(text);
  const tokens = form.getAll('assets').filter((token) => token.length > 0);
  return tokens.length > 0 ? tokens : null;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  if (isCrossOriginNavigation(request)) {
    return refusal(request, 403, 'notAvailable');
  }
  const { token } = await params;
  // One slot pool with the album archive route, taken before the first Immich
  // request and before the download is counted against the link's limit.
  return withArchiveSlot(request, (stream) => streamProofArchive(request, token, stream));
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  if (isCrossOriginWrite(request)) {
    return refusal(request, 403, 'notAvailable');
  }
  const { token } = await params;
  return withArchiveSlot(request, (stream) => streamProofSelectionArchive(request, token, stream));
}

/** The handler's body, run inside the client's archive slot. */
async function streamProofArchive(
  request: NextRequest,
  token: string,
  stream: ArchiveStreamer,
): Promise<Response> {
  const access = await resolveProofAccess(request, token, 'proof-archive', ARCHIVE_RPM);
  if ('error' in access) {
    const status = access.error.status;
    if (status === 429) {
      const retry = Number(access.error.headers.get('Retry-After')) || undefined;
      return refusal(request, 429, 'rateLimited', retry);
    }
    if (status === 503) return refusal(request, 503, 'immichUnavailable', 30);
    if (status === 401) return access.error;
    return refusal(request, 404, 'notAvailable');
  }

  const { session } = access;
  const scope = request.nextUrl.searchParams.get('scope') === 'album' ? 'album' : 'selection';
  if (session.download === 'none') return refusal(request, 404, 'notAvailable');
  if (scope === 'album' && session.download !== 'album') {
    return refusal(request, 404, 'notAvailable');
  }

  const chosen = new Set(session.selection);
  const assets =
    scope === 'album' ? access.assets : access.assets.filter((asset) => chosen.has(asset.id));
  if (assets.length === 0) return refusal(request, 404, 'notAvailable');

  try {
    await claimDownload(token, scope);
  } catch (err) {
    if (err instanceof ProofError && err.code === 'limit') {
      return refusal(request, 403, 'limitReached');
    }
    if (err instanceof ProofError) return refusal(request, 404, 'notAvailable');
    throw err;
  }

  return stream(access.albumName, assets);
}

/** Stream a custom subset of album assets on `download: 'album'` links. */
async function streamProofSelectionArchive(
  request: NextRequest,
  token: string,
  stream: ArchiveStreamer,
): Promise<Response> {
  const access = await resolveProofAccess(request, token, 'proof-archive', ARCHIVE_RPM);
  if ('error' in access) {
    const status = access.error.status;
    if (status === 429) {
      const retry = Number(access.error.headers.get('Retry-After')) || undefined;
      return refusal(request, 429, 'rateLimited', retry);
    }
    if (status === 503) return refusal(request, 503, 'immichUnavailable', 30);
    if (status === 401) return access.error;
    return refusal(request, 404, 'notAvailable');
  }

  if (access.session.download !== 'album') {
    return refusal(request, 404, 'notAvailable');
  }

  const tokens = await readSelectedTokens(request);
  if (!tokens || tokens.length === 0) {
    return refusal(request, 404, 'notAvailable');
  }

  const byId = new Map(access.assets.map((a) => [a.id, a]));
  const seen = new Set<string>();
  const selected: ImmichAsset[] = [];
  for (const assetToken of tokens) {
    if (selected.length >= MAX_SELECTION_ASSETS) {
      return refusal(request, 404, 'notAvailable');
    }
    const assetId = decodeAssetId(assetToken);
    if (!assetId) return refusal(request, 404, 'notAvailable');
    if (seen.has(assetId)) continue;
    const asset = byId.get(assetId);
    if (!asset) return refusal(request, 404, 'notAvailable');
    seen.add(assetId);
    selected.push(asset);
  }
  if (selected.length === 0) {
    return refusal(request, 404, 'notAvailable');
  }

  try {
    await claimDownload(token, 'album');
  } catch (err) {
    if (err instanceof ProofError && err.code === 'limit') {
      return refusal(request, 403, 'limitReached');
    }
    if (err instanceof ProofError) return refusal(request, 404, 'notAvailable');
    throw err;
  }

  return stream(access.albumName, selected);
}
