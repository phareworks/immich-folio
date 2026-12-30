/**
 * A client proofing link: /proof/<token>.
 *
 * Supports lightweight collaborative reviewer auth, visual travel/time
 * clustering for large galleries (2,000+ photos), per-asset photo-book votes,
 * needs-editing flags, and comments.
 *
 * Kept out of search engines and the sitemap: the URL is the credential.
 */

import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { immich } from '@/lib/immich';
import { getProofReviewer } from '@/lib/auth';
import { getConfig, hasExifPanelContent } from '@/lib/config';
import { encodeAssetId } from '@/lib/tokens';
import { getServerDictionary } from '@/lib/i18n/server';
import {
  buildClientProofSnapshot,
  downloadsRemaining,
  findSessionByToken,
  isCollaborative,
  isExpired,
  isProofZoomAllowed,
  isSubmitAllowed,
  requiresProofGate,
  uploadTargetsForSession,
} from '@/lib/proofSessions';
import {
  clusterProofAssets,
  proofCaptureIso,
  shouldDefaultToClusters,
  type ClientProofCluster,
} from '@/lib/proofClustering';
import { proofAssetSignature } from '@/lib/proofAssetSignature';
import { assetPlaceholder, imageUrl } from '@/lib/urls';
import { toPhotoItems } from '../../[...path]/photoItems';
import { ProofReviewerGate } from './ProofReviewerGate';
import { ProofClusterWorkspace } from './ProofClusterWorkspace';
import '../proof.css';

export const dynamic = 'force-dynamic';

interface ProofPageProps {
  params: Promise<{ token: string }>;
}

export async function generateMetadata({ params }: ProofPageProps): Promise<Metadata> {
  const { token } = await params;
  const session = await findSessionByToken(token);
  const t = getServerDictionary();
  return {
    // An expired link names nobody, not even in the tab title — but the tab
    // says the same as the page, rather than "not found" over "expired".
    title: !session
      ? t.error.notFoundTitle
      : isExpired(session)
        ? t.proofSession.expiredTitle
        : t.proofSession.greeting(session.clientName),
    robots: { index: false, follow: false },
    // Never let the link travel as a Referer, not even to our own font host.
    referrer: 'no-referrer',
  };
}

