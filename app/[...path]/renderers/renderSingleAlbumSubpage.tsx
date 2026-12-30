import { hasExifPanelContent } from '@/lib/config';
import { getServerDictionary } from '@/lib/i18n/server';
import { SubpageFootNav } from '@/components/SubpageFootNav';
import { AlbumDetailView } from '../AlbumDetailView';
import { displayTitle } from '../displayTitle';
import { toPhotoItems } from '../photoItems';
import type { PageContext } from '../pageContext';
import type { PathTarget } from '../resolvePath';
import { getAlbumHeroData, getSubpageNeighbours } from './shared';

export async function renderSingleAlbumSubpage(
  target: Extract<PathTarget, { kind: 'single-album-subpage' }>,
  ctx: PageContext,
  forceFresh: boolean,
) {
  const { slug, subpage, album } = target;
  const { config } = ctx;

  const images = toPhotoItems(
    album.assets,
    config.exif.onHover && config.exif.camera,
    config.exif.caption,
    ctx.downloadAlbumFor(album.id, subpage),
    ctx.zoomAlbumFor(album.id, subpage),
    undefined,
    Boolean(subpage.password || config.albumSettings[album.id]?.password),
  );

  const [heroData, { prevSubpage, nextSubpage }] = await Promise.all([
    getAlbumHeroData(album.id, config),
    getSubpageNeighbours(slug, forceFresh),
  ]);
  const mergedGrid = ctx.mergeAlbumGrid(album.id, subpage.grid);

  return (
    <>
      <AlbumDetailView
        album={album}
        images={images}
        layout={ctx.resolveLayout(mergedGrid)}
        gridStyle={ctx.buildGridStyle(mergedGrid)}
        title={displayTitle(subpage.title, album.albumName)}
        subtitle={subpage.subtitle}
        backLinkHref="/"
        backLinkLabel={getServerDictionary().common.backToGallery}
        watermark={config.watermark}
        showExifPanel={hasExifPanelContent(config.exif)}
        showGear={config.exif.camera}
        proofing={ctx.proofingFor(subpage)}
        allowMailto={config.proofing.allowMailto}
        encodedMailto={ctx.encodedMailto}
        downloadArchiveUrl={ctx.downloadArchiveUrlFor(album.id, subpage)}
        siteUrl={config.siteUrl}
        {...heroData}
      />
      <SubpageFootNav prev={prevSubpage} next={nextSubpage} />
    </>
  );
}
