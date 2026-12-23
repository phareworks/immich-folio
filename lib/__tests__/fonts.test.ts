import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  __resetFontsForTests,
  getFontFile,
  getGoogleCss,
  hasCjk,
  loadOgCjkFonts,
  parseFamilies,
  rewriteCss,
  selectOgCjkFamily,
} from '../fonts';
import { getFontsCssUrl } from '../config/theme';

const GSTATIC_URL = 'https://fonts.gstatic.com/s/archivo/v19/abc.woff2';
const GOOGLE_CSS = `@font-face {
  font-family: 'Archivo';
  font-weight: 400;
  src: url(${GSTATIC_URL}) format('woff2');
}`;

let cwd: string;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  // lib/fonts.ts caches under <cwd>/content/.fonts.
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-fonts-'));
  vi.spyOn(process, 'cwd').mockReturnValue(cwd);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  fetchMock = vi.fn(async (url: string) => {
    if (url.startsWith('https://fonts.googleapis.com/')) return new Response(GOOGLE_CSS);
    if (url === GSTATIC_URL) return new Response(new Uint8Array([1, 2, 3]));
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  __resetFontsForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fs.rmSync(cwd, { recursive: true, force: true });
});

const fileName = () =>
  rewriteCss(GOOGLE_CSS).match(/\/api\/fonts\/file\/([a-f0-9]{32}\.woff2)/)![1];

describe('getFontsCssUrl', () => {
  it('points at this origin, one family parameter per distinct family', () => {
    expect(getFontsCssUrl(['Archivo', 'Archivo', 'IBM Plex Mono'])).toBe(
      '/api/fonts/css?family=Archivo&family=IBM%20Plex%20Mono',
    );
  });
});

describe('parseFamilies', () => {
  it('accepts Google Fonts names with spaces and digits', () => {
    expect(parseFamilies(['Source Sans 3', 'IBM Plex Mono'])).toEqual([
      'Source Sans 3',
      'IBM Plex Mono',
    ]);
  });

  it('rejects anything that could change the upstream query', () => {
    expect(parseFamilies(['Inter:wght@100'])).toBeNull();
    expect(parseFamilies(['Inter&family=Roboto'])).toBeNull();
    expect(parseFamilies(['../etc'])).toBeNull();
  });

  it('rejects an empty list and more families than a theme has slots', () => {
    expect(parseFamilies([])).toBeNull();
    expect(parseFamilies(['A', 'B', 'C', 'D'])).toBeNull();
  });
});

describe('rewriteCss', () => {
  it('replaces every gstatic URL with a same-origin one', () => {
    const css = rewriteCss(GOOGLE_CSS);
    expect(css).not.toContain('gstatic');
    expect(css).toMatch(/url\(\/api\/fonts\/file\/[a-f0-9]{32}\.woff2\)/);
  });
});

describe('getGoogleCss', () => {
  it('fetches once and serves the cached copy afterwards', async () => {
    expect(await getGoogleCss(['Archivo'])).toBe(GOOGLE_CSS);
    __resetFontsForTests();
    expect(await getGoogleCss(['Archivo'])).toBe(GOOGLE_CSS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('asks Google with a browser User-Agent, so the answer is WOFF2', async () => {
    await getGoogleCss(['IBM Plex Mono']);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('family=IBM+Plex+Mono:wght@');
    expect(init.headers['User-Agent']).toMatch(/Chrome/);
  });

  it('does not retry a failed fetch on every request', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    expect(await getGoogleCss(['Archivo'])).toBeNull();
    expect(await getGoogleCss(['Archivo'])).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('uses compatible weight axes for single- and limited-weight preset families (#928)', async () => {
    await getGoogleCss(['Gloock', 'Libre Baskerville', 'DM Mono']);
    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls).toContain('https://fonts.googleapis.com/css2?family=Gloock&display=swap');
    expect(urls).toContain(
      'https://fonts.googleapis.com/css2?family=Libre+Baskerville:wght@400;700&display=swap',
    );
    expect(urls).toContain(
      'https://fonts.googleapis.com/css2?family=DM+Mono:wght@300;400;500&display=swap',
    );
  });

  it('falls back to an unparameterised family query when Google returns 400 on weights', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes(':wght@')) return new Response(null, { status: 400 });
      if (url.includes('family=Custom+Display&display=swap')) return new Response(GOOGLE_CSS);
      return new Response(null, { status: 404 });
    });

    expect(await getGoogleCss(['Custom Display'])).toBe(GOOGLE_CSS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('still serves healthy families when one family in the theme fails', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('Broken+Font')) return new Response(null, { status: 404 });
      if (url.includes('Archivo')) return new Response(GOOGLE_CSS);
      return new Response(null, { status: 404 });
    });

    expect(await getGoogleCss(['Broken Font', 'Archivo'])).toBe(GOOGLE_CSS);
  });
});

