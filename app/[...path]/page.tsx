/**
 * Catch-all route — handles subpage listings, essays, content pages, and
 * album detail pages via a shared resolver and one renderer per page kind (#897).
 *
 * Single segment:
 *   - If slug matches a subpage → story, single-album subpage, or cover grid
 *   - If slug matches a content page (content/pages/<slug>.md) → render it
 *   - If slug matches a standalone album → render album detail
 *
 * Two segments:
 *   - Treat as subpage-slug/album-slug → render album detail
 *     with back-link to the subpage
 *
 * Three or more segments: 404.
 */

import { Suspense, cache } from 'react';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { immich, type ImmichAsset } from '@/lib/immich';
import { resolveEssayFile } from '@/lib/essaySource';
import { ogImageUrl, ogPhotoImageUrl } from '@/lib/ogImage';
import { encodeAssetId, decodeAssetId } from '@/lib/tokens';
import { assetCaption } from '@/lib/urls';
import { getConfig, normalizeSlug } from '@/lib/config';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { getServerDictionary } from '@/lib/i18n/server';
import { contentPageMetadata, renderContentPage } from './contentPage';
import { displayTitle } from './displayTitle';
import { createPageContext } from './pageContext';
import { PathSkeleton } from './PathSkeleton';
import { resolvePath } from './resolvePath';
import { isLocked, routeExists } from './routeExists';
import { renderAdminDiagnostic, renderLockedGate } from './renderers/shared';
import { renderSubpageAlbum } from './renderers/renderSubpageAlbum';
import { renderStory } from './renderers/renderStory';
import { renderSingleAlbumSubpage } from './renderers/renderSingleAlbumSubpage';
import { renderSubpageGrid } from './renderers/renderSubpageGrid';
import { renderStandaloneAlbum } from './renderers/renderStandaloneAlbum';

// Render at request time — requires live Immich connection
export const dynamic = 'force-dynamic';

interface PathPageProps {
  params: Promise<{ path: string[] }>;
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}

/**
 * Metadata for a path that names nothing this site publishes. The title is
 * the dictionary's, never the requested slug: generateMetadata runs for any
 * URL a visitor types, and echoing it would put their text in the `<title>`
 * and, through a signed share card, in an image served from this domain.
 * Leaving `openGraph` out keeps the root layout's site card. `robots: null`
 * drops the layout's `index, follow`, which would otherwise contradict the
 * `noindex` Next adds to every not-found response.
 */
function notFoundMetadata(): Metadata {
  return { title: getServerDictionary().error.notFoundTitle, robots: null };
}

/** Metadata for a path behind a password this request has not given. */
function lockedMetadata(): Metadata {
  return { title: getServerDictionary().password.protectedPage, robots: { index: false } };
}

const resolveMetadataPath = cache((key: string) =>
  resolvePath(JSON.parse(key) as string[], { resolveContentPage: contentPageMetadata }),
);

export async function generateMetadata({ params, searchParams }: PathPageProps): Promise<Metadata> {
  // Next hands catch-all segments over percent-encoded, so a non-ASCII slug
  // ("/家族相册") would never match a stored one. Decode once, here, and every
  // comparison downstream works on the same form (#522).
  const { path: rawPath } = await params;
  const path = rawPath?.map(normalizeSlug);

  // A shared photo link's whole point is that it reaches the server — unlike
  // the #photo-N hash it replaces, a `photo` query param is visible here, so
  // a link-preview bot can render the photo itself rather than the album's
  // generic card (#588).
  const sp = (await searchParams) || {};
  const photoToken =
    typeof sp.photo === 'string' ? sp.photo.trim().split(/\s+/)[0] || undefined : undefined;
  const photoAssetId = photoToken ? decodeAssetId(photoToken) : null;

  const target = path
    ? await resolveMetadataPath(JSON.stringify(path))
    : await resolvePath(path, { resolveContentPage: contentPageMetadata });
  if (target.kind === 'not-found') return notFoundMetadata();
  if (target.kind === 'locked') return lockedMetadata();
  if (target.kind === 'content-page') return target.content;

  const config = getConfig();
  const t = getServerDictionary();
  const photoCount = (assets: ImmichAsset[]) =>
    t.common.photos(assets.filter((a) => a.type === 'IMAGE' || a.type === 'VIDEO').length);
  const isHiddenSubpage = (slug: string) =>
    config.subpages.some((page) => page.slug === slug && page.hidden === true);

  let title: string;
  let subtitle = '';
  let description: string | undefined;
  let photoAsset: ImmichAsset | undefined;
  let hidden = false;

  switch (target.kind) {
    case 'subpage-album':
      title = target.album.albumName;
      subtitle = photoCount(target.album.assets);
      if (photoAssetId) photoAsset = target.album.assets.find((a) => a.id === photoAssetId);
      hidden = isHiddenSubpage(target.subpageSlug);
      break;
    case 'single-album-subpage':
      // Same title the page heading shows (its Display Title, else the album's name).
      title = displayTitle(target.subpage.title, target.album.albumName);
      subtitle = photoCount(target.album.assets);
      description = target.subpage.subtitle;
      if (photoAssetId) photoAsset = target.album.assets.find((a) => a.id === photoAssetId);
      hidden = isHiddenSubpage(target.slug);
      break;
    case 'story':
      title = target.subpage.title || target.subpage.name;
      description =
        target.subpage.subtitle ??
        (target.albums.length > 1
          ? `${title} — ${t.common.albums(target.albums.length)}`
          : undefined);
      if (photoAssetId && target.albums.length === 1) {
        const cookieStore = await cookies();
        const essayLocked =
          Boolean(target.subpage.essayFile) &&
          resolveEssayFile(target.subpage.essayFile!, {
            isAdmin: await isAdminAuthenticated({ allowProxyHeader: false }),
            getCookie: (name) => cookieStore.get(name)?.value,
          }).status === 'locked';
        if (!essayLocked && !(await isLocked(target.albums[0].id, 'album'))) {
          const storyAlbum = await immich.getAlbumBySlug(target.albums[0].slug, target.slug);
          if (storyAlbum) {
            photoAsset = storyAlbum.assets.find((a) => a.id === photoAssetId);
            if (!description) subtitle = photoCount(storyAlbum.assets);
          }
        }
      }
      hidden = isHiddenSubpage(target.slug);
      break;
    case 'subpage-grid':
      title = target.subpage.title || target.subpage.name;
      // A cover grid has no photo count to describe it by; without this it
      // inherited the site-wide description.
      description =
        target.subpage.subtitle ?? `${title} — ${t.common.albums(target.albums.length)}`;
      hidden = isHiddenSubpage(target.slug);
      break;
    case 'album':
      title = target.album.albumName;
      subtitle = photoCount(target.album.assets);
      if (photoAssetId) photoAsset = target.album.assets.find((a) => a.id === photoAssetId);
      hidden = config.albumSettings[target.album.id]?.hidden === true;
      break;
  }

  // The title stays the album's — it's still the context a reader wants —
  // but the description prefers the photo's own caption, and the image is
  // a signed 1200×630 social card featuring the photo itself.
  const ogDescription =
    (photoAsset ? assetCaption(photoAsset, config.exif.caption) : undefined) ||
    description ||
    (subtitle ? `${title} — ${subtitle}` : undefined);
  const ogImage = photoAsset
    ? ogPhotoImageUrl(encodeAssetId(photoAsset.id), title, config.siteTitle || subtitle)
    : ogImageUrl(title, subtitle);

  return {
    title,
    description: ogDescription,
    ...(hidden ? { robots: { index: false, follow: !config.seo.noFollow } } : {}),
    openGraph: {
      title,
      description: ogDescription,
      images: [ogImage],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description: ogDescription,
      images: [ogImage],
    },
  };
}

