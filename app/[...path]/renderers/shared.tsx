/**
 * Shared helpers used by the per-kind catch-all route renderers (#897).
 */

import React from 'react';
import { immich, type ImmichAsset } from '@/lib/immich';
import { imageUrl, assetPlaceholder } from '@/lib/urls';
import { albumStructuredData } from '@/lib/structuredData';
import { absoluteUrl } from '@/lib/siteUrl';
import type { AppConfig } from '@/lib/config';
import { getAdminDictionary, resolveAdminLocale } from '@/lib/i18n/admin';
import PasswordGate from '@/components/PasswordGate';
import { AdminDiagnosticBanner } from '@/components/AdminDiagnosticBanner';
import type { DiagnosticReason } from '../resolvePath';

/** Fetch hero image URL + blur placeholder for an album if configured. */
export async function getAlbumHeroData(
  albumId: string,
  config: AppConfig,
): Promise<{ heroImageUrl: string; heroBlurDataURL?: string } | null> {
  const heroAssetId = config.albumSettings[albumId]?.heroImage;
  if (!heroAssetId) return null;
  const asset = await immich.getAssetInfo(heroAssetId);
  const ph = asset ? assetPlaceholder(asset) : null;
  return {
    heroImageUrl: imageUrl(asset ?? heroAssetId, 'preview'),
    heroBlurDataURL: ph?.blurDataURL,
  };
}

/**
 * JSON-LD for an album page. Null unless a site URL is configured — structured
 * data is a set of claims about absolute URLs, and there is nothing truthful to
 * claim without one (#472).
 */
export function structuredDataFor(
  album: {
    albumName: string;
    description?: string;
    albumThumbnailAssetId?: string | null;
    assets?: ImmichAsset[];
  },
  routePath: string,
  photoCount: number,
  config: AppConfig,
) {
  const coverId = album.albumThumbnailAssetId;
  // The album's own copy of its cover, when it has one, so an edit made in
  // Immich reaches the URL (#831).
  const coverAsset = coverId ? album.assets?.find((a) => a.id === coverId) : undefined;
  const cover = coverId
    ? absoluteUrl(config.siteUrl, imageUrl(coverAsset ?? coverId, 'preview'))
    : null;
  return albumStructuredData({
    siteUrl: config.siteUrl,
    pageUrl: absoluteUrl(config.siteUrl, routePath),
    albumName: album.albumName,
    ...(album.description ? { description: album.description } : {}),
    coverUrl: cover,
    ...(config.legal.name?.trim() ? { creator: config.legal.name } : {}),
    ...(config.seo.license ? { license: config.seo.license } : {}),
    photoCount,
  });
}

export interface SubpageNeighbourLink {
  slug: string;
  name: string;
}

/**
 * Neighbouring subpages in nav order — shared by essay, single-album, and
 * multi-album subpages so none of them dead-end (#591, #933).
 */
export async function getSubpageNeighbours(
  slug: string,
  forceFresh: boolean,
): Promise<{ prevSubpage?: SubpageNeighbourLink; nextSubpage?: SubpageNeighbourLink }> {
  const navSubpages = await immich.getSubpages(forceFresh);
  const navIndex = navSubpages.findIndex((sp) => sp.slug === slug);
  const prevRaw = navIndex > 0 ? navSubpages[navIndex - 1] : undefined;
  const nextRaw =
    navIndex >= 0 && navIndex < navSubpages.length - 1 ? navSubpages[navIndex + 1] : undefined;
  return {
    prevSubpage: prevRaw ? { slug: prevRaw.slug, name: prevRaw.title || prevRaw.name } : undefined,
    nextSubpage: nextRaw ? { slug: nextRaw.slug, name: nextRaw.title || nextRaw.name } : undefined,
  };
}

/** Render the PasswordGate element for a locked subpage or album. */
export async function renderLockedGate(
  key: string,
  lockType: 'subpage' | 'album',
  titleOverride?: string,
): Promise<React.ReactElement> {
  let title = titleOverride || key;
  if (!titleOverride && lockType === 'subpage') {
    const subpageData = await immich.getSubpageAlbums(key);
    const sp = subpageData?.subpage;
    title = sp ? sp.title || sp.name : key;
  }
  return <PasswordGate slug={key} title={title} type={lockType} />;
}

/** Render the signed-in admin diagnostic banner for a missing route target. */
export function renderAdminDiagnostic(
  diagnostic: DiagnosticReason,
  config: AppConfig,
): React.ReactElement {
  const bannerDict = getAdminDictionary(resolveAdminLocale(config.adminLang, config.lang))
    .diagnostics.banner;

  switch (diagnostic.kind) {
    case 'subpage-album-missing':
      return (
        <AdminDiagnosticBanner
          slug={`${diagnostic.subpageSlug}/${diagnostic.albumSlug}`}
          reason={bannerDict.reasonAlbumNotFound(diagnostic.albumSlug)}
          dict={bannerDict}
        />
      );
    case 'subpage-empty': {
      const spConfig = config.subpages.find((sp) => sp.slug === diagnostic.slug);
      return (
        <AdminDiagnosticBanner
          slug={diagnostic.slug}
          subpageName={spConfig?.name}
          configuredAlbumCount={spConfig?.albumIds.length}
          dict={bannerDict}
        />
      );
    }
    case 'single-album-empty':
      return (
        <AdminDiagnosticBanner
          slug={diagnostic.slug}
          subpageName={diagnostic.subpage.name}
          configuredAlbumCount={diagnostic.subpage.albumIds.length}
          reason={bannerDict.reasonSingleAlbumEmpty(diagnostic.albumName)}
          dict={bannerDict}
        />
      );
    case 'standalone-not-found':
      return (
        <AdminDiagnosticBanner
          slug={diagnostic.slug}
          reason={bannerDict.reasonStandaloneNotFound(diagnostic.slug)}
          dict={bannerDict}
        />
      );
  }
}
