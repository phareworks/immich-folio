/**
 * Single source of truth for AUTH_SECRET resolution.
 *
 * Fails closed in production: a missing, too-short, or known placeholder
 * AUTH_SECRET throws at runtime rather than signing cookies or encrypting
 * asset tokens with a guessable value. During `next build`
 * (`NEXT_PHASE=phase-production-build`) or `DEMO_MODE=true` dummy/ephemeral
 * values are permitted.
 */

import crypto from 'crypto';
import { env } from './env';
import { isDemoMode } from './demoData';
import { getInstallCredentials } from './install';

export const MIN_AUTH_SECRET_LENGTH = 32;
/**
 * Hard runtime floor until v0.27.0: existing 16–31 character secrets keep
 * working with a loud deprecation warning so v0.25.0 upgrades don't drop
 * straight into the setup screen. In v0.27.0 the hard floor rises to 32.
 */
export const HARD_MIN_AUTH_SECRET_LENGTH = 16;

const PLACEHOLDER_SECRETS = new Set([
  'change-me-to-a-long-random-string',
  'placeholder-secret-for-ci-builds-must-be-32-chars-long',
  'your-secret-here',
  'changeme',
  'secret',
]);

const PLACEHOLDER_PREFIX_RE =
  /^(?:change[-_]?me|placeholder[-_]?secret|replace[-_]?me|your[-_]?secret)/i;

/**
 * Returns `'short'` or `'placeholder'` when an AUTH_SECRET is unsafe for
 * production use, or `null` when acceptable.
 */
export function weakAuthSecretReason(secret: string): 'short' | 'placeholder' | null {
  const trimmed = secret.trim();
  if (trimmed.length < MIN_AUTH_SECRET_LENGTH) return 'short';
  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_SECRETS.has(lower) || PLACEHOLDER_PREFIX_RE.test(lower)) {
    return 'placeholder';
  }
  return null;
}

const FALLBACK_SECRET_KEY = Symbol.for('immich-folio.fallback-auth-secret.v1');

interface FallbackSecretState {
  secret: string | null;
  warned: boolean;
  shortWarned: boolean;
}

function getFallbackState(): FallbackSecretState {
  const g = globalThis as Record<symbol, FallbackSecretState | undefined>;
  let state = g[FALLBACK_SECRET_KEY];
  if (!state) {
    state = { secret: null, warned: false, shortWarned: false };
    g[FALLBACK_SECRET_KEY] = state;
  }
  return state;
}

export function resolveAuthSecret(): string {
  const raw = env.AUTH_SECRET || getInstallCredentials().authSecret;
  const secret = raw?.trim() || '';
  const isRuntimeProduction =
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PHASE !== 'phase-production-build' &&
    !isDemoMode();

  if (secret) {
    if (isRuntimeProduction) {
      const weakness = weakAuthSecretReason(secret);
      if (weakness === 'placeholder') {
        throw new Error(
          'SECURITY ERROR: AUTH_SECRET is still set to an example/placeholder value. Generate a real secret with `openssl rand -hex 32`.',
        );
      }
      if (weakness === 'short') {
        if (secret.length < HARD_MIN_AUTH_SECRET_LENGTH) {
          throw new Error(
            `SECURITY ERROR: AUTH_SECRET must be at least ${HARD_MIN_AUTH_SECRET_LENGTH} characters long in production (minimum ${MIN_AUTH_SECRET_LENGTH} characters will be enforced in v0.27.0). Generate one with \`openssl rand -hex 32\`.`,
          );
        }
        const state = getFallbackState();
        if (!state.shortWarned) {
          console.error(
            `[Security][Deprecation] AUTH_SECRET is only ${secret.length} characters long (minimum ${MIN_AUTH_SECRET_LENGTH} recommended; hard-enforced in v0.27.0). Rotate it with \`openssl rand -hex 32\`.`,
          );
          state.shortWarned = true;
        }
      }
    }
    return secret;
  }

  if (process.env.NODE_ENV === 'production' && !isDemoMode()) {
    throw new Error(
      'SECURITY ERROR: AUTH_SECRET is not set in production. Please set a long random string as AUTH_SECRET in your .env.',
    );
  }

  const state = getFallbackState();
  if (!state.secret) {
    state.secret = crypto.randomBytes(32).toString('hex');
  }
  if (!state.warned) {
    if (isDemoMode()) {
      console.info('[Demo] AUTH_SECRET is not set — using an ephemeral demo secret.');
    } else {
      console.warn(
        '\n⚠️  SECURITY WARNING: AUTH_SECRET is not set. Generating a temporary random secret for this session.\n   Please set a long random string as AUTH_SECRET in your .env for better security.\n',
      );
    }
    state.warned = true;
  }
  return state.secret;
}
