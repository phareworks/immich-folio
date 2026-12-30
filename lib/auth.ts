/**
 * Password gating for subpages, albums, journal entries, content pages and the
 * site as a whole.
 * Uses HMAC tokens stored in HttpOnly cookies — no database needed.
 *
 * Token = HMAC-SHA256(slug + passwordSecret, authSecret)
 * Cookie = lb_auth_<slug> = <token>
 */

import crypto from 'crypto';
import { getConfig, getConfigOrNull, SubpageConfig } from './config';
import { env } from './env';
// From the pure schema module, not the config barrel: tests that stub out
// '@/lib/config' wholesale would otherwise lose this helper.
import { normalizeSlug, resolveDownload, resolveZoom } from './config/schema';
import { verifyScrypt, generateScryptHash, isScryptHash, burnScrypt } from './password';

const TOKEN_EXPIRY_HOURS = 24;

/** What a password can protect. */
export type ProtectedType = 'subpage' | 'album' | 'journal' | 'page' | 'site';

/**
 * Key used for the site-wide gate. There is only ever one, so it is a constant
 * rather than a slug — but it still flows through the same token, cookie and
 * verification path as every other protected thing.
 *
 * This is the *public* identifier, the one the gate form posts to `/api/auth`.
 * The value that goes into the HMAC is `SITE_TOKEN_KEY`, see below.
 */
export const SITE_AUTH_KEY = 'site';

/**
 * Domain separator for the site token.
 *
 * A subpage may legitimately be slugged `site`, and a subpage's key is its
 * slug — so signing the site token as `site` would sign both gates with the
 * same key. With matching passwords the two tokens are then byte-identical and
 * either gate accepts the other's cookie. `slugify()` cannot emit an
 * underscore, so no slug can collide with this.
 */
const SITE_TOKEN_KEY = '__site__';

/**
 * Domain-separated key for HMAC signing. Every gate type carries its own
 * explicit type prefix separated by `\0`, so a subpage, album, journal entry,
 * content page, and site gate can never produce colliding tokens even with
 * identical slugs and passwords.
 */
function tokenKey(key: string, type: ProtectedType): string {
  if (type === 'site') return `site\0${SITE_TOKEN_KEY}`;
  const normalized = type === 'subpage' ? normalizeSlug(key) : key;
  return `${type}\0${normalized}`;
}

const TYPE_LABELS: Record<ProtectedType, string> = {
  subpage: 'Subpage',
  album: 'Album',
  journal: 'Journal entry',
  page: 'Page',
  site: 'Site',
};

/**
 * Check if a string looks like a legacy bcrypt hash.
 */
function isBcryptHash(str: string): boolean {
  return str.startsWith('$2a$') || str.startsWith('$2b$') || str.startsWith('$2y$');
}

function hmac(data: string): string {
  return crypto.createHmac('sha256', getConfig().authSecret).update(data).digest('hex');
}

/**
 * Build a session token of the form `<expiryEpochMs>.<hmac>`.
 *
 * The expiry is part of the signed payload, so it cannot be extended by the
 * client. Without it the token was a pure function of (slug, password) and
 * therefore valid forever — the 24h lifetime existed only as the cookie's
 * Max-Age, which the client enforces and an attacker replaying a captured
 * token simply ignores.
 */
function authToken(key: string, passwordSecret: string, expiresAt: number): string {
  return `${expiresAt}.${hmac(`${key}\0${passwordSecret}\0${expiresAt}`)}`;
}

import nodeFs from 'fs';
import { parseFrontmatter } from './journal';
import { resolveJournalFilePath } from './admin/journal-service';
import { readPageSync } from './admin/pages-service';
import type { ProofSession } from './proofSessions';

function cookieName(key: string, type: ProtectedType): string {
  if (type === 'subpage') return `lb_auth_${key}`;
  if (type === 'journal') return `lb_auth_journal_${key}`;
  if (type === 'page') return `lb_auth_page_${key}`;
  if (type === 'site') return SITE_AUTH_COOKIE;
  return `lb_auth_album_${key}`;
}

/**
 * Cookie carrying the site-wide session.
 *
 * Deliberately *not* `lb_auth_site`: subpage cookies are `lb_auth_<slug>`, so a
 * subpage slugged `site` would write to the site gate's cookie and log the
 * visitor out of the site on every subpage unlock.
 */
export const SITE_AUTH_COOKIE = 'lb_site_auth';

