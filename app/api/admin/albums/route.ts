import { NextResponse } from 'next/server';
import { withAdmin } from '@/lib/admin/withAdmin';
import { getConfig } from '@/lib/config';
import { getDemoAlbums, isDemoMode } from '@/lib/demoData';

interface ImmichAlbumSummary {
  id: string;
  albumName: string;
  /** Immich's own flag. Absent on older versions, which is not the same as false. */
  shared?: boolean;
  /** Immich 4.0+ album pin flag. Absent on older versions. */
  isPinned?: boolean;
  description?: string | null;
  albumThumbnailAssetId: string | null;
  assetCount: number;
  createdAt: string;
  updatedAt: string;
}

/** GET: List all Immich albums (not just allowlisted ones). */
export const GET = withAdmin(async () => {
  const config = getConfig();
  if (isDemoMode()) {
    const configuredIds = new Set(config.albums);
    const enriched = getDemoAlbums().map((album) => ({
      id: album.id,
      albumName: album.albumName,
      description: album.description || '',
      thumbnailAssetId: album.albumThumbnailAssetId,
      assetCount: album.assetCount,
      createdAt: album.createdAt,
      updatedAt: album.updatedAt,
      isConfigured: configuredIds.has(album.id),
      shared: true,
    }));
    return NextResponse.json({ albums: enriched });
  }
  // Credentials, not `needsSetup`: this route is how the operator picks the
  // albums that gallery.yaml is built from, so refusing to run until that file
  // exists is a deadlock (#507).
  if (config.needsCredentials) {
    return NextResponse.json({ error: 'Immich not configured' }, { status: 503 });
  }

  try {
    const res = await fetch(`${config.immich.apiUrl}/albums`, {
      headers: {
        'x-api-key': config.immich.apiKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(config.immichTimeoutMs ?? 15_000),
    });

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return NextResponse.json({ error: `Immich API returned ${res.status}` }, { status: 502 });
    }

    const albums = (await res.json()) as ImmichAlbumSummary[];

    // Mark which albums are already configured
    const configuredIds = new Set(config.albums);
    const enriched = albums.map((album) => ({
      id: album.id,
      albumName: album.albumName,
      description: album.description || '',
      thumbnailAssetId: album.albumThumbnailAssetId,
      assetCount: album.assetCount,
      createdAt: album.createdAt,
      updatedAt: album.updatedAt,
      isConfigured: configuredIds.has(album.id),
      // `GET /albums` returns the whole library rather than only shared albums
      // (#515). Passing `shared` through lets the picker say which albums
      // Immich still considers private, without taking away the ability to
      // publish them.
      shared: album.shared,
      ...(typeof album.isPinned === 'boolean' ? { isPinned: album.isPinned } : {}),
    }));

    // Sort: configured first, then pinned (Immich 4.0+), then by name
    enriched.sort((a, b) => {
      if (a.isConfigured !== b.isConfigured) return a.isConfigured ? -1 : 1;
      if (Boolean(a.isPinned) !== Boolean(b.isPinned)) return a.isPinned ? -1 : 1;
      return a.albumName.localeCompare(b.albumName);
    });

    return NextResponse.json({ albums: enriched });
  } catch (err) {
    console.error('[Admin] Failed to fetch albums from Immich:', err);
    return NextResponse.json({ error: 'Failed to connect to Immich' }, { status: 502 });
  }
});