describe('getFontFile', () => {
  it('serves a file that a fetched stylesheet named, and caches it', async () => {
    await getGoogleCss(['Archivo']);
    expect(await getFontFile(fileName())).toEqual(new Uint8Array([1, 2, 3]));
    expect(fs.existsSync(path.join(cwd, 'content', '.fonts', fileName()))).toBe(true);
  });

  it('finds the file after a restart from the stylesheet on disk', async () => {
    await getGoogleCss(['Archivo']);
    __resetFontsForTests();
    expect(await getFontFile(fileName())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('refuses a name no stylesheet produced, without fetching anything', async () => {
    expect(await getFontFile('0'.repeat(32) + '.woff2')).toBeNull();
    expect(await getFontFile('../../settings.yaml')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('OG CJK subset font helpers', () => {
  const OG_CSS = `
@font-face {
  font-family: 'Noto Sans JP';
  font-weight: 400;
  src: url(https://fonts.gstatic.com/s/notosansjp/v1/reg.ttf) format('truetype');
}
@font-face {
  font-family: 'Noto Sans JP';
  font-weight: 600;
  src: url(https://fonts.gstatic.com/s/notosansjp/v1/semi.ttf) format('truetype');
}`;

  it('detects CJK characters and selects Japanese vs Simplified Chinese family', () => {
    expect(hasCjk('Iceland 2024')).toBe(false);
    expect(hasCjk('京都の秋')).toBe(true);
    expect(hasCjk('北京游记')).toBe(true);
    expect(selectOgCjkFamily('京都の秋', 'en')).toBe('Noto Sans JP');
    expect(selectOgCjkFamily('京都', 'ja')).toBe('Noto Sans JP');
    expect(selectOgCjkFamily('北京游记', 'zh-CN')).toBe('Noto Sans SC');
    expect(selectOgCjkFamily('家族相册', 'en')).toBe('Noto Sans SC');
  });

  it('returns empty array without fetching for non-CJK text', async () => {
    expect(await loadOgCjkFonts('Iceland 2024', 'en')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches TTF subset with text= param, caches on disk and in memory', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith('https://fonts.googleapis.com/css2?')) return new Response(OG_CSS);
      if (url.endsWith('reg.ttf')) return new Response(new Uint8Array([10, 20]));
      if (url.endsWith('semi.ttf')) return new Response(new Uint8Array([30, 40]));
      return new Response(null, { status: 404 });
    });

    const first = await loadOgCjkFonts('京都の秋', 'ja');
    expect(first).toHaveLength(2);
    expect(first[0].name).toBe('Noto Sans JP');
    expect(first[0].weight).toBe(400);
    expect(first[1].weight).toBe(600);
    expect(new Uint8Array(first[0].data)).toEqual(new Uint8Array([10, 20]));

    const [cssUrl, cssInit] = fetchMock.mock.calls[0];
    expect(String(cssUrl)).toContain('family=Noto+Sans+JP:wght@400;600');
    expect(String(cssUrl)).toContain('&text=');
    expect(cssInit.headers['User-Agent']).not.toMatch(/Chrome/);

    // Memory cache hit
    const second = await loadOgCjkFonts('京都の秋', 'ja');
    expect(second).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Disk cache hit after reset
    __resetFontsForTests();
    const third = await loadOgCjkFonts('京都の秋', 'ja');
    expect(third).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('ignores non-gstatic URLs and falls back cleanly on network failure', async () => {
    fetchMock.mockImplementation(
      async () =>
        new Response(`@font-face { font-weight: 400; src: url(https://evil.example/a.ttf); }`),
    );
    expect(await loadOgCjkFonts('北京', 'zh-CN')).toEqual([]);
    expect(await loadOgCjkFonts('北京', 'zh-CN')).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
