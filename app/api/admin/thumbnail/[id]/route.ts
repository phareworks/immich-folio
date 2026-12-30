/**
 * Admin-only thumbnail proxy — serves small thumbnails for the admin panel
 * using raw Immich asset UUIDs (no token encoding needed since admin is authenticated).
 */

import { NextRequest, NextResponse } from 'next/server';
import { withAdmin } from '@/lib/admin/withAdmin';
import { getConfig } from '@/lib/config';
import { demoStreamAsset, isDemoMode } from '@/lib/demoData';
import { isUuid } from '@/lib/uuid';

const ALLOWED_THUMBNAIL_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/heic',
  'image/heif',
]);

function safeRasterContentType(raw: string | null): string | null {
  if (!raw) return 'image/jpeg';
  const mediaType = raw.split(';')[0].trim().toLowerCase();
  if (mediaType === 'application/octet-stream') return 'image/jpeg';
  return ALLOWED_THUMBNAIL_TYPES.has(mediaType) ? mediaType : null;
}

const THUMBNAIL_SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'X-Content-Type-Options': 'nosniff',
};

export const GET = withAdmin(
  async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    const config = getConfig();
    // Credentials, not `needsSetup`: this route is how the operator picks the
    // albums that gallery.yaml is built from, so refusing to run until that file
    // exists is a deadlock (#507).
    if (config.needsCredentials) {
      return NextResponse.json({ error: 'Not configured' }, { status: 503 });
    }

    const { id: assetId } = await params;

    if (!isUuid(assetId)) {
      return NextResponse.json({ error: 'Invalid asset ID' }, { status: 400 });
    }

    if (isDemoMode()) {
      const demo = await demoStreamAsset(assetId);
      if (!demo) {
        return NextResponse.json({ error: 'Asset not found' }, { status: 404 });
      }
      return new NextResponse(demo.stream, {
        headers: {
          'Content-Type': demo.contentType,
          'Cache-Control': 'private, max-age=3600',
        },
      });
    }

    const requestedSize = request.nextUrl.searchParams.get('size');
    const size = requestedSize === 'preview' ? 'preview' : 'thumbnail';

    try {
      const res = await fetch(
        // `edited=true`: the pickers show a photo as edited in Immich, like
        // the site does (#831). For a photo that is not edited Immich returns
        // the same bytes, so it needs no lookup first.
        `${config.immich.apiUrl}/assets/${assetId}/thumbnail?size=${size}&edited=true`,
        {
          headers: {
            'x-api-key': config.immich.apiKey,
            Accept: 'application/octet-stream',
          },
          redirect: 'error',
          signal: AbortSignal.timeout(config.immichTimeoutMs ?? 15_000),
        },
      );

      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        return NextResponse.json({ error: 'Asset not found' }, { status: 404 });
      }

      const contentType = safeRasterContentType(res.headers.get('content-type'));
      if (!contentType) {
        await res.body?.cancel().catch(() => {});
        return NextResponse.json({ error: 'Unsupported media type' }, { status: 502 });
      }
      const body = res.body;

      return new NextResponse(body, {
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'private, max-age=3600',
          ...THUMBNAIL_SECURITY_HEADERS,
        },
      });
    } catch (err) {
      console.error('[Admin Thumbnail] Failed to fetch:', err);
      return NextResponse.json({ error: 'Failed to fetch thumbnail' }, { status: 502 });
    }
  },
);
