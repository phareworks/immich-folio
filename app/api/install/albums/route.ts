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

/** Album discovery attempts per minute per IP — only live before install. */
const INSTALL_ALBUMS_RPM = 30;

const MAX_INSTALL_BODY_BYTES = 64 * 1024;

interface AlbumSummary {
  id: string;
  albumName: string;
  description?: string | null;
  assetCount: number;
  albumThumbnailAssetId?: string | null;
}

/**
 * POST: list shared Immich albums for the wizard's picker. The configured
 * Immich client cannot be used here — it reads getConfig(), which is still in
 * setup mode.
 */
export async function POST(request: NextRequest) {
  if (isInstalled()) {
    return NextResponse.json({ error: 'Setup is already complete' }, { status: 403 });
  }

  const ip = getClientIp(request);
  const rl = checkRateLimit(`install-albums:${ip}`, INSTALL_ALBUMS_RPM);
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
    const res = await fetch(`${apiBase}/albums`, {
      headers: {
        'x-api-key': apiKey,
        Accept: 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return NextResponse.json(
        { error: `Immich returned HTTP ${res.status} — check the URL and API key` },
        { status: 502 },
      );
    }

    const contentType = res.headers.get('Content-Type') || '';
    if (!contentType.includes('application/json')) {
      await res.body?.cancel().catch(() => {});
      return NextResponse.json(
        { error: 'Immich returned a non-JSON response — is the URL a server base URL?' },
        { status: 502 },
      );
    }

    const albums = (await res.json()) as AlbumSummary[];
    return NextResponse.json({
      albums: albums.map((album) => ({
        id: album.id,
        albumName: album.albumName,
        assetCount: album.assetCount,
        description: album.description || '',
        thumbnailAssetId: album.albumThumbnailAssetId ?? null,
      })),
    });
  } catch {
    return NextResponse.json({ error: 'Could not reach Immich at this URL' }, { status: 502 });
  }
}
