/**
 * Google Fonts, served from this origin (#699).
 *
 * Linking fonts.googleapis.com sends every visitor's IP address to Google
 * before they have agreed to anything, which LG München I (3 O 17493/20)
 * ruled unlawful. The server fetches the stylesheet and the font files
 * instead and hands them out itself, so the only address Google sees is the
 * server's.
 *
 * A theme may name any Google font (`theme.fonts` in settings.yaml), so the
 * fonts cannot be bundled at build time. They are fetched on first use and
 * kept in `content/.fonts/`, which also keeps a site's fonts working when
 * Google is unreachable later.
 *
 * - `/api/fonts/css?family=A&family=B` answers with Google's stylesheet, every
 *   `fonts.gstatic.com` URL rewritten to `/api/fonts/file/<hash>.woff2`.
 * - `/api/fonts/file/<hash>.woff2` serves a file only when some fetched
 *   stylesheet named it, so the route cannot be used to fetch arbitrary URLs.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveLocale } from './i18n/locales';

export const FONT_WEIGHTS = '300;400;500;600';

/**
 * Built-in preset families whose Google Fonts axis does not cover all of
 * `FONT_WEIGHTS`. Requesting a non-existent weight returns HTTP 400 from the
 * CSS2 API, so each built-in family asks only for weights it actually ships
 * (`null` = single-weight family, requested without an explicit `:wght@` axis).
 */
export const FAMILY_WEIGHTS: Readonly<Record<string, string | null>> = {
  'Playfair Display': '400;500;600',
  'EB Garamond': '400;500;600',
  'Bodoni Moda': '400;500;600',
  Cinzel: '400;500;600',
  'Libre Baskerville': '400;700',
  'Space Mono': '400;700',
  'Instrument Serif': null,
  'DM Mono': '300;400;500',
  Gloock: null,
};

/** Three slots in a theme; the dev toolbar asks for the same three. */
export const MAX_FAMILIES = 3;

const GOOGLE_CSS = 'https://fonts.googleapis.com/css2';
const GSTATIC = 'https://fonts.gstatic.com/';
const FETCH_TIMEOUT_MS = 5000;
/** How long a failed stylesheet fetch is not retried, so an outage costs one timeout, not one per page. */
const RETRY_AFTER_MS = 5 * 60 * 1000;
/** Upper bounds on upstream font responses and on-disk cache size. */
const MAX_CSS_BYTES = 256 * 1024;
const MAX_FONT_FILE_BYTES = 2 * 1024 * 1024;
const MAX_KNOWN_FILES = 512;
const MAX_FAILED_ENTRIES = 256;
const MAX_CACHED_FONT_FILES = 250;
const MAX_CACHED_FONT_BYTES = 32 * 1024 * 1024;

/**
 * Google picks the format by User-Agent. Without a current browser's it
 * answers with TTF, which is several times larger than WOFF2.
 */
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

/** Google Fonts family names: letters, digits and spaces ("IBM Plex Mono", "Source Sans 3"). */
const FAMILY_RE = /^[A-Za-z0-9 ]{1,64}$/;
const FILE_RE = /^([a-f0-9]{32})\.woff2$/;

export function fontsDir(): string {
  return path.join(process.cwd(), 'content', '.fonts');
}

/** Valid, de-duplicated family names, or null when any name is unusable. */
export function parseFamilies(raw: string[]): string[] | null {
  const families = [...new Set(raw.map((f) => f.trim()))].filter(Boolean);
  if (!families.length || families.length > MAX_FAMILIES) return null;
  return families.every((f) => FAMILY_RE.test(f)) ? families : null;
}

function googleFamilyCssUrl(family: string, weights: string | null): string {
  const encoded = family.replace(/ /g, '+');
  const spec = weights ? `${encoded}:wght@${weights}` : encoded;
  return `${GOOGLE_CSS}?family=${spec}&display=swap`;
}

/**
 * Fetch and locally cache a single Google Font family stylesheet.
 *
 * Fetching one family at a time ensures a custom font with unusual weights
 * cannot break the other font slots, and lets a 400 response on `:wght@…`
 * retry cleanly with an unparameterised `family=<Name>` query.
 */
