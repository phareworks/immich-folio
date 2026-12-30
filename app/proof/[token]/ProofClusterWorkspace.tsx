'use client';

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import type { PhotoItem } from '@/app/[...path]/PhotoGrid';
import { useDictionary } from '@/components/I18nProvider';
import {
  IconArrowDown,
  IconArrowUp,
  IconBook,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronUp,
  IconDownload,
  IconGrid,
  IconMessageSquare,
  IconMoreHorizontal,
  IconPencil,
  IconUpload,
  IconUsers,
  IconX,
} from '@/components/Icons';
import type { LightboxWatermark } from '@/components/Lightbox';
import {
  ProofingProvider,
  useProofing,
  type ProofFilterMode,
  type ProofSessionInit,
} from '@/components/ProofingContext';
import { ProofSessionControls } from '@/components/ProofSessionControls';
import type { ClientProofCluster, DayPart } from '@/lib/proofClustering';
import { buildPhotoQuery, parsePhotoQuery } from '@/lib/photoHash';
import {
  MAX_WEB_SHARE_FILES,
  fetchDownloadBatch,
  shareFilesToPhotos,
  supportsNativeFileShare,
} from '@/lib/savePhotos';
import { ProofUploadDrawer, type ProofUploadSummary } from './ProofUploadDrawer';

const Lightbox = dynamic(
  () => import('@/components/Lightbox').then((m) => ({ default: m.Lightbox })),
  { ssr: false },
);

const FLAT_PAGE_SIZE = 80;
const DAY_CHUNK_SIZE = 48;
const LONG_PRESS_MS = 450;
const LONG_PRESS_MOVE_PX = 10;
const SAVED_LIMIT = 4000;
const GALLERY_CHECK_INTERVAL_MS = 60_000;
const GALLERY_CHECK_MIN_GAP_MS = 20_000;
const UNDATED_DAY = '__undated__';
const EMPTY_VOTERS: readonly string[] = [];
const subscribeNothing = () => () => {};
const getCanSaveToPhotos = (): boolean =>
  supportsNativeFileShare() &&
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches;

interface ProofClusterWorkspaceProps {
  albumName: string;
  albumDescription?: string;
  images: PhotoItem[];
  clusters: ClientProofCluster[];
  defaultToClusters: boolean;
  showClusteringControls: boolean;
  proofSession: ProofSessionInit;
  clientName: string;
  validUntil: string | null;
  watermark?: LightboxWatermark;
  showExifPanel: boolean;
  /** Fingerprint of the rendered asset set; enables the "new photos" hint in collect mode. */
  assetSignature?: string;
}

/** Capture day (YYYY-MM-DD) of a photo, or UNDATED_DAY. */
function flatDayKey(item: PhotoItem): string {
  const day = item.takenAt?.slice(0, 10);
  return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : UNDATED_DAY;
}

/** Split an already date-sorted list into contiguous day sections, keeping the global index. */
function buildFlatSections(items: readonly PhotoItem[]) {
  const sections: { key: string; items: { item: PhotoItem; idx: number }[] }[] = [];
  items.forEach((item, idx) => {
    const key = flatDayKey(item);
    const last = sections[sections.length - 1];
    if (last && last.key === key) last.items.push({ item, idx });
    else sections.push({ key, items: [{ item, idx }] });
  });
  return sections;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.trim().slice(0, 2).toUpperCase();
}

function formatDateSpan(start: string | null, end: string | null, dateLocale: string): string {
  if (!start) return '';
  const fmt = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString(dateLocale, {
      month: 'short',
      day: 'numeric',
    });
  if (!end || start === end) return fmt(start);
  return `${fmt(start)} – ${fmt(end)}`;
}

function formatDayHeading(
  date: string | null,
  dayPart: DayPart,
  dateLocale: string,
  labels: {
    undated: string;
    dayPartMorning: string;
    dayPartAfternoon: string;
    dayPartEvening: string;
  },
): string {
  const dayText = date
    ? new Date(`${date}T12:00:00`).toLocaleDateString(dateLocale, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : labels.undated;
  if (dayPart === 'morning') return `${dayText} · ${labels.dayPartMorning}`;
  if (dayPart === 'afternoon') return `${dayText} · ${labels.dayPartAfternoon}`;
  if (dayPart === 'evening') return `${dayText} · ${labels.dayPartEvening}`;
  return dayText;
}

interface ProofTileProps {
  asset: PhotoItem;
  indexLabel: number;
  lightboxIndex: number;
  hasVote: boolean;
  voters: readonly string[];
  reviewerCount: number;
  collaborative: boolean;
  agreed: boolean;
  needsEdit: boolean;
  commentCount: number;
  submitted: boolean;
  showVoteBtn: boolean;
  hideCurationBadges?: boolean;
  isNew?: boolean;
  selectMode?: boolean;
  isSaveSelected?: boolean;
  /** Device-local "already saved" marker (collect mode). */
  isSaved?: boolean;
  onOpenAsset: (assetId: string) => void;
  onToggleVote: (assetId: string) => void;
  onToggleSaveSelect?: (assetId: string) => void;
  /** Long-press handler; set only while long-press can start multi-select. */
  onLongPress?: (assetId: string) => void;
}

const ProofTile = memo(function ProofTile({
  asset,
  indexLabel,
  lightboxIndex,
  hasVote,
  voters,
  reviewerCount,
  collaborative,
  agreed,
  needsEdit,
  commentCount,
  submitted,
  showVoteBtn,
  hideCurationBadges = false,
  isNew = false,
  selectMode = false,
  isSaveSelected = false,
  isSaved = false,
  onOpenAsset,
  onToggleVote,
  onToggleSaveSelect,
  onLongPress,
}: ProofTileProps) {
  const t = useDictionary();
  const p = t.proofSession;
  const pressRef = useRef<{ timer: number | null; x: number; y: number; fired: boolean }>({
    timer: null,
    x: 0,
    y: 0,
    fired: false,
  });
  const cancelPress = useCallback(() => {
    const press = pressRef.current;
    if (press.timer !== null) {
      window.clearTimeout(press.timer);
      press.timer = null;
    }
  }, []);
  useEffect(() => cancelPress, [cancelPress]);

  return (
    <div className={`proof-tile${isSaveSelected ? ' proof-tile--save-selected' : ''}`}>
      <button
        type="button"
        className="proof-tile__trigger"
        data-lightbox-index={lightboxIndex}
        onPointerDown={(e) => {
          const press = pressRef.current;
          press.fired = false;
          cancelPress();
          if (
            !onLongPress ||
            e.isPrimary === false ||
            (e.pointerType === 'mouse' && e.button !== 0)
          ) {
            return;
          }
          press.x = e.clientX;
          press.y = e.clientY;
          press.timer = window.setTimeout(() => {
            press.timer = null;
            press.fired = true;
            if (typeof navigator.vibrate === 'function') navigator.vibrate(10);
            onLongPress(asset.id);
          }, LONG_PRESS_MS);
        }}
        onPointerMove={(e) => {
          const press = pressRef.current;
          if (
            press.timer !== null &&
            Math.hypot(e.clientX - press.x, e.clientY - press.y) > LONG_PRESS_MOVE_PX
          ) {
            cancelPress();
          }
        }}
        onPointerUp={cancelPress}
        onPointerCancel={cancelPress}
        onPointerLeave={cancelPress}
        onContextMenu={onLongPress ? (e) => e.preventDefault() : undefined}
        onClick={() => {
          if (pressRef.current.fired) {
            // The long-press already started multi-select with this photo.
            pressRef.current.fired = false;
            return;
          }
          if (selectMode && onToggleSaveSelect) {
            onToggleSaveSelect(asset.id);
          } else {
            onOpenAsset(asset.id);
          }
        }}
        aria-label={t.lightbox.openPhoto(indexLabel)}
        aria-pressed={selectMode ? isSaveSelected : undefined}
        aria-haspopup={selectMode ? undefined : 'dialog'}
      >
        <div
          className="proof-tile__media"
          style={asset.dominantColor ? { backgroundColor: asset.dominantColor } : undefined}
        >
          <Image
            src={asset.thumbUrl}
            alt={asset.caption ?? ''}
            fill
            loading="lazy"
            sizes="(max-width: 640px) 34vw, 220px"
            style={{ objectFit: 'cover' }}
            {...(asset.blurDataURL
              ? { placeholder: 'blur' as const, blurDataURL: asset.blurDataURL }
              : {})}
          />
        </div>
        {asset.type === 'video' && (
          <div className="photo-grid__item-play" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="currentColor">
              <circle cx="12" cy="12" r="12" fillOpacity="0.55" />
              <polygon points="10,8 10,16 17,12" fill="white" />
            </svg>
          </div>
        )}
      </button>

      {(selectMode || isNew || isSaved || !hideCurationBadges || showVoteBtn) && (
        <div className="proof-tile__overlay-top">
          <div className="proof-tile__badges">
            {isNew && (
              <span className="proof-tile__badge proof-tile__badge--new">{p.newUploadsBadge}</span>
            )}
            {isSaved && !isSaveSelected && (
              <span className="proof-tile__badge proof-tile__badge--saved" title={p.savedBadge}>
                <IconCheck size={11} aria-hidden="true" />
                <span className="sr-only">{p.savedBadge}</span>
              </span>
            )}
            {!hideCurationBadges &&
              (agreed ? (
                <span
                  className="proof-tile__badge proof-tile__badge--agreed"
                  title={reviewerCount === 2 ? p.filterAgreed : p.filterAllAgreed}
                >
                  <IconCheck size={11} aria-hidden="true" />
                  <span className="sr-only">
                    {reviewerCount === 2 ? p.filterAgreed : p.filterAllAgreed}:{' '}
                  </span>
                  {voters.length}/{reviewerCount}
                </span>
              ) : collaborative && voters.length >= 2 ? (
                <span
                  className="proof-tile__badge proof-tile__badge--popular"
                  title={p.filterPopular}
                >
                  <IconUsers size={11} aria-hidden="true" />
                  <span className="sr-only">{p.filterPopular}: </span>
                  {voters.length}
                </span>
              ) : null)}
            {!hideCurationBadges && needsEdit && (
              <span className="proof-tile__badge proof-tile__badge--edit" title={p.needsEditShort}>
                <IconPencil size={11} aria-hidden="true" />
                <span className="sr-only">{p.filterNeedsEdit}</span>
              </span>
            )}
            {!hideCurationBadges && commentCount > 0 && (
              <span className="proof-tile__badge" title={p.commentsTitle}>
                <IconMessageSquare size={11} aria-hidden="true" />
                <span className="sr-only">{p.commentsTitle}: </span>
                {commentCount}
              </span>
            )}
          </div>

          {selectMode ? (
            <span
              className={`proof-tile__select-check${
                isSaveSelected ? ' proof-tile__select-check--checked' : ''
              }`}
              aria-hidden="true"
            >
              {isSaveSelected && <IconCheck size={14} />}
            </span>
          ) : (
            showVoteBtn && (
              <button
                type="button"
                className="proof-tile__vote-btn"
                aria-pressed={hasVote}
                disabled={submitted}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleVote(asset.id);
                }}
                aria-label={p.bookVoteToggle}
                title={p.bookVoteToggle}
              >
                <IconBook size={16} aria-hidden="true" />
              </button>
            )
          )}
        </div>
      )}

      {!hideCurationBadges && collaborative && voters.length > 0 && (
        <div className="proof-tile__voters">
          <span className="sr-only">{p.votedBy(voters.join(', '))}</span>
          {voters.slice(0, 3).map((name) => (
            <span key={name} className="proof-tile__voter-dot" title={name} aria-hidden="true">
              {initials(name)}
            </span>
          ))}
          {voters.length > 3 && (
            <span
              className="proof-tile__voter-dot proof-tile__voter-dot--more"
              title={voters.slice(3).join(', ')}
              aria-hidden="true"
            >
              +{voters.length - 3}
            </span>
          )}
        </div>
      )}

      {asset.contributor && (
        <span className="proof-tile__contributor" title={p.uploadedBy(asset.contributor)}>
          <IconUpload size={10} aria-hidden="true" />
          <span className="proof-tile__contributor-name">{asset.contributor}</span>
        </span>
      )}
    </div>
  );
});

