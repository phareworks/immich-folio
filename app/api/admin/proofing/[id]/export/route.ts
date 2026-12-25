import { NextRequest, NextResponse } from 'next/server';
import { withAdmin } from '@/lib/admin/withAdmin';
import { getConfig } from '@/lib/config';
import { immich } from '@/lib/immich';
import { clusterProofAssets } from '@/lib/proofClustering';
import { getSessionById } from '@/lib/proofSessions';
import {
  buildPhotobookExport,
  exportContentType,
  exportExtension,
  formatExport,
  scopedExportAssets,
  type ExportFormat,
  type ExportScope,
} from '@/lib/proofExport';
import { contentDisposition, safeDownloadName } from '@/lib/downloadName';

const FORMATS: ExportFormat[] = ['lightroom', 'txt', 'csv', 'json'];
const SCOPES: ExportScope[] = ['selection', 'agreed', 'needs-edit', 'all'];

/** GET ?format=lightroom|txt|csv|json&scope=selection|agreed|needs-edit|all */
export const GET = withAdmin(
  async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const requestedFormat = request.nextUrl.searchParams.get('format') as ExportFormat | null;
    const format: ExportFormat =
      requestedFormat && FORMATS.includes(requestedFormat) ? requestedFormat : 'lightroom';

    const requestedScope = request.nextUrl.searchParams.get('scope') as ExportScope | null;
    const scope: ExportScope =
      requestedScope && SCOPES.includes(requestedScope) ? requestedScope : 'selection';

    const session = await getSessionById(id);
    if (!session) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const merged = await immich.getProofingSessionAlbum(session).catch(() => null);
    if (!merged) {
      return NextResponse.json({ error: 'The album is not available in Immich' }, { status: 502 });
    }
    const { album, sourceByAssetId } = merged;

    if (format === 'json') {
      const config = getConfig();
      const locationPrecision = config.albumSettings[session.albumId]?.locationPrecision ?? 'exact';
      const clusters = clusterProofAssets(album.assets, { locationPrecision });
      const payload = buildPhotobookExport(session, album, clusters, scope, sourceByAssetId);
      const base = safeDownloadName(`${session.clientName} ${album.albumName}`, 'photobook');
      const suffix = scope === 'needs-edit' ? 'needs-edit' : 'photobook-selection';
      const fileName = `${base}-${suffix}.json`;
      return new NextResponse(JSON.stringify(payload, null, 2) + '\n', {
        headers: {
          'Content-Type': exportContentType('json'),
          'Content-Disposition': contentDisposition(fileName),
          'Cache-Control': 'private, no-store',
        },
      });
    }

    const assets = scopedExportAssets(session, album, scope);
    const body = formatExport(assets, format);
    const prefix = scope === 'needs-edit' ? 'needs-edit-' : '';
    const name = `${prefix}${safeDownloadName(`${session.clientName} ${album.albumName}`, 'selection')}.${exportExtension(format)}`;
    return new NextResponse(body, {
      headers: {
        'Content-Type': exportContentType(format),
        'Content-Disposition': contentDisposition(name),
        'Cache-Control': 'private, no-store',
      },
    });
  },
);
