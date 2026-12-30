import { NextRequest, NextResponse } from 'next/server';
import { withAdmin } from '@/lib/admin/withAdmin';
import { loadAlbums, picksFor, toAdminSession } from '@/lib/admin/proofing-view';
import { getConfig } from '@/lib/config';
import { immich } from '@/lib/immich';
import {
  deleteSession,
  getSessionById,
  ProofError,
  sessionAlbumIds,
  sessionPatchSchema,
  updateSession,
} from '@/lib/proofSessions';

type Context = { params: Promise<{ id: string }> };

/** GET: one link with its selected photos. */
export const GET = withAdmin(async (_request: NextRequest, { params }: Context) => {
  const { id } = await params;
  const session = await getSessionById(id);
  if (!session) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const [albums, merged] = await Promise.all([
    loadAlbums(sessionAlbumIds(session)),
    immich.getProofingSessionAlbum(session).catch(() => null),
  ]);
  return NextResponse.json({
    session: toAdminSession(session, albums),
    picks: picksFor(session, merged?.album ?? null),
  });
});

/** PATCH: rename, change expiry or downloads, reopen, reset the download count. */
export const PATCH = withAdmin(async (request: NextRequest, { params }: Context) => {
  const { id } = await params;
  const parsed = sessionPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid input' },
      { status: 400 },
    );
  }
  if (
    getConfig().proofing?.allowGuestUploads !== true &&
    parsed.data.contributorAlbums?.some((c) => Boolean(c.shareKey || c.shareSlug))
  ) {
    return NextResponse.json(
      { error: 'Guest uploads are disabled in site settings.' },
      { status: 403 },
    );
  }
  const existing = await getSessionById(id);
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const effectiveMode = parsed.data.mode ?? existing.mode ?? 'proofing';
  if (
    effectiveMode !== 'collect' &&
    parsed.data.contributorAlbums?.some((c) => c.albumId === existing.albumId)
  ) {
    return NextResponse.json(
      { error: 'Contributor upload album must be separate from the primary album.' },
      { status: 400 },
    );
  }
  try {
    const session = await updateSession(id, parsed.data);
    const albums = await loadAlbums(sessionAlbumIds(session));
    return NextResponse.json({ session: toAdminSession(session, albums) });
  } catch (err) {
    if (err instanceof ProofError)
      return NextResponse.json({ error: err.message }, { status: 404 });
    throw err;
  }
});

/** DELETE: revoke the link. The client URL stops working immediately. */
export const DELETE = withAdmin(async (_request: NextRequest, { params }: Context) => {
  const { id } = await params;
  try {
    await deleteSession(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof ProofError)
      return NextResponse.json({ error: err.message }, { status: 404 });
    throw err;
  }
});
