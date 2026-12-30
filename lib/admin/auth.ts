/**
 * Admin authentication utilities.
 * Uses HMAC-signed session tokens stored in HttpOnly cookies.
 */

import crypto from 'crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getInstallCredentials } from '../install';
import { resolveAuthSecret } from '../secret';
import { burnScrypt, isScryptHash, verifyScrypt } from '../password';
import { env } from '../env';
import { normalizeAdminAuthHeader } from './proxyHeader';
import { cookies, headers } from 'next/headers';

const COOKIE_NAME = 'folio_admin_session';
const SESSION_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_PROXY_USER_LENGTH = 128;
const MAX_REVOKED_TOKENS = 1000;

interface RevokedStoreState {
  loadedFromDisk: boolean;
  filePath: string | null;
  mtimeMs: number;
  revoked: Map<string, number>;
}

const ADMIN_REVOKED_KEY = Symbol.for('immich-folio.admin-revoked.v1');

function revokedState(): RevokedStoreState {
  const g = globalThis as Record<symbol, RevokedStoreState | undefined>;
  return (g[ADMIN_REVOKED_KEY] ??= {
    loadedFromDisk: false,
    filePath: null,
    mtimeMs: 0,
    revoked: new Map<string, number>(),
  });
}

function revokedFilePath(): string {
  return path.join(process.cwd(), 'content', '.admin-revoked.json');
}

function pruneRevoked(map: Map<string, number>, now = Date.now()): void {
  for (const [jti, exp] of map) {
    if (exp <= now) map.delete(jti);
  }
  while (map.size > MAX_REVOKED_TOKENS) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function syncRevokedFromDisk(): void {
  if (process.env.NODE_ENV === 'test') return;
  const state = revokedState();
  const file = revokedFilePath();
  let mtimeMs = 0;
  try {
    mtimeMs = fs.statSync(file).mtimeMs;
  } catch {
    state.loadedFromDisk = true;
    state.filePath = file;
    state.mtimeMs = 0;
    return;
  }
  if (state.loadedFromDisk && state.filePath === file && state.mtimeMs === mtimeMs) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    const now = Date.now();
    for (const [jti, exp] of Object.entries(parsed)) {
      if (typeof exp === 'number' && Number.isFinite(exp) && exp > now) {
        state.revoked.set(jti, exp);
      }
    }
    pruneRevoked(state.revoked, now);
  } catch {
    // Ignore corrupt revocation file rather than locking out the admin.
  }
  state.loadedFromDisk = true;
  state.filePath = file;
  state.mtimeMs = mtimeMs;
}

function persistRevokedToDisk(): void {
  if (process.env.NODE_ENV === 'test') return;
  const state = revokedState();
  const file = revokedFilePath();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    const obj: Record<string, number> = {};
    for (const [jti, exp] of state.revoked) obj[jti] = exp;
    fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 });
    fs.renameSync(tmp, file);
    state.filePath = file;
    state.mtimeMs = fs.statSync(file).mtimeMs;
  } catch {
    // Read-only content/ still keeps in-process revocation active.
  }
}

/** Test seam: clear server-side revoked admin tokens. */
export function __resetRevokedAdminTokensForTests(): void {
  const state = revokedState();
  state.revoked.clear();
  state.loadedFromDisk = false;
  state.filePath = null;
  state.mtimeMs = 0;
}

/**
 * Longest password attempt the login endpoint will look at.
 *
 * Generous enough that no real passphrase hits it — the point is only to keep
 * an unbounded request body out of the hashing path, not to constrain what
 * users may choose.
 */
export const MAX_PASSWORD_LENGTH = 1024;

/** Admin password as configured — env wins, wizard-installed value as fallback. */
function getAdminPassword(): string {
  return getInstallCredentials().adminPassword;
}

/** Normalized ADMIN_AUTH_HEADER when valid, or `''` otherwise. */
function getProxyAdminHeaderName(): string {
  if (env.TRUSTED_PROXY_HOPS < 1 || env.TRUSTED_PROXY_HOPS_EXPLICIT === false) return '';
  return normalizeAdminAuthHeader(env.ADMIN_AUTH_HEADER);
}

/** True when password-based admin authentication is configured. */
export function isAdminPasswordEnabled(): boolean {
  return Boolean(getAdminPassword());
}

/** True when reverse-proxy admin header authentication is active (valid header and trusted proxy). */
export function isProxyAdminAuthEnabled(): boolean {
  return Boolean(getProxyAdminHeaderName());
}

