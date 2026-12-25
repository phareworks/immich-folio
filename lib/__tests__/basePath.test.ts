import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  getBasePath,
  hasBasePathPrefix,
  normalizeBasePath,
  stripBasePathPrefix,
  urlEndsWithBasePath,
  withBasePath,
} from '@/lib/basePath';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('normalizeBasePath', () => {
  it.each([
    ['undefined', undefined, ''],
    ['null', null, ''],
    ['empty string', '', ''],
    ['whitespace only', '   ', ''],
    ['root slash', '/', ''],
    ['padded root slash', '  /  ', ''],
    ['missing leading slash', 'portfolio', '/portfolio'],
    ['trailing slash without leading', 'portfolio/', '/portfolio'],
    ['single segment', '/gallery', '/gallery'],
    ['single segment with trailing slashes', '/gallery///', '/gallery'],
    ['nested subpath', '/sub/gallery/', '/sub/gallery'],
    ['nested subpath without leading slash', 'sub/gallery/', '/sub/gallery'],
    ['padded valid subpath', '  /gallery/  ', '/gallery'],
  ])('normalises %s to %j', (_label, input, expected) => {
    expect(normalizeBasePath(input)).toBe(expected);
  });

  it.each([
    ['https URL', 'https://example.com/gallery'],
    ['http URL', 'http://localhost:7211/gallery'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['protocol-relative URL', '//example.com/gallery'],
    ['query string', '/gallery?foo=bar'],
    ['fragment', '/gallery#top'],
    ['backslash', '/gallery\\admin'],
    ['interior whitespace', '/my gallery'],
    ['control char', '/gallery\n'],
    ['consecutive interior slashes', '/sub//gallery'],
    ['dot segment', '/./gallery'],
    ['parent traversal', '/gallery/../admin'],
    ['encoded parent traversal', '/gallery/%2e%2e/admin'],
    ['encoded dot segment', '/%2e'],
    ['encoded slash', '/gallery%2fadmin'],
    ['encoded backslash', '/gallery%5cadmin'],
    ['malformed percent encoding', '/%E0'],
  ])('rejects invalid value: %s', (_label, input) => {
    expect(() => normalizeBasePath(input)).toThrow(/Invalid BASE_PATH/);
  });
});

describe('getBasePath', () => {
  it('prefers NEXT_PUBLIC_BASE_PATH over BASE_PATH (including empty string)', () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/public-gallery/');
    vi.stubEnv('BASE_PATH', '/server-gallery');
    expect(getBasePath()).toBe('/public-gallery');

    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '');
    vi.stubEnv('BASE_PATH', '/server-gallery');
    expect(getBasePath()).toBe('');
  });

  it('falls back to BASE_PATH when NEXT_PUBLIC_BASE_PATH is unset', () => {
    delete process.env.NEXT_PUBLIC_BASE_PATH;
    vi.stubEnv('BASE_PATH', 'portfolio/');
    expect(getBasePath()).toBe('/portfolio');
  });
});

describe('withBasePath', () => {
  it('leaves paths untouched when basePath is empty', () => {
    expect(withBasePath('/api/image/abc?size=preview', '')).toBe('/api/image/abc?size=preview');
    expect(withBasePath('/', '')).toBe('/');
  });

  it('prefixes root-relative paths', () => {
    expect(withBasePath('/', '/gallery')).toBe('/gallery');
    expect(withBasePath('/?fresh=1', '/gallery')).toBe('/gallery?fresh=1');
    expect(withBasePath('/api/image/abc?size=preview', '/gallery')).toBe(
      '/gallery/api/image/abc?size=preview',
    );
    expect(withBasePath('/sub/page', '/a/b/')).toBe('/a/b/sub/page');
  });

  it('is idempotent on already-prefixed paths using segment boundaries', () => {
    expect(withBasePath('/gallery', '/gallery')).toBe('/gallery');
    expect(withBasePath('/gallery/', '/gallery')).toBe('/gallery/');
    expect(withBasePath('/gallery/api/image/abc', '/gallery')).toBe('/gallery/api/image/abc');
    expect(withBasePath('/gallery?fresh=1', '/gallery')).toBe('/gallery?fresh=1');
    expect(withBasePath('/gallery#top', '/gallery')).toBe('/gallery#top');
    // Must not confuse a sibling slug starting with the same letters.
    expect(withBasePath('/gallery-2024', '/gallery')).toBe('/gallery/gallery-2024');
  });

  it('leaves empty, external, hash-only, query-only, and relative paths unchanged', () => {
    for (const value of [
      '',
      'https://cdn.example.com/api/image/abc',
      'http://localhost:2283/api',
      '//cdn.example.com/a.png',
      'mailto:test@example.com',
      'data:image/png;base64,abc',
      'blob:https://example.com/123',
      '#section',
      '?fresh=1',
      'relative/path',
    ]) {
      expect(withBasePath(value, '/gallery')).toBe(value);
    }
  });
});

