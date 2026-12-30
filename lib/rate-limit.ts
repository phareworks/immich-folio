/**
 * In-memory rate limiter, weighted two-bucket sliding window.
 * Tracks request counts per IP per minute bucket.
 * Auto-evicts expired entries to prevent memory leaks.
 *
 * A single fixed-window count opens a boundary: a window closing sets
 * `expiresAt` once and never advances it, so a burst timed around the
 * boundary passes twice the configured limit (10 admin password attempts in
 * one second instead of 5 per minute, say). This carries the previous
 * window's count forward, weighted by how much of it is still "within" the
 * last 60 seconds, so a burst can never exceed roughly `maxRpm` regardless of
 * where in the window it lands — an approximation of a true sliding log,
 * cheap enough to keep as an in-memory Map.
 *
 * ⚠️ NOTE: This is an in-memory store. In a multi-node or serverless
 * environment (Vercel, AWS Lambda, Docker Swarm), each instance will
 * have its own independent rate limit. For a global limit across
 * multiple nodes, a persistent store like Redis would be required.
 */

import net from 'node:net';
import { NextRequest } from 'next/server';
import { env } from './env';

/** Bucket key used when the client cannot be identified with any confidence. */
const UNIDENTIFIED = 'unknown';

interface RateLimitEntry {
  /** Epoch ms the *current* window started. */
  windowStart: number;
  /** Requests counted in the current window. */
  count: number;
  /** Requests counted in the window immediately before this one. */
  prevCount: number;
}

interface RateLimitGlobalState {
  authStore: Map<string, RateLimitEntry>;
  generalStore: Map<string, RateLimitEntry>;
  lastCleanup: number;
  warnedUnidentified: boolean;
}

const RATE_LIMIT_GLOBAL_KEY = Symbol.for('immich-folio.rate-limit-store.v1');

function rateLimitState(): RateLimitGlobalState {
  const g = globalThis as Record<symbol, RateLimitGlobalState | undefined>;
  const existing = g[RATE_LIMIT_GLOBAL_KEY];
  if (existing) {
    if (!existing.authStore) existing.authStore = new Map<string, RateLimitEntry>();
    if (!existing.generalStore) existing.generalStore = new Map<string, RateLimitEntry>();
    return existing;
  }
  const created: RateLimitGlobalState = {
    authStore: new Map<string, RateLimitEntry>(),
    generalStore: new Map<string, RateLimitEntry>(),
    lastCleanup: Date.now(),
    warnedUnidentified: false,
  };
  g[RATE_LIMIT_GLOBAL_KEY] = created;
  return created;
}

function unidentified(hops: number, detail: string): string {
  const state = rateLimitState();
  if (!state.warnedUnidentified) {
    state.warnedUnidentified = true;
    console.warn(
      `\n⚠️  Rate limiting cannot identify clients: ${detail}\n` +
        (hops === 0
          ? `   TRUSTED_PROXY_HOPS is 0, so proxy headers (X-Forwarded-For / X-Real-IP) are\n` +
            `   ignored to prevent IP spoofing against auth and media rate limits.\n`
          : `   TRUSTED_PROXY_HOPS is ${hops}, so the client IP is read ${hops} entr${hops === 1 ? 'y' : 'ies'} from the\n` +
            `   right of X-Forwarded-For. `) +
        `Unidentified requests all share ONE bucket per\n` +
        `   endpoint, which an image proxy exhausts quickly — expect 429s for everyone.\n` +
        `   Set TRUSTED_PROXY_HOPS to the number of proxies actually in front of the app\n` +
        `   (nginx/Traefik/Caddy = 1; add 1 for each additional layer, e.g. Cloudflare = 2).\n`,
    );
  }
  return UNIDENTIFIED;
}

/** Test seam: the warning is once-per-process, which tests need to re-arm. */
export function __resetProxyWarningForTests(): void {
  rateLimitState().warnedUnidentified = false;
}

/** Test seam: clear in-memory rate-limit buckets between isolated unit tests. */
export function __resetRateLimitForTests(): void {
  const state = rateLimitState();
  state.authStore.clear();
  state.generalStore.clear();
}

/**
 * Resolve the client IP to use as a rate-limit bucket key.
 *
 * Self-hosted Next.js cannot see the socket peer address (`request.ip` is only
 * populated by platforms like Vercel), so behind a reverse proxy the client IP
 * has to come from a header. Headers are attacker-controlled unless a proxy
 * overwrites them, which is what TRUSTED_PROXY_HOPS declares.
 *
 * With `TRUSTED_PROXY_HOPS=n`, the entry `n` from the *right* of
 * X-Forwarded-For is used. Proxies append the address they actually saw
 * (nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for`), so
 * everything to the left is client-supplied and ignored. A client that sends
 * `X-Forwarded-For: 1.1.1.1` therefore cannot pick its own bucket.
 *
 * ⚠️ This holds only while the app is reachable *exclusively* through the
 * proxy. Bind the server to localhost — if clients can connect directly they
 * control the whole header and no parsing strategy can help.
 */
