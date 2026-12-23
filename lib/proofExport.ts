/**
 * Turning a proofing selection into something the photographer or downstream
 * photo book tools (e.g., ImmichMac, Lightroom, Capture One) can act on.
 *
 * The client picked from web previews; the photographer edits RAW files. So
 * the Lightroom export is the list of file names *without* their extension,
 * while the structured JSON export includes Immich asset IDs, votes, edit
 * flags, comments, and travel/time cluster metadata.
 */

import type { ImmichAlbum, ImmichAsset } from './immich';
import type { ServerProofCluster } from './proofClustering';
import { agreedAssetIds, type ProofComment, type ProofSession } from './proofSessions';

export interface ExportAsset {
  /** 1-based position in the album, as the client saw it. */
  position: number;
  fileName: string;
  takenAt?: string;
}

export type ExportFormat = 'lightroom' | 'txt' | 'csv' | 'json';

export type ExportScope = 'selection' | 'agreed' | 'needs-edit' | 'all';

export interface PhotobookExportCluster {
  id: string;
  kind: 'stage' | 'unlocated';
  label: string;
  country?: string;
  startDate: string | null;
  endDate: string | null;
  lat: number | null;
  lng: number | null;
  assetCount: number;
}

export interface PhotobookExportAsset {
  assetId: string;
  position: number;
  fileName: string;
  baseName: string;
  takenAt?: string;
  clusterId: string | null;
  clusterLabel: string | null;
  inSelection: boolean;
  bookVotes: string[];
  agreed: boolean;
  needsEdit: boolean;
  comments: ProofComment[];
  contributor?: string;
}

export interface PhotobookExportPayload {
  schemaVersion: 1;
  exportedAt: string;
  scope: ExportScope;
  session: {
    id: string;
    clientName: string;
    reviewers: string[];
    submittedAt: string | null;
    updatedAt: string | null;
  };
  album: {
    id: string;
    name: string;
    totalAssets: number;
  };
  summary: {
    selectedCount: number;
    agreedCount: number;
    needsEditCount: number;
    commentedCount: number;
    exportedCount: number;
  };
  clusters: PhotobookExportCluster[];
  assets: PhotobookExportAsset[];
}

