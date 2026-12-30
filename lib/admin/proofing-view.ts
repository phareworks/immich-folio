/**
 * What the admin panel sees of a proofing session: the stored record plus the
 * album's name and the state, without the Immich lookups repeated per caller.
 */

import { immich, type ImmichAlbum } from '@/lib/immich';
import { imageUrl } from '@/lib/urls';
import {
  agreedAssetIds,
  downloadsRemaining,
  isSubmitAllowed,
  sessionState,
  type ProofClusteringMode,
  type ProofComment,
  type ProofSession,
  type ProofSessionMode,
  type ProofState,
} from '@/lib/proofSessions';

export interface AdminContributorAlbum {
  albumId: string;
  albumName: string | null;
  label: string;
  canUpload: boolean;
}

export interface AdminProofSession {
  id: string;
  clientName: string;
  mode: ProofSessionMode;
  albumId: string;
  /** Null when Immich no longer has the album (or cannot be reached). */
  albumName: string | null;
  albumAssetCount: number | null;
  contributorAlbums: AdminContributorAlbum[];
  /** Relative path of the client link. */
  link: string;
  createdAt: string;
  expiresOn: string | null;
  download: ProofSession['download'];
  downloadLimit: number | null;
  downloadsUsed: number;
  downloadsRemaining: number | null;
  selected: number;
  reviewers: string[];
  allowOpenGuests: boolean;
  allowSubmit: boolean;
  hasPassword: boolean;
  clustering: ProofClusteringMode;
  agreedCount: number;
  needsEditCount: number;
  commentCount: number;
  updatedAt: string | null;
  submittedAt: string | null;
  state: ProofState;
}

export interface AdminProofPick {
  assetId: string;
  position: number;
  fileName: string;
  thumbUrl: string;
  takenAt?: string;
  inSelection: boolean;
  bookVotes: string[];
  agreed: boolean;
  needsEdit: boolean;
  comments: ProofComment[];
}

/** Load each album once, tolerating ones that are gone or unreachable. */
export async function loadAlbums(ids: string[]): Promise<Map<string, ImmichAlbum | null>> {
  const unique = Array.from(new Set(ids));
  const albums = await Promise.all(
    unique.map((id) => immich.getProofingAlbum(id).catch(() => null)),
  );
  return new Map(unique.map((id, i) => [id, albums[i]]));
}

export function toAdminSession(
  session: ProofSession,
  albumOrMap: ImmichAlbum | Map<string, ImmichAlbum | null> | null,
): AdminProofSession {
  const resolveAlbum = (id: string): ImmichAlbum | null => {
    if (!albumOrMap) return null;
    if (albumOrMap instanceof Map) return albumOrMap.get(id) ?? null;
    return id === albumOrMap.id ? albumOrMap : null;
  };
  const primaryAlbum = resolveAlbum(session.albumId);

  let albumAssetCount: number | null = primaryAlbum ? primaryAlbum.assets.length : null;
  const contributors = session.contributorAlbums ?? [];
  if (primaryAlbum && contributors.length > 0 && albumOrMap instanceof Map) {
    const seen = new Set(primaryAlbum.assets.map((a) => a.id));
    for (const c of contributors) {
      const extra = resolveAlbum(c.albumId);
      if (!extra) continue;
      for (const a of extra.assets) seen.add(a.id);
    }
    albumAssetCount = seen.size;
  }

  const commentCount = Object.values(session.comments ?? {}).reduce(
    (sum, list) => sum + list.length,
    0,
  );
  return {
    id: session.id,
    clientName: session.clientName,
    mode: session.mode ?? 'proofing',
    albumId: session.albumId,
    albumName: primaryAlbum?.albumName ?? null,
    albumAssetCount,
    contributorAlbums: contributors.map((c) => ({
      albumId: c.albumId,
      albumName: resolveAlbum(c.albumId)?.albumName ?? null,
      label: c.label,
      canUpload: Boolean(c.shareKey || c.shareSlug),
    })),
    link: `/proof/${session.token}`,
    createdAt: session.createdAt,
    expiresOn: session.expiresOn ?? null,
    download: session.download,
    downloadLimit: session.downloadLimit ?? null,
    downloadsUsed: session.downloadsUsed,
    downloadsRemaining: downloadsRemaining(session),
    selected: session.selection.length,
    reviewers: session.reviewers ?? [],
    allowOpenGuests: Boolean(session.allowOpenGuests),
    allowSubmit: isSubmitAllowed(session),
    hasPassword: Boolean(session.passwordHash),
    clustering: session.clustering ?? 'auto',
    agreedCount: agreedAssetIds(session).length,
    needsEditCount: session.needsEdit?.length ?? 0,
    commentCount,
    updatedAt: session.updatedAt ?? null,
    submittedAt: session.submittedAt ?? null,
    state: sessionState(session),
  };
}

/**
 * The curated photos (selected, flagged for editing, or commented) in album
 * order, with what the admin preview needs.
 */
export function picksFor(session: ProofSession, album: ImmichAlbum | null): AdminProofPick[] {
  if (!album) return [];
  const chosen = new Set(session.selection);
  const agreed = new Set(agreedAssetIds(session));
  const needsEdit = new Set(session.needsEdit ?? []);
  const media = album.assets.filter((a) => a.type === 'IMAGE' || a.type === 'VIDEO');
  const picks: AdminProofPick[] = [];
  media.forEach((asset, index) => {
    const inSelection = chosen.has(asset.id);
    const isNeedsEdit = needsEdit.has(asset.id);
    const comments = session.comments?.[asset.id] ?? [];
    if (!inSelection && !isNeedsEdit && comments.length === 0) return;

    picks.push({
      assetId: asset.id,
      position: index + 1,
      fileName: asset.originalFileName,
      thumbUrl: imageUrl(asset, 'thumbnail'),
      ...(asset.localDateTime || asset.fileCreatedAt
        ? { takenAt: asset.localDateTime ?? asset.fileCreatedAt }
        : {}),
      inSelection,
      bookVotes: [...(session.bookVotes?.[asset.id] ?? [])],
      agreed: agreed.has(asset.id),
      needsEdit: isNeedsEdit,
      comments: comments.map((c) => ({ ...c })),
    });
  });
  return picks;
}
