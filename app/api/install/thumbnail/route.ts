import { NextRequest, NextResponse } from 'next/server';
import {
  isInstalled,
  normalizeApiBase,
  resolveInstallConnection,
  validateSetupToken,
} from '@/lib/install';
import { checkRateLimit, getClientIp, retryAfterSeconds } from '@/lib/rate-limit';
import { readJsonBodyCapped } from '@/lib/requestBody';
import { validateEgressUrl } from '@/lib/egressGuard';
import { isUuid } from '@/lib/uuid';

/** Thumbnail fetches per minute per IP — high enough for album grids during setup. */
const INSTALL_THUMB_RPM = 120;

const MAX_INSTALL_BODY_BYTES = 64 * 1024;
const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;

/** Strict raster MIME allowlist — never serve image/svg+xml or text/html. */
const ALLOWED_THUMBNAIL_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/jxl',
]);

async function readThumbnailCapped(res: Response, limit: number): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > limit) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.byteLength > limit ? null : buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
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

/**
 * POST: proxy an album thumbnail for the install wizard's album picker.
 * Accepts `{ apiUrl, apiKey, assetId }` in the POST body so unsaved credentials
 * never leak into query strings or server logs, and stays setup-token gated.
 */
export async function POST(request: NextRequest) {
  if (isInstalled()) {
    return NextResponse.json({ error: 'Setup is already complete' }, { status: 403 });
  }

  const ip = getClientIp(request);
  const rl = checkRateLimit(`install-thumb:${ip}`, INSTALL_THUMB_RPM);
  if (!rl.success) {
    return NextResponse.json(
      { error: 'Too many requests' },
      {
        status: 429,
        headers: { 'Retry-After': String(retryAfterSeconds(rl.resetAt)) },
      },
    );
  }

  const token = request.nextUrl.searchParams.get('token') ?? request.headers.get('x-setup-token');
  if (!validateSetupToken(token)) {
    return NextResponse.json({ error: 'Invalid or missing setup token' }, { status: 403 });
  }

  const parsed = await readJsonBodyCapped(request, MAX_INSTALL_BODY_BYTES);
  if (!parsed.ok && parsed.reason === 'too-large') {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  }
  const body =
    parsed.ok && parsed.data && typeof parsed.data === 'object'
      ? (parsed.data as Record<string, unknown>)
      : null;
  const assetId = typeof body?.assetId === 'string' ? body.assetId.trim() : '';
  if (!assetId || !isUuid(assetId)) {
    return NextResponse.json({ error: 'Invalid asset id' }, { status: 400 });
  }

  const { apiUrl, apiKey } = resolveInstallConnection(
    typeof body?.apiUrl === 'string' ? body.apiUrl : '',
    typeof body?.apiKey === 'string' ? body.apiKey : '',
  );
  if (!apiUrl || !apiKey) {
    return NextResponse.json({ error: 'Immich URL and API key are required' }, { status: 400 });
  }

  const apiBase = normalizeApiBase(apiUrl);
  if (!apiBase) {
    return NextResponse.json({ error: 'Invalid Immich URL' }, { status: 400 });
  }
  const egress = await validateEgressUrl(apiBase, { allowPrivateLan: true });
  if (!egress.ok) {
    return NextResponse.json({ error: 'Immich URL target is not allowed' }, { status: 400 });
  }

  try {
    const res = await fetch(`${apiBase}/assets/${assetId}/thumbnail?size=thumbnail&edited=true`, {
      headers: {
        'x-api-key': apiKey,
        Accept: 'image/jpeg, image/png, image/webp, image/avif',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return NextResponse.json({ error: `Immich returned HTTP ${res.status}` }, { status: 502 });
    }

    const mime = (res.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_THUMBNAIL_TYPES.has(mime)) {
      await res.body?.cancel().catch(() => {});
      return NextResponse.json(
        { error: 'Immich returned an unsupported image type' },
        { status: 502 },
      );
    }

    const bytes = await readThumbnailCapped(res, MAX_THUMBNAIL_BYTES);
    if (!bytes) {
      return NextResponse.json({ error: 'Thumbnail exceeds maximum size' }, { status: 502 });
    }
    return new NextResponse(bytes as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch {
    return NextResponse.json({ error: 'Could not reach Immich at this URL' }, { status: 502 });
  }
}