async function getFamilyCss(family: string): Promise<string | null> {
  const weights = Object.hasOwn(FAMILY_WEIGHTS, family) ? FAMILY_WEIGHTS[family] : FONT_WEIGHTS;
  const cacheKey = weights ? `${family}:${weights}` : family;
  const name = `${sha(cacheKey)}.css`;
  const state = fontsState();
  const css = await coalesce(`css:${name}`, async () => {
    try {
      return await fs.readFile(path.join(fontsDir(), name), 'utf8');
    } catch {
      // Not cached yet.
    }
    if ((state.failedUntil.get(name) ?? 0) > Date.now()) return null;
    try {
      let res = await fetchWithTimeout(googleFamilyCssUrl(family, weights));
      // Custom fonts may not ship all weights in FONT_WEIGHTS; Google's CSS2
      // API answers 400 in that case, so fall back to the family's default set.
      if (res.status === 400 && weights !== null) {
        await res.body?.cancel().catch(() => {});
        res = await fetchWithTimeout(googleFamilyCssUrl(family, null));
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        console.warn(`[Folio] fonts: Google answered ${res.status} for ${family}`);
        rememberFailure(name);
        return null;
      }
      const bytes = await readResponseBytesCapped(res, MAX_CSS_BYTES);
      if (!bytes) {
        console.warn(`[Folio] fonts: stylesheet exceeded ${MAX_CSS_BYTES} bytes for ${family}`);
        rememberFailure(name);
        return null;
      }
      const text = new TextDecoder().decode(bytes);
      await store(name, text);
      return text;
    } catch (err) {
      console.warn(`[Folio] fonts: could not reach Google Fonts: ${(err as Error).message}`);
      rememberFailure(name);
      return null;
    }
  });
  if (css) for (const [file, url] of fileUrls(css)) rememberKnownFile(file, url);
  return css;
}

const sha = (value: string) => crypto.createHash('sha256').update(value).digest('hex').slice(0, 32);

/** Every gstatic URL in a stylesheet, keyed by the file name it is served under. */
function fileUrls(css: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const match of css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)\s'"]+)\)/g)) {
    files.set(`${sha(match[1])}.woff2`, match[1]);
  }
  return files;
}

