'use client';

import { useEffect } from 'react';
import { canonicalImageUrl } from '@/lib/imageSize';

export interface PreloadableAsset {
  type: string;
  previewUrl: string;
}

/**
 * Preload adjacent image previews (skipping videos, which stream on demand) (#611).
 */
export function usePreloadNeighbors(
  assets: ReadonlyArray<PreloadableAsset>,
  currentIndex: number,
): void {
  useEffect(() => {
    const preload = (index: number) => {
      if (index >= 0 && index < assets.length && assets[index].type !== 'video') {
        const img = new Image();
        img.src = canonicalImageUrl(assets[index].previewUrl);
      }
    };
    preload(currentIndex + 1);
    preload(currentIndex - 1);
  }, [currentIndex, assets]);
}
