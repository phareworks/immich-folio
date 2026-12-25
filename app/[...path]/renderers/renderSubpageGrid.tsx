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

  // Batch-fetch the cover assets: ThumbHash for the placeholders, and
  // whether the cover was edited in Immich, which its URL has to say (#831).
  const coverAssets = await Promise.all(
    albumsWithHero.map((album) =>
      album.albumThumbnailAssetId ? immich.getAssetInfo(album.albumThumbnailAssetId) : null,
    ),
  );
  const coverPlaceholders = coverAssets.map((asset) => (asset ? assetPlaceholder(asset) : null));
  const albumsWithCover = albumsWithHero.map((album, i) => {
    const asset = coverAssets[i];
    return asset
      ? {
          ...album,
          cover: { id: asset.id, isEdited: asset.isEdited, updatedAt: asset.updatedAt },
        }
      : album;
  });

  const cardStyle: AlbumCardStyle = subpage.coverStyle ?? config.theme.albumCardStyle ?? 'default';

  const albumsWithPreviews = MULTI_PHOTO_CARD_STYLES.has(cardStyle)
    ? await (async () => {
        const fullAlbums = await Promise.all(
          albumsWithCover.map((album) => immich.getAlbum(album.id, forceFresh)),
        );
        return albumsWithCover.map((album, i) => {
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
        });
      })()
    : albumsWithCover;

  // 1-based position among the enabled subpages — drives the header kicker.
  const enabledSubpages = config.subpages.filter((sp) => sp.enabled !== false);
  const subpageIndex = enabledSubpages.findIndex((sp) => sp.slug === slug);
  const { prevSubpage, nextSubpage } = await getSubpageNeighbours(slug, forceFresh);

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
