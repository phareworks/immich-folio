import { immich } from '@/lib/immich';
import { hasExifPanelContent } from '@/lib/config';
import { albumNeighbours } from '@/lib/albumNav';
import { getServerDictionary } from '@/lib/i18n/server';
import { AlbumDetailView } from '../AlbumDetailView';
import { toPhotoItems } from '../photoItems';
import type { PageContext } from '../pageContext';
import type { PathTarget } from '../resolvePath';
import { getAlbumHeroData, structuredDataFor } from './shared';

export async function renderStandaloneAlbum(
  target: Extract<PathTarget, { kind: 'album' }>,
  ctx: PageContext,
  forceFresh: boolean,
) {
  const { slug, album } = target;
  const { config } = ctx;

  const images = toPhotoItems(
    album.assets,
    config.exif.onHover && config.exif.camera,
    config.exif.caption,
    ctx.downloadAlbumFor(album.id),
    ctx.zoomAlbumFor(album.id),
  );

  const [heroData, standaloneAlbums] = await Promise.all([
    getAlbumHeroData(album.id, config),
    immich.getStandaloneAlbums(forceFresh),
  ]);
  const mergedGrid = ctx.mergeAlbumGrid(album.id);

  return (
    <AlbumDetailView
      album={album}
      images={images}
      layout={ctx.resolveLayout(mergedGrid)}
      gridStyle={ctx.buildGridStyle(mergedGrid)}
      backLinkHref="/"
      backLinkLabel={getServerDictionary().common.backToGallery}
      nav={albumNeighbours(standaloneAlbums, album.id)}
      structuredData={
        config.albumSettings[album.id]?.hidden
          ? undefined
          : structuredDataFor(album, `/${slug}`, images.length, config)
      }
      watermark={config.watermark}
      showExifPanel={hasExifPanelContent(config.exif)}
      showGear={config.exif.camera}
      proofing={ctx.proofingFor()}
      allowMailto={config.proofing.allowMailto}
      encodedMailto={ctx.encodedMailto}
      downloadArchiveUrl={ctx.downloadArchiveUrlFor(album.id)}
      siteUrl={config.siteUrl}
      {...heroData}
    />
  );
}
