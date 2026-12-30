/**
 * Concurrency limiter, in-flight coalescing, and bounded LRU cache for
 * `/api/og` PNG cards.
 *
 * Satori + resvg rendering is CPU- and memory-intensive. Keying strictly on
 * canonical card inputs (ignoring arbitrary cache-busting query params like
 * `&cb=...`), coalescing concurrent misses, and bounding concurrent renders
 * prevents unauthenticated CPU/RAM amplification while keeping private cards
 * completely out of shared memory.
 */

export const MAX_CONCURRENT_OG_RENDERS = 3;
export const MAX_OG_CACHE_ENTRIES = 32;
export const MAX_OG_CACHE_BYTES = 12 * 1024 * 1024;
export const OG_CACHE_TTL_MS = 60 * 60 * 1000;

export interface CachedOgCard {
  bytes: Uint8Array;
  contentType: string;
  cacheControl: string;
  cachedAt: number;
}

interface OgGlobalState {
  activeRenders: number;
  cache: Map<string, CachedOgCard>;
  cacheBytes: number;
  inFlight: Map<string, Promise<CachedOgCard | null>>;
}

const OG_STATE_KEY = Symbol.for('immich-folio.og-state.v1');

function ogState(): OgGlobalState {
  const g = globalThis as Record<symbol, OgGlobalState | undefined>;
  return (g[OG_STATE_KEY] ??= {
    activeRenders: 0,
    cache: new Map<string, CachedOgCard>(),
    cacheBytes: 0,
    inFlight: new Map<string, Promise<CachedOgCard | null>>(),
  });
}

export function getCachedOgCard(key: string): CachedOgCard | null {
  const s = ogState();
  const entry = s.cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > OG_CACHE_TTL_MS) {
    s.cache.delete(key);
    s.cacheBytes = Math.max(0, s.cacheBytes - entry.bytes.byteLength);
    return null;
  }
  // Refresh LRU recency.
  s.cache.delete(key);
  s.cache.set(key, entry);
  return entry;
}

export function setCachedOgCard(key: string, card: CachedOgCard): void {
  const size = card.bytes.byteLength;
  if (size <= 0 || size > MAX_OG_CACHE_BYTES) return;
  const s = ogState();
  const existing = s.cache.get(key);
  if (existing) {
    s.cache.delete(key);
    s.cacheBytes = Math.max(0, s.cacheBytes - existing.bytes.byteLength);
  }
  while (s.cache.size >= MAX_OG_CACHE_ENTRIES || s.cacheBytes + size > MAX_OG_CACHE_BYTES) {
    const oldestKey = s.cache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = s.cache.get(oldestKey);
    s.cache.delete(oldestKey);
    if (oldest) s.cacheBytes = Math.max(0, s.cacheBytes - oldest.bytes.byteLength);
  }
  s.cache.set(key, card);
  s.cacheBytes += size;
}

export function getInFlightOgRender(key: string): Promise<CachedOgCard | null> | undefined {
  return ogState().inFlight.get(key);
}

export function trackInFlightOgRender(
  key: string,
  promise: Promise<CachedOgCard | null>,
): Promise<CachedOgCard | null> {
  const s = ogState();
  s.inFlight.set(key, promise);
  return promise.finally(() => {
    if (s.inFlight.get(key) === promise) s.inFlight.delete(key);
  });
}

/**
 * Reserve one OG render slot. Returns a release callback, or `null` when
 * `MAX_CONCURRENT_OG_RENDERS` are already executing.
 */
export function acquireOgRenderSlot(): (() => void) | null {
  const s = ogState();
  if (s.activeRenders >= MAX_CONCURRENT_OG_RENDERS) return null;
  s.activeRenders += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    s.activeRenders = Math.max(0, s.activeRenders - 1);
  };
}

/** Test seam: reset OG cache, in-flight map, and active render counter. */
export function __resetOgCacheForTests(): void {
  const s = ogState();
  s.activeRenders = 0;
  s.cache.clear();
  s.cacheBytes = 0;
  s.inFlight.clear();
}

/** Test seam: inspect current active render count and cached entries. */
export function __ogStateForTests(): {
  activeRenders: number;
  cacheSize: number;
  cacheBytes: number;
} {
  const s = ogState();
  return { activeRenders: s.activeRenders, cacheSize: s.cache.size, cacheBytes: s.cacheBytes };
}
