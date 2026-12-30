'use client';

import { useEffect } from 'react';
import { canonicalImageUrl } from '@/lib/imageSize';

export interface PreloadableAsset {
  type: string;
  previewUrl: string;
}

/**
 * Preload adjacent image previews (skipping videos, which stream on demand) (#611).
 * When `extraIndex` is given (e.g. the pre-picked next shuffled slide), preload it too.
 */
export function usePreloadNeighbors(
  assets: ReadonlyArray<PreloadableAsset>,
  currentIndex: number,
  extraIndex?: number | null,
): void {
  useEffect(() => {
    const preload = (index: number | null | undefined) => {
      if (index == null || index < 0 || index >= assets.length || assets[index].type === 'video') {
        return;
      }
      const img = new Image();
      img.src = canonicalImageUrl(assets[index].previewUrl);
    };
    preload(currentIndex + 1);
    preload(currentIndex - 1);
    if (extraIndex !== currentIndex + 1 && extraIndex !== currentIndex - 1) {
      preload(extraIndex);
    }
  }, [currentIndex, assets, extraIndex]);
}