describe('hasBasePathPrefix / stripBasePathPrefix / urlEndsWithBasePath', () => {
  it('handles segment boundaries accurately', () => {
    expect(hasBasePathPrefix('/gallery', '/gallery')).toBe(true);
    expect(hasBasePathPrefix('/gallery/travel', '/gallery')).toBe(true);
    expect(hasBasePathPrefix('/gallery-2024', '/gallery')).toBe(false);

    expect(stripBasePathPrefix('/gallery', '/gallery')).toBe('/');
    expect(stripBasePathPrefix('/gallery/travel', '/gallery')).toBe('/travel');
    expect(stripBasePathPrefix('/gallery?fresh=1', '/gallery')).toBe('/?fresh=1');
    expect(stripBasePathPrefix('/gallery-2024', '/gallery')).toBe('/gallery-2024');

    expect(urlEndsWithBasePath('https://example.com/gallery', '/gallery')).toBe(true);
    expect(urlEndsWithBasePath('https://example.com/gallery/', '/gallery')).toBe(true);
    expect(urlEndsWithBasePath('https://example.com/outer/gallery', '/gallery')).toBe(true);
    expect(urlEndsWithBasePath('https://example.com/mygallery', '/gallery')).toBe(false);
    expect(urlEndsWithBasePath('https://example.com', '/gallery')).toBe(false);
  });
});

