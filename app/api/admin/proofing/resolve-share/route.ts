import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withAdmin } from '@/lib/admin/withAdmin';
import { getConfig } from '@/lib/config';
import {
  parseImmichShareInput,
  ProofUploadError,
  resolveImmichShareById,
  resolveImmichShareLink,
} from '@/lib/proofUpload';

const bodySchema = z.union([
  z.object({
    shareId: z.string().trim().min(1).max(128),
  }),
  z.object({
    shareInput: z.string().trim().min(1).max(512),
  }),
]);

/**
 * POST /api/admin/proofing/resolve-share
 * Verify an Immich shared link URL/key (via `/shared-links/me`) or a detected
 * Immich shared-link ID (via `/shared-links`) and ensure it targets an album
 * with `allowUpload: true`.
 */
export const POST = withAdmin(async (request: NextRequest) => {
  if (getConfig().proofing?.allowGuestUploads !== true) {
    return NextResponse.json(
      { error: 'Guest uploads are disabled in site settings.' },
      { status: 403 },
    );
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid shared link input.' }, { status: 400 });
  }

  try {
    if ('shareId' in parsed.data) {
      const resolved = await resolveImmichShareById(parsed.data.shareId);
      return NextResponse.json(resolved);
    }

    const cred = parseImmichShareInput(parsed.data.shareInput);
    if (!cred) {
      return NextResponse.json(
        { error: 'Please paste a valid Immich shared link URL (/share/… or /s/…) or share key.' },
        { status: 400 },
      );
    }

    const resolved = await resolveImmichShareLink(cred);
    return NextResponse.json(resolved);
  } catch (err) {
    if (err instanceof ProofUploadError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    throw err;
  }
});
