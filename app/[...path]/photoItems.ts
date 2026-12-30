/**
 * Immich assets → the PhotoItem props the grid and lightbox render.
 *
 * Shared by the album routes and the client proofing page, so both render a
 * photo exactly the same way.
 */

import type { ImmichAsset } from '@/lib/immich';
import { encodeAssetId } from '@/lib/tokens';
import {
  assetAspectRatio,
  assetCaption,
  assetExifSummary,
  assetPlaceholder,
  downloadUrl,
  exifUrl,
  imageUrl,
  proofZoomUrl,
  videoUrl,
  zoomUrl,
} from '@/lib/urls';
import { zoomDimensions, zoomSourceFor } from '@/lib/zoomSource';
import type { PhotoItem } from './PhotoGrid';

/**
 * `showExif` covers the hover overlay only, and that overlay carries camera,
 * lens and focal length — so it follows the `camera` group, not the panel.
 *
 * `showCaption` follows the `caption` group and decides whether the Immich
 * description becomes alt text; see `assetCaption`.
 */
export function toPhotoItems(
  assets: ImmichAsset[],
  showExif: boolean,
  showCaption: boolean,
  /** The album offering downloads, or undefined when it does not. */
  downloadAlbumId?: string,
  /**
   * The album whose page offers lightbox zoom, or undefined when zoom resolves
   * off for it (#467). Each photo still has to be zoomable on its own.
   */
  zoomAlbumId?: string,
  /**
   * Client proofing session token for 1:1 zoom via `/api/proof/[token]/zoom/[id]`
   * (#932). Used when rendering `/proof/[token]` for unpublished albums.
   */
  proofZoomToken?: string,
  /**
   * When true, keep image/video URLs relative (bypassing `CDN_URL`) so
   * password-protected, draft, or proofing media is served from this origin
   * with cookies and never cached publicly on a pull CDN.
   */
  privateMedia = false,
): PhotoItem[] {
  const zoomHref = proofZoomToken
    ? (id: string) => proofZoomUrl(proofZoomToken, id)
    : zoomAlbumId
      ? (id: string) => zoomUrl(zoomAlbumId, id)
      : undefined;
  const urlOpts = privateMedia ? { private: true } : undefined;

  return assets
    .filter((a) => a.type === 'IMAGE' || a.type === 'VIDEO')
    .map((a) => {
      const ph = assetPlaceholder(a);
      const exif = showExif && a.type === 'IMAGE' ? assetExifSummary(a) : undefined;
      const caption = assetCaption(a, showCaption);
      const isVideo = a.type === 'VIDEO';
      const zoomSize = zoomHref && zoomSourceFor(a) ? zoomDimensions(a) : undefined;
      return {
        id: encodeAssetId(a.id),
        type: isVideo ? 'video' : 'image',
        thumbUrl: imageUrl(a, 'preview', urlOpts),
        previewUrl: imageUrl(a, 'preview', urlOpts),
        ...(isVideo ? { videoUrl: videoUrl(a.id, urlOpts) } : {}),
        exifUrl: exifUrl(a.id),
        ...(ph ? { blurDataURL: ph.blurDataURL, dominantColor: ph.dominantColor } : {}),
        ...(exif ?? {}),
        ...(caption ? { caption } : {}),
        ...(downloadAlbumId ? { downloadUrl: downloadUrl(downloadAlbumId, a.id) } : {}),
        ...(zoomHref && zoomSize
          ? {
              zoomUrl: zoomHref(a.id),
              zoomWidth: zoomSize.width,
              zoomHeight: zoomSize.height,
            }
          : {}),
        aspectRatio: assetAspectRatio(a),
      };
    });
}
