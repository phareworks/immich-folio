/**
 * The photos on the site password page (`gate.image`).
 *
 * The page and the image route ask the same function, so the page cannot link
 * a photo the route refuses, and the route never opens more than the page shows.
 */

import type { AppConfig } from './config/schema';
import { immich } from './immich';
import { assetPlaceholder, imageUrl } from './urls';

type GatePhotoConfig = Pick<AppConfig, 'gate' | 'heroImages'> & {
  theme: Pick<AppConfig['theme'], 'heroStyle'>;
};

export interface GateImage {
  src: string;
  blurDataURL?: string;
}

/** Asset IDs the password page shows, and a locked site therefore serves. */
export function gatePhotoIds({ gate, heroImages, theme }: GatePhotoConfig): string[] {
  const home = gate.layout === 'home' ? theme.heroStyle : null;
  // These two show no photo, so a locked site must not serve one either.
  if (home === 'minimal' || home === 'typographic') return [];
  // The mosaic has four cells, here as on the home page.
  if (gate.image === 'hero') return home === 'mosaic' ? heroImages.slice(0, 4) : heroImages;
  if (gate.image === 'photo' && gate.photo) return [gate.photo];
  return [];
}

/**
 * The photos for the password page, without the camera line the home page can
 * show: that is album metadata, which stays behind the password.
 *
 * Empty when Immich cannot be reached — the page then keeps its stock picture,
 * since the form has to work either way.
 */
export async function loadGateImages(config: GatePhotoConfig): Promise<GateImage[]> {
  try {
    return await Promise.all(
      gatePhotoIds(config).map(async (id) => {
        const asset = await immich.getAssetInfo(id);
        const placeholder = asset ? assetPlaceholder(asset) : null;
        return {
          src: imageUrl(asset ?? id, 'preview'),
          ...(placeholder ? { blurDataURL: placeholder.blurDataURL } : {}),
        };
      }),
    );
  } catch (error) {
    console.warn('[Folio] Photos for the password page could not be loaded:', error);
    return [];
  }
}