/**
 * Whether this visitor may have the album at all — every gate on every route
 * to it, not just the album's own (#475).
 *
 * A page checks the subpage's password before it renders anything; a route
 * handler is reached without ever passing through that page, so it has to ask
 * the same question itself. Checking only the album's own password let an
 * album that carries none through, even when the sole way to it was a subpage
 * that does.
 *
 * An album listed on the home page is published there whatever else lists it,
 * so it stays reachable. Where the only routes are subpages, one of them has
 * to be open — which mirrors what the visitor could actually have clicked. A
 * subpage taken offline with `enabled: false` is no route at all, so an album
 * listed only there is not reachable, whatever its password.
 */
export function isAlbumReachable(
  albumId: string,
  getCookie: (name: string) => string | undefined,
): boolean {
  if (!isAuthenticated(albumId, getCookie, 'album')) return false;

  const config = getConfig();
  if (config.standaloneAlbums?.includes(albumId)) return true;

  const routes = config.subpages.filter(
    (sp) => sp.enabled !== false && sp.albumIds.includes(albumId),
  );
  if (routes.length === 0) return false;

  return routes.some((sp) => isAuthenticated(sp.slug, getCookie, 'subpage'));
}

/**
 * Whether this visitor may zoom into the album's photos (#467): there is a
 * route to the album they could have taken — every gate on it satisfied, as in
 * isAlbumReachable() — on which zoom resolves on.
 *
 * Per route, not per album: zoom is resolved against the subpage an album is
 * shown on, and an album listed on two subpages can have it on one and off on
 * the other. Asking "is zoom on anywhere" and "can the visitor get in
 * anywhere" separately would let a visitor through an open subpage that has
 * zoom off, on the strength of a locked one that has it on. The album entry's
 * own override is per route too (resolveZoom).
 *
 * Essay subpages are not excluded. The essay itself offers no zoom, but each
 * of its albums is still reachable as an album page at /<subpage>/<album>,
 * which offers zoom by exactly this rule. The route answers what that page
 * offers; refusing it here would break zoom there.
 */
export function isAlbumZoomReachable(
  albumId: string,
  getCookie: (name: string) => string | undefined,
): boolean {
  if (!isAuthenticated(albumId, getCookie, 'album')) return false;

  const config = getConfig();
  if (config.standaloneAlbums?.includes(albumId) && resolveZoom(config, albumId)) return true;

  return config.subpages.some(
    (sp) =>
      sp.enabled !== false &&
      sp.albumIds.includes(albumId) &&
      resolveZoom(config, albumId, sp) &&
      isAuthenticated(sp.slug, getCookie, 'subpage'),
  );
}

/**
 * Whether this visitor may download originals from `albumId` (#475): there is
 * an enabled, authenticated route to the album where `download: true` is opted
 * in. Mirrors `isAlbumZoomReachable()` so a `download: true` on a locked or
 * disabled subpage never enables downloads through an open route.
 */
export function isAlbumDownloadReachable(
  albumId: string,
  getCookie: (name: string) => string | undefined,
): boolean {
  if (!isAuthenticated(albumId, getCookie, 'album')) return false;

  const config = getConfig();
  if (config.standaloneAlbums?.includes(albumId) && resolveDownload(config, albumId)) return true;

  return config.subpages.some(
    (sp) =>
      sp.enabled !== false &&
      sp.albumIds.includes(albumId) &&
      resolveDownload(config, albumId, sp) &&
      isAuthenticated(sp.slug, getCookie, 'subpage'),
  );
}

/**
 * The albums this visitor may see the photographs of: every album without a
 * password of its own, plus the ones already unlocked.
 *
 * For views that gather photographs from several albums onto one page — the
 * essay layout — where there is no single album to put a password form in
 * front of. A locked album is left out rather than gating the whole page: the
 * visitor unlocks it at its own URL and finds it here afterwards.
 */
export function withoutLockedAlbums<T extends { id: string }>(
  albums: T[],
  getCookie: (name: string) => string | undefined,
): T[] {
  return albums.filter((a) => isAuthenticated(a.id, getCookie, 'album'));
}

/**
 * Find the SubpageConfig for a given slug.
 */
export function findSubpageBySlug(slug: string): SubpageConfig | undefined {
  const wanted = normalizeSlug(slug);
  return getConfig().subpages.find((sp) => sp.slug === wanted);
}

/**
 * Find the password secret for a given subpage slug, album ID, or journal entry.
 */
