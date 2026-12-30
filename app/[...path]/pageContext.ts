/**
 * Pure per-request view helpers derived from AppConfig for the catch-all route.
 *
 * Extracted from PathContent() so precedence rules (grid merge, proofing, zoom,
 * download, explicit gap) are unit-testable without rendering a page (#897).
 */

import type React from 'react';
import {
  buildCoverGridVars,
  resolveDownload,
  resolveProofing,
  resolveZoom,
  type AppConfig,
  type GridConfig,
} from '@/lib/config';
import { encodeEmail } from '@/lib/emailObfuscation';
import { archiveUrl } from '@/lib/urls';

export interface PageContext {
  config: AppConfig;
  encodedMailto: string | undefined;
  mergeAlbumGrid: (
    albumId: string,
    spGrid?: Partial<GridConfig>,
  ) => Partial<GridConfig> | undefined;
  buildGridStyle: (overrides?: Partial<GridConfig>) => React.CSSProperties;
  resolveLayout: (overrides?: Partial<GridConfig>) => GridConfig['layout'];
  buildCoverGridStyle: (overrides?: Partial<GridConfig>) => React.CSSProperties;
  proofingFor: (subpage?: { proofing?: boolean }) => boolean;
  zoomAlbumFor: (
    albumId: string,
    subpage?: { zoom?: boolean; albumZoom?: Record<string, boolean> },
  ) => string | undefined;
  downloadAlbumFor: (
    albumId: string,
    subpage?: { albumDownloads?: Record<string, boolean> },
  ) => string | undefined;
  downloadArchiveUrlFor: (
    albumId: string,
    subpage?: { albumDownloads?: Record<string, boolean> },
  ) => string | undefined;
  manualOrders: () => Record<string, string[]>;
}

export function createPageContext(config: AppConfig): PageContext {
  // The proofing dialog's "email to photographer" needs a recipient: the
  // configured `proofing.email`, else the footer contact email (#736). Encoded
  // here so the plain address stays out of the HTML and the RSC payload, like
  // every other address the site renders.
  const encodedMailto = config.proofing.email ? encodeEmail(config.proofing.email) : undefined;

  // EXPERIMENTAL: per-album grid override — merged over the subpage grid so
  // the precedence is global < subpage < album.
  const mergeAlbumGrid = (
    albumId: string,
    spGrid?: Partial<GridConfig>,
  ): Partial<GridConfig> | undefined => {
    const albumGrid = config.albumSettings[albumId]?.grid;
    if (!albumGrid) return spGrid;
    return { ...spGrid, ...albumGrid };
  };

  // Build grid CSS custom properties, optionally merging subpage overrides
  const buildGridStyle = (overrides?: Partial<GridConfig>): React.CSSProperties => {
    const g = { ...config.grid, ...overrides };
    // `gap` is only emitted when someone chose one. Each preset declares its own
    // photo spacing as part of its look (2px minimal, 40px monograph), and
    // emitting the resolved fallback unconditionally overwrote that — the three
    // presets that fought back with a hardcoded `column-gap` then ignored the
    // setting entirely, which is #513. Inline beats the preset's declaration, so
    // an explicit value still wins everywhere.
    return {
      '--grid-columns': g.columns,
      ...(overrides?.gap != null || config.gridGapExplicit ? { '--grid-gap': `${g.gap}px` } : {}),
      '--grid-aspect-ratio': g.aspectRatio,
    } as React.CSSProperties;
  };

  const resolveLayout = (overrides?: Partial<GridConfig>): GridConfig['layout'] =>
    overrides?.layout ?? config.grid.layout;

  // The album-cover grid on a subpage is sized by its own `coverGrid`, which
  // touches nothing but the cover tiles (#523). An unset column count still
  // falls back to the global one; `gap` deliberately does not follow the global
  // setting — see buildCoverGridVars() for why.
  const buildCoverGridStyle = (overrides?: Partial<GridConfig>): React.CSSProperties =>
    buildCoverGridVars(overrides, config.grid.columns) as React.CSSProperties;

  // Client proofing — `proofing.enabled` in settings.yaml is the default and a
  // subpage's own `proofing:` flag overrides it in either direction. Albums
  // reached without a subpage follow the global setting.
  const proofingFor = (subpage?: { proofing?: boolean }): boolean =>
    resolveProofing(subpage, config.proofing.enabled);

  // Lightbox zoom (#467): album, then the subpage it is shown on, then the
  // site setting. The album id goes to toPhotoItems() when it resolves on.
  const zoomAlbumFor = (
    albumId: string,
    subpage?: { zoom?: boolean; albumZoom?: Record<string, boolean> },
  ): string | undefined => (resolveZoom(config, albumId, subpage) ? albumId : undefined);

  const downloadAlbumFor = (
    albumId: string,
    subpage?: { albumDownloads?: Record<string, boolean> },
  ): string | undefined => (resolveDownload(config, albumId, subpage) ? albumId : undefined);

  const downloadArchiveUrlFor = (
    albumId: string,
    subpage?: { albumDownloads?: Record<string, boolean> },
  ): string | undefined =>
    resolveDownload(config, albumId, subpage) ? archiveUrl(albumId) : undefined;

  const manualOrders = (): Record<string, string[]> =>
    Object.fromEntries(
      Object.entries(config.albumSettings).flatMap(([id, s]) =>
        s.manualOrder ? [[id, s.manualOrder]] : [],
      ),
    );

  return {
    config,
    encodedMailto,
    mergeAlbumGrid,
    buildGridStyle,
    resolveLayout,
    buildCoverGridStyle,
    proofingFor,
    zoomAlbumFor,
    downloadAlbumFor,
    downloadArchiveUrlFor,
    manualOrders,
  };
}