/**
 * Decides whether the path exists before anything streams, then renders the
 * content behind the skeleton.
 *
 * The order is the point. Next sends the status with the first byte, and the
 * first byte goes out as soon as a Suspense fallback renders. A notFound()
 * thrown after that can only add a noindex tag to a 200 (a "soft 404"), which
 * is what every unknown slug got while this page sat inside a loading.tsx
 * boundary. routeExists() needs only the config and the album list the header
 * nav already waited for, so the check costs no time; the album's photos, the
 * slow part, still load behind the skeleton.
 *
 * PathContent keeps its own notFound() calls as the backstop for what the
 * check cannot see, such as an album removed from Immich since the list was
 * cached. Those are still soft.
 */
export default async function PathPage(props: PathPageProps) {
  const { path: rawPath } = await props.params;
  if (!(await routeExists(rawPath?.map(normalizeSlug)))) notFound();

  return (
    <Suspense fallback={<PathSkeleton />}>
      <PathContent {...props} />
    </Suspense>
  );
}

async function PathContent({ params, searchParams }: PathPageProps) {
  // Next hands catch-all segments over percent-encoded, so a non-ASCII slug
  // ("/家族相册") would never match a stored one. Decode once, here, and every
  // comparison downstream works on the same form (#522).
  const { path: rawPath } = await params;
  const path = rawPath?.map(normalizeSlug);
  const sParams = (await searchParams) || {};
  // ?fresh=1 / ?preview=true forces a cache-bypassing Immich refetch — cheap
  // to trigger, and every subpage request fans out into an album-list fetch
  // plus paged metadata search calls per album. Gated to admins so it cannot
  // be used to force-refresh (or, before the immich.ts fix alongside this,
  // to empty) the shared cache from an unauthenticated request.
  const forceFresh =
    (sParams.fresh === '1' || sParams.preview === 'true') &&
    (await isAdminAuthenticated({ allowProxyHeader: false }));

  const config = getConfig();
  const ctx = createPageContext(config);
  const target = await resolvePath(path, {
    forceFresh,
    resolveContentPage: renderContentPage,
  });

  switch (target.kind) {
    case 'not-found':
      if (target.diagnostic && (await isAdminAuthenticated({ allowProxyHeader: false }))) {
        return renderAdminDiagnostic(target.diagnostic, config);
      }
      notFound();
    case 'locked':
      return renderLockedGate(target.key, target.lockType);
    case 'content-page':
      if (target.content === 'not-found') notFound();
      return target.content;
    case 'subpage-album':
      return renderSubpageAlbum(target, ctx, forceFresh);
    case 'story':
      return renderStory(target, ctx, forceFresh);
    case 'single-album-subpage':
      return renderSingleAlbumSubpage(target, ctx, forceFresh);
    case 'subpage-grid':
      return renderSubpageGrid(target, ctx, forceFresh);
    case 'album':
      return renderStandaloneAlbum(target, ctx, forceFresh);
  }
}
