import { describe, it, expect, vi, beforeEach } from 'vitest';

const locked = vi.hoisted(() => ({ keys: new Set<string>() }));
vi.mock('../routeExists', () => ({
  isLocked: vi.fn(async (key: string) => locked.keys.has(key)),
}));

const immich = vi.hoisted(() => ({
  isSubpageSlug: vi.fn(),
  getSubpageAlbums: vi.fn(),
  getAlbumBySlug: vi.fn(),
}));
vi.mock('@/lib/immich', () => ({ immich }));

import { isStorySubpage, resolvePath } from '../resolvePath';

const ALBUM = {
  id: 'alb-1',
  albumName: 'Iceland',
  slug: 'iceland',
  assets: [],
  albumThumbnailAssetId: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  locked.keys.clear();
  immich.isSubpageSlug.mockImplementation((slug: string) =>
    ['story', 'single', 'grid', 'empty'].includes(slug),
  );
  immich.getAlbumBySlug.mockImplementation(async (slug: string) =>
    slug === 'iceland' ? ALBUM : null,
  );
  immich.getSubpageAlbums.mockImplementation(async (slug: string) => {
    if (slug === 'empty') return { subpage: { slug, name: 'Empty', albumIds: [] }, albums: [] };
    if (slug === 'story') {
      return {
        subpage: { slug, name: 'Story', albumIds: ['alb-1'], essayText: '# Hi' },
        albums: [ALBUM],
      };
    }
    if (slug === 'single') {
      return {
        subpage: { slug, name: 'Single', title: 'Land of Fire', albumIds: ['alb-1'] },
        albums: [ALBUM],
      };
    }
    if (slug === 'grid') {
      return {
        subpage: { slug, name: 'Grid', albumIds: ['alb-1', 'alb-2'] },
        albums: [ALBUM, { ...ALBUM, id: 'alb-2', slug: 'norway', albumName: 'Norway' }],
      };
    }
    return null;
  });
});

describe('isStorySubpage', () => {
  it('detects essay layout, essayFile, and essayText', () => {
    expect(isStorySubpage({ grid: { layout: 'essay' } })).toBe(true);
    expect(isStorySubpage({ essayFile: 'trip' })).toBe(true);
    expect(isStorySubpage({ essayText: '# Hello' })).toBe(true);
    expect(isStorySubpage({ grid: { layout: 'masonry' } })).toBe(false);
    expect(isStorySubpage({})).toBe(false);
  });
});

describe('resolvePath', () => {
  it('returns not-found without diagnostic for empty or depth > 2 paths', async () => {
    expect(await resolvePath([])).toEqual({ kind: 'not-found' });
    expect(await resolvePath(['a', 'b', 'c'])).toEqual({ kind: 'not-found' });
  });

  it('resolves two-segment subpage/album paths, locks, and misses', async () => {
    expect(await resolvePath(['grid', 'iceland'])).toMatchObject({
      kind: 'subpage-album',
      subpageSlug: 'grid',
      albumSlug: 'iceland',
      album: ALBUM,
    });

    locked.keys.add('grid');
    expect(await resolvePath(['grid', 'iceland'])).toEqual({
      kind: 'locked',
      key: 'grid',
      lockType: 'subpage',
    });

    locked.keys.clear();
    expect(await resolvePath(['grid', 'missing'])).toEqual({
      kind: 'not-found',
      diagnostic: { kind: 'subpage-album-missing', subpageSlug: 'grid', albumSlug: 'missing' },
    });

    locked.keys.add('alb-1');
    expect(await resolvePath(['grid', 'iceland'])).toEqual({
      kind: 'locked',
      key: 'alb-1',
      lockType: 'album',
      title: 'Iceland',
    });
  });

  it('resolves story, single-album, grid, and empty subpages', async () => {
    expect(await resolvePath(['story'])).toMatchObject({ kind: 'story', slug: 'story' });
    expect(await resolvePath(['grid'])).toMatchObject({ kind: 'subpage-grid', slug: 'grid' });
    expect(await resolvePath(['empty'])).toEqual({
      kind: 'not-found',
      diagnostic: { kind: 'subpage-empty', slug: 'empty' },
    });
    expect(await resolvePath(['single'])).toMatchObject({
      kind: 'single-album-subpage',
      slug: 'single',
      album: ALBUM,
    });

    locked.keys.add('alb-1');
    expect(await resolvePath(['single'])).toEqual({
      kind: 'locked',
      key: 'alb-1',
      lockType: 'album',
      title: 'Land of Fire',
    });

    locked.keys.clear();
    immich.getAlbumBySlug.mockResolvedValueOnce(null);
    expect(await resolvePath(['single'])).toMatchObject({
      kind: 'not-found',
      diagnostic: { kind: 'single-album-empty', slug: 'single', albumName: 'Iceland' },
    });
  });

  it('resolves content pages before standalone albums, and standalone locks/misses', async () => {
    const resolveContentPage = vi.fn(async (slug: string) =>
      slug === 'pricing' ? 'CONTENT' : null,
    );

    expect(await resolvePath(['pricing'], { resolveContentPage })).toEqual({
      kind: 'content-page',
      slug: 'pricing',
      content: 'CONTENT',
    });
    expect(immich.getAlbumBySlug).not.toHaveBeenCalled();

    expect(await resolvePath(['iceland'], { resolveContentPage })).toMatchObject({
      kind: 'album',
      slug: 'iceland',
      album: ALBUM,
    });

    locked.keys.add('alb-1');
    expect(await resolvePath(['iceland'])).toEqual({
      kind: 'locked',
      key: 'alb-1',
      lockType: 'album',
      title: 'Iceland',
    });

    locked.keys.clear();
    expect(await resolvePath(['nope'])).toEqual({
      kind: 'not-found',
      diagnostic: { kind: 'standalone-not-found', slug: 'nope' },
    });
  });
});
