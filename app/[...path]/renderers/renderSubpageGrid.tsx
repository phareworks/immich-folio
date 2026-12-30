import { cookies } from 'next/headers';
import { isAuthenticated, isProtected } from '@/lib/auth';
import { immich } from '@/lib/immich';
import { assetPlaceholder } from '@/lib/urls';
import { MULTI_PHOTO_CARD_STYLES, type AlbumCardStyle } from '@/lib/config';
import { SubpageGridView } from '../SubpageGridView';
import type { PageContext } from '../pageContext';
import type { PathTarget } from '../resolvePath';
import { getSubpageNeighbours } from './shared';

export async function renderSubpageGrid(
  target: Extract<PathTarget, { kind: 'subpage-grid' }>,
  ctx: PageContext,
  forceFresh: boolean,
) {
  const { slug, subpage, albums } = target;
  const { config } = ctx;

  // Override albumThumbnailAssetId with the configured hero image (if any)
  const albumsWithHero = albums.map((album) => {
    const settings = config.albumSettings[album.id];
    const heroId = settings?.heroImage;
    // EXPERIMENTAL: coverPosition rides along so the card crop can honour
    // the configured focal point.
    const coverPosition = settings?.coverPosition;
    return {
      ...album,
      ...(heroId ? { albumThumbnailAssetId: heroId } : {}),
      ...(coverPosition ? { coverPosition } : {}),
    };
  });

  const cardStyle: AlbumCardStyle = subpage.coverStyle ?? config.theme.albumCardStyle ?? 'default';
  const needsPreviews = MULTI_PHOTO_CARD_STYLES.has(cardStyle);
  const cookieStore = await cookies();
  const getCookie = (name: string) => cookieStore.get(name)?.value;
  const subpageLocked = Boolean(subpage.password);

  const albumFlags = albumsWithHero.map((album) => {
    const albumHasPassword = isProtected(album.id, 'album');
    const locked = albumHasPassword && !isAuthenticated(album.id, getCookie, 'album');
    return { locked, privateMedia: subpageLocked || albumHasPassword };
  });

  // Fetch cover assets, optional multi-photo previews (never for locked albums),
  // and neighbouring subpages in parallel.
  const [coverAssets, fullAlbums, { prevSubpage, nextSubpage }] = await Promise.all([
    Promise.all(
      albumsWithHero.map((album, i) =>
        !albumFlags[i].locked && album.albumThumbnailAssetId
          ? immich.getAssetInfo(album.albumThumbnailAssetId)
          : null,
      ),
    ),
    needsPreviews
      ? Promise.all(
          albumsWithHero.map((album, i) => {
            if (albumFlags[i].locked) {
              return Promise.resolve(null);
            }
            return immich.getAlbum(album.id, forceFresh);
          }),
        )
      : Promise.resolve(null),
    getSubpageNeighbours(slug, forceFresh),
  ]);
  const coverPlaceholders = coverAssets.map((asset) => (asset ? assetPlaceholder(asset) : null));
  const albumsWithCover = albumsWithHero.map((album, i) => {
    const asset = coverAssets[i];
    const { locked, privateMedia } = albumFlags[i];
    return {
      ...album,
      ...(locked ? { locked: true, albumThumbnailAssetId: null } : {}),
      ...(privateMedia ? { privateMedia: true } : {}),
      ...(asset
        ? {
            cover: { id: asset.id, isEdited: asset.isEdited, updatedAt: asset.updatedAt },
          }
        : {}),
    };
  });

  const albumsWithPreviews = fullAlbums
    ? albumsWithCover.map((album, i) => {
        const coverId = coverAssets[i]?.id ?? album.albumThumbnailAssetId;
        const previewCovers = (fullAlbums[i]?.assets ?? [])
          .filter((asset) => asset.type === 'IMAGE' && asset.id !== coverId)
          .slice(0, 3)
          .map((asset) => ({
            id: asset.id,
            isEdited: asset.isEdited,
            updatedAt: asset.updatedAt,
          }));
        return previewCovers.length > 0 ? { ...album, previewCovers } : album;
      })
    : albumsWithCover;

  // 1-based position among the enabled subpages — drives the header kicker.
  const enabledSubpages = config.subpages.filter((sp) => sp.enabled !== false);
  const subpageIndex = enabledSubpages.findIndex((sp) => sp.slug === slug);

  return (
    <SubpageGridView
      slug={slug}
      title={subpage.title || subpage.name}
      subtitle={subpage.subtitle}
      albums={albumsWithPreviews}
      coverPlaceholders={coverPlaceholders}
      sections={subpage.sections}
      gridStyle={ctx.buildCoverGridStyle(subpage.coverGrid)}
      cardStyle={cardStyle}
      slideLabelMode={config.theme.slideLabelMode}
      slideLabelText={config.theme.slideLabelText}
      siteTitle={config.siteTitle}
      {...(subpageIndex >= 0 ? { index: subpageIndex + 1 } : {})}
      {...(prevSubpage ? { prevSubpage } : {})}
      {...(nextSubpage ? { nextSubpage } : {})}
    />
  );
}