/**
 * Validate the configured reverse-proxy admin header.
 * Returns the trimmed, length-limited header value when proxy auth is active
 * (ADMIN_AUTH_HEADER is valid and TRUSTED_PROXY_HOPS >= 1) and the header is
 * present and non-empty; otherwise returns null.
 */
export function getProxyAdminUser(requestHeaders: Pick<Headers, 'get'>): string | null {
  const headerName = getProxyAdminHeaderName();
  if (!headerName) return null;
  const raw = requestHeaders.get(headerName);
  // Reject duplicate/appended headers (Fetch joins them with ", ") and control chars.
  if (!raw || raw.includes(',') || /[\x00-\x1f\x7f]/.test(raw)) return null;
  const user = raw.trim();
  if (!user) return null;
  const clipped = user.slice(0, MAX_PROXY_USER_LENGTH);
  const allowlist = env.ADMIN_AUTH_ALLOWED_USERS;
  if (allowlist && allowlist.length > 0 && !allowlist.includes(clipped.toLowerCase())) {
    return null;
  }
  return clipped;
}

export interface AdminAuthSession {
  enabled: boolean;
  authenticated: boolean;
  authMethod?: 'proxy' | 'password';
  proxyUser?: string;
  proxyAuthEnabled: boolean;
  passwordEnabled: boolean;
}

/**
 * Derived session signing key, kept for the process lifetime.
 *
 * scrypt is deliberately slow, and getSigningKey() runs on every admin request
 * — deriving per call would put ~24ms in front of each one. The cache holds the
 * inputs it was derived from, so a rotated password or secret misses the cache
 * and derives again.
 *
 * Those inputs are compared directly rather than through a digest of them: a
 * digest here would be a fast hash of the admin password sitting in memory for
 * the life of the process, which is the very thing scrypt was introduced below
 * to avoid. Holding the strings costs nothing extra — they are the same objects
 * the env and install caches already hold, whereas building a digest input
 * allocates a fresh copy of the password.
 */
let cachedSigningKey: { secret: string; password: string; key: Buffer } | null = null;

function getSigningKey(): Buffer {
  // Bind the key to ADMIN_PASSWORD as well, so rotating the password
  // immediately invalidates every outstanding session token.
  const secret = resolveAuthSecret();
  const password = getAdminPassword();

  if (cachedSigningKey?.secret === secret && cachedSigningKey.password === password) {
    return cachedSigningKey.key;
  }

  /*
   * scrypt rather than a plain SHA-256 digest: the admin password is an input
   * here, and a single fast hash would make it cheap to recover by brute force
   * if the derived key ever leaked. The salt has to be stable — a random one
   * would change the key on every call and invalidate every session — so it is
   * derived from AUTH_SECRET, which is deployment-specific.
   */
  const key = crypto.scryptSync(password, `folio-admin-session:${secret}`, 32);
  cachedSigningKey = { secret, password, key };
  return key;
}

/** Create a signed session token with a unique revocation identifier (`jti`). */
export function createAdminToken(): string {
  const now = Date.now();
  const payload = {
    role: 'admin',
    jti: crypto.randomBytes(16).toString('base64url'),
    iat: now,
    exp: now + SESSION_DURATION_MS,
  };
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const key = getSigningKey();
  const sig = crypto.createHmac('sha256', key).update(data).digest('base64url');
  return `${data}.${sig}`;
}

/**
 * Upper bound on a session token, well above the ~200 characters a real one
 * needs. A token that long is not one we issued, so rejecting it early costs a
 * legitimate visitor nothing.
 *
 * The work being avoided is modest and worth stating honestly: the base64url
 * decode below only runs once the HMAC matches, which an attacker cannot
 * produce — so the unbounded part is the HMAC over the token itself, and the
 * server's own header limit already caps how much of it can arrive. This is
 * hygiene at the boundary rather than a fix for a reachable exhaustion.
 * Reported as #505.
 */
const MAX_TOKEN_LENGTH = 512;

/** Verify a session token. Returns true if valid. */
export function verifyAdminToken(token: string): boolean {
  if (token.length > MAX_TOKEN_LENGTH) return false;

  const parts = token.split('.');
  if (parts.length !== 2) return false;

  const [data, sig] = parts;
  const key = getSigningKey();
  const expectedSig = crypto.createHmac('sha256', key).update(data).digest('base64url');

  // timingSafeEqual throws on length mismatch — guard first so a malformed
  // cookie yields a clean 401 instead of an unhandled RangeError (500).
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }

  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString());
    if (payload.role !== 'admin') return false;
    if (typeof payload.exp !== 'number' || payload.exp < Date.now()) return false;
    if (typeof payload.jti === 'string' && payload.jti) {
      syncRevokedFromDisk();
      const state = revokedState();
      const revokedExp = state.revoked.get(payload.jti);
      if (revokedExp !== undefined) {
        if (revokedExp > Date.now()) return false;
        state.revoked.delete(payload.jti);
      }
    }
    return true;
  } catch {
    return false;
  }
}