type ProofSessionContextValue = NonNullable<ReturnType<typeof useProofing>>['session'];

function DayPhotoGrid({
  items,
  lightboxOffset,
  eager,
  session,
  isCollect,
  newAssetIds,
  selectMode,
  selectedForSave,
  savedIds,
  onOpenAsset,
  onToggleVote,
  onToggleSaveSelect,
  onLongPress,
}: {
  items: { item: PhotoItem; position: number }[];
  lightboxOffset: number;
  eager: boolean;
  session: ProofSessionContextValue | undefined;
  isCollect: boolean;
  newAssetIds: Set<string>;
  selectMode: boolean;
  selectedForSave: Set<string>;
  savedIds: Set<string>;
  onOpenAsset: (assetId: string) => void;
  onToggleVote: (assetId: string) => void;
  onToggleSaveSelect: (assetId: string) => void;
  onLongPress?: (assetId: string) => void;
}) {
  const [visibleCount, setVisibleCount] = useState(() =>
    eager ? Math.min(DAY_CHUNK_SIZE, items.length) : 0,
  );
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const effectiveCount = Math.min(items.length, Math.max(visibleCount, eager ? DAY_CHUNK_SIZE : 0));

  useEffect(() => {
    if (effectiveCount >= items.length) return;
    if (typeof IntersectionObserver === 'undefined') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- non-observer fallback
      setVisibleCount(items.length);
      return;
    }
    const node = sentinelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) =>
            Math.min(items.length, Math.max(prev, effectiveCount) + DAY_CHUNK_SIZE),
          );
        }
      },
      { rootMargin: '600px 0px 800px 0px', threshold: 0 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [effectiveCount, items.length]);

  if (effectiveCount === 0) {
    return (
      <div
        ref={sentinelRef}
        className="proof-day-placeholder"
        style={{ minHeight: Math.min(Math.max(Math.ceil(items.length / 4) * 140, 180), 420) }}
        aria-hidden="true"
      />
    );
  }

  return (
    <>
      <div className="proof-photo-grid">
        {items.slice(0, effectiveCount).map(({ item, position }, idx) => (
          <ProofTile
            key={item.id}
            asset={item}
            indexLabel={position}
            lightboxIndex={lightboxOffset + idx}
            hasVote={session ? session.hasBookVote(item.id) : false}
            voters={session ? (session.bookVotes[item.id] ?? EMPTY_VOTERS) : EMPTY_VOTERS}
            reviewerCount={session ? session.reviewers.length : 0}
            collaborative={session ? session.collaborative : false}
            agreed={session ? session.isAgreed(item.id) : false}
            needsEdit={session ? session.isNeedsEdit(item.id) : false}
            commentCount={session ? session.getComments(item.id).length : 0}
            submitted={session ? session.submitted : false}
            showVoteBtn={!isCollect && Boolean(session)}
            hideCurationBadges={isCollect}
            isNew={newAssetIds.has(item.id)}
            selectMode={selectMode}
            isSaveSelected={selectedForSave.has(item.id)}
            isSaved={isCollect && savedIds.has(item.id)}
            onOpenAsset={onOpenAsset}
            onToggleVote={onToggleVote}
            onToggleSaveSelect={onToggleSaveSelect}
            onLongPress={onLongPress}
          />
        ))}
      </div>
      {effectiveCount < items.length && (
        <div ref={sentinelRef} className="proof-day-sentinel" aria-hidden="true" />
      )}
    </>
  );
}