function findPassword(key: string, type: ProtectedType): string | undefined {
  const config = getConfig();
  if (type === 'site') {
    return config.sitePassword || undefined;
  }
  if (type === 'subpage') {
    const wanted = normalizeSlug(key);
    return config.subpages.find((sp) => sp.slug === wanted)?.password;
  }
  if (type === 'album') {
    return config.albumSettings[key]?.password;
  }
  if (type === 'journal') {
    try {
      const filePath = resolveJournalFilePath(key);
      if (filePath && nodeFs.existsSync(filePath)) {
        const raw = nodeFs.readFileSync(filePath, 'utf8');
        return parseFrontmatter(raw).frontmatter.password;
      }
    } catch {}
    return undefined;
  }
  if (type === 'page') {
    return readPageSync(key)?.parsed.frontmatter.password || undefined;
  }
  return undefined;
}

/**
 * Check if a subpage slug, album ID, or journal entry is password-protected.
 */
export function isProtected(key: string, type: ProtectedType = 'subpage'): boolean {
  return !!findPassword(key, type);
}

/** Parse RFC 7239 `Forwarded` header `proto=` values in chain order. */
function forwardedProtos(header: string): string[] {
  const protos: string[] = [];
  for (const entry of header.split(',')) {
    const match = /(?:^|;)\s*proto="?([a-z]+)"?/i.exec(entry);
    if (match) protos.push(match[1].toLowerCase());
  }
  return protos;
}

/** True for loopback / private LAN addresses where local HTTP access is expected. */
function isLocalHttpHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return (
    h === 'localhost' ||
    h === '::1' ||
    h.startsWith('127.') ||
    h.startsWith('10.') ||
    h.startsWith('192.168.') ||
    /^172\.(?:1[6-9]|2\d|3[0-1])\./.test(h)
  );
}

/**
 * Whether the visitor reached us over HTTPS — decides the `Secure` cookie flag.
 *
 * When `TRUSTED_PROXY_HOPS > 0`, reads `X-Forwarded-Proto` (or RFC 7239
 * `Forwarded`) from the *right* at the configured hop index, mirroring
 * `getClientIp()` so a client-supplied leftmost entry cannot strip or forge
 * the scheme behind multi-hop proxies. Falls back to `config.siteUrl` (`https://`)
 * for non-LAN hosts when a proxy strips forwarding headers altogether.
 */
export function isHttpsRequest(request: Request): boolean {
  const hops = env.TRUSTED_PROXY_HOPS;
  const xfp = request.headers.get('x-forwarded-proto');
  if (xfp) {
    const chain = xfp
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (chain.length > 0) {
      const idx = hops > 0 ? Math.max(0, chain.length - hops) : 0;
      return chain[idx] === 'https';
    }
  }
  const forwarded = request.headers.get('forwarded');
  if (forwarded) {
    const chain = forwardedProtos(forwarded);
    if (chain.length > 0) {
      const idx = hops > 0 ? Math.max(0, chain.length - hops) : 0;
      return chain[idx] === 'https';
    }
  }
  try {
    const url = new URL(request.url);
    if (url.protocol === 'https:') return true;
    const hostHeader = (request.headers.get('host') ?? url.hostname).split(':')[0];
    if (!isLocalHttpHost(hostHeader)) {
      const siteUrl = getConfigOrNull?.()?.siteUrl;
      if (siteUrl?.startsWith('https://')) return true;
    }
  } catch {
    // Unparsable synthetic request URL.
  }
  return false;
}

/**
 * Validate a password attempt and return a Set-Cookie header value on success.
 * Returns null if the password is wrong.
 *
 * `secure` comes from `isHttpsRequest()`; it defaults to on so that a caller
 * which forgets it errs towards the stricter cookie.
 */
