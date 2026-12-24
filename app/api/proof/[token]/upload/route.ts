import { NextRequest, NextResponse } from 'next/server';
import { getConfig } from '@/lib/config';
import { immich } from '@/lib/immich';
import { proofError, resolveProofAccess } from '@/lib/proofAccess';
import { uploadTargetsForSession } from '@/lib/proofSessions';
import { ProofUploadError, uploadFileViaShareLink } from '@/lib/proofUpload';
import { markPublishedAsset } from '@/lib/publishedAssets';
import { encodeAssetId } from '@/lib/tokens';

export const dynamic = 'force-dynamic';

const UPLOAD_RPM = 180;

/**
 * POST /api/proof/:token/upload
 * Proxy a single photo/video from a proofing guest into a dedicated contributor
 * Immich album authenticated solely via that album's scoped shared link key.
 * Never writes to the photographer's primary album or sends `x-api-key`.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const access = await resolveProofAccess(request, token, 'proof-upload', UPLOAD_RPM);
  if ('error' in access) return access.error;

  if (getConfig().proofing?.allowGuestUploads !== true) {
    return proofError(403, 'Guest uploads are disabled in site settings.');
  }

  if (access.session.submittedAt) {
    return proofError(409, 'This proofing session is already submitted.');
  }

  const targets = uploadTargetsForSession(access.session);
  if (targets.length === 0) {
    return proofError(403, 'Uploads are not enabled for this proofing session.');
  }

  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return proofError(400, 'Expected multipart/form-data upload.');
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return proofError(400, 'Missing file field.');
  }

  const rawTargetId = formData.get('targetId');
  let target = targets[0];
  if (typeof rawTargetId === 'string' && rawTargetId.trim().length > 0) {
    const matched = targets.find((entry) => encodeAssetId(entry.albumId) === rawTargetId.trim());
    if (!matched) {
      return proofError(403, 'Invalid upload destination for this proofing session.');
    }
    target = matched;
  }

  const rawLastMod = formData.get('lastModified');
  const parsedLastMod = typeof rawLastMod === 'string' ? Number(rawLastMod) : NaN;

  try {
    const result = await uploadFileViaShareLink({
      shareKey: target.shareKey,
      shareSlug: target.shareSlug,
      albumId: target.albumId,
      file,
      reviewer: access.reviewer,
      sessionId: access.session.id,
      lastModified: Number.isFinite(parsedLastMod) ? parsedLastMod : undefined,
    });

    immich.invalidateProofingAlbum(target.albumId);
    markPublishedAsset(result.assetId);

    return NextResponse.json(
      { ok: true, id: encodeAssetId(result.assetId), status: result.status },
      { status: 201, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    if (err instanceof ProofUploadError) {
      return proofError(err.statusCode, err.message);
    }
    throw err;
  }
}