export default async function ProofPage({ params }: ProofPageProps) {
  const { token } = await params;
  const session = await findSessionByToken(token);
  if (!session) notFound();

  const t = getServerDictionary();

  if (isExpired(session)) {
    return (
      <div className="empty-state empty-state--proof-expired">
        <div
          className="empty-state__visual empty-state__visual--proof-expired"
          aria-hidden="true"
        />
        <h1 className="empty-state__title">{t.proofSession.expiredTitle}</h1>
        <p className="empty-state__text">{t.proofSession.expiredText}</p>
      </div>
    );
  }

  const config = getConfig();
  const cookieStore = await cookies();
  const activeReviewer = getProofReviewer(session, (name) => cookieStore.get(name)?.value);
  if (!activeReviewer && requiresProofGate(session)) {
    return (
      <ProofReviewerGate
        token={session.token}
        clientName={session.clientName}
        mode={session.mode ?? 'proofing'}
        reviewers={session.reviewers ?? []}
        hasPassword={Boolean(session.passwordHash)}
        allowOpenGuests={Boolean(session.allowOpenGuests)}
        hasUploads={
          config.proofing.allowGuestUploads && uploadTargetsForSession(session).length > 0
        }
      />
    );
  }

  const merged = await immich.getProofingSessionAlbum(session);
  if (!merged) notFound();
  const album = merged.album;
  const media = album.assets.filter((a) => a.type === 'IMAGE' || a.type === 'VIDEO');
  const allowZoom = isProofZoomAllowed(session, config.zoom);
  const images = toPhotoItems(
    media,
    config.exif.onHover && config.exif.camera,
    config.exif.caption,
    undefined,
    undefined,
    allowZoom ? session.token : undefined,
    true,
  ).map((item, i) => {
    const contributor =
      session.uploadedBy?.[media[i].id] ?? merged.sourceByAssetId.get(media[i].id);
    const uploadedAt = session.uploadedAt?.[media[i].id] ?? media[i].createdAt;
    const takenAt = proofCaptureIso(media[i]);
    const downloadUrl =
      session.download === 'album' && downloadsRemaining(session) !== 0
        ? `/api/proof/${encodeURIComponent(session.token)}/download/${encodeURIComponent(item.id)}`
        : undefined;
    return {
      ...item,
      thumbUrl: imageUrl(media[i], 'thumbnail', { private: true }),
      ...(contributor ? { contributor } : {}),
      ...(uploadedAt ? { uploadedAt } : {}),
      ...(takenAt ? { takenAt } : {}),
      ...(downloadUrl ? { downloadUrl } : {}),
    };
  });

  const locationPrecision = config.albumSettings[session.albumId]?.locationPrecision ?? 'exact';
  const serverClusters = clusterProofAssets(media, { locationPrecision });

  const assetById = new Map(media.map((a) => [a.id, a]));
  const tokenById = new Map(media.map((a, i) => [a.id, images[i].id]));
  const tokenOf = (id: string) => tokenById.get(id) ?? encodeAssetId(id);

  const clientClusters: ClientProofCluster[] = serverClusters.map((c) => {
    const coverAsset = c.coverAssetId ? assetById.get(c.coverAssetId) : undefined;
    const ph = coverAsset ? assetPlaceholder(coverAsset) : undefined;
    return {
      id: c.id,
      kind: c.kind,
      label: c.label,
      ...(c.country ? { country: c.country } : {}),
      startDate: c.startDate,
      endDate: c.endDate,
      lat: c.lat,
      lng: c.lng,
      coverThumbUrl: coverAsset ? imageUrl(coverAsset, 'preview', { private: true }) : null,
      ...(ph ? { coverBlurDataURL: ph.blurDataURL, coverDominantColor: ph.dominantColor } : {}),
      assetCount: c.assetIds.length,
      assetTokens: c.assetIds.map((id) => tokenById.get(id)!).filter(Boolean),
      subGroups: c.subGroups.map((g) => ({
        id: g.id,
        date: g.date,
        dayPart: g.dayPart,
        assetTokens: g.assetIds.map((id) => tokenById.get(id)!).filter(Boolean),
      })),
    };
  });

  const snapshot = buildClientProofSnapshot(session, media, tokenOf);
  const clusteringMode = session.clustering ?? 'auto';
  const defaultToClusters = shouldDefaultToClusters(serverClusters, media.length, clusteringMode);
  const showClusteringControls = clusteringMode !== 'off' && clientClusters.length > 0;

  const validUntil = session.expiresOn
    ? new Date(`${session.expiresOn}T12:00:00`).toLocaleDateString(t.dateLocale, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : null;

  return (
    <ProofClusterWorkspace
      albumName={album.albumName}
      albumDescription={album.description || undefined}
      images={images}
      clusters={clientClusters}
      defaultToClusters={defaultToClusters}
      showClusteringControls={showClusteringControls}
      clientName={session.clientName}
      validUntil={validUntil}
      watermark={config.watermark}
      showExifPanel={hasExifPanelContent(config.exif)}
      assetSignature={proofAssetSignature(media.map((a) => a.id))}
      proofSession={{
        token: session.token,
        selected: snapshot.selection,
        submitted: snapshot.submitted,
        download: session.download,
        downloadsRemaining: downloadsRemaining(session),
        useAtomic: true,
        mode: session.mode ?? 'proofing',
        collaborative: isCollaborative(session),
        allowOpenGuests: Boolean(session.allowOpenGuests),
        allowSubmit: isSubmitAllowed(session),
        reviewers: session.reviewers ?? [],
        activeReviewer: activeReviewer ?? session.clientName,
        bookVotes: snapshot.bookVotes,
        needsEdit: snapshot.needsEdit,
        comments: snapshot.comments,
        revision: snapshot.revision,
        uploadTargets: config.proofing.allowGuestUploads ? snapshot.uploadTargets : [],
      }}
    />
  );
}