export async function authenticate(
  key: string,
  password: string,
  type: ProtectedType = 'subpage',
  secure = true,
): Promise<string | null> {
  // Every path below runs exactly one scrypt, so the reply time does not tell a
  // prober which keys exist, which carry a password, or how it is stored.
  const storedPassword = findPassword(key, type);
  if (!storedPassword) {
    await burnScrypt(password);
    return null;
  }

  let isValid = false;

  if (isBcryptHash(storedPassword)) {
    console.error(
      `\n❌ SECURITY ERROR: ${TYPE_LABELS[type]} "${key}" is using an outdated bcrypt password hash.\n` +
        `   Bcrypt dependency has been removed to reduce bundle size.\n` +
        `   Please switch temporarily to plaintext in your gallery.yaml, log in again\n` +
        `   to see your new secure "scrypt:..." hash in the logs, and update your file.\n`,
    );
    await burnScrypt(password);
    return null;
  }

  if (isScryptHash(storedPassword)) {
    isValid = await verifyScrypt(password, storedPassword);
  } else {
    // Plaintext fallback (deprecated)
    // Hash both to a fixed length before constant-time comparison to prevent timing and length attacks
    const attemptHash = crypto
      .createHmac('sha256', getConfig().authSecret)
      .update(password)
      .digest();
    const storedHash = crypto
      .createHmac('sha256', getConfig().authSecret)
      .update(storedPassword)
      .digest();
    isValid = crypto.timingSafeEqual(attemptHash, storedHash);

    if (!isValid) {
      await burnScrypt(password);
    } else {
      // The success path pays its scrypt here, for the recommended hash.
      const recommendedHash = await generateScryptHash(storedPassword);
      console.warn(
        `\n⚠️  SECURITY WARNING: ${TYPE_LABELS[type]} "${key}" is using a plaintext password${type === 'site' ? ' in settings.yaml' : ' in gallery.yaml'}.\n` +
          `   Please replace it with this native secure hash:\n\n   ${recommendedHash}\n`,
      );
    }
  }

  if (!isValid) return null;

  const maxAge = TOKEN_EXPIRY_HOURS * 60 * 60;
  const token = authToken(tokenKey(key, type), storedPassword, Date.now() + maxAge * 1000);
  const secureFlag = secure ? '; Secure' : '';

  return `${cookieName(key, type)}=${token}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Strict${secureFlag}`;
}

/**
 * Verify a session cookie against a known password secret (used both by
 * `isAuthenticated()` and callers that already parsed frontmatter).
 */
