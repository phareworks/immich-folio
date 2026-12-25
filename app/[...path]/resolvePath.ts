/**
 * Shared path resolver for `app/[...path]/page.tsx` (#897).
 *
 * Used by both `generateMetadata()` and `PathContent()` so lookup order,
 * password gates, and the story/grid/single-album distinction have one home.
 */

import type { SubpageConfig } from '@/lib/config';
import { immich, type ImmichAlbum } from '@/lib/immich';
import { displayTitle } from './displayTitle';
import { isLocked } from './routeExists';

export type DiagnosticReason =
  | { kind: 'subpage-album-missing'; subpageSlug: string; albumSlug: string }
  | { kind: 'subpage-empty'; slug: string }
  | { kind: 'single-album-empty'; slug: string; subpage: SubpageConfig; albumName: string }
  | { kind: 'standalone-not-found'; slug: string };

export type PathTarget<TContent = unknown> =
  | { kind: 'subpage-album'; subpageSlug: string; albumSlug: string; album: ImmichAlbum }
  | { kind: 'story'; slug: string; subpage: SubpageConfig; albums: ImmichAlbum[] }
  | { kind: 'single-album-subpage'; slug: string; subpage: SubpageConfig; album: ImmichAlbum }
  | { kind: 'subpage-grid'; slug: string; subpage: SubpageConfig; albums: ImmichAlbum[] }
  | { kind: 'content-page'; slug: string; content: TContent }
  | { kind: 'album'; slug: string; album: ImmichAlbum }
  | { kind: 'locked'; key: string; lockType: 'subpage' | 'album'; title?: string }
  | { kind: 'not-found'; diagnostic?: DiagnosticReason };

/** Whether a subpage renders in photo-essay / storytelling mode. */
export function isStorySubpage(
  subpage: Pick<SubpageConfig, 'grid' | 'essayFile' | 'essayText'>,
): boolean {
  return (
    subpage.grid?.layout === 'essay' || Boolean(subpage.essayFile) || Boolean(subpage.essayText)
  );
}

export interface ResolvePathOptions<TContent> {
  forceFresh?: boolean;
  resolveContentPage?: (slug: string) => Promise<TContent | null>;
}

/**
 * Resolve a normalized catch-all `path` into a discriminated `PathTarget`.
 *
 * Calls only `immich.isSubpageSlug`, `immich.getSubpageAlbums`,
 * `immich.getAlbumBySlug`, `isLocked`, and the optional `resolveContentPage`
 * callback so metadata and page rendering share the exact same lookup path.
 */
export async function resolvePath<TContent = unknown>(
  path: readonly string[] | undefined,
  options: ResolvePathOptions<TContent> = {},
): Promise<PathTarget<TContent>> {
  const { forceFresh = false, resolveContentPage } = options;

  // One segment or two: nothing on this site lives deeper. A third segment
  // used to fall through to the one-segment branch below, which reads only
  // `path[0]`, so `/travel/iceland/anything` rendered the Travel subpage.
  if (!path || path.length === 0 || path.length > 2) {
    return { kind: 'not-found' };
  }

  // ── Two segments: subpage/album ──────────────────────────────
  if (path.length === 2) {
    const [subpageSlug, albumSlug] = path;

    if (await isLocked(subpageSlug, 'subpage')) {
      return { kind: 'locked', key: subpageSlug, lockType: 'subpage' };
    }

    const album = await immich.getAlbumBySlug(albumSlug, subpageSlug, forceFresh);
    if (!album) {
      return {
        kind: 'not-found',
        diagnostic: { kind: 'subpage-album-missing', subpageSlug, albumSlug },
      };
    }

    if (await isLocked(album.id, 'album')) {
      return { kind: 'locked', key: album.id, lockType: 'album', title: album.albumName };
    }

    return { kind: 'subpage-album', subpageSlug, albumSlug, album };
  }

  // ── Single segment: subpage, content page, or standalone album ──
  const slug = path[0];

  if (immich.isSubpageSlug(slug)) {
    if (await isLocked(slug, 'subpage')) {
      return { kind: 'locked', key: slug, lockType: 'subpage' };
    }

    const result = await immich.getSubpageAlbums(slug, forceFresh);
    if (!result || result.albums.length === 0) {
      return { kind: 'not-found', diagnostic: { kind: 'subpage-empty', slug } };
    }

    if (isStorySubpage(result.subpage)) {
      return { kind: 'story', slug, subpage: result.subpage, albums: result.albums };
    }

    if (result.albums.length === 1) {
      const album = await immich.getAlbumBySlug(result.albums[0].slug, slug, forceFresh);
      if (!album) {
        return {
          kind: 'not-found',
          diagnostic: {
            kind: 'single-album-empty',
            slug,
            subpage: result.subpage,
            albumName: result.albums[0].albumName,
          },
        };
      }
      if (await isLocked(album.id, 'album')) {
        return {
          kind: 'locked',
          key: album.id,
          lockType: 'album',
          title: displayTitle(result.subpage.title, album.albumName),
        };
      }
      return { kind: 'single-album-subpage', slug, subpage: result.subpage, album };
    }

    return { kind: 'subpage-grid', slug, subpage: result.subpage, albums: result.albums };
  }

  if (resolveContentPage) {
    const content = await resolveContentPage(slug);
    if (content !== null) {
      return { kind: 'content-page', slug, content };
    }
  }

  const album = await immich.getAlbumBySlug(slug, undefined, forceFresh);
  if (!album) {
    return { kind: 'not-found', diagnostic: { kind: 'standalone-not-found', slug } };
  }

  if (await isLocked(album.id, 'album')) {
    return { kind: 'locked', key: album.id, lockType: 'album', title: album.albumName };
  }

  return { kind: 'album', slug, album };
}