describe('BASE_PATH integration across helpers', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doUnmock('@/lib/auth');
    vi.doUnmock('@/lib/cdn');
    vi.doUnmock('@/lib/config');
    vi.doUnmock('@/lib/tokens');
    vi.unstubAllEnvs();
    delete process.env.NEXT_PUBLIC_BASE_PATH;
    vi.stubEnv('BASE_PATH', '/gallery');
  });

  it('prefixes immichLoader URLs without double-prefixing or touching CDN URLs', async () => {
    const { default: immichLoader } = await import('@/lib/immichLoader');
    expect(immichLoader({ src: '/api/image/tok?size=preview', width: 800 })).toBe(
      '/gallery/api/image/tok?size=preview&w=1440',
    );
    expect(immichLoader({ src: '/gallery/api/image/tok?size=preview', width: 800 })).toBe(
      '/gallery/api/image/tok?size=preview&w=1440',
    );
    expect(
      immichLoader({ src: 'https://cdn.example.com/api/image/tok?size=preview', width: 800 }),
    ).toBe('https://cdn.example.com/api/image/tok?size=preview&w=1440');
  });

  it('prefixes relative lib/urls helpers while leaving CDN URLs untouched', async () => {
    vi.doMock('@/lib/tokens', () => ({ encodeAssetId: (id: string) => `TOK_${id}` }));
    vi.doMock('@/lib/config', () => ({
      getConfig: () => ({ authSecret: 'a'.repeat(32), sitePassword: '' }),
      getConfigOrNull: () => ({ authSecret: 'a'.repeat(32), sitePassword: '' }),
    }));
    const urls = await import('@/lib/urls');
    expect(urls.imageUrl('a1', 'preview')).toBe('/gallery/api/image/TOK_a1?size=preview');
    expect(urls.videoUrl('a1')).toBe('/gallery/api/video/TOK_a1?r=2');
    expect(urls.exifUrl('a1')).toBe('/gallery/api/exif/TOK_a1');
    expect(urls.downloadUrl('alb', 'a1')).toBe('/gallery/api/download/TOK_alb/TOK_a1');
    expect(urls.zoomUrl('alb', 'a1')).toBe('/gallery/api/zoom/TOK_alb/TOK_a1');
    expect(urls.proofZoomUrl('tok 1', 'a1')).toBe('/gallery/api/proof/tok%201/zoom/TOK_a1');
    expect(urls.archiveUrl('alb')).toBe('/gallery/api/download/TOK_alb/archive');

    vi.resetModules();
    vi.stubEnv('CDN_URL', 'https://cdn.example.com/media');
    vi.doMock('@/lib/tokens', () => ({ encodeAssetId: (id: string) => `TOK_${id}` }));
    vi.doMock('@/lib/config', () => ({
      getConfig: () => ({ authSecret: 'a'.repeat(32), sitePassword: '' }),
      getConfigOrNull: () => ({ authSecret: 'a'.repeat(32), sitePassword: '' }),
    }));
    const cdnUrls = await import('@/lib/urls');
    expect(cdnUrls.imageUrl('a1', 'preview')).toBe(
      'https://cdn.example.com/media/api/image/TOK_a1?size=preview',
    );
    expect(cdnUrls.videoUrl('a1')).toBe('https://cdn.example.com/media/api/video/TOK_a1?r=2');
    expect(cdnUrls.exifUrl('a1')).toBe('/gallery/api/exif/TOK_a1');
  });

  it('avoids double-prefixing in absoluteUrl and buildPublicLink', async () => {
    const { absoluteUrl } = await import('@/lib/siteUrl');
    expect(absoluteUrl('https://example.com/gallery', '/travel')).toBe(
      'https://example.com/gallery/travel',
    );
    expect(absoluteUrl('https://example.com/gallery', '/gallery/api/image/tok?size=preview')).toBe(
      'https://example.com/gallery/api/image/tok?size=preview',
    );
    expect(absoluteUrl('https://example.com/gallery', '/')).toBe('https://example.com/gallery/');
    expect(absoluteUrl('https://example.com/gallery', '/gallery-2024')).toBe(
      'https://example.com/gallery/gallery-2024',
    );
    expect(absoluteUrl('https://example.com', '/travel')).toBe(
      'https://example.com/gallery/travel',
    );
    expect(absoluteUrl('https://example.com', '/gallery/api/image/tok?size=preview')).toBe(
      'https://example.com/gallery/api/image/tok?size=preview',
    );
    expect(absoluteUrl('https://example.com', '/')).toBe('https://example.com/gallery/');

    const { buildPublicLink } = await import('@/lib/admin/publicLink');
    expect(buildPublicLink('https://example.com/gallery/', '/gallery/proof/abc')).toBe(
      'https://example.com/gallery/proof/abc',
    );
    expect(buildPublicLink('https://example.com/gallery/', '/my-album')).toBe(
      'https://example.com/gallery/my-album',
    );
    expect(buildPublicLink('https://example.com', '/my-album')).toBe(
      'https://example.com/gallery/my-album',
    );
    expect(buildPublicLink('', '/my-album', 'http://localhost:7211')).toBe(
      'http://localhost:7211/gallery/my-album',
    );
    expect(buildPublicLink(undefined, '/gallery/proof/abc', '')).toBe('/gallery/proof/abc');
  });

  it('prefixes font URLs, manifest, robots, and OG URLs', async () => {
    vi.doMock('@/lib/config', () => ({
      getConfig: () => ({ authSecret: 'a'.repeat(32) }),
      getConfigOrNull: () => ({
        siteTitle: 'Gallery',
        siteSubtitle: '',
        siteUrl: 'https://example.com/gallery',
        colorMode: 'dark',
        seo: { description: '', noIndex: false },
        theme: {
          preset: 'studio-modern',
          accent: '#e60012',
          accentDark: '#e60012',
          accentLight: '#e60012',
          fonts: { heading: 'Inter', body: 'Inter', caption: 'Inter' },
          radius: 0,
          photoFrame: 'none',
          grain: false,
          headerDot: false,
          heroStyle: 'minimal',
        },
      }),
    }));
    vi.doMock('@/lib/auth', () => ({ isSiteLocked: () => false }));

    const { getFontsCssUrl } = await import('@/lib/config/theme');
    expect(getFontsCssUrl(['Archivo'])).toBe('/gallery/api/fonts/css?family=Archivo');

    const { rewriteCss } = await import('@/lib/fonts');
    expect(
      rewriteCss("src: url(https://fonts.gstatic.com/s/archivo/v19/abc.woff2) format('woff2');"),
    ).toMatch(/url\(\/gallery\/api\/fonts\/file\/[a-f0-9]{32}\.woff2\)/);

    const { ogImageUrl, ogPhotoImageUrl } = await import('@/lib/ogImage');
    expect(ogImageUrl('Test')).toMatch(/^\/gallery\/api\/og\?/);
    expect(ogPhotoImageUrl('tok', 'Test')).toMatch(/^\/gallery\/api\/og\?/);

    const { default: manifest } = await import('@/app/manifest');
    const m = manifest();
    expect(m.start_url).toBe('/gallery');
    expect(m.icons).toEqual([
      { src: '/gallery/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/gallery/icon-512.png', sizes: '512x512', type: 'image/png' },
    ]);

    const { default: robots } = await import('@/app/robots');
    const r = robots();
    expect(r.sitemap).toBe('https://example.com/gallery/sitemap.xml');
    expect(r.rules).toEqual({
      userAgent: '*',
      allow: '/gallery',
      disallow: ['/gallery/api/', '/gallery/admin', '/gallery/install'],
    });
  });

  it('rewrites locked requests in proxy() to <basePath>/gate while preserving request origin', async () => {
    vi.doMock('@/lib/auth', () => ({ isSiteUnlocked: () => false }));
    vi.doMock('@/lib/cdn', () => ({ cdnOrigin: () => null }));
    vi.doMock('@/lib/config', () => ({ getConfigOrNull: () => null }));

    const { proxy } = await import('@/proxy');
    const res = proxy(new NextRequest('https://example.com/japan'));
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://example.com/gallery/gate');

    const localReq = new NextRequest('http://127.0.0.1:7211/japan');
    const localRes = proxy(localReq);
    expect(localRes.headers.get('x-middleware-rewrite')).toBe(
      new URL('/gallery/gate', localReq.url).toString(),
    );
  });

  it('scopes auth and proofing cookies to basePath', async () => {
    const { clearProofReviewerCookie } = await import('@/lib/auth');
    expect(clearProofReviewerCookie('sess-1', false)).toContain('Path=/gallery;');
  });
});
