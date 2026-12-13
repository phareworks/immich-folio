import { NextRequest, NextResponse } from 'next/server';
import {
  isInstalled,
  normalizeApiBase,
  resolveInstallConnection,
  validateSetupToken,
} from '@/lib/install';
import { checkRateLimit, getClientIp, retryAfterSeconds } from '@/lib/rate-limit';
import { isUuid } from '@/lib/uuid';

/** Thumbnail fetches per minute per IP — high enough for album grids during setup. */
const INSTALL_THUMB_RPM = 120;

/**
 * POST: proxy an album thumbnail for the install wizard's album picker.
 * Accepts `{ apiUrl, apiKey, assetId }` in the POST body so unsaved credentials
 * never leak into query strings or server logs, and stays setup-token gated.
 */
export async function POST(request: NextRequest) {
  if (isInstalled()) {
    return NextResponse.json({ error: 'Setup is already complete' }, { status: 403 });
  }

  const token = request.nextUrl.searchParams.get('token') ?? request.headers.get('x-setup-token');
  if (!validateSetupToken(token)) {
    return NextResponse.json({ error: 'Invalid or missing setup token' }, { status: 403 });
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

  const body = await request.json().catch(() => null);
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

  try {
    const res = await fetch(`${apiBase}/assets/${assetId}/thumbnail?size=thumbnail&edited=true`, {
      headers: {
        'x-api-key': apiKey,
        Accept: 'image/*',
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      return NextResponse.json({ error: `Immich returned HTTP ${res.status}` }, { status: 502 });
    }

    const contentType = res.headers.get('Content-Type') || '';
    if (!contentType.startsWith('image/')) {
      return NextResponse.json({ error: 'Immich returned a non-image response' }, { status: 502 });
    }

    const bytes = await res.arrayBuffer();
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Could not reach Immich at this URL' }, { status: 502 });
  }
}
