import { NextRequest, NextResponse } from 'next/server';
import { getConfig } from '@/lib/config';
import { isCrossOriginWrite } from '@/lib/originCheck';
import { proofError, resolveProofAccess } from '@/lib/proofAccess';
import { uploadTargetsForSession } from '@/lib/proofSessions';
import { recordProofUploadError } from '@/lib/proofUploadLog';

export const dynamic = 'force-dynamic';

const ERROR_REPORT_RPM = 60;
const MAX_REPORT_BYTES = 4096;

/**
 * POST /api/proof/:token/upload-error
 * Records client-side upload failures that never produced a structured response
 * from `/upload` (e.g. mobile Safari `TypeError: Load failed`, proxy 499/502/504).
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  if (isCrossOriginWrite(request)) {
    return proofError(403, 'Cross-origin request');
  }
  const { token } = await params;
  const access = await resolveProofAccess(request, token, 'proof-upload-error', ERROR_REPORT_RPM, {
    skipAlbum: true,
  });
  if ('error' in access) return access.error;

  if (getConfig().proofing?.allowGuestUploads !== true) {
    return proofError(403, 'Guest uploads are disabled in site settings.');
  }
  if (uploadTargetsForSession(access.session).length === 0) {
    return proofError(403, 'Uploads are not enabled for this proofing session.');
  }

  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > MAX_REPORT_BYTES) {
      return proofError(413, 'Report payload too large.');
    }
  }

  const rawText = await request.text().catch(() => '');
  if (Buffer.byteLength(rawText, 'utf8') > MAX_REPORT_BYTES) {
    return proofError(413, 'Report payload too large.');
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return proofError(400, 'Invalid report payload.');
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return proofError(400, 'Invalid JSON payload.');
  }

  const message =
    typeof body.message === 'string' && body.message.trim().length > 0 ? body.message.trim() : '';
  if (!message) {
    return proofError(400, 'Missing error message.');
  }

  const statusCode =
    typeof body.statusCode === 'number' &&
    Number.isInteger(body.statusCode) &&
    body.statusCode >= 0 &&
    body.statusCode <= 599
      ? body.statusCode
      : 0;

  const fileSize =
    typeof body.fileSize === 'number' && Number.isFinite(body.fileSize) && body.fileSize >= 0
      ? Math.floor(body.fileSize)
      : undefined;

  const attempts =
    typeof body.attempts === 'number' &&
    Number.isInteger(body.attempts) &&
    body.attempts >= 1 &&
    body.attempts <= 20
      ? body.attempts
      : undefined;

  const rawUploaderName = body.uploaderName;
  const sanitizedName =
    typeof rawUploaderName === 'string'
      ? rawUploaderName
          .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
          .trim()
          .slice(0, 40)
      : '';
  // Closed reviewer sessions bind attribution strictly to the signed cookie.
  const uploader = access.session.allowOpenGuests
    ? sanitizedName || access.reviewer
    : (access.session.reviewers?.length ?? 0) > 0
      ? access.reviewer
      : '';

  recordProofUploadError({
    source: 'client',
    stage: 'client',
    statusCode,
    message,
    sessionId: access.session.id,
    sessionLabel: access.session.clientName,
    uploader: uploader || undefined,
    fileName: typeof body.fileName === 'string' ? body.fileName : undefined,
    fileSize,
    fileType: typeof body.fileType === 'string' ? body.fileType : undefined,
    attempts,
    userAgent: request.headers.get('user-agent') ?? undefined,
  });

  return new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
