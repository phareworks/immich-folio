import { immich } from '@/lib/immich';
import { hasExifPanelContent } from '@/lib/config';
import { albumNeighbours } from '@/lib/albumNav';
import { getServerDictionary } from '@/lib/i18n/server';
import { AlbumDetailView } from '../AlbumDetailView';
import { toPhotoItems } from '../photoItems';
import type { PageContext } from '../pageContext';
import type { PathTarget } from '../resolvePath';
import { getAlbumHeroData, structuredDataFor } from './shared';

export async function renderSubpageAlbum(
  target: Extract<PathTarget, { kind: 'subpage-album' }>,
  ctx: PageContext,
  forceFresh: boolean,
) {
  const { subpageSlug, albumSlug, album } = target;
  const { config } = ctx;

  // Fetch subpage metadata and hero image in parallel
  const [subpageData, heroData] = await Promise.all([
    immich.getSubpageAlbums(subpageSlug, forceFresh),
    getAlbumHeroData(album.id, config),
  ]);
  const spGrid = subpageData?.subpage.grid;
  const subpageName = subpageData
    ? subpageData.subpage.title || subpageData.subpage.name
    : subpageSlug;

  const images = toPhotoItems(
    album.assets,
    config.exif.onHover && config.exif.camera,
    config.exif.caption,
    ctx.downloadAlbumFor(album.id, subpageData?.subpage),
    ctx.zoomAlbumFor(album.id, subpageData?.subpage),
    undefined,
    Boolean(subpageData?.subpage.password || config.albumSettings[album.id]?.password),
  );

  // Neighbours come from the subpage list the visitor just came through, in
  // that list's own order, so "next" agrees with the grid they saw (#483).
  const nav = subpageData ? albumNeighbours(subpageData.albums, album.id, `/${subpageSlug}`) : {};
  const mergedGrid = ctx.mergeAlbumGrid(album.id, spGrid);

  return (
    <AlbumDetailView
      album={album}
      images={images}
      nav={nav}
      structuredData={
        subpageData?.subpage.hidden
          ? undefined
          : structuredDataFor(album, `/${subpageSlug}/${albumSlug}`, images.length, config)
      }
      layout={ctx.resolveLayout(mergedGrid)}
      gridStyle={ctx.buildGridStyle(mergedGrid)}
      backLinkHref={`/${subpageSlug}`}
      backLinkLabel={getServerDictionary().common.backTo(subpageName)}
      watermark={config.watermark}
      showExifPanel={hasExifPanelContent(config.exif)}
      showGear={config.exif.camera}
      proofing={ctx.proofingFor(subpageData?.subpage)}
      allowMailto={config.proofing.allowMailto}
      encodedMailto={ctx.encodedMailto}
      downloadArchiveUrl={ctx.downloadArchiveUrlFor(album.id, subpageData?.subpage)}
      siteUrl={config.siteUrl}
      {...heroData}
    />
  );
}
