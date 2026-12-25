/**
 * Single source of truth for AUTH_SECRET resolution.
 *
 * Fails closed in production: a missing AUTH_SECRET throws rather than falling
 * back to a guessable constant. In development an ephemeral per-process secret
 * is generated instead, so sessions simply do not survive a restart.
 */

import crypto from 'crypto';
import { env } from './env';
import { isDemoMode } from './demoData';
import { getInstallCredentials } from './install';

const FALLBACK_SECRET_KEY = Symbol.for('immich-folio.fallback-auth-secret.v1');

interface FallbackSecretState {
  secret: string | null;
  warned: boolean;
}

function getFallbackState(): FallbackSecretState {
  const g = globalThis as Record<symbol, FallbackSecretState | undefined>;
  let state = g[FALLBACK_SECRET_KEY];
  if (!state) {
    state = { secret: null, warned: false };
    g[FALLBACK_SECRET_KEY] = state;
  }
  return state;
}

export function resolveAuthSecret(): string {
  const secret = env.AUTH_SECRET || getInstallCredentials().authSecret;
  if (secret) return secret;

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