/** Google's stylesheet with every font URL pointing at this server. */
export function rewriteCss(css: string): string {
  return css.replace(
    /url\((https:\/\/fonts\.gstatic\.com\/[^)\s'"]+)\)/g,
    (_, url: string) => `url(/api/fonts/file/${sha(url)}.woff2)`,
  );
}

interface FontsGlobalState {
  knownFiles: Map<string, string>;
  failedUntil: Map<string, number>;
  pending: Map<string, Promise<unknown>>;
  ogFontCache: Map<string, OgFontData[]>;
  knownFilesDirPath: string | null;
  knownFilesDirMtimeMs: number | null;
  warnedDiskCap: boolean;
}

/**
 * Shared across Next.js route bundles via globalThis so /api/fonts/css and
 * /api/fonts/file/[name] share knownFiles, in-flight coalescing, and backoff.
 */
const FONTS_STATE_KEY = Symbol.for('immich-folio.fonts-state.v1');

function fontsState(): FontsGlobalState {
  const g = globalThis as Record<symbol, FontsGlobalState | undefined>;
  return (g[FONTS_STATE_KEY] ??= {
    knownFiles: new Map<string, string>(),
    failedUntil: new Map<string, number>(),
    pending: new Map<string, Promise<unknown>>(),
    ogFontCache: new Map<string, OgFontData[]>(),
    knownFilesDirPath: null,
    knownFilesDirMtimeMs: null,
    warnedDiskCap: false,
  });
}

function rememberKnownFile(file: string, url: string): void {
  const { knownFiles } = fontsState();
  if (knownFiles.has(file)) knownFiles.delete(file);
  knownFiles.set(file, url);
  while (knownFiles.size > MAX_KNOWN_FILES) {
    const oldest = knownFiles.keys().next().value;
    if (oldest === undefined) break;
    knownFiles.delete(oldest);
  }
}

function rememberFailure(key: string): void {
  const { failedUntil } = fontsState();
  const now = Date.now();
  if (failedUntil.size >= MAX_FAILED_ENTRIES) {
    for (const [k, until] of failedUntil) {
      if (until <= now) failedUntil.delete(k);
    }
    while (failedUntil.size >= MAX_FAILED_ENTRIES) {
      const oldest = failedUntil.keys().next().value;
      if (oldest === undefined) break;
      failedUntil.delete(oldest);
    }
  }
  failedUntil.set(key, now + RETRY_AFTER_MS);
}

function coalesce<T>(key: string, run: () => Promise<T>): Promise<T> {
  const { pending } = fontsState();
  const existing = pending.get(key);
  if (existing) return existing as Promise<T>;
  const promise = run().finally(() => pending.delete(key));
  pending.set(key, promise);
  return promise;
}

async function fetchWithTimeout(url: string): Promise<Response> {
  return fetch(url, {
    headers: { 'User-Agent': BROWSER_UA },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
}

/**
 * Read a fetch Response body up to `maxBytes`, cancelling the stream if the
 * upstream payload exceeds the cap. Prevents OOM from oversized upstream bodies.
 */
async function readResponseBytesCapped(
  res: Response,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.byteLength > maxBytes ? null : buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch (err) {
    await reader.cancel().catch(() => {});
    throw err;
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Check whether `content/.fonts/` has room for one more cached file. */
async function canStoreInFontsDir(
  dir: string,
  name: string,
  incomingBytes: number,
): Promise<boolean> {
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch {
    return true;
  }
  const visible = entries.filter((e) => !e.endsWith('.tmp'));
  if (visible.includes(name)) return true;
  if (visible.length >= MAX_CACHED_FONT_FILES) return false;
  let totalBytes = incomingBytes;
  for (const entry of visible) {
    try {
      const st = await fs.stat(path.join(dir, entry));
      totalBytes += st.size;
      if (totalBytes > MAX_CACHED_FONT_BYTES) return false;
    } catch {
      // File removed concurrently.
    }
  }
  return true;
}

/** Write a cache file. A read-only content/ or full cache only costs the cache, not the response. */
async function store(name: string, data: string | Uint8Array): Promise<void> {
  try {
    const dir = fontsDir();
    await fs.mkdir(dir, { recursive: true });
    const size = typeof data === 'string' ? Buffer.byteLength(data, 'utf8') : data.byteLength;
    if (!(await canStoreInFontsDir(dir, name, size))) {
      const state = fontsState();
      if (!state.warnedDiskCap) {
        state.warnedDiskCap = true;
        console.warn('[Folio] fonts: cache ceiling reached; serving without persisting new files');
      }
      return;
    }
    const target = path.join(dir, name);
    const tmp = `${target}.${process.pid}.tmp`;
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, target);
  } catch (err) {
    console.warn(`[Folio] fonts: could not cache ${name}: ${(err as Error).message}`);
  }
}

/**
 * Google's original stylesheet for these families, from the cache or from
 * Google. Null when neither has it; the page then falls back to the system
 * fonts named after each family in the theme CSS.
 */
export async function getGoogleCss(families: string[]): Promise<string | null> {
  const parts = await Promise.all(families.map((family) => getFamilyCss(family)));
  const loaded = parts.filter((css): css is string => Boolean(css));
  return loaded.length ? loaded.join('\n') : null;
}

/**
 * After a restart the map is empty until a stylesheet is requested again, and
 * a browser holding a cached stylesheet asks for the files directly. The cached
 * stylesheets on disk name every file that may legitimately be asked for.
 *
 * Keyed by `fontsDir()` mtime so repeated 404 probes for unknown hashes do not
 * re-read and regex-scan every `.css` file on disk.
 */
async function rebuildKnownFiles(): Promise<void> {
  const state = fontsState();
  const dir = fontsDir();
  let dirMtimeMs: number;
  try {
    dirMtimeMs = (await fs.stat(dir)).mtimeMs;
  } catch {
    return;
  }
  if (state.knownFilesDirPath === dir && state.knownFilesDirMtimeMs === dirMtimeMs) {
    return;
  }
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return;
  }
  for (const name of names.filter((n) => n.endsWith('.css'))) {
    try {
      const css = await fs.readFile(path.join(dir, name), 'utf8');
      for (const [file, url] of fileUrls(css)) rememberKnownFile(file, url);
    } catch {
      // A file that vanished between readdir and read is not worth a warning.
    }
  }
  state.knownFilesDirPath = dir;
  state.knownFilesDirMtimeMs = dirMtimeMs;
}

/** A font file by the name the rewritten stylesheet gave it, or null. */
export async function getFontFile(name: string): Promise<Uint8Array | null> {
  if (!FILE_RE.test(name)) return null;

  try {
    return new Uint8Array(await fs.readFile(path.join(fontsDir(), name)));
  } catch {
    // Not cached yet.
  }

  return coalesce(`file:${name}`, async () => {
    const { knownFiles } = fontsState();
    if (!knownFiles.has(name)) await rebuildKnownFiles();
    const url = knownFiles.get(name);
    if (!url?.startsWith(GSTATIC)) return null;
    try {
      const res = await fetchWithTimeout(url);
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        return null;
      }
      const data = await readResponseBytesCapped(res, MAX_FONT_FILE_BYTES);
      if (!data) {
        console.warn(`[Folio] fonts: font file ${name} exceeded ${MAX_FONT_FILE_BYTES} bytes`);
        return null;
      }
      await store(name, data);
      return data;
    } catch (err) {
      console.warn(`[Folio] fonts: could not fetch ${name}: ${(err as Error).message}`);
      return null;
    }
  });
}

/** Test hook: forget what earlier tests fetched. */
export function __resetFontsForTests(): void {
  const state = fontsState();
  state.knownFiles.clear();
  state.failedUntil.clear();
  state.pending.clear();
  state.ogFontCache.clear();
  state.knownFilesDirPath = null;
  state.knownFilesDirMtimeMs = null;
  state.warnedDiskCap = false;
}

/* ── CJK subset font loading for dynamic OG images (Satori / next/og) ── */

const CJK_OG_RE = /[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const KANA_RE = /[\u3040-\u30ff]/;
const OG_FONT_MAX_CODEPOINTS = 300;
const OG_FONT_CACHE_MAX = 64;
const OG_FONT_WEIGHTS = [400, 600] as const;
/**
 * Satori (`next/og`) does not support WOFF2 — requesting Google Fonts with a
 * non-WOFF2 User-Agent returns TTF font files that Satori can embed directly.
 */
const TTF_UA = 'Mozilla/4.0 (compatible; MSIE 8.0; Windows NT 6.1)';

export interface OgFontData {
  name: string;
  data: ArrayBuffer;
  weight: 400 | 600;
  style: 'normal';
}

/** True when `text` contains CJK ideographs, kana, or fullwidth CJK punctuation. */
export function hasCjk(text: string): boolean {
  return CJK_OG_RE.test(text);
}

/** Pick Japanese or Simplified Chinese Noto Sans subset for OG rendering. */
export function selectOgCjkFamily(
  text: string,
  lang?: string | null,
): 'Noto Sans JP' | 'Noto Sans SC' {
  if (KANA_RE.test(text) || resolveLocale(lang) === 'ja') {
    return 'Noto Sans JP';
  }
  return 'Noto Sans SC';
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function rememberOgFonts(key: string, fonts: OgFontData[]): void {
  const { ogFontCache } = fontsState();
  if (ogFontCache.has(key)) ogFontCache.delete(key);
  ogFontCache.set(key, fonts);
  if (ogFontCache.size > OG_FONT_CACHE_MAX) {
    const oldest = ogFontCache.keys().next().value;
    if (oldest !== undefined) ogFontCache.delete(oldest);
  }
}

/** Parse `@font-face` blocks from a Google Fonts CSS2 response, keyed by numeric weight. */
function parseOgFontUrls(css: string): Map<400 | 600, string> {
  const map = new Map<400 | 600, string>();
  for (const block of css.matchAll(/@font-face\s*\{([^}]+)\}/gi)) {
    const body = block[1];
    const weightMatch = /font-weight\s*:\s*(400|600)\b/.exec(body);
    const urlMatch = /url\((https:\/\/fonts\.gstatic\.com\/[^)\s'"]+)\)/.exec(body);
    if (!weightMatch || !urlMatch) continue;
    const url = urlMatch[1];
    if (!url.startsWith(GSTATIC)) continue;
    const weight = Number(weightMatch[1]) as 400 | 600;
    if (!map.has(weight)) map.set(weight, url);
  }
  return map;
}

/**
 * Load subsetted CJK fonts (weights 400 & 600, TTF) for `ImageResponse`.
 * Returns `[]` for non-CJK text or if Google Fonts is unreachable, so OG
 * generation always degrades gracefully instead of failing the request.
 */
export async function loadOgCjkFonts(text: string, lang?: string | null): Promise<OgFontData[]> {
  if (!hasCjk(text)) return [];

  const uniqueChars = [...new Set(Array.from(text))].sort().slice(0, OG_FONT_MAX_CODEPOINTS);
  const uniqueText = uniqueChars.join('');
  if (!uniqueText) return [];

  const family = selectOgCjkFamily(text, lang);
  const cacheKey = `og-${sha(`${family}:${uniqueText}`)}`;

  const state = fontsState();
  const cached = state.ogFontCache.get(cacheKey);
  if (cached) {
    rememberOgFonts(cacheKey, cached);
    return cached;
  }

  return coalesce(`og:${cacheKey}`, async () => {
    const fromDisk: OgFontData[] = [];
    for (const weight of OG_FONT_WEIGHTS) {
      try {
        const buf = await fs.readFile(path.join(fontsDir(), `${cacheKey}-${weight}.ttf`));
        fromDisk.push({ name: family, data: toArrayBuffer(buf), weight, style: 'normal' });
      } catch {
        // Not cached on disk yet.
      }
    }
    if (fromDisk.length > 0) {
      rememberOgFonts(cacheKey, fromDisk);
      return fromDisk;
    }

    if ((state.failedUntil.get(cacheKey) ?? 0) > Date.now()) return [];

    try {
      const encodedFamily = family.replace(/ /g, '+');
      const cssUrl = `${GOOGLE_CSS}?family=${encodedFamily}:wght@400;600&text=${encodeURIComponent(uniqueText)}`;
      const cssRes = await fetch(cssUrl, {
        headers: { 'User-Agent': TTF_UA },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!cssRes.ok) {
        await cssRes.body?.cancel().catch(() => {});
        console.warn(`[Folio] fonts: Google answered ${cssRes.status} for OG subset ${family}`);
        rememberFailure(cacheKey);
        return [];
      }

      const cssBytes = await readResponseBytesCapped(cssRes, MAX_CSS_BYTES);
      if (!cssBytes) {
        rememberFailure(cacheKey);
        return [];
      }
      const urls = parseOgFontUrls(new TextDecoder().decode(cssBytes));
      if (urls.size === 0) {
        rememberFailure(cacheKey);
        return [];
      }

      const fetched: OgFontData[] = [];
      for (const weight of OG_FONT_WEIGHTS) {
        const fontUrl = urls.get(weight);
        if (!fontUrl) continue;
        const fontRes = await fetch(fontUrl, {
          headers: { 'User-Agent': TTF_UA },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!fontRes.ok) {
          await fontRes.body?.cancel().catch(() => {});
          continue;
        }
        const bytes = await readResponseBytesCapped(fontRes, MAX_FONT_FILE_BYTES);
        if (!bytes) continue;
        await store(`${cacheKey}-${weight}.ttf`, bytes);
        fetched.push({ name: family, data: toArrayBuffer(bytes), weight, style: 'normal' });
      }

      if (fetched.length === 0) {
        rememberFailure(cacheKey);
        return [];
      }

      rememberOgFonts(cacheKey, fetched);
      return fetched;
    } catch (err) {
      console.warn(`[Folio] fonts: could not fetch OG CJK subset: ${(err as Error).message}`);
      rememberFailure(cacheKey);
      return [];
    }
  });
}