export function isAuthenticatedWithPassword(
  key: string,
  storedPassword: string | undefined,
  getCookie: (name: string) => string | undefined,
  type: ProtectedType = 'subpage',
): boolean {
  if (!storedPassword) return true; // not protected

  const cookie = getCookie(cookieName(key, type));
  if (!cookie) return false;

  // Legacy tokens (bare HMAC, no expiry) do not parse here and are rejected;
  // the visitor simply re-enters the password.
  const sep = cookie.indexOf('.');
  if (sep === -1) return false;

  const expiresAt = Number(cookie.slice(0, sep));
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false;

  const expected = authToken(tokenKey(key, type), storedPassword, expiresAt);
  // Constant-time comparison to prevent timing attacks
  try {
    const a = Buffer.from(cookie, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Check if the request has a valid auth cookie for the given subpage or album.
 * Works with the cookies() API from Next.js server components.
 */
export function isAuthenticated(
  key: string,
  getCookie: (name: string) => string | undefined,
  type: ProtectedType = 'subpage',
): boolean {
  return isAuthenticatedWithPassword(key, findPassword(key, type), getCookie, type);
}

/* ── Site-wide gate ─────────────────────────────────────────────
 *
 * Opt-in: with no `sitePassword` configured, `findPassword` returns undefined
 * and every check below answers "unlocked", so an open portfolio pays nothing
 * for the feature existing.
 */

/** True when a site-wide password is configured at all. */
export function isSiteLocked(): boolean {
  return isProtected(SITE_AUTH_KEY, 'site');
}

/** Whether the caller may be served the public site. */
export function isSiteUnlocked(getCookie: (name: string) => string | undefined): boolean {
  return isAuthenticated(SITE_AUTH_KEY, getCookie, 'site');
}

/** Read one cookie out of a raw `Cookie:` header. */
function readCookieHeader(header: string, name: string): string | undefined {
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return part.slice(eq + 1).trim();
    }
  }
  return undefined;
}

/** Build a cookie-getter closure from a standard `Request`'s `Cookie:` header. */
export function requestCookieGetter(request: Request): (name: string) => string | undefined {
  const header = request.headers.get('cookie') ?? '';
  return (name: string) => readCookieHeader(header, name);
}

/**
 * Route-handler guard. Returns a 401 to send back, or null to carry on.
 *
 * Route handlers do not go through the root layout, so the page-level gate
 * does not cover them: without this, a locked site would still stream every
 * photo to anyone holding an asset URL.
 */
export function siteLockResponse(request: Request): Response | null {
  if (isSiteUnlocked(requestCookieGetter(request))) return null;

  return Response.json(
    { error: 'Site is password-protected' },
    // WWW-Authenticate is deliberately omitted: the credential is a form on
    // the site, not HTTP auth, and the header would make browsers pop their
    // own dialog for an image request.
    { status: 401, headers: { 'Cache-Control': 'no-store' } },
  );
}

/* ── Collaborative proofing reviewer cookies ────────────────────
 *
 * Uses the same zero-DB HMAC cookie mechanism for private proofing sessions
 * that configure reviewer identities and/or a session PIN.
 * Cookie name uses the non-secret `session.id` (never the link token).
 */

const PROOF_COOKIE_EXPIRY_DAYS = 7;

export function proofReviewerCookieName(sessionId: string): string {
  return `lb_proof_${sessionId}`;
}

function proofSignature(
  sessionId: string,
  reviewer: string,
  passwordHash: string,
  expiresAt: number,
): string {
  return hmac(`proof\0${sessionId}\0${reviewer}\0${passwordHash}\0${expiresAt}`);
}

type ProofAuthSession = Pick<
  ProofSession,
  'id' | 'clientName' | 'reviewers' | 'passwordHash' | 'allowOpenGuests'
>;

/**
 * Validate a proofing reviewer selection and optional session PIN/password,
 * returning a signed HttpOnly Set-Cookie header and canonical reviewer name.
 */
export async function authenticateProofReviewer(
  session: ProofAuthSession,
  reviewer: string | undefined,
  password: string | undefined,
  secure = true,
): Promise<{ cookie: string; reviewer: string } | null> {
  const configured = session.reviewers ?? [];
  let resolvedReviewer: string | null = null;

  if (configured.length > 0) {
    const wanted = reviewer?.trim().toLowerCase();
    if (wanted) {
      resolvedReviewer = configured.find((r) => r.toLowerCase() === wanted) ?? null;
      if (!resolvedReviewer && session.allowOpenGuests === true) {
        resolvedReviewer = reviewer!.trim().slice(0, 40);
      }
    }
  } else if (session.allowOpenGuests === true) {
    const trimmed = reviewer?.trim();
    if (trimmed) resolvedReviewer = trimmed.slice(0, 40);
  } else {
    resolvedReviewer = session.clientName;
  }

  if (session.passwordHash) {
    if (!resolvedReviewer || !password) {
      await burnScrypt(password ?? '');
      return null;
    }
    const valid = await verifyScrypt(password, session.passwordHash);
    if (!valid) return null;
  } else if (!resolvedReviewer) {
    await burnScrypt(password ?? '');
    return null;
  }

  const maxAge = PROOF_COOKIE_EXPIRY_DAYS * 24 * 60 * 60;
  const expiresAt = Date.now() + maxAge * 1000;
  const encodedReviewer = Buffer.from(resolvedReviewer, 'utf8').toString('base64url');
  const sig = proofSignature(session.id, resolvedReviewer, session.passwordHash ?? '', expiresAt);
  const secureFlag = secure ? '; Secure' : '';
  const cookie = `${proofReviewerCookieName(session.id)}=${expiresAt}.${encodedReviewer}.${sig}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Strict${secureFlag}`;

  return { cookie, reviewer: resolvedReviewer };
}

/** Expire the proofing reviewer cookie immediately (used when switching reviewers). */
export function clearProofReviewerCookie(sessionId: string, secure = true): string {
  const secureFlag = secure ? '; Secure' : '';
  return `${proofReviewerCookieName(sessionId)}=; HttpOnly; Path=/; Max-Age=0; SameSite=Strict${secureFlag}`;
}

/**
 * Verify the active reviewer cookie for a proofing session.
 * Returns `session.clientName` directly when the session has neither
 * configured reviewers nor a password gate.
 */
export function getProofReviewer(
  session: ProofAuthSession,
  getCookie: (name: string) => string | undefined,
): string | null {
  const configured = session.reviewers ?? [];
  const needsGate =
    configured.length > 0 || Boolean(session.allowOpenGuests) || Boolean(session.passwordHash);
  if (!needsGate) return session.clientName;

  const cookie = getCookie(proofReviewerCookieName(session.id));
  if (!cookie) return null;

  const parts = cookie.split('.');
  if (parts.length !== 3) return null;
  const [expStr, encodedReviewer, sigHex] = parts;

  const expiresAt = Number(expStr);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;

  let reviewer: string;
  try {
    reviewer = Buffer.from(encodedReviewer, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  if (!reviewer) return null;

  if (session.allowOpenGuests === true) {
    if (reviewer.length > 40) return null;
  } else if (configured.length > 0) {
    if (!configured.includes(reviewer)) return null;
  } else if (reviewer !== session.clientName) {
    return null;
  }

  const expected = proofSignature(session.id, reviewer, session.passwordHash ?? '', expiresAt);
  try {
    const a = Buffer.from(sigHex, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return null;
    return crypto.timingSafeEqual(a, b) ? reviewer : null;
  } catch {
    return null;
  }
}

export function getProofReviewerFromRequest(
  session: ProofAuthSession,
  request: Request,
): string | null {
  const header = request.headers.get('cookie') ?? '';
  return getProofReviewer(session, (name) => readCookieHeader(header, name));
}