/** `IMG_0412.JPG` → `IMG_0412`. A name without a dot stays as it is. */
export function baseName(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

/** Quote a CSV field when it needs it (RFC 4180), and defuse spreadsheet formulas. */
function csvField(value: string): string {
  // A leading =, +, - or @ makes Excel and LibreOffice evaluate the cell. File
  // names come from the client's camera, not from us — never let one run.
  // Tab and CR start a formula in some spreadsheet apps as well (OWASP).
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function formatExport(assets: ExportAsset[], format: ExportFormat): string {
  switch (format) {
    case 'lightroom':
      // De-duplicated: a RAW+JPEG pair uploaded to Immich shares one base name.
      return Array.from(new Set(assets.map((a) => baseName(a.fileName)))).join(', ');
    case 'txt':
      return assets.map((a) => a.fileName).join('\n') + (assets.length ? '\n' : '');
    case 'csv': {
      const rows = [['position', 'file_name', 'taken_at']].concat(
        assets.map((a) => [String(a.position), a.fileName, a.takenAt ?? '']),
      );
      return rows.map((row) => row.map(csvField).join(',')).join('\r\n') + '\r\n';
    }
    case 'json':
      return JSON.stringify(assets, null, 2) + '\n';
  }
}

export function exportContentType(format: ExportFormat): string {
  if (format === 'json') return 'application/json; charset=utf-8';
  return format === 'csv' ? 'text/csv; charset=utf-8' : 'text/plain; charset=utf-8';
}

export function exportExtension(format: ExportFormat): string {
  if (format === 'json') return 'json';
  return format === 'csv' ? 'csv' : 'txt';
}

function assetMatchesScope(
  assetId: string,
  scope: ExportScope,
  selectedSet: Set<string>,
  agreedSet: Set<string>,
  needsEditSet: Set<string>,
): boolean {
  switch (scope) {
    case 'selection':
      return selectedSet.has(assetId);
    case 'agreed':
      return agreedSet.has(assetId);
    case 'needs-edit':
      return needsEditSet.has(assetId);
    case 'all':
      return true;
  }
}

/** Filter an album's media assets to `ExportAsset[]` for text/CSV/Lightroom exports. */
export function scopedExportAssets(
  session: ProofSession,
  album: Pick<ImmichAlbum, 'assets'>,
  scope: ExportScope = 'selection',
): ExportAsset[] {
  const media = album.assets.filter((a) => a.type === 'IMAGE' || a.type === 'VIDEO');
  const selectedSet = new Set(session.selection);
  const agreedSet = new Set(agreedAssetIds(session));
  const needsEditSet = new Set(session.needsEdit ?? []);
  const out: ExportAsset[] = [];

  media.forEach((asset, index) => {
    if (!assetMatchesScope(asset.id, scope, selectedSet, agreedSet, needsEditSet)) return;
    const takenAt = asset.localDateTime ?? asset.fileCreatedAt;
    out.push({
      position: index + 1,
      fileName: asset.originalFileName,
      ...(takenAt ? { takenAt } : {}),
    });
  });

  return out;
}

/**
 * Build a structured JSON export for downstream photo book generators and
 * retouching workflows.
 */
export function buildPhotobookExport(
  session: ProofSession,
  album: Pick<ImmichAlbum, 'id' | 'albumName' | 'assets'>,
  clusters: readonly ServerProofCluster[],
  scope: ExportScope = 'selection',
  sourceByAssetId?: ReadonlyMap<string, string>,
): PhotobookExportPayload {
  const media: ImmichAsset[] = album.assets.filter((a) => a.type === 'IMAGE' || a.type === 'VIDEO');
  const selectedSet = new Set(session.selection);
  const agreedSet = new Set(agreedAssetIds(session));
  const needsEditSet = new Set(session.needsEdit ?? []);

  const clusterByAssetId = new Map<string, { id: string; label: string }>();
  for (const cluster of clusters) {
    const label = cluster.label || (cluster.kind === 'unlocated' ? 'No location' : cluster.id);
    for (const id of cluster.assetIds) {
      clusterByAssetId.set(id, { id: cluster.id, label });
    }
  }

  let selectedInAlbum = 0;
  let agreedInAlbum = 0;
  let needsEditInAlbum = 0;
  let commentedInAlbum = 0;

  const exportedAssets: PhotobookExportAsset[] = [];

  media.forEach((asset, index) => {
    const inSelection = selectedSet.has(asset.id);
    const agreed = agreedSet.has(asset.id);
    const needsEdit = needsEditSet.has(asset.id);
    const comments = session.comments?.[asset.id] ?? [];

    if (inSelection) selectedInAlbum += 1;
    if (agreed) agreedInAlbum += 1;
    if (needsEdit) needsEditInAlbum += 1;
    if (comments.length > 0) commentedInAlbum += 1;

    if (!assetMatchesScope(asset.id, scope, selectedSet, agreedSet, needsEditSet)) return;

    const cluster = clusterByAssetId.get(asset.id);
    const takenAt = asset.localDateTime ?? asset.fileCreatedAt;
    const contributor = sourceByAssetId?.get(asset.id);

    exportedAssets.push({
      assetId: asset.id,
      position: index + 1,
      fileName: asset.originalFileName,
      baseName: baseName(asset.originalFileName),
      ...(takenAt ? { takenAt } : {}),
      clusterId: cluster?.id ?? null,
      clusterLabel: cluster?.label ?? null,
      inSelection,
      bookVotes: [...(session.bookVotes?.[asset.id] ?? [])],
      agreed,
      needsEdit,
      comments: comments.map((c) => ({ ...c })),
      ...(contributor ? { contributor } : {}),
    });
  });

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    scope,
    session: {
      id: session.id,
      clientName: session.clientName,
      reviewers: [...(session.reviewers ?? [])],
      submittedAt: session.submittedAt ?? null,
      updatedAt: session.updatedAt ?? null,
    },
    album: {
      id: album.id,
      name: album.albumName,
      totalAssets: media.length,
    },
    summary: {
      selectedCount: selectedInAlbum,
      agreedCount: agreedInAlbum,
      needsEditCount: needsEditInAlbum,
      commentedCount: commentedInAlbum,
      exportedCount: exportedAssets.length,
    },
    clusters: clusters.map((c) => ({
      id: c.id,
      kind: c.kind,
      label: c.label || (c.kind === 'unlocated' ? 'No location' : c.id),
      ...(c.country ? { country: c.country } : {}),
      startDate: c.startDate,
      endDate: c.endDate,
      lat: c.lat,
      lng: c.lng,
      assetCount: c.assetIds.length,
    })),
    assets: exportedAssets,
  };
}