/** Revoke a signed admin session token server-side so replay fails after logout. */
export function revokeAdminToken(token: string | undefined): void {
  if (!token || token.length > MAX_TOKEN_LENGTH) return;
  const parts = token.split('.');
  if (parts.length !== 2) return;
  const [data, sig] = parts;
  const key = getSigningKey();
  const expectedSig = crypto.createHmac('sha256', key).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return;
  }
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString());
    if (
      payload.role === 'admin' &&
      typeof payload.jti === 'string' &&
      payload.jti &&
      typeof payload.exp === 'number' &&
      payload.exp > Date.now()
    ) {
      syncRevokedFromDisk();
      const state = revokedState();
      pruneRevoked(state.revoked);
      state.revoked.set(payload.jti, payload.exp);
      persistRevokedToDisk();
    }
  } catch {
    // Ignore malformed tokens on logout.
  }
}

/**
 * Verify admin password.
 *
 * Both sides are HMAC'd to a fixed 32 bytes before the constant-time compare.
 * Comparing the raw strings meant `timingSafeEqual` could only run when the
 * lengths already matched, so the early return on a length mismatch leaked how
 * long ADMIN_PASSWORD is. Hashing first makes every attempt take the same path.
 *
 * Keyed with AUTH_SECRET rather than a bare digest, matching how `lib/auth.ts`
 * compares subpage passwords: the intermediate values are then useless to
 * anyone who cannot also read the secret.
 */
export async function verifyAdminPassword(password: string): Promise<boolean> {
  const adminPw = getAdminPassword();
  if (!adminPw) return false;
  if (password.length > MAX_PASSWORD_LENGTH) return false;

  // The wizard stores a hash; ADMIN_PASSWORD as an env var stays plaintext,
  // because that is what every existing deployment has set. Both must work,
  // or an upgrade locks the owner out of their own admin panel.
  if (isScryptHash(adminPw)) {
    return verifyScrypt(password, adminPw);
  }

  const secret = resolveAuthSecret();
  const attemptHash = crypto.createHmac('sha256', secret).update(password).digest();
  const expectedHash = crypto.createHmac('sha256', secret).update(adminPw).digest();

  const valid = crypto.timingSafeEqual(attemptHash, expectedHash);
  // Throttle brute-force attempts against plaintext env ADMIN_PASSWORD via scrypt.
  if (!valid) await burnScrypt(password);
  return valid;
}

/** Inspect how the current request is authenticated (trusted proxy header or session cookie). */
export async function getAdminAuthSession(options?: {
  allowProxyHeader?: boolean;
}): Promise<AdminAuthSession> {
  const allowProxyHeader = options?.allowProxyHeader !== false;
  const proxyAuthEnabled = isProxyAdminAuthEnabled();
  const passwordEnabled = isAdminPasswordEnabled();
  const enabled = proxyAuthEnabled || passwordEnabled;
  if (!enabled) {
    return {
      enabled: false,
      authenticated: false,
      proxyAuthEnabled: false,
      passwordEnabled: false,
    };
  }

  if (proxyAuthEnabled && allowProxyHeader) {
    const headerStore = await headers();
    const proxyUser = getProxyAdminUser(headerStore);
    if (proxyUser !== null) {
      return {
        enabled: true,
        authenticated: true,
        authMethod: 'proxy',
        proxyUser,
        proxyAuthEnabled: true,
        passwordEnabled,
      };
    }
  }

  if (passwordEnabled) {
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_NAME)?.value;
    if (token && verifyAdminToken(token)) {
      return {
        enabled: true,
        authenticated: true,
        authMethod: 'password',
        proxyAuthEnabled,
        passwordEnabled: true,
      };
    }
  }

  return { enabled: true, authenticated: false, proxyAuthEnabled, passwordEnabled };
}

/** Check if the current request has a valid admin session cookie or trusted proxy auth header. */
export async function isAdminAuthenticated(options?: {
  allowProxyHeader?: boolean;
}): Promise<boolean> {
  return (await getAdminAuthSession(options)).authenticated;
}

/** Check if admin panel is enabled (password or trusted proxy header auth is configured). */
export function isAdminEnabled(): boolean {
  return isAdminPasswordEnabled() || isProxyAdminAuthEnabled();
}

export { COOKIE_NAME, SESSION_DURATION_MS };
