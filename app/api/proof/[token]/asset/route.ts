/**
 * PATCH /api/proof/:token/asset — atomically update one asset's proofing
 * metadata (photo-book vote, needs-editing flag, or collaboration comment).
 *
 * Uses the authenticated reviewer identity from the signed HttpOnly cookie
 * (never trusted from the request body) and serialises writes in proofSessions.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isCrossOriginWrite } from '@/lib/originCheck';
import { proofError, resolveProofAccess } from '@/lib/proofAccess';
import {
  MAX_COMMENT_LENGTH,
  patchProofAsset,
  ProofError,
  type ProofAssetPatchOp,
} from '@/lib/proofSessions';
import { readJsonCapped } from '@/lib/requestBody';
import { decodeAssetId } from '@/lib/tokens';

export const dynamic = 'force-dynamic';

/** Keyboard-driven curation can fire quickly across multiple reviewers behind one IP. */
const ASSET_PATCH_RPM = 240;
const MAX_BODY_BYTES = 16 * 1024;

const patchSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('toggleBookVote'),
    assetToken: z.string().min(1).max(256),
    value: z.boolean().optional(),
  }),
  z.object({
    op: z.literal('toggleNeedsEdit'),
    assetToken: z.string().min(1).max(256),
    value: z.boolean().optional(),
  }),
  z.object({
    op: z.literal('addComment'),
    assetToken: z.string().min(1).max(256),
    text: z.string().trim().min(1).max(MAX_COMMENT_LENGTH),
  }),
  z.object({
    op: z.literal('deleteComment'),
    assetToken: z.string().min(1).max(256),
    commentId: z.string().min(1).max(64),
  }),
]);

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  if (isCrossOriginWrite(request)) {
    return proofError(403, 'Cross-origin request');
  }
  const { token } = await params;
  const access = await resolveProofAccess(request, token, 'proof-asset', ASSET_PATCH_RPM);
  if ('error' in access) return access.error;

  if (access.session.mode === 'collect') {
    return proofError(403, 'Not available for collection links');
  }

  const raw = await readJsonCapped(request, MAX_BODY_BYTES);
  const parsed = patchSchema.safeParse(raw);
  if (!parsed.success) {
    return proofError(400, parsed.error.issues[0]?.message ?? 'Invalid patch payload');
  }

  const assetId = decodeAssetId(parsed.data.assetToken);
  if (!assetId || !access.assets.some((a) => a.id === assetId)) {
    return proofError(400, 'Invalid asset');
  }

  let op: ProofAssetPatchOp;
  switch (parsed.data.op) {
    case 'toggleBookVote':
      op = {
        op: 'toggleBookVote',
        assetId,
        reviewer: access.reviewer,
        ...(parsed.data.value !== undefined ? { value: parsed.data.value } : {}),
      };
      break;
    case 'toggleNeedsEdit':
      op = {
        op: 'toggleNeedsEdit',
        assetId,
        ...(parsed.data.value !== undefined ? { value: parsed.data.value } : {}),
      };
      break;
    case 'addComment':
      op = {
        op: 'addComment',
        assetId,
        author: access.reviewer,
        text: parsed.data.text,
      };
      break;
    case 'deleteComment':
      op = {
        op: 'deleteComment',
        assetId,
        commentId: parsed.data.commentId,
        author: access.reviewer,
      };
      break;
  }

  try {
    const session = await patchProofAsset(token, op);
    return NextResponse.json(
      {
        ok: true,
        revision: session.revision ?? 0,
        assetToken: parsed.data.assetToken,
        bookVotes: session.bookVotes?.[assetId] ?? [],
        needsEdit: Boolean(session.needsEdit?.includes(assetId)),
        comments: session.comments?.[assetId] ?? [],
        selectedCount: session.selection.length,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    if (err instanceof ProofError && err.code === 'submitted') {
      return proofError(409, 'Selection already submitted');
    }
    if (err instanceof ProofError && (err.code === 'invalid' || err.code === 'limit')) {
      return proofError(400, err.message);
    }
    if (err instanceof ProofError) return proofError(404, 'Not found');
    throw err;
  }
}
