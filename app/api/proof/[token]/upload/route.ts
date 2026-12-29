import { NextRequest, NextResponse } from 'next/server';
import { getConfig } from '@/lib/config';
import { immich } from '@/lib/immich';
import { isCrossOriginWrite } from '@/lib/originCheck';
import { getClientIp } from '@/lib/rate-limit';
import { proofError, resolveProofAccess } from '@/lib/proofAccess';
import {
  findSessionByToken,
  isExpired,
  recordUploadedAsset,
  uploadTargetsForSession,
} from '@/lib/proofSessions';
import {
  MAX_PROOF_UPLOAD_BYTES,
  ProofUploadError,
  uploadFileViaShareLink,
} from '@/lib/proofUpload';
import { markPublishedAsset } from '@/lib/publishedAssets';
import { encodeAssetId } from '@/lib/tokens';

export const dynamic = 'force-dynamic';

const UPLOAD_RPM = 120;
const MAX_MULTIPART_BYTES = MAX_PROOF_UPLOAD_BYTES + 256 * 1024;
const MAX_CONCURRENT_PER_IP = 3;
const MAX_CONCURRENT_GLOBAL = 6;
const UPLOAD_IDLE_TIMEOUT_MS = 20_000;
const UPLOAD_TOTAL_TIMEOUT_MS = 120_000;

const UPLOAD_SLOTS_KEY = Symbol.for('immich-folio.proof-upload-slots.v1');
const PAYLOAD_TOO_LARGE = new Error('PAYLOAD_TOO_LARGE');
const UPLOAD_TIMEOUT = new Error('UPLOAD_TIMEOUT');

interface UploadSlotState {
  activeGlobal: number;
  byIp: Map<string, number>;
}

function getSlotState(): UploadSlotState {
  const g = globalThis as unknown as Record<symbol, UploadSlotState | undefined>;
  g[UPLOAD_SLOTS_KEY] ??= { activeGlobal: 0, byIp: new Map() };
  return g[UPLOAD_SLOTS_KEY]!;
}

function acquireUploadSlot(ip: string): (() => void) | null {
  const state = getSlotState();
  const ipActive = state.byIp.get(ip) ?? 0;
  if (state.activeGlobal >= MAX_CONCURRENT_GLOBAL || ipActive >= MAX_CONCURRENT_PER_IP) {
    return null;
  }
  state.activeGlobal += 1;
  state.byIp.set(ip, ipActive + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    state.activeGlobal = Math.max(0, state.activeGlobal - 1);
    const next = (state.byIp.get(ip) ?? 1) - 1;
    if (next <= 0) state.byIp.delete(ip);
    else state.byIp.set(ip, next);
  };
}

async function parseBoundedFormData(
  request: NextRequest,
): Promise<{ formData: FormData } | { error: Response }> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > MAX_MULTIPART_BYTES) {
      return { error: proofError(413, 'File exceeds 100 MB limit.') };
    }
  }

  if (!request.body) {
    const formData = await request.formData().catch(() => null);
    if (!formData) return { error: proofError(400, 'Expected multipart/form-data upload.') };
    return { formData };
  }

  let seen = 0;
  let exceeded = false;
  let timedOut = false;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let totalTimer: ReturnType<typeof setTimeout> | null = null;
  const clearTimers = () => {
    if (idleTimer !== null) clearTimeout(idleTimer);
    if (totalTimer !== null) clearTimeout(totalTimer);
    idleTimer = null;
    totalTimer = null;
  };
  let activeController: TransformStreamDefaultController<Uint8Array> | null = null;
  const tripTimeout = () => {
    timedOut = true;
    clearTimers();
    try {
      activeController?.error(UPLOAD_TIMEOUT);
    } catch {
      // Stream already errored or closed.
    }
  };
  const resetIdle = () => {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = setTimeout(tripTimeout, UPLOAD_IDLE_TIMEOUT_MS);
    idleTimer.unref?.();
  };
  totalTimer = setTimeout(tripTimeout, UPLOAD_TOTAL_TIMEOUT_MS);
  totalTimer.unref?.();

  const limiter = new TransformStream<Uint8Array, Uint8Array>({
    start(controller) {
      activeController = controller;
      resetIdle();
    },
    transform(chunk, controller) {
      resetIdle();
      seen += chunk.byteLength;
      if (seen > MAX_MULTIPART_BYTES) {
        exceeded = true;
        clearTimers();
        controller.error(PAYLOAD_TOO_LARGE);
        return;
      }
      controller.enqueue(chunk);
    },
    flush() {
      clearTimers();
    },
  });

  const contentType = request.headers.get('content-type');
  const boundedReq = new Request(request.url, {
    method: 'POST',
    headers: contentType ? { 'content-type': contentType } : undefined,
    body: request.body.pipeThrough(limiter),
    // @ts-expect-error Node.js undici requires duplex for ReadableStream request bodies.
    duplex: 'half',
  });

  try {
    const formData = await boundedReq.formData();
    return { formData };
  } catch (err) {
    if (timedOut || err === UPLOAD_TIMEOUT) {
      return { error: proofError(408, 'Upload timed out.') };
    }
    if (exceeded || err === PAYLOAD_TOO_LARGE) {
      return { error: proofError(413, 'File exceeds 100 MB limit.') };
    }
    return { error: proofError(400, 'Expected multipart/form-data upload.') };
  } finally {
    clearTimers();
  }
}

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
  if (isCrossOriginWrite(request)) {
    return proofError(403, 'Cross-origin request');
  }
  const { token } = await params;
  const access = await resolveProofAccess(request, token, 'proof-upload', UPLOAD_RPM, {
    skipAlbum: true,
  });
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

  const releaseSlot = acquireUploadSlot(getClientIp(request));
  if (!releaseSlot) {
    return proofError(429, 'Too many concurrent uploads', { 'Retry-After': '5' });
  }

  try {
    const parsed = await parseBoundedFormData(request);
    if ('error' in parsed) return parsed.error;
    const { formData } = parsed;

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
    const rawUploaderName = formData.get('uploaderName');
    const sanitizedName =
      typeof rawUploaderName === 'string'
        ? rawUploaderName
            .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
            .trim()
            .slice(0, 40)
        : '';
    // Closed reviewer sessions bind attribution strictly to the signed cookie.
    const effectiveUploader = access.session.allowOpenGuests
      ? sanitizedName || access.reviewer
      : (access.session.reviewers?.length ?? 0) > 0
        ? access.reviewer
        : '';

    // Re-check session status after reading the potentially large multipart body (TOCTOU).
    const freshSession = await findSessionByToken(token);
    if (!freshSession || isExpired(freshSession)) {
      return proofError(404, 'Not found');
    }
    if (freshSession.submittedAt) {
      return proofError(409, 'This proofing session is already submitted.');
    }

    const result = await uploadFileViaShareLink({
      shareKey: target.shareKey,
      shareSlug: target.shareSlug,
      albumId: target.albumId,
      file,
      reviewer: effectiveUploader || access.reviewer,
      sessionId: access.session.id,
      lastModified: Number.isFinite(parsedLastMod) ? parsedLastMod : undefined,
    });

    if (result.status === 'created' && effectiveUploader) {
      await recordUploadedAsset(token, result.assetId, effectiveUploader).catch(() => {});
    }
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
  } finally {
    releaseSlot();
  }
}
