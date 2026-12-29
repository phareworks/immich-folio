import { NextRequest, NextResponse } from 'next/server';
import { withAdmin } from '@/lib/admin/withAdmin';
import { loadAlbums, toAdminSession } from '@/lib/admin/proofing-view';
import { getConfigOrNull } from '@/lib/config';
import { immich } from '@/lib/immich';
import {
  createSession,
  listSessions,
  ProofError,
  sessionAlbumIds,
  sessionInputSchema,
} from '@/lib/proofSessions';
import { webhookUrl } from '@/lib/proofWebhook';
import { listImmichUploadSharedAlbums } from '@/lib/proofUpload';

/** GET: every proofing link, newest first. */
export const GET = withAdmin(async () => {
  const config = getConfigOrNull();
  const guestUploadsEnabled = config?.proofing?.allowGuestUploads === true;
  const sessions = await listSessions();
  const [albums, uploadSharedAlbums] = await Promise.all([
    loadAlbums(sessions.flatMap((s) => sessionAlbumIds(s))),
    guestUploadsEnabled ? listImmichUploadSharedAlbums().catch(() => []) : Promise.resolve([]),
  ]);
  const list = sessions
    .map((s) => toAdminSession(s, albums))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return NextResponse.json({
    sessions: list,
    webhookConfigured: webhookUrl() !== null,
    guestUploadsEnabled,
    uploadSharedAlbums,
    siteUrl: config?.siteUrl || null,
  });
});

/** POST: create a proofing link for one client and one album. */
export const POST = withAdmin(async (request: NextRequest) => {
  const parsed = sessionInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid input' },
      { status: 400 },
    );
  }

  if (
    getConfigOrNull()?.proofing?.allowGuestUploads !== true &&
    parsed.data.contributorAlbums?.some((c) => Boolean(c.shareKey || c.shareSlug))
  ) {
    return NextResponse.json(
      { error: 'Guest uploads are disabled in site settings.' },
      { status: 403 },
    );
  }

  if (
    parsed.data.mode !== 'collect' &&
    parsed.data.contributorAlbums?.some((c) => c.albumId === parsed.data.albumId)
  ) {
    return NextResponse.json(
      { error: 'Contributor upload album must be separate from the primary album.' },
      { status: 400 },
    );
  }

  // Refuse a link to an album Immich does not have, rather than hand out a 404.
  const album = await immich.getProofingAlbum(parsed.data.albumId).catch(() => null);
  if (!album) {
    return NextResponse.json({ error: 'Immich has no album with that ID' }, { status: 400 });
  }

  try {
    const session = await createSession(parsed.data);
    const albums = await loadAlbums(sessionAlbumIds(session));
    return NextResponse.json({ session: toAdminSession(session, albums) }, { status: 201 });
  } catch (err) {
    if (err instanceof ProofError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    throw err;
  }
});