/**
 * Normalize a client IP so attackers cannot rotate IPv6 host IDs within a `/64`
 * allocation to dodge per-IP rate limits. Also strips IPv4-mapped prefixes.
 */
export function normalizeClientIp(raw: string): string {
  let ip = raw.trim();
  if (!ip) return UNIDENTIFIED;
  if (ip.startsWith('[')) {
    const close = ip.indexOf(']');
    if (close > 1) ip = ip.slice(1, close);
  }
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx > 0) ip = ip.slice(0, zoneIdx);
  if (!ip.includes('::') && /^\d+\.\d+\.\d+\.\d+:\d+$/.test(ip)) {
    ip = ip.slice(0, ip.lastIndexOf(':'));
  }

  const lower = ip.toLowerCase();
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice(7);
    if (net.isIPv4(mapped)) return mapped;
  }
  if (net.isIPv4(lower)) return lower;
  if (!net.isIPv6(lower)) return lower;

  let addr = lower;
  const lastColon = addr.lastIndexOf(':');
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes('.')) {
    const v4 = addr
      .slice(lastColon + 1)
      .split('.')
      .map(Number);
    if (v4.length === 4 && v4.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      const hi = ((v4[0] << 8) | v4[1]).toString(16);
      const lo = ((v4[2] << 8) | v4[3]).toString(16);
      addr = `${addr.slice(0, lastColon)}:${hi}:${lo}`;
    }
  }

  const halves = addr.split('::');
  if (halves.length > 2) return addr;
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && left.length !== 8) return addr;
  if (missing < 0) return addr;
  const full = halves.length === 2 ? [...left, ...Array(missing).fill('0'), ...right] : left;
  if (full.length !== 8) return addr;
  const prefix = full
    .slice(0, 4)
    .map((group) => group.padStart(4, '0'))
    .join(':');
  return `${prefix}::/64`;
}

export function getClientIp(request: NextRequest): string {
  // Read straight from the environment rather than through getConfig(): the
  // config parses gallery.yaml and resolves AUTH_SECRET, which throws in
  // production when neither an env var nor install.json carries one. That made
  // every rate-limited route — including the install wizard's own API, whose
  // job is to *create* that secret — answer 500 on a container started with no
  // environment at all (#519). Rate limiting has no business depending on
  // whether the site's content config can be read.
  const hops = env.TRUSTED_PROXY_HOPS;

  // @ts-expect-error - Next.js 15+ removed request.ip from types but hosting platforms still populate it
  const directIp = request.ip as string | undefined;
  // The real socket peer address, where available, is never spoofable.
  if (directIp) return normalizeClientIp(directIp);

  const xForwardedFor = request.headers.get('x-forwarded-for');
  const xRealIp = request.headers.get('x-real-ip');

  if (hops > 0) {
    if (xForwardedFor) {
      const chain = xForwardedFor
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      // Chain shorter than the configured hop count means the request did not
      // traverse the full proxy chain — do not fall back to a spoofable entry.
      const ip = chain[chain.length - hops];
      if (ip) return normalizeClientIp(ip);

      return unidentified(
        hops,
        `X-Forwarded-For carries ${chain.length} entr${chain.length === 1 ? 'y' : 'ies'}, ` +
          `fewer than the ${hops} configured hop${hops === 1 ? '' : 's'}`,
      );
    }
    // nginx's `proxy_set_header X-Real-IP $remote_addr` overwrites rather than
    // appends, so it is trustworthy — but only for a single hop, since an outer
    // proxy would leave an inner proxy's value in place.
    const trimmedRealIp = xRealIp?.trim();
    if (trimmedRealIp && hops === 1) return normalizeClientIp(trimmedRealIp);

    return unidentified(
      hops,
      xRealIp
        ? 'no X-Forwarded-For header, and X-Real-IP is only trustworthy at a single hop'
        : 'neither X-Forwarded-For nor X-Real-IP was present',
    );
  }

  // No proxy declared: never trust spoofable X-Real-IP / X-Forwarded-For headers,
  // otherwise an attacker can rotate headers to bypass ADMIN_AUTH_RPM and other
  // rate limits. Set TRUSTED_PROXY_HOPS when running behind a reverse proxy.
  if (xForwardedFor || xRealIp) {
    return unidentified(0, 'proxy headers were sent while TRUSTED_PROXY_HOPS=0');
  }
  return UNIDENTIFIED;
}

/**
 * Seconds a client should wait before retrying, for the `Retry-After` header.
 *
 * Floored at 1. The obvious `Math.ceil((resetAt - Date.now()) / 1000)` yields 0
 * — or a negative number — when the window is on the point of expiring, and
 * `Retry-After: 0` tells the client to retry immediately, which is the opposite
 * of what a 429 is for. A negative value is not valid HTTP at all.
 */
export function retryAfterSeconds(resetAt: number): number {
  return Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
}

// Hard ceiling per store to prevent unbounded memory growth under DDoS conditions
const MAX_STORE_ENTRIES = 10_000;

// Evict expired entries periodically (every 60s)
const CLEANUP_INTERVAL = 60_000;
const WINDOW_MS = 60_000;

