import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/urls', () => ({
  archiveUrl: (albumId: string) => `/api/download/${albumId}/archive`,
}));

import { createPageContext } from '../pageContext';
import type { AppConfig } from '@/lib/config';

function makeConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    grid: { columns: 3, gap: 12, aspectRatio: '1', layout: 'masonry' },
    gridGapExplicit: false,
    proofing: { enabled: true, allowMailto: true, allowGuestUploads: false },
    zoom: false,
    albumSettings: {},
    ...overrides,
  } as AppConfig;
}

describe('createPageContext', () => {
  it('merges album grid overrides over subpage grid', () => {
    const ctx = createPageContext(
      makeConfig({
        albumSettings: {
          a: { grid: { columns: 2, layout: 'filmstrip' } },
        },
      }),
    );

    expect(ctx.mergeAlbumGrid('a', { columns: 4, gap: 8 })).toEqual({
      columns: 2,
      gap: 8,
      layout: 'filmstrip',
    });
    expect(ctx.mergeAlbumGrid('missing', { columns: 4 })).toEqual({ columns: 4 });
  });

  it('emits --grid-gap only when explicitly configured or overridden', () => {
    const implicit = createPageContext(makeConfig({ gridGapExplicit: false }));
    expect(implicit.buildGridStyle()).toEqual({
      '--grid-columns': 3,
      '--grid-aspect-ratio': '1',
    });
    expect(implicit.buildGridStyle({ gap: 20 })).toEqual({
      '--grid-columns': 3,
      '--grid-gap': '20px',
      '--grid-aspect-ratio': '1',
    });

    const explicit = createPageContext(makeConfig({ gridGapExplicit: true }));
    expect(explicit.buildGridStyle()).toEqual({
      '--grid-columns': 3,
      '--grid-gap': '12px',
      '--grid-aspect-ratio': '1',
    });
  });

  it('resolves layout and cover grid vars', () => {
    const ctx = createPageContext(makeConfig());
    expect(ctx.resolveLayout()).toBe('masonry');
    expect(ctx.resolveLayout({ layout: 'uniform' })).toBe('uniform');
    expect(ctx.buildCoverGridStyle({ columns: 4, gap: 24 })).toEqual({
      '--subpage-columns': 4,
      '--subpage-columns-tablet': 2,
      '--subpage-gap': '24px',
    });
  });

  it('resolves proofing, zoom, download, mailto, and manual orders', () => {
    const ctx = createPageContext(
      makeConfig({
        proofing: {
          enabled: true,
          allowMailto: true,
          allowGuestUploads: false,
          email: 'studio@example.com',
        },
        zoom: false,
        albumSettings: {
          a: { download: true, zoom: true, manualOrder: ['p2', 'p1'] },
          b: { download: false },
        },
      }),
    );

    expect(ctx.encodedMailto).toBeTruthy();
    expect(ctx.encodedMailto).not.toContain('studio@example.com');
    expect(ctx.proofingFor()).toBe(true);
    expect(ctx.proofingFor({ proofing: false })).toBe(false);
    expect(ctx.zoomAlbumFor('a')).toBe('a');
    expect(ctx.zoomAlbumFor('b')).toBeUndefined();
    expect(ctx.zoomAlbumFor('b', { zoom: true })).toBe('b');
    expect(ctx.zoomAlbumFor('b', { zoom: true, albumZoom: { b: false } })).toBeUndefined();
    expect(ctx.downloadAlbumFor('a')).toBe('a');
    expect(ctx.downloadAlbumFor('b')).toBeUndefined();
    expect(ctx.downloadArchiveUrlFor('a')).toBe('/api/download/a/archive');
    expect(ctx.downloadArchiveUrlFor('b')).toBeUndefined();
    expect(ctx.manualOrders()).toEqual({ a: ['p2', 'p1'] });
  });
});
