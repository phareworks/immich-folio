/**
 * Webhook endpoint — receives album update events from Immich and
 * invalidates the corresponding in-memory cache entries.
 *
 * Security: requests must include an HMAC-SHA256 signature in the
 * `x-immich-signature` header, computed as:
 *
 *   HMAC-SHA256(WEBHOOK_SECRET, raw request body)
 *
 * If WEBHOOK_SECRET is not set, the endpoint returns 501. Bodies over
 * MAX_BODY_BYTES are refused with 413 before the signature is checked.
 *
 * Supported Immich event types:
 *   - album.updated      → invalidates the specific album
 *   - album.assetAdded   → invalidates the specific album
 *   - album.assetRemoved → invalidates the specific album
 *   - *                  → any other event clears the full cache
 *
 * POST /api/webhook
 */

import { NextRequest, NextResponse } from 'next/server';
import { createHmac, timingSafeEqual } from 'crypto';
import { immich } from '@/lib/immich';
import { schedulePrewarmAlbum, schedulePrewarmPublished } from '@/lib/diskCachePrewarm';
import { env } from '@/lib/env';
import { checkRateLimit, getClientIp, retryAfterSeconds } from '@/lib/rate-limit';
import { readBytesCapped } from '@/lib/requestBody';
import { invalidatePublishedAssets } from '@/lib/publishedAssets';

// Tight rate limit — webhooks should come from one trusted source only
const WEBHOOK_RPM = 60;

/** Max clock skew accepted when `x-immich-timestamp` is provided (5 minutes). */
const MAX_TIMESTAMP_SKEW_SEC = 300;
const MAX_REPLAY_ENTRIES = 2000;

const WEBHOOK_REPLAY_KEY = Symbol.for('immich-folio.webhook-replay.v1');
function replayCache(): Map<string, number> {
  const g = globalThis as Record<symbol, Map<string, number> | undefined>;
  return (g[WEBHOOK_REPLAY_KEY] ??= new Map<string, number>());
}

/** Test seam: clear webhook replay cache between tests. */
export function __resetWebhookReplayForTests(): void {
  replayCache().clear();
}

/**
 * Largest body the route reads before the signature is checked. The payload
 * is a small JSON object (`{ "event": "album.updated", "albumId": "<uuid>" }`,
 * well under 1 KiB), so 64 KiB leaves ample headroom for extra fields while
 * keeping an unauthenticated sender from making the server buffer and hash
 * an arbitrarily large body.
 */
const MAX_BODY_BYTES = 64 * 1024;

/** An HMAC-SHA256 hex digest: exactly 64 hex characters. */
const SIGNATURE_PATTERN = /^[0-9a-f]{64}$/i;

/** Album-scoped Immich webhook events. */
const ALBUM_EVENTS = new Set(['album.updated', 'album.assetAdded', 'album.assetRemoved']);

export async function POST(request: NextRequest) {
  // ── Feature guard ──────────────────────────────────
  if (!env.WEBHOOK_SECRET) {
    return NextResponse.json(
      { error: 'Webhook is not configured. Set WEBHOOK_SECRET in your environment.' },
      { status: 501 },
    );
  }

  // ── Rate limiting ──────────────────────────────────
  const ip = getClientIp(request);
  const rl = checkRateLimit(`webhook:${ip}`, WEBHOOK_RPM);
  if (!rl.success) {
    return NextResponse.json(
      { error: 'Too many requests' },
      {
        status: 429,
        headers: {
          'Retry-After': String(retryAfterSeconds(rl.resetAt)),
          'Cache-Control': 'no-store',
        },
      },
    );
  }

  // ── Body size ──────────────────────────────────────
  // The declared length is refused before a byte is read; the capped reader
  // covers a missing or understated Content-Length and chunked bodies.
  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  }

  // ── Read body (needed for HMAC verification) ───────
  let rawBody: Buffer | null;
  try {
    rawBody = await readBytesCapped(request, MAX_BODY_BYTES);
  } catch {
    return NextResponse.json({ error: 'Failed to read request body' }, { status: 400 });
  }
  if (rawBody === null) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  }

  // ── Signature & optional replay protection ─────────
  const signature = request.headers.get('x-immich-signature');
  if (!signature) {
    console.warn('[Webhook] ⚠️ Missing x-immich-signature header');
    return NextResponse.json({ error: 'Missing signature' }, { status: 401 });
  }

  const tsHeader = request.headers.get('x-immich-timestamp')?.trim();
  const requireTimestamp = process.env.WEBHOOK_REQUIRE_TIMESTAMP?.trim().toLowerCase() === 'true';
  if (requireTimestamp && !tsHeader) {
    return NextResponse.json({ error: 'Missing timestamp' }, { status: 401 });
  }

  let expected: string;
  if (tsHeader) {
    if (!/^\d{1,12}$/.test(tsHeader)) {
      return NextResponse.json({ error: 'Invalid timestamp' }, { status: 401 });
    }
    const tsSec = Number(tsHeader);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > MAX_TIMESTAMP_SKEW_SEC) {
      return NextResponse.json({ error: 'Stale timestamp' }, { status: 401 });
    }
    expected = createHmac('sha256', env.WEBHOOK_SECRET)
      .update(`${tsHeader}.`)
      .update(rawBody)
      .digest('hex');
  } else {
    expected = createHmac('sha256', env.WEBHOOK_SECRET).update(rawBody).digest('hex');
  }

  // Anything but a 64-character hex digest is refused before decoding, so a
  // malformed or over-long header gets the same answer as a wrong one.
  const signatureValid =
    SIGNATURE_PATTERN.test(signature) &&
    timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'));

  if (!signatureValid) {
    console.warn(`[Webhook] ⚠️ Invalid signature from ${ip}`);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  if (tsHeader) {
    const cache = replayCache();
    const nowMs = Date.now();
    for (const [key, exp] of cache) {
      if (exp <= nowMs) cache.delete(key);
    }
    const replayKey = `${tsHeader}:${signature.toLowerCase()}`;
    if (cache.has(replayKey)) {
      return NextResponse.json({ error: 'Replayed webhook request' }, { status: 409 });
    }
    if (cache.size >= MAX_REPLAY_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(replayKey, nowMs + MAX_TIMESTAMP_SKEW_SEC * 1000);
  }

  // ── Parse payload ──────────────────────────────────
  let payload: { event?: string; albumId?: string } = {};
  try {
    payload = JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const { event, albumId } = payload;

  if (!event) {
    return NextResponse.json({ error: 'Missing event field in payload' }, { status: 400 });
  }

  // ── Cache invalidation ─────────────────────────────
  if (ALBUM_EVENTS.has(event) && albumId && typeof albumId === 'string') {
    immich.invalidateAlbum(albumId);
    invalidatePublishedAssets();
    if (event !== 'album.assetRemoved') {
      schedulePrewarmAlbum(albumId, `webhook:${event}`);
    }
    return NextResponse.json({ ok: true, invalidated: albumId });
  }

  // Any unrecognised event → full cache clear
  immich.invalidateAll();
  invalidatePublishedAssets();
  schedulePrewarmPublished(`webhook:${event}`);
  return NextResponse.json({ ok: true, invalidated: 'all' });
}