const AUTH_PREFIXES = [
  'admin-auth:',
  'admin-status:',
  'auth:',
  'proof-auth',
  'install',
  'contact:',
];

function storeFor(rawKey: string): Map<string, RateLimitEntry> {
  const state = rateLimitState();
  return AUTH_PREFIXES.some((prefix) => rawKey.startsWith(prefix))
    ? state.authStore
    : state.generalStore;
}

function purgeExpired(target: Map<string, RateLimitEntry>, now: number) {
  for (const [key, entry] of target) {
    if (now - entry.windowStart >= 2 * WINDOW_MS) target.delete(key);
  }
}

function cleanup() {
  const now = Date.now();
  const state = rateLimitState();
  if (now - state.lastCleanup < CLEANUP_INTERVAL) return;
  state.lastCleanup = now;
  // An entry is dead once both its windows have fully elapsed — the previous
  // one no longer contributes any weight to the estimate either.
  purgeExpired(state.authStore, now);
  purgeExpired(state.generalStore, now);
}

/**
 * The weighted estimate of requests within the trailing WINDOW_MS: every
 * request in the current window, plus the previous window's count scaled by
 * how much of it still overlaps the last WINDOW_MS. At the instant a window
 * opens the overlap is total (weight 1); by the time it closes, none (weight
 * 0) — linear in between, which is what makes a boundary-timed burst cost
 * the same as one anywhere else in the window.
 */
function estimate(entry: RateLimitEntry, now: number): number {
  const elapsed = now - entry.windowStart;
  const weight = Math.max(0, (WINDOW_MS - elapsed) / WINDOW_MS);
  return entry.prevCount * weight + entry.count;
}

/**
 * Read-only check against the rate limiter without incrementing the counter.
 * Used to block already-exhausted brute-force buckets before hashing without
 * penalizing valid guests sharing the same NAT/Wi-Fi IP.
 */
export function peekRateLimit(
  ip: string,
  maxRpm: number,
): { success: boolean; remaining: number; resetAt: number } {
  cleanup();

  const now = Date.now();
  const target = storeFor(ip);
  const entry = target.get(`rl:${ip}`);
  if (!entry) {
    return { success: true, remaining: maxRpm, resetAt: now + WINDOW_MS };
  }

  const elapsed = now - entry.windowStart;
  if (elapsed >= 2 * WINDOW_MS) {
    return { success: true, remaining: maxRpm, resetAt: now + WINDOW_MS };
  }

  let effectivePrev = entry.prevCount;
  let effectiveCount = entry.count;
  let effectiveStart = entry.windowStart;
  if (elapsed >= WINDOW_MS) {
    effectiveStart += WINDOW_MS;
    effectivePrev = entry.count;
    effectiveCount = 0;
  }

  const weight = Math.max(0, (WINDOW_MS - (now - effectiveStart)) / WINDOW_MS);
  const current = effectivePrev * weight + effectiveCount;
  const resetAt = effectiveStart + WINDOW_MS;

  if (current >= maxRpm) {
    return { success: false, remaining: 0, resetAt };
  }
  return { success: true, remaining: Math.max(0, Math.floor(maxRpm - current)), resetAt };
}

/**
 * Check if a request should be allowed.
 * @param ip - Client IP address
 * @param maxRpm - Maximum requests per minute
 * @returns { success, remaining, resetAt (epoch ms) }
 */
export function checkRateLimit(
  ip: string,
  maxRpm: number,
): { success: boolean; remaining: number; resetAt: number } {
  cleanup();

  const now = Date.now();
  const key = `rl:${ip}`;
  const target = storeFor(ip);

  let entry = target.get(key);

  if (!entry) {
    if (target.size >= MAX_STORE_ENTRIES) {
      // Purge expired entries immediately before falling back to LRU eviction.
      purgeExpired(target, now);
    }
    if (target.size >= MAX_STORE_ENTRIES) {
      const oldestKey = target.keys().next().value;
      if (oldestKey !== undefined) {
        target.delete(oldestKey);
      }
    }
    entry = { windowStart: now, count: 0, prevCount: 0 };
    target.set(key, entry);
  } else {
    // Refresh LRU order so hot entries (including active lockouts) stay pinned.
    target.delete(key);
    target.set(key, entry);
    const elapsed = now - entry.windowStart;
    if (elapsed >= 2 * WINDOW_MS) {
      // Both windows have fully elapsed: nothing carries forward.
      entry.windowStart = now;
      entry.count = 0;
      entry.prevCount = 0;
    } else if (elapsed >= WINDOW_MS) {
      // Roll one window forward — anchored to the window boundary, not to
      // `now`, so a burst of requests each advancing the window slightly
      // cannot slowly drift `resetAt` later than a real minute.
      entry.windowStart += WINDOW_MS;
      entry.prevCount = entry.count;
      entry.count = 0;
    }
  }

  const resetAt = entry.windowStart + WINDOW_MS;
  const current = estimate(entry, now);

  if (current >= maxRpm) {
    return { success: false, remaining: 0, resetAt };
  }

  entry.count++;
  const remaining = Math.max(0, Math.floor(maxRpm - estimate(entry, now)));
  return { success: true, remaining, resetAt };
}
