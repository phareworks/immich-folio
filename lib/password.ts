/**
 * scrypt password hashing, shared by the album/subpage gate (lib/auth.ts) and
 * the admin panel (lib/admin/auth.ts).
 *
 * Supported stored formats:
 *   - v2 (new hashes): `scrypt:v2:<N>:<r>:<p>:<salt-hex>:<hash-hex>`
 *   - v1 (legacy):     `scrypt:<salt-hex>:<hash-hex>` (Node defaults N=16384, r=8, p=1)
 *
 * Concurrency is bounded via a process-wide semaphore so a burst of auth
 * attempts cannot saturate all libuv worker threads and starve fs/DNS I/O.
 */

import crypto from 'crypto';

const SCRYPT_PREFIX = 'scrypt:';
const SCRYPT_V2_PREFIX = 'scrypt:v2:';

/** Default cost parameters for newly generated hashes (N=65536, r=8, p=1 → 64 MiB). */
const DEFAULT_N = 65536;
const DEFAULT_R = 8;
const DEFAULT_P = 1;
const SCRYPT_MAXMEM = 128 * 1024 * 1024;
const MAX_CONCURRENT_SCRYPT = 2;

interface ScryptSemaphoreState {
  active: number;
  waiters: Array<() => void>;
}

const SCRYPT_SEM_KEY = Symbol.for('immich-folio.scrypt-sem.v1');

function scryptSem(): ScryptSemaphoreState {
  const g = globalThis as Record<symbol, ScryptSemaphoreState | undefined>;
  return (g[SCRYPT_SEM_KEY] ??= { active: 0, waiters: [] });
}

async function withScryptSlot<T>(fn: () => Promise<T>): Promise<T> {
  const sem = scryptSem();
  if (sem.active >= MAX_CONCURRENT_SCRYPT) {
    await new Promise<void>((resolve) => {
      sem.waiters.push(resolve);
    });
  }
  sem.active += 1;
  try {
    return await fn();
  } finally {
    sem.active = Math.max(0, sem.active - 1);
    const next = sem.waiters.shift();
    if (next) next();
  }
}

/**
 * scrypt on the libuv threadpool rather than the main thread, bounded to
 * `MAX_CONCURRENT_SCRYPT` concurrent derivations so threadpool I/O stays responsive.
 */
export function scryptAsync(
  password: string,
  salt: string,
  keylen: number,
  options?: crypto.ScryptOptions,
): Promise<Buffer> {
  return withScryptSlot(
    () =>
      new Promise((resolve, reject) => {
        const cb = (err: Error | null, derivedKey: Buffer) => {
          if (err) reject(err);
          else resolve(derivedKey);
        };
        if (options) {
          crypto.scrypt(password, salt, keylen, options, cb);
        } else {
          crypto.scrypt(password, salt, keylen, cb);
        }
      }),
  );
}

/** Whether a stored value is an scrypt hash (v1 or v2) rather than a plaintext password. */
export function isScryptHash(stored: string): boolean {
  return stored.startsWith(SCRYPT_PREFIX);
}

function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n >= 1024 && n <= 1048576 && (n & (n - 1)) === 0;
}

/** Verify a password against either `scrypt:v2:N:r:p:salt:hash` or legacy `scrypt:salt:hash`. */
export async function verifyScrypt(password: string, stored: string): Promise<boolean> {
  if (!isScryptHash(stored)) return false;

  try {
    const parts = stored.split(':');
    let salt: string;
    let hashHex: string;
    let options: crypto.ScryptOptions | undefined;

    if (stored.startsWith(SCRYPT_V2_PREFIX)) {
      if (parts.length !== 7) return false;
      const N = Number(parts[2]);
      const r = Number(parts[3]);
      const p = Number(parts[4]);
      salt = parts[5];
      hashHex = parts[6];
      if (
        !isPowerOfTwo(N) ||
        !Number.isInteger(r) ||
        r < 1 ||
        r > 32 ||
        !Number.isInteger(p) ||
        p < 1 ||
        p > 16 ||
        !salt ||
        !hashHex
      ) {
        return false;
      }
      options = { N, r, p, maxmem: SCRYPT_MAXMEM };
    } else {
      if (parts.length !== 3) return false;
      salt = parts[1];
      hashHex = parts[2];
      if (!salt || !hashHex) return false;
    }

    const expectedKey = Buffer.from(hashHex, 'hex');
    if (expectedKey.length === 0) return false;
    const key = await scryptAsync(password, salt, 64, options);
    if (key.length !== expectedKey.length) return false;
    return crypto.timingSafeEqual(key, expectedKey);
  } catch {
    return false;
  }
}

/**
 * A well-formed v2 hash with a random salt and a random digest, drawn once per
 * process. No password matches it (the odds are 2^-512), so verifying against
 * it costs exactly what a real verification costs and always fails.
 */
const DUMMY_HASH = `${SCRYPT_V2_PREFIX}${DEFAULT_N}:${DEFAULT_R}:${DEFAULT_P}:${crypto
  .randomBytes(16)
  .toString('hex')}:${crypto.randomBytes(64).toString('hex')}`;

/**
 * Spend one scrypt verification on nothing.
 *
 * A password check that returns early — no such key, a key without a password,
 * a plaintext password compared by HMAC — answers in a couple of milliseconds,
 * while a real scrypt hash takes tens. That gap tells anyone who times the
 * replies which keys hold a hashed password, even when the reply bodies are
 * identical. Callers run this on every path that would otherwise skip scrypt,
 * so every attempt costs the same.
 */
export async function burnScrypt(password: string): Promise<void> {
  await verifyScrypt(password, DUMMY_HASH);
}

/** Produce a storable versioned `scrypt:v2:<N>:<r>:<p>:<salt>:<hash>` string. */
export async function generateScryptHash(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = (
    await scryptAsync(password, salt, 64, {
      N: DEFAULT_N,
      r: DEFAULT_R,
      p: DEFAULT_P,
      maxmem: SCRYPT_MAXMEM,
    })
  ).toString('hex');
  return `${SCRYPT_V2_PREFIX}${DEFAULT_N}:${DEFAULT_R}:${DEFAULT_P}:${salt}:${hash}`;
}