function ProofClusterWorkspaceInner({
  albumName,
  albumDescription,
  images,
  clusters,
  defaultToClusters,
  showClusteringControls,
  clientName,
  validUntil,
  watermark,
  showExifPanel,
  assetSignature,
}: Omit<ProofClusterWorkspaceProps, 'proofSession'>) {
  const t = useDictionary();
  const p = t.proofSession;
  const proofing = useProofing();
  const session = proofing?.session;
  const isCollect = session?.mode === 'collect';
  const router = useRouter();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<ProofUploadSummary | null>(null);
  const [isRefreshingUpload, startRefreshTransition] = useTransition();
  const [downloadingAll, setDownloadingAll] = useState(false);
  const downloadCooldownRef = useRef<number | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedForSave, setSelectedForSave] = useState<Set<string>>(() => new Set());
  const [savingBatchProgress, setSavingBatchProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [readyShareFiles, setReadyShareFiles] = useState<File[] | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const saveAbortRef = useRef<AbortController | null>(null);
  const canSaveToPhotos = useSyncExternalStore(subscribeNothing, getCanSaveToPhotos, () => false);
  const canSelectForSave =
    isCollect &&
    Boolean(session) &&
    session?.download === 'album' &&
    images.length > 0 &&
    (session.downloadsRemaining === null || session.downloadsRemaining > 0);
  useEffect(() => {
    return () => {
      if (downloadCooldownRef.current !== null) window.clearTimeout(downloadCooldownRef.current);
      saveAbortRef.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!moreMenuRef.current?.contains(e.target as Node)) setMoreMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

  // Device-local "already saved" markers (collect mode only, never sent to the server).
  const sessionKey = session?.token ?? 'default';
  const savedStorageKey = `immich-folio:proof-saved:${sessionKey}`;
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set());
  const readyShareIdsRef = useRef<string[]>([]);
  const savedLoadedRef = useRef(false);
  useEffect(() => {
    if (!isCollect || savedLoadedRef.current) return;
    savedLoadedRef.current = true;
    try {
      const raw = window.localStorage.getItem(savedStorageKey);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      const ids = parsed.filter((entry): entry is string => typeof entry === 'string');
      if (ids.length > 0) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate device-local saved markers
        setSavedIds(new Set(ids));
      }
    } catch {
      // Ignore storage errors (private browsing / malformed entry)
    }
  }, [isCollect, savedStorageKey]);
  const markSaved = useCallback(
    (ids: Iterable<string>) => {
      if (!isCollect) return;
      setSavedIds((prev) => {
        let next: Set<string> | null = null;
        for (const id of ids) {
          if (prev.has(id)) continue;
          next ??= new Set(prev);
          next.add(id);
        }
        if (!next) return prev;
        try {
          window.localStorage.setItem(
            savedStorageKey,
            JSON.stringify(Array.from(next).slice(-SAVED_LIMIT)),
          );
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    [isCollect, savedStorageKey],
  );
  const markSavedOne = useCallback((assetId: string) => markSaved([assetId]), [markSaved]);
  const exitSelectMode = useCallback(() => {
    saveAbortRef.current?.abort();
    saveAbortRef.current = null;
    setSelectMode(false);
    setSelectedForSave(new Set());
    setSavingBatchProgress(null);
    setReadyShareFiles(null);
    setSaveError(null);
    setMoreMenuOpen(false);
  }, []);
  const toggleSaveSelection = useCallback((assetId: string) => {
    setSelectedForSave((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
    setReadyShareFiles(null);
    setSaveError(null);
  }, []);
  const handleLongPressSelect = useCallback((assetId: string) => {
    setMoreMenuOpen(false);
    setSelectMode(true);
    setSelectedForSave(new Set([assetId]));
    setReadyShareFiles(null);
    setSaveError(null);
  }, []);
  const toggleDaySelection = useCallback((tokens: string[]) => {
    setSelectedForSave((prev) => {
      const next = new Set(prev);
      const allSelected = tokens.length > 0 && tokens.every((tok) => next.has(tok));
      if (allSelected) {
        for (const tok of tokens) next.delete(tok);
      } else {
        for (const tok of tokens) next.add(tok);
      }
      return next;
    });
    setReadyShareFiles(null);
    setSaveError(null);
  }, []);
  const submitSelectedZip = useCallback(() => {
    if (!session || downloadingAll || selectedForSave.size === 0) return;
    setDownloadingAll(true);
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = session.archiveUrl;
    form.style.display = 'none';
    for (const tok of selectedForSave) {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = 'assets';
      input.value = tok;
      form.appendChild(input);
    }
    document.body.appendChild(form);
    form.submit();
    markSaved(selectedForSave);
    window.setTimeout(() => form.remove(), 1000);
    if (downloadCooldownRef.current !== null) window.clearTimeout(downloadCooldownRef.current);
    downloadCooldownRef.current = window.setTimeout(() => {
      downloadCooldownRef.current = null;
      setDownloadingAll(false);
      void session.refreshSession();
    }, 4500);
  }, [session, downloadingAll, selectedForSave, markSaved]);
  const startDownloadAll = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (!session || downloadingAll) {
        e.preventDefault();
        return;
      }
      setDownloadingAll(true);
      markSaved(images.map((img) => img.id));
      if (downloadCooldownRef.current !== null) window.clearTimeout(downloadCooldownRef.current);
      downloadCooldownRef.current = window.setTimeout(() => {
        downloadCooldownRef.current = null;
        setDownloadingAll(false);
        void session.refreshSession();
      }, 4500);
    },
    [session, downloadingAll, markSaved, images],
  );
  const guideStorageKey = `immich-folio:proof-guide-dismissed:${session?.token ?? 'default'}`;
  const [guideOpen, setGuideOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(guideStorageKey) !== '1';
    } catch {
      return true;
    }
  });
  const dismissGuide = useCallback(() => {
    setGuideOpen(false);
    try {
      window.localStorage.setItem(guideStorageKey, '1');
    } catch {
      // Ignore storage errors (private browsing)
    }
  }, [guideStorageKey]);
  const toggleGuide = useCallback(() => {
    setGuideOpen((prev) => !prev);
  }, []);

  const assetById = useMemo(() => {
    const map = new Map<string, { item: PhotoItem; position: number }>();
    images.forEach((item, idx) => map.set(item.id, { item, position: idx + 1 }));
    return map;
  }, [images]);

  const handleSaveBatchToPhotos = useCallback(() => {
    if (readyShareFiles && readyShareFiles.length > 0) {
      const files = readyShareFiles;
      const readyIds = readyShareIdsRef.current;
      setReadyShareFiles(null);
      void shareFilesToPhotos(files).then((result) => {
        if (result === 'unsupported') setSaveError(p.saveToPhotosError);
        else if (result === 'shared') markSaved(readyIds);
      });
      return;
    }
    if (
      savingBatchProgress ||
      selectedForSave.size === 0 ||
      selectedForSave.size > MAX_WEB_SHARE_FILES
    ) {
      return;
    }
    const items = Array.from(selectedForSave)
      .map((tok, idx) => {
        const entry = assetById.get(tok);
        if (!entry?.item.downloadUrl) return null;
        return {
          tok,
          url: entry.item.downloadUrl,
          fallbackName: `photo-${idx + 1}.${entry.item.type === 'video' ? 'mp4' : 'jpg'}`,
        };
      })
      .filter(
        (entry): entry is { tok: string; url: string; fallbackName: string } => entry !== null,
      );
    if (items.length === 0) return;
    const itemIds = items.map((entry) => entry.tok);

    saveAbortRef.current?.abort();
    const ac = new AbortController();
    saveAbortRef.current = ac;
    setSaveError(null);
    setSavingBatchProgress({ done: 0, total: items.length });

    void fetchDownloadBatch(
      items,
      (done, total) => setSavingBatchProgress({ done, total }),
      ac.signal,
    )
      .then(async (files) => {
        if (ac.signal.aborted) return;
        const result = await shareFilesToPhotos(files);
        if (result === 'gesture-required') {
          readyShareIdsRef.current = itemIds;
          setReadyShareFiles(files);
        } else if (result === 'unsupported') {
          setSaveError(p.saveToPhotosError);
        } else if (result === 'shared') {
          markSaved(itemIds);
        }
      })
      .catch((err) => {
        if ((err as { name?: string } | null)?.name === 'AbortError') return;
        setSaveError(p.saveToPhotosError);
      })
      .finally(() => {
        if (saveAbortRef.current === ac) saveAbortRef.current = null;
        setSavingBatchProgress(null);
      });
  }, [
    readyShareFiles,
    savingBatchProgress,
    selectedForSave,
    assetById,
    p.saveToPhotosError,
    markSaved,
  ]);

  const [viewMode, setViewMode] = useState<'clusters' | 'flat'>(() =>
    defaultToClusters ? 'clusters' : 'flat',
  );
  const [activeStageId, setActiveStageId] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [activatedGroups, setActivatedGroups] = useState<Set<string>>(() => new Set());
  const [activeDayKey, setActiveDayKey] = useState<string | null>(null);
  const dayGroupsRef = useRef<HTMLDivElement | null>(null);
  const lastStageIdRef = useRef<string | null>(null);
  const stageBackBtnRef = useRef<HTMLButtonElement | null>(null);
  const [flatLimit, setFlatLimit] = useState(FLAT_PAGE_SIZE);
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [hideVideos, setHideVideos] = useState(false);
  const [newAssetIds, setNewAssetIds] = useState<Set<string>>(() => new Set());
  const [onlyNew, setOnlyNew] = useState(false);
  const [newBannerDismissed, setNewBannerDismissed] = useState(false);
  const sortStorageKey = `immich-folio:proof-sort:${sessionKey}`;
  const [flatSort, setFlatSort] = useState<'newest' | 'oldest'>(() => {
    if (typeof window === 'undefined') return 'newest';
    try {
      return window.localStorage.getItem(sortStorageKey) === 'oldest' ? 'oldest' : 'newest';
    } catch {
      return 'newest';
    }
  });
  const toggleFlatSort = useCallback(() => {
    const next = flatSort === 'newest' ? 'oldest' : 'newest';
    setFlatSort(next);
    setFlatLimit(FLAT_PAGE_SIZE);
    try {
      window.localStorage.setItem(sortStorageKey, next);
    } catch {
      // Ignore storage errors (private browsing)
    }
  }, [flatSort, sortStorageKey]);

  // "New photos available" hint: compare the rendered asset fingerprint with the
  // server's when the visitor returns to the tab (never reloads on its own).
  const [galleryUpdate, setGalleryUpdate] = useState<{ base: string; added: number } | null>(null);
  const pollToken = session?.token;
  const imageCount = images.length;
  useEffect(() => {
    if (!isCollect || !pollToken || !assetSignature) return;
    let cancelled = false;
    let inFlight = false;
    let lastCheck = Date.now();
    const check = async () => {
      if (cancelled || inFlight || document.visibilityState === 'hidden') return;
      inFlight = true;
      lastCheck = Date.now();
      try {
        const res = await fetch(`/api/proof/${encodeURIComponent(pollToken)}/assets-version`, {
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { count?: unknown; signature?: unknown };
        if (cancelled || typeof data.signature !== 'string') return;
        if (data.signature === assetSignature) {
          setGalleryUpdate(null);
          return;
        }
        const count = typeof data.count === 'number' ? data.count : imageCount;
        setGalleryUpdate({ base: assetSignature, added: Math.max(0, count - imageCount) });
      } catch {
        // Silent retry on the next check
      } finally {
        inFlight = false;
      }
    };
    const interval = window.setInterval(() => void check(), GALLERY_CHECK_INTERVAL_MS);
    const onVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastCheck >= GALLERY_CHECK_MIN_GAP_MS
      ) {
        void check();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isCollect, pollToken, assetSignature, imageCount]);
  const seenStorageKey = `immich-folio:proof-seen:${session?.token ?? 'default'}`;
  const seenInitRef = useRef(false);

  // Snapshot of assets passed into Lightbox when opened, so toggling a vote in
  // `unreviewed` filter does not yank the photo out before tagging `E` or `N`.
  const [lightboxState, setLightboxState] = useState<{
    assets: PhotoItem[];
    index: number;
  } | null>(null);

  const stageName = useCallback(
    (cluster: ClientProofCluster) =>
      cluster.kind === 'unlocated' ? p.noLocationStage : cluster.label || p.unknownPlaceStage,
    [p.noLocationStage, p.unknownPlaceStage],
  );

  const activeStage = useMemo(
    () => (activeStageId ? (clusters.find((c) => c.id === activeStageId) ?? null) : null),
    [clusters, activeStageId],
  );

  const openStage = useCallback(
    (stageId: string) => {
      const target = clusters.find((c) => c.id === stageId);
      if (!target) return;
      lastStageIdRef.current = stageId;
      setViewMode('clusters');
      setActiveStageId(stageId);
      setCollapsedGroups(new Set());
      setActivatedGroups(new Set());
      setActiveDayKey(null);
      setMoreMenuOpen(false);
      const url = new URL(window.location.href);
      url.searchParams.set('stage', stageId);
      url.searchParams.delete('photo');
      window.history.pushState(null, '', url.pathname + url.search);
      window.requestAnimationFrame(() => stageBackBtnRef.current?.focus());
    },
    [clusters],
  );

  const closeStage = useCallback(() => {
    const returnId = activeStageId ?? lastStageIdRef.current;
    setActiveStageId(null);
    setCollapsedGroups(new Set());
    setActivatedGroups(new Set());
    setActiveDayKey(null);
    setMoreMenuOpen(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('stage');
    url.searchParams.delete('photo');
    window.history.pushState(null, '', url.pathname + url.search);
    if (returnId) {
      window.requestAnimationFrame(() => {
        const trigger = Array.from(
          document.querySelectorAll<HTMLButtonElement>('button.proof-stage-card__trigger'),
        ).find((el) => el.dataset.stageId === returnId);
        trigger?.focus();
      });
    }
  }, [activeStageId]);

  // Initial URL deep-link sync (?stage= and ?photo=) + popstate listener.
  const didInitUrl = useRef(false);
  useEffect(() => {
    if (didInitUrl.current) return;
    didInitUrl.current = true;
    const params = new URLSearchParams(window.location.search);
    const stageParam = params.get('stage');
    const photoParam = parsePhotoQuery(window.location.search);

    if (stageParam) {
      const stage = clusters.find((c) => c.id === stageParam);
      if (stage) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- initial URL state hydration
        setViewMode('clusters');
        setActiveStageId(stage.id);
        setCollapsedGroups(new Set());
        setActivatedGroups(new Set());
        setActiveDayKey(null);
      }
    }

    if (photoParam) {
      const idx = images.findIndex((img) => img.id === photoParam);
      if (idx >= 0) {
        setLightboxState({ assets: images, index: idx });
      }
    }

    if (
      params.get('upload') === '1' &&
      session &&
      !session.submitted &&
      session.uploadTargets.length > 0
    ) {
      setUploadOpen(true);
    }
  }, [clusters, images, session]);

  useEffect(() => {
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      const stageParam = params.get('stage');
      if (stageParam && clusters.some((c) => c.id === stageParam)) {
        setViewMode('clusters');
        setActiveStageId(stageParam);
        setCollapsedGroups(new Set());
        setActivatedGroups(new Set());
        setActiveDayKey(null);
      } else {
        setActiveStageId(null);
      }

      const photoParam = parsePhotoQuery(window.location.search);
      if (!photoParam) {
        setLightboxState(null);
      } else {
        const idx = images.findIndex((img) => img.id === photoParam);
        if (idx >= 0) setLightboxState({ assets: images, index: idx });
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [clusters, images]);

  const openLightboxWithList = useCallback((list: PhotoItem[], index: number) => {
    if (index < 0 || index >= list.length) return;
    setLightboxState({ assets: list, index });
    const asset = list[index];
    if (asset) {
      const query = buildPhotoQuery(window.location.search, asset.id);
      window.history.pushState(null, '', window.location.pathname + query);
    }
  }, []);

  const closeLightbox = useCallback(() => {
    setLightboxState(null);
    const query = buildPhotoQuery(window.location.search, null);
    window.history.replaceState(null, '', window.location.pathname + query);
  }, []);

  const syncLightboxUrl = useCallback((assetId: string) => {
    const query = buildPhotoQuery(window.location.search, assetId);
    window.history.replaceState(null, '', window.location.pathname + query);
  }, []);

  const goNext = useCallback(() => {
    setLightboxState((prev) => {
      if (!prev || prev.assets.length === 0) return null;
      const nextIdx = (prev.index + 1) % prev.assets.length;
      syncLightboxUrl(prev.assets[nextIdx].id);
      return { ...prev, index: nextIdx };
    });
  }, [syncLightboxUrl]);

  const goPrev = useCallback(() => {
    setLightboxState((prev) => {
      if (!prev || prev.assets.length === 0) return null;
      const prevIdx = (prev.index - 1 + prev.assets.length) % prev.assets.length;
      syncLightboxUrl(prev.assets[prevIdx].id);
      return { ...prev, index: prevIdx };
    });
  }, [syncLightboxUrl]);

  const jumpTo = useCallback(
    (idx: number) => {
      setLightboxState((prev) => {
        if (!prev || idx < 0 || idx >= prev.assets.length) return prev;
        syncLightboxUrl(prev.assets[idx].id);
        return { ...prev, index: idx };
      });
    },
    [syncLightboxUrl],
  );

  const contributorLabels = useMemo(() => {
    const labels: string[] = [];
    const seen = new Set<string>();
    for (const img of images) {
      if (img.contributor && !seen.has(img.contributor)) {
        seen.add(img.contributor);
        labels.push(img.contributor);
      }
    }
    return labels;
  }, [images]);

  const hasContributors = contributorLabels.length > 0;
  const hasUploadsEnabled = (session?.uploadTargets.length ?? 0) > 0;
  const hasVideos = useMemo(() => images.some((img) => img.type === 'video'), [images]);

  useEffect(() => {
    if (!hasUploadsEnabled && !hasContributors) return;
    if (typeof window === 'undefined') return;
    const currentIds = images.map((img) => img.id);
    if (!seenInitRef.current) {
      seenInitRef.current = true;
      try {
        const raw = window.localStorage.getItem(seenStorageKey);
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const prevSet = new Set(
              parsed.filter((entry): entry is string => typeof entry === 'string'),
            );
            const fresh = currentIds.filter((id) => !prevSet.has(id));
            if (fresh.length > 0) {
              // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate new-since-last-visit IDs from localStorage
              setNewAssetIds(new Set(fresh));
            }
          }
        }
      } catch {
        // Ignore storage errors (private browsing / malformed entry)
      }
    }
    try {
      window.localStorage.setItem(seenStorageKey, JSON.stringify(currentIds.slice(0, 4000)));
    } catch {
      // Ignore storage quota errors
    }
  }, [images, seenStorageKey, hasUploadsEnabled, hasContributors]);

  const newContributorSummary = useMemo(() => {
    if (newAssetIds.size === 0) return '';
    const seen = new Set<string>();
    const names: string[] = [];
    for (const img of images) {
      if (newAssetIds.has(img.id) && img.contributor && !seen.has(img.contributor)) {
        seen.add(img.contributor);
        names.push(img.contributor);
      }
    }
    if (names.length === 0) return '';
    if (names.length <= 3) return names.join(', ');
    return `${names.slice(0, 3).join(', ')} +${names.length - 3}`;
  }, [images, newAssetIds]);
  const activeFilter = session?.filter ?? 'all';
  // "Me" = the name uploads are attributed to (collect mode only).
  const myName = isCollect ? (session?.activeReviewer ?? '').trim().toLowerCase() : '';
  const isMine = useCallback(
    (contrib: string | undefined): boolean =>
      Boolean(myName) && Boolean(contrib) && contrib!.trim().toLowerCase() === myName,
    [myName],
  );
  const activeSourceFilter = useMemo(() => {
    if (sourceFilter === 'all' || sourceFilter === 'primary') return sourceFilter;
    if (sourceFilter === 'others') return myName ? 'others' : 'all';
    if (sourceFilter.startsWith('contributor:')) {
      const label = sourceFilter.slice('contributor:'.length);
      if (contributorLabels.includes(label)) return sourceFilter;
    }
    return 'all';
  }, [sourceFilter, contributorLabels, myName]);

  const matchesSource = useCallback(
    (tok: string, src: string): boolean => {
      if (src === 'all') return true;
      const contrib = assetById.get(tok)?.item.contributor;
      if (src === 'primary') return !contrib;
      if (src === 'others') return !isMine(contrib);
      if (src.startsWith('contributor:')) return contrib === src.slice('contributor:'.length);
      return true;
    },
    [assetById, isMine],
  );

  const matchesMedia = useCallback(
    (tok: string): boolean => !hideVideos || assetById.get(tok)?.item.type !== 'video',
    [hideVideos, assetById],
  );

  // Scoped tokens: inside an active stage, filter counts reflect that stage;
  // otherwise they reflect the entire album.
  const scopeTokens = useMemo(
    () => (activeStage ? activeStage.assetTokens : images.map((img) => img.id)),
    [activeStage, images],
  );

  const mediaScopedTokens = useMemo(
    () => (hideVideos ? scopeTokens.filter((tok) => matchesMedia(tok)) : scopeTokens),
    [scopeTokens, hideVideos, matchesMedia],
  );

  const scopeVideoCount = useMemo(() => {
    let count = 0;
    for (const tok of scopeTokens) {
      if (assetById.get(tok)?.item.type === 'video' && matchesSource(tok, activeSourceFilter)) {
        count += 1;
      }
    }
    return count;
  }, [scopeTokens, assetById, matchesSource, activeSourceFilter]);

  const sourceScopedTokens = useMemo(
    () =>
      mediaScopedTokens.filter(
        (tok) =>
          (activeSourceFilter === 'all' || matchesSource(tok, activeSourceFilter)) &&
          (!onlyNew || newAssetIds.has(tok)),
      ),
    [mediaScopedTokens, activeSourceFilter, matchesSource, onlyNew, newAssetIds],
  );

  const filterCounts = useMemo(() => {
    const counts: Record<ProofFilterMode, number> = {
      all: sourceScopedTokens.length,
      unreviewed: 0,
      book: 0,
      mine: 0,
      suggested: 0,
      agreed: 0,
      popular: 0,
      'needs-edit': 0,
      commented: 0,
    };
    if (!session) return counts;
    for (const tok of sourceScopedTokens) {
      if (session.matchesFilter(tok, 'unreviewed')) counts.unreviewed += 1;
      if (session.matchesFilter(tok, 'book')) counts.book += 1;
      if (session.matchesFilter(tok, 'mine')) counts.mine += 1;
      if (session.matchesFilter(tok, 'suggested')) counts.suggested += 1;
      if (session.matchesFilter(tok, 'agreed')) counts.agreed += 1;
      if (session.matchesFilter(tok, 'popular')) counts.popular += 1;
      if (session.matchesFilter(tok, 'needs-edit')) counts['needs-edit'] += 1;
      if (session.matchesFilter(tok, 'commented')) counts.commented += 1;
    }
    return counts;
  }, [sourceScopedTokens, session]);

  const sourceOptions = useMemo(() => {
    if (!hasContributors) return [];
    const statusScoped = mediaScopedTokens.filter(
      (tok) =>
        (!onlyNew || newAssetIds.has(tok)) &&
        (!session || activeFilter === 'all' || session.matchesFilter(tok, activeFilter)),
    );
    let primaryCount = 0;
    let mineCount = 0;
    const contribCounts = new Map<string, number>();
    for (const tok of statusScoped) {
      const contrib = assetById.get(tok)?.item.contributor;
      if (isMine(contrib)) mineCount += 1;
      if (!contrib) primaryCount += 1;
      else contribCounts.set(contrib, (contribCounts.get(contrib) ?? 0) + 1);
    }
    const othersCount = statusScoped.length - mineCount;
    const includeOthers =
      Boolean(myName) && ((mineCount > 0 && othersCount > 0) || activeSourceFilter === 'others');
    const visibleContributors = contributorLabels
      .map((label) => ({
        id: `contributor:${label}`,
        label,
        count: contribCounts.get(label) ?? 0,
        isContributor: true,
      }))
      .filter((opt) => opt.count > 0 || activeSourceFilter === opt.id);
    const includePrimary = primaryCount > 0 || activeSourceFilter === 'primary';
    return [
      { id: 'all', label: p.filterSourceAll, count: statusScoped.length, isContributor: false },
      ...(includeOthers
        ? [
            {
              id: 'others',
              label: p.filterFromOthers,
              count: othersCount,
              isContributor: false,
            },
          ]
        : []),
      ...(includePrimary
        ? [
            {
              id: 'primary',
              label: p.filterSourcePrimary,
              count: primaryCount,
              isContributor: false,
            },
          ]
        : []),
      ...visibleContributors,
    ];
  }, [
    hasContributors,
    mediaScopedTokens,
    session,
    activeFilter,
    activeSourceFilter,
    onlyNew,
    newAssetIds,
    assetById,
    p,
    contributorLabels,
    isMine,
    myName,
  ]);

  const mediaScopedImages = useMemo(
    () => (hideVideos ? images.filter((img) => img.type !== 'video') : images),
    [images, hideVideos],
  );

  // Global stats for the progress header.
  const globalStats = useMemo(() => {
    const total = mediaScopedImages.length;
    if (!session) {
      return {
        total,
        inBook: 0,
        myPicks: 0,
        agreed: 0,
        popular: 0,
        needsEdit: 0,
        voterCounts: [] as { name: string; count: number }[],
      };
    }
    let inBook = 0;
    let myPicks = 0;
    let agreed = 0;
    let popular = 0;
    let needsEdit = 0;
    const perVoter = new Map<string, number>();
    for (const r of session.reviewers) perVoter.set(r, 0);
    for (const img of mediaScopedImages) {
      if (session.matchesFilter(img.id, 'book')) inBook += 1;
      if (session.hasBookVote(img.id)) myPicks += 1;
      if (session.isAgreed(img.id)) agreed += 1;
      const voters = session.bookVotes[img.id] ?? EMPTY_VOTERS;
      if (voters.length >= 2) popular += 1;
      for (const v of voters) {
        perVoter.set(v, (perVoter.get(v) ?? 0) + 1);
      }
      if (session.isNeedsEdit(img.id)) needsEdit += 1;
    }
    const configuredOrder = new Set(session.reviewers);
    const voterCounts = [
      ...session.reviewers.map((name) => ({ name, count: perVoter.get(name) ?? 0 })),
      ...Array.from(perVoter.entries())
        .filter(([name]) => !configuredOrder.has(name))
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
    ];
    return {
      total,
      inBook,
      myPicks,
      agreed,
      popular,
      needsEdit,
      voterCounts,
    };
  }, [mediaScopedImages, session]);

  const filterOptions: { id: ProofFilterMode; label: string; count: number }[] = useMemo(() => {
    const opts: { id: ProofFilterMode; label: string; count: number }[] = [
      { id: 'all', label: p.filterAll, count: filterCounts.all },
      { id: 'unreviewed', label: p.filterUnreviewed, count: filterCounts.unreviewed },
      { id: 'book', label: p.filterInBook, count: filterCounts.book },
    ];
    if (session?.collaborative) {
      opts.push(
        { id: 'mine', label: p.filterMine, count: filterCounts.mine },
        { id: 'suggested', label: p.filterSuggested, count: filterCounts.suggested },
      );
      if (!session.allowOpenGuests && session.reviewers.length >= 2) {
        opts.push({
          id: 'agreed',
          label: session.reviewers.length === 2 ? p.filterAgreed : p.filterAllAgreed,
          count: filterCounts.agreed,
        });
      }
      if (session.allowOpenGuests || session.reviewers.length >= 3) {
        opts.push({ id: 'popular', label: p.filterPopular, count: filterCounts.popular });
      }
    }
    opts.push(
      { id: 'needs-edit', label: p.filterNeedsEdit, count: filterCounts['needs-edit'] },
      { id: 'commented', label: p.filterCommented, count: filterCounts.commented },
    );
    return opts;
  }, [p, filterCounts, session]);

  // Filtered assets for the flat grid view.
  const flatFilteredAssets = useMemo(() => {
    const filtered =
      !hideVideos &&
      activeSourceFilter === 'all' &&
      !onlyNew &&
      (!session || activeFilter === 'all')
        ? images
        : images.filter(
            (img) =>
              matchesMedia(img.id) &&
              matchesSource(img.id, activeSourceFilter) &&
              (!onlyNew || newAssetIds.has(img.id)) &&
              (!session || session.matchesFilter(img.id, activeFilter)),
          );
    if (onlyNew) {
      return [...filtered].sort((a, b) => (b.uploadedAt ?? '').localeCompare(a.uploadedAt ?? ''));
    }
    if (!isCollect) return filtered;
    // Collect mode: capture time, newest first by default; undated photos last.
    const dir = flatSort === 'oldest' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const ta = a.takenAt ?? '';
      const tb = b.takenAt ?? '';
      if (ta === tb) return 0;
      if (!ta) return 1;
      if (!tb) return -1;
      return ta < tb ? -dir : dir;
    });
  }, [
    images,
    session,
    activeFilter,
    activeSourceFilter,
    hideVideos,
    onlyNew,
    newAssetIds,
    matchesMedia,
    matchesSource,
    isCollect,
    flatSort,
  ]);

  // Collect mode: capture-day sections for "All photos" (only with 2+ days).
  const flatDayTokens = useMemo(() => {
    if (!isCollect || onlyNew) return null;
    const byDay = new Map<string, string[]>();
    for (const item of flatFilteredAssets) {
      const key = flatDayKey(item);
      const list = byDay.get(key);
      if (list) list.push(item.id);
      else byDay.set(key, [item.id]);
    }
    return byDay.size >= 2 ? byDay : null;
  }, [isCollect, onlyNew, flatFilteredAssets]);

  const hasTakenAt = useMemo(() => images.some((img) => Boolean(img.takenAt)), [images]);

  // Filtered groups & linear photo list for the active stage.
  const activeStageGroups = useMemo(() => {
    if (!activeStage) return [];
    return activeStage.subGroups
      .map((group) => {
        const items = group.assetTokens
          .filter(
            (tok) =>
              matchesMedia(tok) &&
              matchesSource(tok, activeSourceFilter) &&
              (!session || session.matchesFilter(tok, activeFilter)),
          )
          .map((tok) => assetById.get(tok))
          .filter((entry): entry is { item: PhotoItem; position: number } => Boolean(entry));
        return { ...group, items };
      })
      .filter((group) => group.items.length > 0);
  }, [
    activeStage,
    session,
    activeFilter,
    activeSourceFilter,
    matchesMedia,
    matchesSource,
    assetById,
  ]);

  const activeStageLinearAssets = useMemo(
    () => activeStageGroups.flatMap((g) => g.items.map((entry) => entry.item)),
    [activeStageGroups],
  );

  // One jump-bar chip per unique date in the active stage (merges day-part sub-groups).
  const dayJumpItems = useMemo(() => {
    if (activeStageGroups.length === 0) return [];
    const map = new Map<
      string,
      {
        key: string;
        label: string;
        targetGroupId: string;
        groupIds: string[];
        count: number;
        inBook: number;
      }
    >();
    for (const group of activeStageGroups) {
      const key = group.date ?? '__undated__';
      const label = group.date
        ? new Date(`${group.date}T12:00:00`).toLocaleDateString(t.dateLocale, {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
          })
        : p.undated;
      let inBook = 0;
      if (session) {
        for (const entry of group.items) {
          if (session.matchesFilter(entry.item.id, 'book')) inBook += 1;
        }
      }
      const existing = map.get(key);
      if (existing) {
        existing.groupIds.push(group.id);
        existing.count += group.items.length;
        existing.inBook += inBook;
      } else {
        map.set(key, {
          key,
          label,
          targetGroupId: group.id,
          groupIds: [group.id],
          count: group.items.length,
          inBook,
        });
      }
    }
    return Array.from(map.values());
  }, [activeStageGroups, session, t.dateLocale, p.undated]);

  const currentDayKey = useMemo(() => {
    if (activeDayKey && dayJumpItems.some((d) => d.key === activeDayKey)) return activeDayKey;
    return dayJumpItems[0]?.key ?? null;
  }, [activeDayKey, dayJumpItems]);

  useEffect(() => {
    if (viewMode !== 'clusters' || !activeStageId || dayJumpItems.length < 3) return;
    const container = dayGroupsRef.current;
    if (!container || typeof IntersectionObserver === 'undefined') return;

    const sections = Array.from(container.querySelectorAll<HTMLElement>('section[data-day-key]'));
    if (sections.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const topKey = visible[0]?.target.getAttribute('data-day-key');
        if (topKey) setActiveDayKey(topKey);
      },
      { rootMargin: '-120px 0px -65% 0px', threshold: 0 },
    );

    for (const section of sections) observer.observe(section);
    return () => observer.disconnect();
  }, [viewMode, activeStageId, dayJumpItems]);

  const jumpToDay = useCallback(
    (item: { key: string; targetGroupId: string; groupIds: string[] }) => {
      setCollapsedGroups((prev) => {
        if (!item.groupIds.some((id) => prev.has(id))) return prev;
        const next = new Set(prev);
        for (const id of item.groupIds) next.delete(id);
        return next;
      });
      setActivatedGroups((prev) => {
        if (item.groupIds.every((id) => prev.has(id))) return prev;
        const next = new Set(prev);
        for (const id of item.groupIds) next.add(id);
        return next;
      });
      setActiveDayKey(item.key);
      window.requestAnimationFrame(() => {
        const el = document.getElementById(`proof-day-${item.targetGroupId}`);
        if (!el) return;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
      });
    },
    [],
  );

  // Refs keep tile handlers referentially stable across vote updates so
  // React.memo prevents untouched ProofTile cards from re-rendering.
  const sessionRef = useRef(session);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const activeStageAssetsRef = useRef(activeStageLinearAssets);
  useEffect(() => {
    activeStageAssetsRef.current = activeStageLinearAssets;
  }, [activeStageLinearAssets]);

  const flatFilteredAssetsRef = useRef(flatFilteredAssets);
  useEffect(() => {
    flatFilteredAssetsRef.current = flatFilteredAssets;
  }, [flatFilteredAssets]);

  const handleToggleVote = useCallback((assetId: string) => {
    sessionRef.current?.toggleBookVote(assetId);
  }, []);

  const handleOpenStageAsset = useCallback(
    (assetId: string) => {
      const list = activeStageAssetsRef.current;
      const idx = list.findIndex((a) => a.id === assetId);
      if (idx >= 0) openLightboxWithList(list, idx);
    },
    [openLightboxWithList],
  );

  const handleOpenFlatAsset = useCallback(
    (assetId: string) => {
      const list = flatFilteredAssetsRef.current;
      const idx = list.findIndex((a) => a.id === assetId);
      if (idx >= 0) openLightboxWithList(list, idx);
    },
    [openLightboxWithList],
  );

  // Visible stage cards when a status, source, or media filter is active on the Cluster Overview.
  const visibleClusters = useMemo(() => {
    if (
      !hideVideos &&
      activeSourceFilter === 'all' &&
      !onlyNew &&
      (!session || activeFilter === 'all')
    ) {
      return clusters;
    }
    return clusters.filter((c) =>
      c.assetTokens.some(
        (tok) =>
          matchesMedia(tok) &&
          matchesSource(tok, activeSourceFilter) &&
          (!onlyNew || newAssetIds.has(tok)) &&
          (!session || session.matchesFilter(tok, activeFilter)),
      ),
    );
  }, [
    clusters,
    session,
    activeFilter,
    activeSourceFilter,
    hideVideos,
    onlyNew,
    newAssetIds,
    matchesMedia,
    matchesSource,
  ]);

  const hasActiveFilter =
    activeFilter !== 'all' || activeSourceFilter !== 'all' || hideVideos || onlyNew;
  const unsavedCandidates = useMemo(() => {
    if (!selectMode || savedIds.size === 0) return [];
    const list =
      viewMode === 'clusters' && activeStage ? activeStageLinearAssets : flatFilteredAssets;
    return list.filter((item) => !savedIds.has(item.id)).map((item) => item.id);
  }, [selectMode, savedIds, viewMode, activeStage, activeStageLinearAssets, flatFilteredAssets]);
  const resetAllFilters = useCallback(() => {
    session?.setFilter('all');
    setSourceFilter('all');
    setHideVideos(false);
    setOnlyNew(false);
    setCollapsedGroups(new Set());
    setFlatLimit(FLAT_PAGE_SIZE);
  }, [session]);

  const isInStage = viewMode === 'clusters' && Boolean(activeStage);
  const showGreeting =
    !isCollect || clientName.trim().toLowerCase() !== albumName.trim().toLowerCase();
  const showIntroText = !isCollect || images.length === 0;
  const showSessionIntro = !isInStage && (showGreeting || showIntroText || Boolean(validUntil));
  const showSourceFilters = hasContributors && sourceOptions.length > 1;
  const showHideVideos = hasVideos && (scopeVideoCount > 0 || hideVideos);
  const showSortToggle =
    isCollect && viewMode === 'flat' && !onlyNew && images.length > 1 && hasTakenAt;
  const longPressHandler = canSelectForSave && !selectMode ? handleLongPressSelect : undefined;
  const renderFlatTile = (item: PhotoItem, idx: number) => (
    <ProofTile
      key={item.id}
      asset={item}
      indexLabel={assetById.get(item.id)?.position ?? 1}
      lightboxIndex={idx}
      hasVote={session ? session.hasBookVote(item.id) : false}
      voters={session ? (session.bookVotes[item.id] ?? EMPTY_VOTERS) : EMPTY_VOTERS}
      reviewerCount={session ? session.reviewers.length : 0}
      collaborative={session ? session.collaborative : false}
      agreed={session ? session.isAgreed(item.id) : false}
      needsEdit={session ? session.isNeedsEdit(item.id) : false}
      commentCount={session ? session.getComments(item.id).length : 0}
      submitted={session ? session.submitted : false}
      showVoteBtn={!isCollect && Boolean(session)}
      hideCurationBadges={isCollect}
      isNew={newAssetIds.has(item.id)}
      selectMode={selectMode}
      isSaveSelected={selectedForSave.has(item.id)}
      isSaved={isCollect && savedIds.has(item.id)}
      onOpenAsset={handleOpenFlatAsset}
      onToggleVote={handleToggleVote}
      onToggleSaveSelect={toggleSaveSelection}
      onLongPress={longPressHandler}
    />
  );
  const showGalleryUpdate =
    galleryUpdate !== null && galleryUpdate.base === assetSignature && !selectMode && !uploadOpen;
  const showZipInMenu = isCollect && canSelectForSave && !selectMode;
  const showAllPhotosInMenu = isInStage && showClusteringControls;
  const hasMoreMenu = showZipInMenu || showAllPhotosInMenu;
  const canUpload = Boolean(session && !session.submitted && session.uploadTargets.length > 0);
  const workspaceClassName = [
    'proof-workspace',
    isCollect ? 'proof-workspace--collect' : '',
    isInStage ? 'proof-workspace--in-stage' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const renderMoreMenu = () => {
    if (!hasMoreMenu) return null;
    return (
      <div className="proof-more-wrap" ref={moreMenuRef}>
        <button
          type="button"
          className="proof-more-trigger"
          aria-label={p.moreActions}
          aria-haspopup="menu"
          aria-expanded={moreMenuOpen}
          onClick={() => setMoreMenuOpen((prev) => !prev)}
        >
          <IconMoreHorizontal size={16} aria-hidden="true" />
        </button>
        {moreMenuOpen && (
          <div className="proof-more-menu" role="menu" aria-label={p.moreActions}>
            {showZipInMenu && session && (
              <a
                href={`${session.archiveUrl}?scope=album`}
                download
                role="menuitem"
                className="proof-more-menu__item"
                aria-disabled={downloadingAll || undefined}
                aria-busy={downloadingAll || undefined}
                onClick={(e) => {
                  setMoreMenuOpen(false);
                  startDownloadAll(e);
                }}
              >
                <IconDownload size={14} aria-hidden="true" />
                <span>{downloadingAll ? t.download.preparing : p.downloadAll}</span>
              </a>
            )}
            {showAllPhotosInMenu && (
              <button
                type="button"
                role="menuitem"
                className="proof-more-menu__item"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setViewMode('flat');
                  closeStage();
                }}
              >
                <IconGrid size={14} aria-hidden="true" />
                <span>{p.allPhotosView}</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={workspaceClassName}>
      {!isInStage && (
        <div className="album-header">
          <div className="album-header__main">
            <h1 className="album-header__title">{albumName}</h1>
            {albumDescription && <p className="album-header__description">{albumDescription}</p>}
            {showSessionIntro && (
              <div className="proof-session-intro">
                {showGreeting && (
                  <p className="proof-session-intro__greeting">
                    {isCollect ? p.collectGreeting(clientName) : p.greeting(clientName)}
                  </p>
                )}
                {showIntroText && (
                  <p className="proof-session-intro__text">
                    {isCollect
                      ? p.collectIntro
                      : session?.submitted
                        ? p.locked
                        : p.introCollaborative}
                  </p>
                )}
                {validUntil && (
                  <p className="proof-session-intro__meta">{p.validUntil(validUntil)}</p>
                )}
              </div>
            )}
          </div>
          <p className="album-header__meta">
            <span className="album-header__meta-count">
              {t.common.photos(mediaScopedImages.length)}
            </span>
          </p>
        </div>
      )}

      <div className="proof-toolbar">
        {uploadNotice && (
          <div className="proof-upload-notice" role="status" aria-live="polite">
            {isRefreshingUpload ? (
              <span className="proof-upload-spinner" aria-hidden="true" />
            ) : (
              <span className="proof-upload-notice__icon" aria-hidden="true">
                <IconCheck size={15} />
              </span>
            )}
            <span className="proof-upload-notice__text">
              {isRefreshingUpload
                ? p.uploadGalleryRefreshing
                : uploadNotice.created > 0
                  ? p.uploadGalleryUpdated(uploadNotice.created)
                  : p.uploadGalleryDuplicateOnly(uploadNotice.duplicate)}
            </span>
            <div className="proof-upload-notice__actions">
              {!isRefreshingUpload &&
                uploadNotice.targetLabel &&
                contributorLabels.includes(uploadNotice.targetLabel) && (
                  <button
                    type="button"
                    className="proof-upload-notice__action"
                    onClick={() => {
                      setSourceFilter(`contributor:${uploadNotice.targetLabel}`);
                      session?.setFilter('all');
                      setHideVideos(false);
                      if (activeStage) closeStage();
                      setUploadNotice(null);
                    }}
                  >
                    {p.uploadShowMine}
                  </button>
                )}
              <button
                type="button"
                className="proof-upload-notice__close"
                aria-label={p.uploadNoticeDismiss}
                onClick={() => setUploadNotice(null)}
              >
                <IconX size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
        {showGalleryUpdate && galleryUpdate && (
          <div className="proof-new-banner proof-update-banner" role="status" aria-live="polite">
            <span className="proof-new-banner__dot" aria-hidden="true" />
            <span className="proof-new-banner__text">{p.galleryUpdates(galleryUpdate.added)}</span>
            <div className="proof-new-banner__actions">
              <button
                type="button"
                className="proof-new-banner__action"
                onClick={() => {
                  setGalleryUpdate(null);
                  startRefreshTransition(() => {
                    router.refresh();
                  });
                }}
              >
                {p.galleryUpdatesLoad}
              </button>
            </div>
          </div>
        )}
        {newAssetIds.size > 0 && !newBannerDismissed && (
          <div className="proof-new-banner" role="status" aria-live="polite">
            <span className="proof-new-banner__dot" aria-hidden="true" />
            <span className="proof-new-banner__text">
              {p.newUploadsSinceLastVisit(newAssetIds.size, newContributorSummary)}
            </span>
            <div className="proof-new-banner__actions">
              <button
                type="button"
                className="proof-new-banner__action"
                onClick={() => {
                  if (!onlyNew) {
                    setOnlyNew(true);
                    setViewMode('flat');
                    if (activeStage) closeStage();
                    setFlatLimit(FLAT_PAGE_SIZE);
                  } else {
                    setOnlyNew(false);
                  }
                }}
              >
                {onlyNew ? p.newUploadsShowAll : p.newUploadsShowOnly}
              </button>
              <button
                type="button"
                className="proof-new-banner__close"
                aria-label={p.newUploadsDismiss}
                onClick={() => setNewBannerDismissed(true)}
              >
                <IconX size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
        {isInStage && activeStage ? (
          <>
            <div className="proof-stage-nav">
              <button
                ref={stageBackBtnRef}
                type="button"
                className="proof-back-link"
                aria-label={p.backToStages}
                onClick={closeStage}
              >
                <IconChevronLeft size={16} aria-hidden="true" />
                <span>{p.stagesView}</span>
              </button>
              <div className="proof-stage-nav__actions">
                {canUpload && (
                  <button
                    type="button"
                    className="proof-upload-trigger proof-upload-trigger--compact"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setUploadOpen(true);
                    }}
                  >
                    <IconUpload size={14} aria-hidden="true" />
                    <span>{p.uploadShort}</span>
                  </button>
                )}
                {canSelectForSave && (
                  <button
                    type="button"
                    className="proof-select-trigger proof-select-trigger--compact"
                    aria-pressed={selectMode}
                    onClick={() => {
                      setMoreMenuOpen(false);
                      if (selectMode) exitSelectMode();
                      else setSelectMode(true);
                    }}
                  >
                    {!selectMode && <IconDownload size={14} aria-hidden="true" />}
                    <span>{selectMode ? p.selectDone : p.saveShort}</span>
                  </button>
                )}
                {renderMoreMenu()}
              </div>
            </div>
            {!isCollect &&
              ((session?.collaborative && session.activeReviewer) ||
                (session && !session.submitted)) && (
                <div className="proof-toolbar__identity">
                  {session?.collaborative && session.activeReviewer && (
                    <>
                      <span className="proof-reviewer-pill">
                        <IconUsers size={14} aria-hidden="true" />
                        {p.reviewingAs(session.activeReviewer)}
                      </span>
                      <button
                        type="button"
                        className="proof-switch-btn"
                        onClick={() => void session.switchReviewer()}
                      >
                        {p.switchReviewer}
                      </button>
                    </>
                  )}
                  {session && !session.submitted && (
                    <button
                      type="button"
                      className="proof-guide-toggle"
                      aria-expanded={guideOpen}
                      onClick={toggleGuide}
                    >
                      {p.guideToggle}
                    </button>
                  )}
                </div>
              )}
            <div className="proof-stage-head">
              <div className="proof-stage-head__text">
                <h2 className="proof-stage-bar__title">{stageName(activeStage)}</h2>
                <span className="proof-stage-bar__dates">
                  {[
                    activeStage.country,
                    formatDateSpan(activeStage.startDate, activeStage.endDate, t.dateLocale),
                    t.common.photos(activeStageLinearAssets.length),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              {activeStageGroups.length > 1 && (
                <div className="proof-stage-bar__actions">
                  <button
                    type="button"
                    className="proof-back-btn"
                    disabled={collapsedGroups.size === 0}
                    onClick={() => setCollapsedGroups(new Set())}
                  >
                    {p.expandAllDays}
                  </button>
                  <button
                    type="button"
                    className="proof-back-btn"
                    disabled={collapsedGroups.size >= activeStageGroups.length}
                    onClick={() => setCollapsedGroups(new Set(activeStageGroups.map((g) => g.id)))}
                  >
                    {p.collapseAllDays}
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="proof-toolbar__top">
            <div className="proof-toolbar__identity">
              {session?.collaborative && session.activeReviewer && (
                <>
                  <span className="proof-reviewer-pill">
                    <IconUsers size={14} aria-hidden="true" />
                    {isCollect
                      ? p.collectJoinedAs(session.activeReviewer)
                      : p.reviewingAs(session.activeReviewer)}
                  </span>
                  <button
                    type="button"
                    className="proof-switch-btn"
                    onClick={() => void session.switchReviewer()}
                  >
                    {p.switchReviewer}
                  </button>
                </>
              )}
              {canUpload && (
                <button
                  type="button"
                  className="proof-upload-trigger"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setUploadOpen(true);
                  }}
                >
                  <IconUpload size={14} aria-hidden="true" />
                  {p.uploadButton}
                </button>
              )}
              {canSelectForSave && (
                <>
                  <button
                    type="button"
                    className="proof-select-trigger"
                    aria-pressed={selectMode}
                    onClick={() => {
                      setMoreMenuOpen(false);
                      if (selectMode) exitSelectMode();
                      else setSelectMode(true);
                    }}
                  >
                    {!selectMode && <IconDownload size={14} aria-hidden="true" />}
                    {selectMode ? p.selectDone : p.selectPhotos}
                  </button>
                  {renderMoreMenu()}
                </>
              )}
              {!isCollect && session && !session.submitted && (
                <button
                  type="button"
                  className="proof-guide-toggle"
                  aria-expanded={guideOpen}
                  onClick={toggleGuide}
                >
                  {p.guideToggle}
                </button>
              )}
            </div>

            {(showClusteringControls || showSortToggle) && (
              <div className="proof-view-row">
                {showClusteringControls && (
                  <div className="proof-view-tabs" role="group" aria-label={p.viewModeLabel}>
                    <button
                      type="button"
                      className="proof-view-tab"
                      aria-pressed={viewMode === 'flat'}
                      onClick={() => {
                        setViewMode('flat');
                        if (activeStage) closeStage();
                      }}
                    >
                      {p.allPhotosView}
                    </button>
                    <button
                      type="button"
                      className="proof-view-tab"
                      aria-pressed={viewMode === 'clusters' && !activeStage}
                      onClick={() => {
                        setViewMode('clusters');
                        if (activeStage) closeStage();
                      }}
                    >
                      <IconGrid size={14} aria-hidden="true" />
                      {p.stagesView}
                    </button>
                  </div>
                )}
                {showSortToggle && (
                  <button
                    type="button"
                    className="proof-sort-toggle"
                    aria-label={`${p.sortLabel}: ${
                      flatSort === 'newest' ? p.sortNewest : p.sortOldest
                    }`}
                    onClick={toggleFlatSort}
                  >
                    {flatSort === 'newest' ? (
                      <IconArrowDown size={14} aria-hidden="true" />
                    ) : (
                      <IconArrowUp size={14} aria-hidden="true" />
                    )}
                    <span>{flatSort === 'newest' ? p.sortNewest : p.sortOldest}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {!isCollect && guideOpen && session && !session.submitted && (
          <section className="proof-guide" aria-label={p.guideTitle}>
            <div className="proof-guide__head">
              <strong>{p.guideTitle}</strong>
              <button type="button" className="proof-guide__dismiss" onClick={dismissGuide}>
                {p.guideDismiss}
              </button>
            </div>
            <ul className="proof-guide__steps">
              <li className="proof-guide__step">
                <IconBook size={15} aria-hidden="true" />
                <span>{p.guideStepVote}</span>
              </li>
              <li className="proof-guide__step">
                {session.allowOpenGuests && session.uploadTargets.length > 0 ? (
                  <>
                    <IconUpload size={15} aria-hidden="true" />
                    <span>{p.guideStepUpload}</span>
                  </>
                ) : (
                  <>
                    <IconCheck size={15} aria-hidden="true" />
                    <span>{p.guideStepMatch}</span>
                  </>
                )}
              </li>
              <li className="proof-guide__step">
                <IconPencil size={15} aria-hidden="true" />
                <span>{p.guideStepDetails}</span>
              </li>
            </ul>
          </section>
        )}

        {!isCollect && (
          <div className="proof-progress">
            <div className="proof-progress__stats">
              <span className="proof-progress__stat">
                <strong>{globalStats.inBook}</strong> / {globalStats.total} {p.statInBookLabel}
              </span>
              {session?.collaborative && globalStats.myPicks > 0 && (
                <span className="proof-progress__stat">
                  <strong>{globalStats.myPicks}</strong> {p.statMyPicksLabel}
                </span>
              )}
              {session?.collaborative &&
                !session.allowOpenGuests &&
                session.reviewers.length >= 2 && (
                  <span className="proof-progress__stat">
                    <strong>{globalStats.agreed}</strong>{' '}
                    {session.reviewers.length === 2 ? p.statAgreedLabel : p.statAllAgreedLabel}
                  </span>
                )}
              {session?.collaborative &&
                (session.allowOpenGuests || session.reviewers.length >= 3) &&
                globalStats.popular > 0 && (
                  <span className="proof-progress__stat">
                    <strong>{globalStats.popular}</strong> {p.statPopularLabel}
                  </span>
                )}
              {globalStats.needsEdit > 0 && (
                <span className="proof-progress__stat">
                  <strong>{globalStats.needsEdit}</strong> {p.statNeedsEditLabel}
                </span>
              )}
            </div>
            {session?.collaborative && globalStats.voterCounts.length > 0 && (
              <div className="proof-progress__voters">
                {globalStats.voterCounts.slice(0, 6).map((v) => (
                  <span key={v.name} className="proof-progress__voter">
                    {v.name}: {v.count}
                  </span>
                ))}
                {globalStats.voterCounts.length > 6 && (
                  <span className="proof-progress__voter">
                    +{globalStats.voterCounts.length - 6}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {(showSourceFilters || showHideVideos || newAssetIds.size > 0) && (
          <div className="proof-filters-top">
            {newAssetIds.size > 0 && (
              <button
                type="button"
                className="proof-filter-pill proof-filter-pill--new"
                aria-pressed={onlyNew}
                onClick={() => {
                  if (!onlyNew) {
                    setOnlyNew(true);
                    setViewMode('flat');
                    if (activeStage) closeStage();
                    setFlatLimit(FLAT_PAGE_SIZE);
                  } else {
                    setOnlyNew(false);
                  }
                }}
              >
                <span>{p.newUploadsPill}</span>
                <span className="proof-filter-pill__count">{newAssetIds.size}</span>
              </button>
            )}
            {showSourceFilters && (
              <div
                className="proof-filters proof-filters--source"
                role="group"
                aria-label={p.sourceFilterLabel}
              >
                {sourceOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="proof-filter-pill proof-filter-pill--source"
                    aria-pressed={activeSourceFilter === opt.id}
                    onClick={() => {
                      setSourceFilter(opt.id);
                      setCollapsedGroups(new Set());
                      setFlatLimit(FLAT_PAGE_SIZE);
                    }}
                  >
                    {opt.isContributor && <IconUpload size={12} aria-hidden="true" />}
                    <span>{opt.label}</span>
                    <span className="proof-filter-pill__count">{opt.count}</span>
                  </button>
                ))}
              </div>
            )}
            {showHideVideos && (
              <label className="proof-hide-videos">
                <input
                  type="checkbox"
                  checked={hideVideos}
                  onChange={(e) => {
                    setHideVideos(e.target.checked);
                    setCollapsedGroups(new Set());
                    setFlatLimit(FLAT_PAGE_SIZE);
                  }}
                />
                <span>{p.hideVideos}</span>
                <span className="proof-filter-pill__count">{scopeVideoCount}</span>
              </label>
            )}
          </div>
        )}

        {!isCollect && (
          <div className="proof-filters" role="group" aria-label={p.filterGroupLabel}>
            {filterOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="proof-filter-pill"
                aria-pressed={activeFilter === opt.id}
                onClick={() => {
                  session?.setFilter(opt.id);
                  setCollapsedGroups(new Set());
                  setFlatLimit(FLAT_PAGE_SIZE);
                }}
              >
                <span>{opt.label}</span>
                <span className="proof-filter-pill__count">{opt.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Cluster Overview Landing View */}
      {viewMode === 'clusters' && !activeStage && (
        <>
          {visibleClusters.length === 0 ? (
            <div className="empty-state" role="status">
              {images.length === 0 ? (
                <>
                  <p className="empty-state__title">
                    {isCollect ? p.collectEmptyTitle : p.filterNoMatches}
                  </p>
                  {isCollect && <p className="empty-state__text">{p.collectEmptyText}</p>}
                  {session && !session.submitted && session.uploadTargets.length > 0 && (
                    <div className="empty-state__actions">
                      <button
                        type="button"
                        className="empty-state__button"
                        onClick={() => setUploadOpen(true)}
                      >
                        <IconUpload size={15} aria-hidden="true" />
                        {p.uploadButton}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p className="empty-state__text">{p.filterNoMatches}</p>
                  <div className="empty-state__actions">
                    <button type="button" className="empty-state__button" onClick={resetAllFilters}>
                      {p.filterAll}
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="proof-stages-grid">
              {visibleClusters.map((cluster) => {
                const stageTokens =
                  !hideVideos && activeSourceFilter === 'all'
                    ? cluster.assetTokens
                    : cluster.assetTokens.filter(
                        (tok) => matchesMedia(tok) && matchesSource(tok, activeSourceFilter),
                      );
                const stageCount = stageTokens.length;
                let stageBook = 0;
                let stageAgreed = 0;
                let stageReviewed = 0;
                let stageNeedsEdit = 0;
                if (session) {
                  for (const tok of stageTokens) {
                    if (!session.matchesFilter(tok, 'unreviewed')) stageReviewed += 1;
                    if (session.matchesFilter(tok, 'book')) stageBook += 1;
                    if (session.isAgreed(tok)) stageAgreed += 1;
                    if (session.isNeedsEdit(tok)) stageNeedsEdit += 1;
                  }
                }
                const stagePct =
                  stageCount > 0 ? Math.round((stageReviewed / stageCount) * 100) : 0;
                const dates = formatDateSpan(cluster.startDate, cluster.endDate, t.dateLocale);
                const sourceCover =
                  (activeSourceFilter !== 'all' || hideVideos) && stageTokens[0]
                    ? assetById.get(stageTokens[0])?.item
                    : undefined;
                const coverUrl = sourceCover?.previewUrl ?? cluster.coverThumbUrl;
                const coverBlur = sourceCover?.blurDataURL ?? cluster.coverBlurDataURL;
                const coverColor = sourceCover?.dominantColor ?? cluster.coverDominantColor;

                return (
                  <article key={cluster.id} className="proof-stage-card">
                    <div
                      className="proof-stage-card__media"
                      style={coverColor ? { backgroundColor: coverColor } : undefined}
                    >
                      {coverUrl && (
                        <Image
                          src={coverUrl}
                          alt=""
                          fill
                          loading="lazy"
                          sizes="(max-width: 640px) 100vw, (max-width: 1100px) 50vw, 33vw"
                          style={{ objectFit: 'cover' }}
                          {...(coverBlur
                            ? {
                                placeholder: 'blur' as const,
                                blurDataURL: coverBlur,
                              }
                            : {})}
                        />
                      )}
                    </div>
                    <div className="proof-stage-card__body">
                      <div className="proof-stage-card__title-row">
                        <h2 className="proof-stage-card__title">
                          <button
                            type="button"
                            className="proof-stage-card__trigger"
                            data-stage-id={cluster.id}
                            onClick={() => openStage(cluster.id)}
                          >
                            {stageName(cluster)}
                          </button>
                        </h2>
                        <span className="proof-stage-card__count">
                          {t.common.photos(stageCount)}
                        </span>
                      </div>
                      {(cluster.country || dates) && (
                        <p className="proof-stage-card__meta">
                          {[cluster.country, dates].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      {!isCollect && (
                        <>
                          <div className="proof-stage-card__track" aria-hidden="true">
                            <div
                              className="proof-stage-card__fill"
                              style={{ width: `${stagePct}%` }}
                            />
                          </div>
                          <div className="proof-stage-card__badges">
                            <span>{p.statInBook(stageBook)}</span>
                            {session?.collaborative && stageAgreed > 0 && (
                              <span>· {p.statAgreed(stageAgreed)}</span>
                            )}
                            {stageNeedsEdit > 0 && <span>· {p.statNeedsEdit(stageNeedsEdit)}</span>}
                          </div>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Active Stage View — mounts ONLY the active stage's expanded Level-2 sub-groups */}
      {viewMode === 'clusters' && activeStage && (
        <>
          {dayJumpItems.length >= 3 && (
            <nav className="proof-day-nav" aria-label={stageName(activeStage)}>
              <div className="proof-day-nav__inner">
                {dayJumpItems.map((item) => {
                  const isCurrent = currentDayKey === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      className="proof-day-nav__pill"
                      aria-current={isCurrent ? 'true' : undefined}
                      onClick={() => jumpToDay(item)}
                    >
                      {item.inBook > 0 && (
                        <span className="proof-day-nav__dot" aria-hidden="true" />
                      )}
                      <span>{item.label}</span>
                      <span className="proof-day-nav__count">{item.count}</span>
                    </button>
                  );
                })}
              </div>
            </nav>
          )}

          {activeStageGroups.length === 0 ? (
            <div className="empty-state" role="status">
              <p className="empty-state__text">{p.filterNoMatches}</p>
              <div className="empty-state__actions">
                <button type="button" className="empty-state__button" onClick={resetAllFilters}>
                  {p.filterAll}
                </button>
              </div>
            </div>
          ) : (
            <div className="proof-day-groups" ref={dayGroupsRef} data-lightbox-group>
              {activeStageGroups.map((group, groupIndex) => {
                const isOpen = !collapsedGroups.has(group.id);
                const lightboxOffset = activeStageGroups
                  .slice(0, groupIndex)
                  .reduce((sum, prev) => sum + prev.items.length, 0);
                const heading = formatDayHeading(group.date, group.dayPart, t.dateLocale, p);
                const dayKey = group.date ?? '__undated__';
                let groupBook = 0;
                let groupAgreed = 0;
                let groupNeedsEdit = 0;
                if (session) {
                  for (const { item } of group.items) {
                    if (session.matchesFilter(item.id, 'book')) groupBook += 1;
                    if (session.isAgreed(item.id)) groupAgreed += 1;
                    if (session.isNeedsEdit(item.id)) groupNeedsEdit += 1;
                  }
                }
                const statParts = [t.common.photos(group.items.length)];
                if (!isCollect) {
                  if (groupBook > 0) statParts.push(p.statInBook(groupBook));
                  if (session?.collaborative && groupAgreed > 0) {
                    statParts.push(p.statAgreed(groupAgreed));
                  }
                  if (groupNeedsEdit > 0) statParts.push(p.statNeedsEdit(groupNeedsEdit));
                }

                return (
                  <section
                    key={group.id}
                    id={`proof-day-${group.id}`}
                    data-day-key={dayKey}
                    className={`proof-day-group${isOpen ? '' : ' proof-day-group--collapsed'}`}
                  >
                    <div className="proof-day-group__row">
                      <button
                        type="button"
                        className="proof-day-group__header"
                        aria-expanded={isOpen}
                        onClick={() => {
                          setCollapsedGroups((prev) => {
                            const next = new Set(prev);
                            if (next.has(group.id)) next.delete(group.id);
                            else next.add(group.id);
                            return next;
                          });
                        }}
                      >
                        <span className="proof-day-group__title-wrap">
                          <span className="proof-day-group__heading">{heading}</span>
                          <span className="proof-day-group__stats">{statParts.join(' · ')}</span>
                        </span>
                        <span className="proof-day-group__meta">
                          {!isOpen && group.items.length > 0 && (
                            <span className="proof-day-group__strip" aria-hidden="true">
                              {group.items.slice(0, 4).map(({ item }) => (
                                <span key={item.id} className="proof-day-group__thumb">
                                  <Image
                                    src={item.thumbUrl}
                                    alt=""
                                    fill
                                    loading="lazy"
                                    sizes="48px"
                                    style={{ objectFit: 'cover' }}
                                  />
                                </span>
                              ))}
                            </span>
                          )}
                          {isOpen ? (
                            <IconChevronUp size={16} aria-hidden="true" />
                          ) : (
                            <IconChevronDown size={16} aria-hidden="true" />
                          )}
                        </span>
                      </button>
                      {selectMode && isOpen && (
                        <button
                          type="button"
                          className="proof-day-select-btn"
                          onClick={() => toggleDaySelection(group.items.map((i) => i.item.id))}
                        >
                          {p.selectDay}
                        </button>
                      )}
                    </div>
                    {isOpen && (
                      <div className="proof-day-group__body">
                        <DayPhotoGrid
                          items={group.items}
                          lightboxOffset={lightboxOffset}
                          eager={
                            groupIndex === 0 || hasActiveFilter || activatedGroups.has(group.id)
                          }
                          session={session}
                          isCollect={isCollect}
                          newAssetIds={newAssetIds}
                          selectMode={selectMode}
                          selectedForSave={selectedForSave}
                          savedIds={savedIds}
                          onOpenAsset={handleOpenStageAsset}
                          onToggleVote={handleToggleVote}
                          onToggleSaveSelect={toggleSaveSelection}
                          onLongPress={longPressHandler}
                        />
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Flat All-Photos View (chunked to keep DOM fast on 2,000+ albums) */}
      {viewMode === 'flat' && (
        <div className="proof-day-groups">
          {flatFilteredAssets.length === 0 ? (
            <div className="empty-state" role="status">
              {images.length === 0 ? (
                <>
                  <p className="empty-state__title">
                    {isCollect ? p.collectEmptyTitle : p.filterNoMatches}
                  </p>
                  {isCollect && <p className="empty-state__text">{p.collectEmptyText}</p>}
                  {session && !session.submitted && session.uploadTargets.length > 0 && (
                    <div className="empty-state__actions">
                      <button
                        type="button"
                        className="empty-state__button"
                        onClick={() => setUploadOpen(true)}
                      >
                        <IconUpload size={15} aria-hidden="true" />
                        {p.uploadButton}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p className="empty-state__text">{p.filterNoMatches}</p>
                  <div className="empty-state__actions">
                    <button type="button" className="empty-state__button" onClick={resetAllFilters}>
                      {p.filterAll}
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <>
              {flatDayTokens ? (
                <div className="proof-flat-days" data-lightbox-group>
                  {buildFlatSections(flatFilteredAssets.slice(0, flatLimit)).map((section) => {
                    const dayTokens = flatDayTokens.get(section.key) ?? [];
                    const heading = formatDayHeading(
                      section.key === UNDATED_DAY ? null : section.key,
                      'all-day',
                      t.dateLocale,
                      p,
                    );
                    return (
                      <section
                        key={`${section.key}-${section.items[0].idx}`}
                        className="proof-flat-day"
                        aria-label={heading}
                      >
                        <div className="proof-flat-day__header">
                          <h3 className="proof-flat-day__heading">{heading}</h3>
                          <span className="proof-flat-day__count">
                            {t.common.photos(dayTokens.length)}
                          </span>
                          {selectMode && canSelectForSave && (
                            <button
                              type="button"
                              className="proof-day-select-btn"
                              onClick={() => toggleDaySelection(dayTokens)}
                            >
                              {p.selectDay}
                            </button>
                          )}
                        </div>
                        <div className="proof-photo-grid">
                          {section.items.map(({ item, idx }) => renderFlatTile(item, idx))}
                        </div>
                      </section>
                    );
                  })}
                </div>
              ) : (
                <div className="proof-photo-grid" data-lightbox-group>
                  {flatFilteredAssets
                    .slice(0, flatLimit)
                    .map((item, idx) => renderFlatTile(item, idx))}
                </div>
              )}
              {flatFilteredAssets.length > flatLimit && (
                <div className="proof-load-more">
                  <button
                    type="button"
                    className="proof-load-more__btn"
                    onClick={() => setFlatLimit((n) => n + FLAT_PAGE_SIZE)}
                  >
                    {p.loadMorePhotos(flatFilteredAssets.length - flatLimit)}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      <ProofSessionControls hideFilterButton />

      {selectMode && canSelectForSave && (
        <div className="proof-save-bar" role="region" aria-label={p.selectPhotos}>
          <div className="proof-save-bar__top">
            <span className="proof-save-bar__count">{p.selectedCount(selectedForSave.size)}</span>
            <div className="proof-save-bar__quick">
              {unsavedCandidates.length > 0 && (
                <button
                  type="button"
                  className="proof-save-bar__link"
                  onClick={() => {
                    setSelectedForSave(new Set(unsavedCandidates));
                    setReadyShareFiles(null);
                    setSaveError(null);
                  }}
                >
                  {p.selectUnsaved}
                </button>
              )}
              {newAssetIds.size > 0 && (
                <button
                  type="button"
                  className="proof-save-bar__link"
                  onClick={() => {
                    setSelectedForSave(new Set(newAssetIds));
                    setReadyShareFiles(null);
                    setSaveError(null);
                  }}
                >
                  {p.selectNew}
                </button>
              )}
              {selectedForSave.size > 0 && (
                <button
                  type="button"
                  className="proof-save-bar__link"
                  onClick={() => {
                    setSelectedForSave(new Set());
                    setReadyShareFiles(null);
                    setSaveError(null);
                  }}
                >
                  {p.selectClear}
                </button>
              )}
              <button type="button" className="proof-save-bar__link" onClick={exitSelectMode}>
                {p.selectDone}
              </button>
            </div>
          </div>
          {(saveError || (canSaveToPhotos && selectedForSave.size > MAX_WEB_SHARE_FILES)) && (
            <p className="proof-save-bar__note" role={saveError ? 'alert' : 'status'}>
              {saveError ?? p.saveToPhotosLimit(MAX_WEB_SHARE_FILES)}
            </p>
          )}
          <div className="proof-save-bar__actions">
            {readyShareFiles ? (
              <button
                type="button"
                className="proof-save-bar__btn proof-save-bar__btn--primary"
                onClick={handleSaveBatchToPhotos}
              >
                <IconDownload size={15} aria-hidden="true" />
                {p.saveToPhotosReady(readyShareFiles.length)}
              </button>
            ) : (
              canSaveToPhotos && (
                <button
                  type="button"
                  className="proof-save-bar__btn proof-save-bar__btn--primary"
                  disabled={
                    selectedForSave.size === 0 ||
                    selectedForSave.size > MAX_WEB_SHARE_FILES ||
                    Boolean(savingBatchProgress)
                  }
                  aria-busy={Boolean(savingBatchProgress) || undefined}
                  onClick={handleSaveBatchToPhotos}
                >
                  <IconDownload size={15} aria-hidden="true" />
                  {savingBatchProgress
                    ? p.saveToPhotosPreparing(savingBatchProgress.done, savingBatchProgress.total)
                    : p.saveToPhotos(selectedForSave.size)}
                </button>
              )
            )}
            <button
              type="button"
              className={`proof-save-bar__btn${
                canSaveToPhotos ? '' : ' proof-save-bar__btn--primary'
              }`}
              disabled={
                selectedForSave.size === 0 || downloadingAll || Boolean(savingBatchProgress)
              }
              aria-busy={downloadingAll || undefined}
              onClick={submitSelectedZip}
            >
              <IconDownload size={15} aria-hidden="true" />
              {downloadingAll ? t.download.preparing : p.downloadSelectedZip(selectedForSave.size)}
            </button>
          </div>
        </div>
      )}

      {session && session.uploadTargets.length > 0 && (
        <ProofUploadDrawer
          open={uploadOpen}
          onClose={() => setUploadOpen(false)}
          token={session.token}
          uploadTargets={session.uploadTargets}
          activeReviewer={session.activeReviewer}
          allowOpenGuests={session.allowOpenGuests}
          mode={session.mode}
          onBatchComplete={() => {
            startRefreshTransition(() => {
              router.refresh();
            });
          }}
          onUploadedAny={(summary) => {
            setUploadNotice(summary);
            if (summary.needsRefresh !== false) {
              startRefreshTransition(() => {
                router.refresh();
              });
            }
          }}
        />
      )}

      {lightboxState && (
        <Lightbox
          assets={lightboxState.assets}
          currentIndex={lightboxState.index}
          onClose={closeLightbox}
          onNext={goNext}
          onPrev={goPrev}
          onJumpTo={jumpTo}
          albumName={albumName}
          watermark={watermark}
          showExifToggle={showExifPanel}
          onAssetSaved={isCollect ? markSavedOne : undefined}
        />
      )}
    </div>
  );
}

export function ProofClusterWorkspace(props: ProofClusterWorkspaceProps) {
  const albumTokens = useMemo(() => props.images.map((img) => img.id), [props.images]);

  return (
    <ProofingProvider
      albumTokens={albumTokens}
      albumName={props.albumName}
      session={props.proofSession}
    >
      <ProofClusterWorkspaceInner
        albumName={props.albumName}
        albumDescription={props.albumDescription}
        images={props.images}
        clusters={props.clusters}
        defaultToClusters={props.defaultToClusters}
        showClusteringControls={props.showClusteringControls}
        clientName={props.clientName}
        validUntil={props.validUntil}
        watermark={props.watermark}
        showExifPanel={props.showExifPanel}
        assetSignature={props.assetSignature}
      />
    </ProofingProvider>
  );
}
