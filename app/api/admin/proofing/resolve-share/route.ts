import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withAdmin } from '@/lib/admin/withAdmin';
import { getConfig } from '@/lib/config';
import { parseImmichShareInput, ProofUploadError, resolveImmichShareLink } from '@/lib/proofUpload';

const bodySchema = z.object({
  shareInput: z.string().trim().min(1).max(512),
});

/**
 * POST /api/admin/proofing/resolve-share
 * Verify an Immich shared link URL or key using `/shared-links/me` and ensure
 * it targets an album with `allowUpload: true`.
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

  const cred = parseImmichShareInput(parsed.data.shareInput);
  if (!cred) {
    return NextResponse.json(
      { error: 'Please paste a valid Immich shared link URL (/share/… or /s/…) or share key.' },
      { status: 400 },
    );
  }

  try {
    const resolved = await resolveImmichShareLink(cred);
    return NextResponse.json(resolved);
  } catch (err) {
    if (err instanceof ProofUploadError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    throw err;
  }
});
