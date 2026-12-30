/**
 * Lightbox — fullscreen image viewer with navigation and EXIF info.
 *
 * Features:
 * - The 1440px preview, and — where zoom is on — the full-resolution file,
 *   fetched only when the visitor zooms (#467; gestures in hooks/useZoom.ts)
 * - Previous/Next navigation (arrows + swipe)
 * - Close (Esc, click outside, X button)
 * - EXIF metadata panel (fetched on demand)
 * - Keyboard shortcut list (`?` or `h`), deliberately unadvertised
 * - Real fullscreen (`f`), where the browser offers it
 * - Preloads adjacent previews (never the full-resolution files)
 */

'use client';

import { useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import type { PhotoItem } from '@/app/[...path]/PhotoGrid';
import { useExif } from '@/hooks/useExif';
import { useFullscreen } from '@/hooks/useFullscreen';
import { useIdleChrome } from '@/hooks/useIdleChrome';
import { useLightboxFocus } from '@/hooks/useLightboxFocus';
import { usePreloadNeighbors } from '@/hooks/usePreloadNeighbors';
import { useScrollLock } from '@/hooks/useScrollLock';
import { useSlideshow } from '@/hooks/useSlideshow';
import { useSwipe } from '@/hooks/useSwipe';
import { useZoom } from '@/hooks/useZoom';
import { zoomFitsDevice } from '@/lib/zoom';
import { buildKioskCleanAlbumUrl, formatPlacardMeta, type KioskConfig } from '@/lib/kiosk';
import { encodeQrMatrix, qrSvgPath } from '@/lib/qr';
import styles from './Lightbox.module.css';
import { useProofing } from './useProofing';
import {
  IconBook,
  IconHeart,
  IconMessageSquare,
  IconPencil,
  IconShare,
  IconTrash,
  IconUpload,
} from './Icons';
import { useDictionary } from './I18nProvider';
// From lib/config/schema directly: lib/config/index.ts pulls in `fs`, which a
// client component cannot import.
import { resolveWatermarkOpacity } from '@/lib/config/schema';
import { APERTURE_SIGN, formatCamera, formatLens } from '@/lib/exif';
import { fetchDownloadFile, shareFilesToPhotos, supportsNativeFileShare } from '@/lib/savePhotos';
import { buildPhotoPermalink } from '@/lib/photoHash';
import { canonicalImageUrl } from '@/lib/imageSize';
import { LIVING_ROOM_SPEEDS } from '@/lib/slideshow';
import {
  LIGHTBOX_SHORTCUTS,
  lightboxActionFor,
  shortcutDisplayKeys,
} from '@/lib/lightboxShortcuts';

export interface LightboxWatermark {
  enabled?: boolean;
  text?: string;
  opacity?: number;
  position?: 'bottom-right' | 'bottom-left' | 'center' | string;
}

interface LightboxProps {
  assets: PhotoItem[];
  currentIndex: number;
  onClose: () => void;
  onNext: () => void;
  onPrev: () => void;
  onJumpTo?: (index: number) => void;
  initialSlideshow?: boolean;
  initialKiosk?: KioskConfig;
  albumName?: string;
  /** Optional public base URL (Settings → SEO / `SITE_URL`) for kiosk QR codes. */
  siteUrl?: string | null;
  watermark?: LightboxWatermark;
  /**
   * Show the EXIF ("Info") toggle. Off for editorial contexts such as journal
   * entries, where a technical data panel interrupts the story.
   */
  showExifToggle?: boolean;
  /**
   * Called when the visitor saved/downloaded the current asset (Web Share
   * success or native download link). Collect sessions use it for the
   * device-local "already saved" marker.
   */
  onAssetSaved?: (assetId: string) => void;
}

const COARSE_POINTER = '(pointer: coarse)';
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const CROSSFADE_MS = 900;
const KEN_BURNS_VARIANTS = [
  { x: '-1.2%', y: '-0.8%' },
  { x: '1.2%', y: '-0.8%' },
  { x: '-1%', y: '1%' },
  { x: '1%', y: '0.8%' },
] as const;

function subscribeCoarsePointer(onChange: () => void): () => void {
  const query = window.matchMedia?.(COARSE_POINTER);
  query?.addEventListener?.('change', onChange);
  return () => query?.removeEventListener?.('change', onChange);
}

function subscribeReducedMotion(onChange: () => void): () => void {
  const query = window.matchMedia?.(REDUCED_MOTION);
  query?.addEventListener?.('change', onChange);
  return () => query?.removeEventListener?.('change', onChange);
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => !!window.matchMedia?.(REDUCED_MOTION)?.matches,
    () => false,
  );
}

const subscribeNothing = () => () => {};

/**
 * True once rendering on the client, false on the server and while hydrating —
 * without the extra render an effect that sets state would cost.
 */
function useIsClient(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
}

/** A touch device, where very large images are not offered for zoom. */
function useCanShare(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => typeof navigator !== 'undefined' && typeof navigator.share === 'function',
    () => false,
  );
}

function useSupportsFileShare(): boolean {
  return useSyncExternalStore(subscribeNothing, supportsNativeFileShare, () => false);
}

function useCoarsePointer(): boolean {
  return useSyncExternalStore(
    subscribeCoarsePointer,
    () => !!window.matchMedia?.(COARSE_POINTER)?.matches,
    () => false,
  );
}

export function Lightbox({
  assets,
  currentIndex,
  onClose,
  onNext,
  onPrev,
  onJumpTo,
  initialSlideshow = false,
  initialKiosk,
  albumName,
  siteUrl,
  watermark,
  showExifToggle = true,
  onAssetSaved,
}: LightboxProps) {
  const t = useDictionary();
  const routePathname = usePathname();
  const [showExif, setShowExif] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [kioskMode] = useState(() => Boolean(initialKiosk?.enabled));
  const [showPlacard, setShowPlacard] = useState(() =>
    Boolean(initialKiosk?.enabled && initialKiosk.placard),
  );
  const [showQrOverlay, setShowQrOverlay] = useState(() => Boolean(initialKiosk?.qr));
  const [kenBurns, setKenBurns] = useState(() => Boolean(initialKiosk?.kenBurns));
  const [openSlideshowMenu, setOpenSlideshowMenu] = useState<'speed' | 'options' | null>(null);
  const canShare = useCanShare();
  const reducedMotion = usePrefersReducedMotion();
  const supportsFileShare = useSupportsFileShare();
  const [savingSingle, setSavingSingle] = useState(false);
  const [readySingle, setReadySingle] = useState<{ id: string; file: File } | null>(null);
  const { exifData, exifLoading, fetchExif, clearExif } = useExif();
  const [imageLoaded, setImageLoaded] = useState(false);
  const [loadedRatios, setLoadedRatios] = useState<Record<string, number>>({});
  const [outgoingAsset, setOutgoingAsset] = useState<{
    asset: PhotoItem;
    index: number;
    retryCount: number;
  } | null>(null);
  const [mediaError, setMediaError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  /**
   * 'manual' is the honest outcome when the clipboard is unavailable — which is
   * not a rarity here: `navigator.clipboard` is undefined outside a secure
   * context, and a self-hosted portfolio reached over plain http on a LAN is
   * exactly that. The link is then shown for the visitor to copy by hand
   * rather than the button appearing to do nothing.
   */
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const overlayRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const commentInputRef = useRef<HTMLTextAreaElement>(null);
  // State, not a ref: useZoom attaches its listeners when this element
  // appears, which is after the portal mounts.
  const [imageContainer, setImageContainer] = useState<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLImageElement>(null);

  const current = assets[currentIndex];
  const coarsePointer = useCoarsePointer();
  const canSaveToPhotos = supportsFileShare && coarsePointer;
  const activeReadySingle = readySingle && readySingle.id === current.id ? readySingle.file : null;
  const handleDownloadClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (!current?.downloadUrl) return;
      const savedId = current.id;
      if (!canSaveToPhotos) {
        onAssetSaved?.(savedId);
        return;
      }
      e.preventDefault();
      if (activeReadySingle) {
        setReadySingle(null);
        void shareFilesToPhotos([activeReadySingle]).then((result) => {
          if (result === 'unsupported') window.location.href = current.downloadUrl!;
          else if (result === 'shared') onAssetSaved?.(savedId);
        });
        return;
      }
      if (savingSingle) return;
      setSavingSingle(true);
      const fallbackName = `photo-${currentIndex + 1}.${current.type === 'video' ? 'mp4' : 'jpg'}`;
      void fetchDownloadFile(current.downloadUrl, fallbackName)
        .then(async (file) => {
          const result = await shareFilesToPhotos([file]);
          if (result === 'gesture-required') {
            setReadySingle({ id: current.id, file });
          } else if (result === 'unsupported') {
            window.location.href = current.downloadUrl!;
          } else if (result === 'shared') {
            onAssetSaved?.(savedId);
          }
        })
        .catch(() => {
          window.location.href = current.downloadUrl!;
        })
        .finally(() => {
          setSavingSingle(false);
        });
    },
    [canSaveToPhotos, current, currentIndex, activeReadySingle, savingSingle, onAssetSaved],
  );
  const zoomable =
    current.type === 'image' &&
    !!current.zoomUrl &&
    zoomFitsDevice(current.zoomWidth, current.zoomHeight, coarsePointer);
  const zoom = useZoom({
    photoKey: current.id,
    naturalWidth: zoomable ? current.zoomWidth : undefined,
    imageRef: previewRef,
    surface: imageContainer,
  });
  const { zoomed, reset: resetZoom, zoomIn, zoomOut } = zoom;
  /** The zoom control and keys are offered for this photo. */
  const canZoom = zoomable && zoom.enabled;
  const proofing = useProofing();
  const proofSession = proofing?.session;
  const isProofCuration = Boolean(proofSession && proofSession.mode !== 'collect');
  const isFav = proofing && current ? proofing.isFavorite(current.id) : false;
  const isProofLocked = Boolean(proofSession?.submitted);
  const hasMyBookVote = proofSession && current ? proofSession.hasBookVote(current.id) : false;
  const currentVotes = proofSession && current ? (proofSession.bookVotes[current.id] ?? []) : [];
  const isAgreedPhoto = proofSession && current ? proofSession.isAgreed(current.id) : false;
  const isNeedsEdit = proofSession && current ? proofSession.isNeedsEdit(current.id) : false;
  const assetComments = proofSession && current ? proofSession.getComments(current.id) : [];
  // Mount guard — createPortal needs document.body (client-only)
  const mounted = useIsClient();

  const {
    seconds: slideshowSeconds,
    shuffle: slideshowShuffle,
    upcomingIndex,
    speedToast,
    setSeconds: setSlideshowSeconds,
    setShuffle: setSlideshowShuffle,
    cycleSpeed: cycleSlideshow,
    toggle: toggleSlideshow,
    stop: stopSlideshow,
    advance: advanceSlide,
  } = useSlideshow({
    assetCount: assets.length,
    currentIndex,
    isVideo: current.type === 'video',
    paused: zoom.zoomed,
    initialActive: initialSlideshow || Boolean(initialKiosk?.enabled),
    initialSpeed: initialKiosk?.enabled ? initialKiosk.interval : undefined,
    initialShuffle: initialKiosk?.shuffle ?? false,
    onNext,
    onJumpTo,
    formatStopped: t.lightbox.slideshowStopped,
    formatSpeed: t.lightbox.slideshowSpeed,
  });

  const isCrossfadeStage =
    slideshowSeconds !== null && !zoom.zoomed && !zoom.requested && current.type === 'image';

  /*
   * What belongs to the photo on screen starts over when another one is
   * shown: its load state, and a "Copied" that was about the previous photo.
   * Reset while rendering rather than in an effect, so the new photo is never
   * drawn for a frame with the old one's state.
   */
  const [shownIndex, setShownIndex] = useState(currentIndex);
  if (shownIndex !== currentIndex) {
    const previous = assets[shownIndex];
    const shouldCrossfade = isCrossfadeStage && !reducedMotion && previous?.type === 'image';
    setShownIndex(currentIndex);
    setOutgoingAsset(
      shouldCrossfade && previous ? { asset: previous, index: shownIndex, retryCount } : null,
    );
    setImageLoaded(false);
    setMediaError(false);
    setRetryCount(0);
    setCopyState('idle');
    setCommentText('');
  }

  const activeOutgoing = isCrossfadeStage && !reducedMotion ? outgoingAsset : null;

  useEffect(() => {
    if (!activeOutgoing || !imageLoaded) return;
    const timer = setTimeout(() => setOutgoingAsset(null), CROSSFADE_MS + 50);
    return () => clearTimeout(timer);
  }, [activeOutgoing, imageLoaded]);

  useLightboxFocus({ overlayRef, closeBtnRef, currentIndex, mounted });
  useScrollLock(true);
  const { canFullscreen, isFullscreen, toggleFullscreen } = useFullscreen(overlayRef, mounted);
  usePreloadNeighbors(assets, currentIndex, upcomingIndex);

  // Reset EXIF data when switching images; refetch if the info panel or placard is open
  useEffect(() => {
    clearExif();
    if ((showExif || (showPlacard && slideshowSeconds !== null)) && current && showExifToggle) {
      fetchExif(current.exifUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIndex]);

  // When the toggle is turned on or the image changes while open, fetch
  const handleExifToggle = useCallback(() => {
    const next = !showExif;
    setShowExif(next);
    if (next) {
      setShowComments(false);
      if (current) fetchExif(current.exifUrl);
    }
  }, [showExif, current, fetchExif]);

  const handlePlacardToggle = useCallback(() => {
    const next = !showPlacard;
    setShowPlacard(next);
    if (next && !exifData && current && showExifToggle) {
      fetchExif(current.exifUrl);
    }
  }, [showPlacard, exifData, current, showExifToggle, fetchExif]);

  const handleCommentsToggle = useCallback(() => {
    setShowComments((prev) => {
      const next = !prev;
      if (next) {
        setShowExif(false);
        requestAnimationFrame(() => commentInputRef.current?.focus());
      }
      return next;
    });
  }, []);

  const handleAddComment = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      if (!proofSession || !current || commentBusy || proofSession.submitted) return;
      const trimmed = commentText.trim();
      if (!trimmed) return;
      setCommentBusy(true);
      const ok = await proofSession.addComment(current.id, trimmed);
      setCommentBusy(false);
      if (ok) setCommentText('');
    },
    [proofSession, current, commentBusy, commentText],
  );

  const toggleShortcuts = useCallback(() => {
    setShowShortcuts((open) => !open);
  }, []);

  /**
   * The deep link to the photo on screen.
   *
   * Built from `current.id` — the asset's own stable token, the same one the
   * grid already carries on every `PhotoItem` — rather than read back from
   * `location.search`, so it does not depend on the grid's query-sync effect
   * having run yet. This only supplies the affordance to copy it (#478); the
   * `?photo=<assetId>` form itself is what the grid writes and restores.
   *
   * Addressed by the photo, not a position: reordering the album, or
   * deleting a different photo, no longer repoints an already-shared link
   * (#588).
   */
  const permalink = useCallback(() => {
    if (typeof window === 'undefined' || !current) return '';
    return buildPhotoPermalink(window.location, current.id);
  }, [current]);

  const handleCopyLink = useCallback(() => {
    const url = permalink();
    if (!navigator.clipboard) {
      setCopyState('manual');
      return;
    }
    navigator.clipboard.writeText(url).then(
      () => setCopyState('copied'),
      () => setCopyState('manual'),
    );
  }, [permalink]);

  const handleShare = useCallback(async () => {
    const url = permalink();
    if (!url || typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      handleCopyLink();
      return;
    }
    try {
      await navigator.share({
        title: albumName || document.title,
        url,
      });
    } catch (error) {
      if ((error as { name?: string } | null)?.name === 'AbortError') return;
      handleCopyLink();
    }
  }, [permalink, albumName, handleCopyLink]);

  const activeSlideshowMenu = slideshowSeconds !== null ? openSlideshowMenu : null;
  const hasSlideshowOptions = Boolean(
    slideshowShuffle || kenBurns || showPlacard || (!proofSession && showQrOverlay),
  );

  // Auto-hide chrome & cursor after 3s of inactivity during a running slideshow.
  const chromeHidden = useIdleChrome(
    slideshowSeconds !== null &&
      activeSlideshowMenu === null &&
      !showExif &&
      !showComments &&
      !showShortcuts &&
      copyState === 'idle' &&
      !zoom.zoomed,
  );

  /*
   * Any deliberate move through the album stops the slideshow. Someone
   * reaching for an arrow has taken over; leaving the timer running would
   * yank the photo away from under them a second later.
   *
   * The timer above keeps calling the raw `onNext`, so it does not stop
   * itself.
   */
  const manualNext = useCallback(() => {
    if (assets.length <= 1) return;
    stopSlideshow();
    onNext();
  }, [assets.length, stopSlideshow, onNext]);

  const manualPrev = useCallback(() => {
    if (assets.length <= 1) return;
    stopSlideshow();
    onPrev();
  }, [assets.length, stopSlideshow, onPrev]);

  useEffect(() => {
    if (copyState !== 'copied') return;
    const timer = setTimeout(() => setCopyState('idle'), 2000);
    return () => clearTimeout(timer);
  }, [copyState]);

  // While zoomed one finger pans the photo, so it must not also navigate or dismiss.
  const {
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
    handleTouchCancel,
    dragY,
    isDragging,
  } = useSwipe({
    onSwipeLeft: manualNext,
    onSwipeRight: manualPrev,
    onSwipeDown: onClose,
    enabled: !zoom.zoomed,
    dismissEnabled:
      !zoom.zoomed &&
      !showExif &&
      !showComments &&
      !showShortcuts &&
      openSlideshowMenu === null &&
      copyState !== 'manual',
  });
  const dragProgress = dragY > 0 ? Math.min(1, dragY / 260) : 0;

  /*
   * Keyboard control and the scroll lock belong to the lightbox, not to whoever
   * opens it: PhotoGrid used to install the arrow keys itself, so every other
   * caller (EssayView, i.e. journal entries and photo essays) silently had no
   * keyboard navigation at all.
   */
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      /*
       * Bare keys only. The manual copy fallback puts a real text field on
       * screen, and a visitor pressing Cmd/Ctrl+C in it means the browser's
       * copy, not this viewer's — swallowing it would break the one gesture
       * that field exists for. Esc stays available so the viewer can always
       * be left.
       */
      const target = e.target as HTMLElement | null;
      const inTextField = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';
      if (e.key !== 'Escape' && (e.metaKey || e.ctrlKey || e.altKey || inTextField)) return;

      /*
       * Which keys exist is the catalogue's business, not this handler's — see
       * lib/lightboxShortcuts.ts. A key it does not list never gets here, and
       * the switch below is exhaustive over LightboxAction, so an action added
       * there without a branch here fails to compile rather than silently
       * doing nothing.
       */
      const action = lightboxActionFor(e.key);
      if (action === null) return;

      switch (action) {
        case 'close':
          // Innermost layer first: Esc dismisses any open slideshow popover,
          // comment drawer or shortcut list, then leaves the zoom, then
          // fullscreen, and only closes the viewer once nothing is stacked.
          if (activeSlideshowMenu) setOpenSlideshowMenu(null);
          else if (showComments) setShowComments(false);
          else if (showShortcuts) setShowShortcuts(false);
          else if (zoomed) resetZoom();
          else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
          else onClose();
          break;
        case 'next':
          manualNext();
          break;
        case 'prev':
          manualPrev();
          break;
        case 'info':
          if (showExifToggle) handleExifToggle();
          break;
        case 'slideshow':
          e.preventDefault();
          cycleSlideshow();
          break;
        case 'download':
          if (current?.downloadUrl) {
            e.preventDefault();
            window.location.href = current.downloadUrl;
          }
          break;
        case 'copyLink':
          e.preventDefault();
          handleCopyLink();
          break;
        case 'zoomIn':
          if (canZoom) zoomIn();
          break;
        case 'zoomOut':
          if (canZoom) zoomOut();
          break;
        case 'zoomReset':
          if (zoomed) resetZoom();
          break;
        case 'toggleBookVote':
          if (isProofCuration && proofSession && current && !proofSession.submitted) {
            e.preventDefault();
            proofSession.toggleBookVote(current.id);
          }
          break;
        case 'toggleNeedsEdit':
          if (isProofCuration && proofSession && current && !proofSession.submitted) {
            e.preventDefault();
            proofSession.toggleNeedsEdit(current.id);
          }
          break;
        case 'focusComment':
          if (isProofCuration && proofSession && current) {
            e.preventDefault();
            setShowExif(false);
            setShowComments(true);
            requestAnimationFrame(() => commentInputRef.current?.focus());
          }
          break;
        case 'shortcutList':
          toggleShortcuts();
          break;
        case 'fullscreen':
          if (canFullscreen) toggleFullscreen();
          break;
        default: {
          // Exhaustiveness guard: this only type-checks while every
          // LightboxAction has a branch above.
          const unhandled: never = action;
          void unhandled;
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    canFullscreen,
    canZoom,
    zoomed,
    resetZoom,
    zoomIn,
    zoomOut,
    current,
    cycleSlideshow,
    handleCopyLink,
    handleExifToggle,
    onClose,
    manualNext,
    manualPrev,
    showExifToggle,
    showComments,
    showShortcuts,
    proofSession,
    isProofCuration,
    toggleFullscreen,
    toggleShortcuts,
  ]);

  // Click on overlay background → close
  const handleOverlayClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === overlayRef.current) {
        if (activeSlideshowMenu) {
          setOpenSlideshowMenu(null);
          return;
        }
        onClose();
      }
    },
    [activeSlideshowMenu, onClose],
  );

  /*
   * The advertised shortcuts, resolved from the shared catalogue.
   *
   * The set of keys lives in lib/lightboxShortcuts.ts because the admin help
   * renders the same list; only the two labels that depend on current state
   * are decided here.
   */
  const shortcutRows = LIGHTBOX_SHORTCUTS.filter((shortcut) => {
    if (shortcut.availability === 'exifPanel') return showExifToggle;
    if (shortcut.availability === 'fullscreen') return canFullscreen;
    if (shortcut.availability === 'download') return Boolean(current?.downloadUrl);
    if (shortcut.availability === 'zoom') return canZoom;
    if (shortcut.availability === 'proofing') return isProofCuration;
    return true;
  }).map((shortcut) => {
    let label: string = t.lightbox[shortcut.labelKey];
    if (shortcut.labelKey === 'shortcutFullscreen' && isFullscreen) {
      label = t.lightbox.shortcutExitFullscreen;
    }
    if (shortcut.labelKey === 'shortcutSlideshow' && slideshowSeconds !== null) {
      label = t.lightbox.shortcutSlideshowRunning(slideshowSeconds);
    }
    return { keys: shortcutDisplayKeys(shortcut), label };
  });

  const placardMeta = useMemo(() => formatPlacardMeta(exifData, current), [exifData, current]);

  const qrData = useMemo(() => {
    if (!showQrOverlay || Boolean(proofSession) || !mounted || typeof window === 'undefined') {
      return null;
    }
    try {
      const pathname = routePathname || window.location.pathname;
      const cleanUrl = buildKioskCleanAlbumUrl(
        {
          origin: window.location.origin,
          pathname,
          search: window.location.search,
        },
        siteUrl,
      );
      const matrix = encodeQrMatrix(cleanUrl, 'M');
      return {
        size: matrix.size,
        path: qrSvgPath(matrix),
        url: cleanUrl,
      };
    } catch {
      return null;
    }
  }, [showQrOverlay, proofSession, mounted, routePathname, siteUrl]);

  const kenBurnsStyle = (index: number, asset: PhotoItem) => {
    const len = KEN_BURNS_VARIANTS.length;
    const variant = KEN_BURNS_VARIANTS[((index % len) + len) % len];
    const ratio =
      loadedRatios[asset.id] ??
      (asset.aspectRatio && Number.isFinite(asset.aspectRatio) && asset.aspectRatio > 0
        ? asset.aspectRatio
        : undefined);
    return {
      '--kb-duration': `${(slideshowSeconds ?? 0) + 1.2}s`,
      '--kb-x': variant.x,
      '--kb-y': variant.y,
      ...(ratio ? { '--photo-ratio': String(ratio) } : {}),
    } as React.CSSProperties;
  };
  const kenBurnsActive =
    kenBurns && isCrossfadeStage && imageLoaded && !reducedMotion && slideshowSeconds !== null;

  useEffect(() => {
    const img = previewRef.current;
    if (!img || !img.complete || !img.naturalWidth || !img.naturalHeight) return;
    const ratio = img.naturalWidth / img.naturalHeight;
    img.style.setProperty('--photo-ratio', String(ratio));
    setLoadedRatios((prev) =>
      prev[current.id] === ratio ? prev : { ...prev, [current.id]: ratio },
    );
  }, [current.id, retryCount]);

  const lightboxJsx = (
    <div
      className={[
        styles.overlay,
        isProofCuration ? styles.overlayProofing : '',
        zoom.requested ? styles.overlayZoom : '',
        kioskMode && slideshowSeconds !== null && !zoom.zoomed ? styles.overlayKiosk : '',
        chromeHidden ? styles.overlayIdle : '',
        dragY > 0 ? styles.overlayDragging : '',
      ]
        .filter(Boolean)
        .join(' ')}
      ref={overlayRef}
      style={
        dragY > 0 ? ({ '--drag-progress': String(dragProgress) } as React.CSSProperties) : undefined
      }
      onClick={handleOverlayClick}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      role="dialog"
      aria-modal="true"
      aria-label={t.lightbox.viewer}
    >
      {/* Close button */}
      <button
        ref={closeBtnRef}
        className={styles.close}
        onClick={onClose}
        aria-label={t.lightbox.close}
        title={t.lightbox.closeTitle}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>

      {/* Previous button */}
      {assets.length > 1 && (
        <button
          className={`${styles.nav} ${styles.navPrev}`}
          onClick={manualPrev}
          aria-label={t.lightbox.previous}
          title={t.lightbox.previousTitle}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
      )}

      {/* Image or Video */}
      <div
        ref={setImageContainer}
        className={[
          styles.imageContainer,
          isCrossfadeStage ? styles.stageCrossfade : '',
          kioskMode && isCrossfadeStage ? styles.stageKiosk : '',
          canZoom ? styles.zoomable : '',
          zoom.zoomed ? styles.zoomed : '',
          zoom.requested ? styles.zoomEngaged : '',
          isDragging
            ? styles.imageContainerDragging
            : !zoom.zoomed
              ? styles.imageContainerSnap
              : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={
          isCrossfadeStage
            ? dragY > 0
              ? {
                  transform: `translate3d(0, ${dragY}px, 0) scale(${(1 - dragProgress * 0.14).toFixed(3)})`,
                }
              : undefined
            : {
                backgroundColor: current.dominantColor || '#000',
                backgroundImage:
                  current.type !== 'video' && current.blurDataURL
                    ? `url(${current.blurDataURL})`
                    : undefined,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                ...(dragY > 0
                  ? {
                      transform: `translate3d(0, ${dragY}px, 0) scale(${(1 - dragProgress * 0.14).toFixed(3)})`,
                    }
                  : {}),
              }
        }
      >
        {activeOutgoing && (
          // Same key as when it was the current photo, so React keeps the element
          // and its pan and zoom carries on through the fade instead of resetting.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${activeOutgoing.asset.id}-${activeOutgoing.retryCount}`}
            className={`${styles.crossfadeLayer} ${styles.crossfadeOutgoing}${
              imageLoaded ? ` ${styles.crossfadeOutgoingFade}` : ''
            }${kenBurns ? ` ${styles.kenBurnsActive}` : ''}`}
            style={kenBurns ? kenBurnsStyle(activeOutgoing.index, activeOutgoing.asset) : undefined}
            src={canonicalImageUrl(activeOutgoing.asset.previewUrl)}
            alt=""
            aria-hidden="true"
            draggable={false}
          />
        )}
        {current.type === 'video' && current.videoUrl ? (
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video
            key={`${current.id}-${retryCount}`}
            className={`${styles.image}${imageLoaded ? ` ${styles.imageLoaded}` : ''}`}
            src={current.videoUrl}
            controls
            autoPlay={slideshowSeconds !== null}
            playsInline
            onCanPlay={() => {
              setImageLoaded(true);
              setMediaError(false);
            }}
            onEnded={() => {
              if (slideshowSeconds !== null) advanceSlide();
            }}
            onError={() => {
              console.error(`[Lightbox] Failed to load video: ${current.videoUrl}`);
              setMediaError(true);
              setImageLoaded(false);
            }}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${current.id}-${retryCount}`}
            ref={previewRef}
            className={
              isCrossfadeStage
                ? [
                    styles.crossfadeLayer,
                    styles.crossfadeIncoming,
                    imageLoaded ? styles.crossfadeIncomingLoaded : '',
                    kenBurnsActive ? styles.kenBurnsActive : '',
                  ]
                    .filter(Boolean)
                    .join(' ')
                : `${styles.image}${imageLoaded ? ` ${styles.imageLoaded}` : ''}`
            }
            src={canonicalImageUrl(current.previewUrl)}
            alt={current.caption ?? ''}
            draggable={false}
            style={
              isCrossfadeStage
                ? kenBurnsActive
                  ? kenBurnsStyle(currentIndex, current)
                  : undefined
                : zoom.imageStyle
            }
            onLoad={(e) => {
              const { naturalWidth, naturalHeight, style } = e.currentTarget;
              if (naturalWidth && naturalHeight) {
                const ratio = naturalWidth / naturalHeight;
                style.setProperty('--photo-ratio', String(ratio));
                setLoadedRatios((prev) =>
                  prev[current.id] === ratio ? prev : { ...prev, [current.id]: ratio },
                );
              }
              setImageLoaded(true);
              setMediaError(false);
            }}
            onError={() => {
              console.error(`[Lightbox] Failed to load image: ${current.previewUrl}`);
              setMediaError(true);
              setImageLoaded(false);
            }}
          />
        )}

        {mediaError && (
          <div className={styles.mediaError} role="alert">
            <p>{t.lightbox.loadFailed}</p>
            <button
              type="button"
              className={styles.mediaErrorRetry}
              onClick={() => {
                setMediaError(false);
                setImageLoaded(false);
                setRetryCount((c) => c + 1);
              }}
            >
              {t.error.tryAgain}
            </button>
          </div>
        )}

        {/*
          The full-resolution file, mounted on the first zoom and not before.
          It covers the preview's own box under the same transform, so when it
          arrives it replaces the scaled-up preview without moving. Keyed by
          the photo, so a new photo never shows the last one's file.
        */}
        {current.type === 'image' &&
          current.zoomUrl &&
          zoom.requested &&
          zoom.status !== 'failed' && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={current.id}
              className={`${styles.zoomImage}${zoom.status === 'loaded' ? ` ${styles.zoomImageLoaded}` : ''}`}
              src={current.zoomUrl}
              alt=""
              aria-hidden="true"
              draggable={false}
              style={zoom.imageStyle}
              onLoad={(e) => zoom.onFullLoad(e.currentTarget)}
              onError={zoom.onFullError}
            />
          )}

        {watermark?.enabled && watermark.text && (
          <div
            className={`${styles.watermark} ${
              watermark.position === 'bottom-left'
                ? styles.watermark_bottom_left
                : watermark.position === 'center'
                  ? styles.watermark_center
                  : styles.watermark_bottom_right
            }`}
            style={{ opacity: resolveWatermarkOpacity(watermark.opacity) }}
          >
            {watermark.text}
          </div>
        )}
      </div>

      {/* Next button */}
      {assets.length > 1 && (
        <button
          className={`${styles.nav} ${styles.navNext}`}
          onClick={manualNext}
          aria-label={t.lightbox.next}
          title={t.lightbox.nextTitle}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="9 6 15 12 9 18" />
          </svg>
        </button>
      )}

      {speedToast && (
        <div className={styles.speedToast} aria-hidden="true">
          {speedToast}
        </div>
      )}

      {/*
        Slideshow state, announced but not drawn: a badge over a photograph
        would be paid for by every visitor, and the shortcut list already
        carries the speed for anyone who wants to see it.
      */}
      <p className="sr-only" role="status">
        {slideshowSeconds === null
          ? t.lightbox.slideshowStopped
          : t.lightbox.slideshowRunning(slideshowSeconds)}
      </p>

      {/* Zoom loading, for screen readers; sighted visitors see the spinner
          in the zoom button. */}
      <p className="sr-only" role="status">
        {zoom.zoomed && zoom.status === 'loading' ? t.lightbox.zoomLoading : ''}
      </p>

      {/* No full-resolution file: say so once, and stay on the preview. */}
      {zoom.status === 'failed' && (
        <div key={current.id} className={styles.zoomNotice} role="status">
          {t.lightbox.zoomUnavailable}
        </div>
      )}

      {/*
        One bottom bar rather than five separately anchored controls.
        They used to carry hard-coded offsets, which broke in two ways: the
        info button grows when its label becomes "Hide info" and walked into
        the favourite button, and the left-hand controls ran into the centred
        counter on a narrow viewport. A flex row cannot collide with itself.

        The bar itself ignores pointer events so it does not swallow clicks
        on the photograph behind it; each group takes them back.
      */}
      <div className={styles.bottomBar}>
        <div className={`${styles.bottomBarGroup} ${styles.bottomBarLeft}`}>
          {/* Share sheet on mobile/Safari (`navigator.share`), or Copy link fallback */}
          {canShare ? (
            <button
              className={styles.infoToggle}
              onClick={handleShare}
              aria-label={t.lightbox.share}
              title={t.lightbox.share}
            >
              <IconShare size={14} aria-hidden="true" />
              {copyState === 'copied' ? t.lightbox.copied : t.lightbox.shareShort}
            </button>
          ) : (
            <button
              className={styles.infoToggle}
              onClick={handleCopyLink}
              aria-label={t.lightbox.copyLink}
              title={t.lightbox.copyLinkTitle}
            >
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
              {copyState === 'copied' ? t.lightbox.copied : t.lightbox.copyLinkShort}
            </button>
          )}

          {/* Living-room slideshow controls */}
          {assets.length > 1 && (
            <div className={styles.slideshowControls}>
              {slideshowSeconds === null ? (
                <button
                  type="button"
                  className={styles.infoToggle}
                  onClick={toggleSlideshow}
                  aria-pressed={false}
                  aria-label={t.lightbox.slideshowPlay}
                  title={t.lightbox.slideshowPlay}
                >
                  <svg
                    aria-hidden="true"
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <polygon points="6 4 20 12 6 20 6 4" />
                  </svg>
                </button>
              ) : (
                <div className={styles.slideshowGroup}>
                  <button
                    type="button"
                    className={styles.slideshowGroupBtn}
                    onClick={toggleSlideshow}
                    aria-pressed={true}
                    aria-label={t.lightbox.slideshowPause}
                    title={t.lightbox.slideshowPause}
                  >
                    <svg
                      aria-hidden="true"
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                    >
                      <rect x="6" y="4" width="4" height="16" rx="1" />
                      <rect x="14" y="4" width="4" height="16" rx="1" />
                    </svg>
                  </button>

                  <span className={styles.slideshowDivider} aria-hidden="true" />

                  <div
                    className={styles.slideshowPopoverWrap}
                    onMouseEnter={() => setOpenSlideshowMenu('speed')}
                    onMouseLeave={() => setOpenSlideshowMenu(null)}
                  >
                    <button
                      type="button"
                      className={`${styles.slideshowGroupBtn} ${styles.slideshowIntervalTrigger}${
                        activeSlideshowMenu === 'speed' ? ` ${styles.slideshowGroupBtnOpen}` : ''
                      }`}
                      onClick={() => setOpenSlideshowMenu((m) => (m === 'speed' ? null : 'speed'))}
                      aria-haspopup="menu"
                      aria-expanded={activeSlideshowMenu === 'speed'}
                      aria-label={t.lightbox.slideshowInterval}
                      title={t.lightbox.slideshowInterval}
                    >
                      <span>{slideshowSeconds}s</span>
                      <svg
                        aria-hidden="true"
                        width="10"
                        height="10"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="6 15 12 9 18 15" />
                      </svg>
                    </button>

                    {activeSlideshowMenu === 'speed' && (
                      <div className={styles.slideshowPopover}>
                        <div
                          className={`${styles.slideshowPopoverInner} ${styles.slideshowSpeedRow}`}
                        >
                          {LIVING_ROOM_SPEEDS.map((seconds) => (
                            <button
                              key={seconds}
                              type="button"
                              className={`${styles.slideshowSpeedPill}${
                                slideshowSeconds === seconds
                                  ? ` ${styles.slideshowSpeedPillActive}`
                                  : ''
                              }`}
                              onClick={() => {
                                setSlideshowSeconds(seconds);
                                setOpenSlideshowMenu(null);
                              }}
                              aria-pressed={slideshowSeconds === seconds}
                              aria-label={t.lightbox.slideshowSpeed(seconds)}
                            >
                              {seconds}s
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <span className={styles.slideshowDivider} aria-hidden="true" />

                  <div
                    className={styles.slideshowPopoverWrap}
                    onMouseEnter={() => setOpenSlideshowMenu('options')}
                    onMouseLeave={() => setOpenSlideshowMenu(null)}
                  >
                    <button
                      type="button"
                      className={`${styles.slideshowGroupBtn}${
                        activeSlideshowMenu === 'options' ? ` ${styles.slideshowGroupBtnOpen}` : ''
                      }`}
                      onClick={() =>
                        setOpenSlideshowMenu((m) => (m === 'options' ? null : 'options'))
                      }
                      aria-haspopup="menu"
                      aria-expanded={activeSlideshowMenu === 'options'}
                      aria-label={t.lightbox.slideshowOptions}
                      title={t.lightbox.slideshowOptions}
                    >
                      <svg
                        aria-hidden="true"
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <line x1="4" y1="7" x2="20" y2="7" />
                        <line x1="4" y1="17" x2="20" y2="17" />
                        <circle cx="9" cy="7" r="2" fill="currentColor" stroke="none" />
                        <circle cx="15" cy="17" r="2" fill="currentColor" stroke="none" />
                      </svg>
                      {hasSlideshowOptions && (
                        <span className={styles.slideshowActiveDot} aria-hidden="true" />
                      )}
                    </button>

                    {activeSlideshowMenu === 'options' && (
                      <div
                        className={`${styles.slideshowPopover} ${styles.slideshowOptionsPopover}`}
                      >
                        <div
                          className={`${styles.slideshowPopoverInner} ${styles.slideshowOptionsList}`}
                        >
                          {onJumpTo && (
                            <button
                              type="button"
                              className={`${styles.slideshowMenuItem}${
                                slideshowShuffle ? ` ${styles.slideshowMenuItemActive}` : ''
                              }`}
                              onClick={() => setSlideshowShuffle((s) => !s)}
                              aria-pressed={slideshowShuffle}
                            >
                              <span>{t.lightbox.slideshowShuffle}</span>
                              <span className={styles.slideshowSwitch} aria-hidden="true" />
                            </button>
                          )}
                          <button
                            type="button"
                            className={`${styles.slideshowMenuItem}${
                              kenBurns ? ` ${styles.slideshowMenuItemActive}` : ''
                            }`}
                            onClick={() => setKenBurns((v) => !v)}
                            aria-pressed={kenBurns}
                          >
                            <span>{t.lightbox.slideshowKenBurns}</span>
                            <span className={styles.slideshowSwitch} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className={`${styles.slideshowMenuItem}${
                              showPlacard ? ` ${styles.slideshowMenuItemActive}` : ''
                            }`}
                            onClick={handlePlacardToggle}
                            aria-pressed={showPlacard}
                          >
                            <span>{t.lightbox.slideshowPlacard}</span>
                            <span className={styles.slideshowSwitch} aria-hidden="true" />
                          </button>
                          {!proofSession && (
                            <button
                              type="button"
                              className={`${styles.slideshowMenuItem}${
                                showQrOverlay ? ` ${styles.slideshowMenuItemActive}` : ''
                              }`}
                              onClick={() => setShowQrOverlay((v) => !v)}
                              aria-pressed={showQrOverlay}
                            >
                              <span>{t.lightbox.slideshowQr}</span>
                              <span className={styles.slideshowSwitch} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {canFullscreen && (
                    <>
                      <span className={styles.slideshowDivider} aria-hidden="true" />
                      <button
                        type="button"
                        className={`${styles.slideshowGroupBtn}${
                          isFullscreen ? ` ${styles.slideshowGroupBtnOpen}` : ''
                        }`}
                        onClick={toggleFullscreen}
                        aria-pressed={isFullscreen}
                        aria-label={
                          isFullscreen
                            ? t.lightbox.shortcutExitFullscreen
                            : t.lightbox.shortcutFullscreen
                        }
                        title={
                          isFullscreen
                            ? t.lightbox.shortcutExitFullscreen
                            : t.lightbox.shortcutFullscreen
                        }
                      >
                        <svg
                          aria-hidden="true"
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="15 3 21 3 21 9" />
                          <polyline points="9 21 3 21 3 15" />
                          <line x1="21" y1="3" x2="14" y2="10" />
                          <line x1="3" y1="21" x2="10" y2="14" />
                        </svg>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Download the original — only when the album offers it (#475) */}
          {current?.downloadUrl && (
            <a
              className={`${styles.infoToggle} ${styles.downloadToggle}`}
              href={current.downloadUrl}
              download
              aria-label={t.lightbox.download}
              aria-busy={savingSingle || undefined}
              title={t.lightbox.downloadTitle}
              onClick={handleDownloadClick}
            >
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              {canSaveToPhotos
                ? activeReadySingle
                  ? t.proofSession.saveToPhotosReady(1)
                  : savingSingle
                    ? t.download.preparing
                    : t.proofSession.saveToPhotosSingle
                : t.lightbox.downloadShort}
            </a>
          )}
        </div>

        {/* Counter */}
        <div className={styles.counter} aria-live="polite" aria-atomic="true">
          <span className="sr-only">{t.lightbox.position(currentIndex + 1, assets.length)}</span>
          <span aria-hidden="true">
            {currentIndex + 1} / {assets.length}
          </span>
          {current?.contributor && (
            <span
              className={styles.contributorBadge}
              title={t.proofSession.uploadedBy(current.contributor)}
            >
              <IconUpload size={11} aria-hidden="true" />
              <span className={styles.contributorBadgeName}>{current.contributor}</span>
            </span>
          )}
        </div>

        <div className={`${styles.bottomBarGroup} ${styles.bottomBarRight}`}>
          {/* Zoom to 1:1 and back (#467). Icon only: the bar is already full at
              phone width, and the magnifier says what it does. */}
          {canZoom && (
            <button
              className={`${styles.infoToggle} ${styles.zoomToggle}`}
              onClick={() => zoom.toggle()}
              aria-pressed={zoom.zoomed}
              aria-busy={zoom.zoomed && zoom.status === 'loading'}
              aria-label={zoom.zoomed ? t.lightbox.zoomOut : t.lightbox.zoomIn}
              title={zoom.zoomed ? t.lightbox.zoomOutTitle : t.lightbox.zoomInTitle}
            >
              {zoom.zoomed && zoom.status === 'loading' ? (
                <span className={styles.zoomSpinner} aria-hidden="true" />
              ) : (
                <svg
                  aria-hidden="true"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="11" cy="11" r="7" />
                  <line x1="21" y1="21" x2="16" y2="16" />
                  <line x1="8" y1="11" x2="14" y2="11" />
                  {!zoom.zoomed && <line x1="11" y1="8" x2="11" y2="14" />}
                </svg>
              )}
            </button>
          )}

          {/* Proofing curation controls (session mode) or favorite button (anonymous mode) */}
          {proofSession && current ? (
            isProofCuration ? (
              <>
                <button
                  type="button"
                  className={`${styles.infoToggle}${hasMyBookVote ? ` ${styles.bookActive}` : ''}`}
                  onClick={() => proofSession.toggleBookVote(current.id)}
                  disabled={isProofLocked}
                  aria-pressed={hasMyBookVote}
                  aria-label={isProofLocked ? t.proofSession.locked : t.proofSession.bookVoteToggle}
                  title={
                    isProofLocked ? t.proofSession.locked : `${t.proofSession.bookVoteToggle} (B)`
                  }
                >
                  <IconBook size={14} aria-hidden="true" />
                  <span>{t.proofSession.bookVoteShort}</span>
                  {proofSession.collaborative &&
                    (!proofSession.allowOpenGuests && proofSession.reviewers.length > 0 ? (
                      <span
                        className={`${styles.voteBadge}${isAgreedPhoto ? ` ${styles.voteBadgeAgreed}` : ''}`}
                      >
                        {currentVotes.length}/{proofSession.reviewers.length}
                      </span>
                    ) : currentVotes.length > 0 ? (
                      <span className={styles.voteBadge}>{currentVotes.length}</span>
                    ) : null)}
                </button>
                <button
                  type="button"
                  className={`${styles.infoToggle}${isNeedsEdit ? ` ${styles.editActive}` : ''}`}
                  onClick={() => proofSession.toggleNeedsEdit(current.id)}
                  disabled={isProofLocked}
                  aria-pressed={isNeedsEdit}
                  aria-label={t.proofSession.needsEditToggle}
                  title={
                    isProofLocked ? t.proofSession.locked : `${t.proofSession.needsEditToggle} (E)`
                  }
                >
                  <IconPencil size={14} aria-hidden="true" />
                  <span>{t.proofSession.needsEditShort}</span>
                </button>
                <button
                  type="button"
                  className={`${styles.infoToggle}${
                    showComments || assetComments.length > 0 ? ` ${styles.commentActive}` : ''
                  }`}
                  onClick={handleCommentsToggle}
                  aria-expanded={showComments}
                  aria-controls="proof-comments-panel"
                  aria-label={t.proofSession.commentsToggle}
                  title={`${t.proofSession.commentsToggle} (N)`}
                >
                  <IconMessageSquare size={14} aria-hidden="true" />
                  {assetComments.length > 0 && <span>{assetComments.length}</span>}
                </button>
                {proofSession.collaborative && currentVotes.length > 0 && (
                  <span
                    className={styles.voterChips}
                    title={t.proofSession.votedBy(currentVotes.join(', '))}
                  >
                    {currentVotes.slice(0, 3).map((name) => (
                      <span key={name} className={styles.voterChip}>
                        {name}
                      </span>
                    ))}
                    {currentVotes.length > 3 && (
                      <span className={styles.voterChip}>+{currentVotes.length - 3}</span>
                    )}
                  </span>
                )}
                {!isProofLocked && (
                  <span className={styles.proofShortcutHint} aria-hidden="true">
                    {t.proofSession.shortcutHint}
                  </span>
                )}
              </>
            ) : null
          ) : (
            proofing &&
            current && (
              <button
                type="button"
                className={`${styles.infoToggle}${isFav ? ` ${styles.favActive}` : ''}`}
                aria-pressed={isFav}
                onClick={() => proofing.toggleFavorite(current.id)}
                aria-label={isFav ? t.proofing.removeFromFavorites : t.proofing.addToFavorites}
                title={isFav ? t.proofing.removeFromFavorites : t.proofing.addToFavorites}
              >
                <IconHeart size={14} fill={isFav ? 'currentColor' : 'none'} aria-hidden="true" />
                {isFav ? t.proofing.saved : t.proofing.favorite}
              </button>
            )
          )}

          {/* EXIF toggle */}
          {showExifToggle && (
            <button
              className={styles.infoToggle}
              onClick={handleExifToggle}
              aria-expanded={showExif}
              aria-controls="exif-panel"
              aria-label={t.lightbox.toggleInfo}
              title={t.lightbox.toggleInfoTitle}
            >
              {showExif ? t.lightbox.hideInfo : t.lightbox.info}
            </button>
          )}
        </div>
      </div>

      {/* Mobile-only compact proofing header (<= 640px) */}
      {isProofCuration && proofSession && current && (
        <div
          className={styles.mobileProofTopBar}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          <span className={styles.mobileProofCounter} aria-hidden="true">
            {currentIndex + 1} / {assets.length}
          </span>
          {current.contributor && (
            <span
              className={styles.mobileProofContributor}
              title={t.proofSession.uploadedBy(current.contributor)}
            >
              <IconUpload size={12} aria-hidden="true" />
              <span className={styles.mobileProofContributorName}>{current.contributor}</span>
            </span>
          )}
          {proofSession.collaborative && currentVotes.length > 0 && (
            <span
              className={styles.mobileVoterSummary}
              title={t.proofSession.votedBy(currentVotes.join(', '))}
            >
              {currentVotes.slice(0, 2).join(', ')}
              {currentVotes.length > 2 ? ` +${currentVotes.length - 2}` : ''}
            </span>
          )}
          {canZoom && (
            <button
              type="button"
              className={styles.mobileProofTopBtn}
              onClick={() => zoom.toggle()}
              aria-pressed={zoom.zoomed}
              aria-busy={zoom.zoomed && zoom.status === 'loading'}
              aria-label={zoom.zoomed ? t.lightbox.zoomOut : t.lightbox.zoomIn}
            >
              {zoom.zoomed && zoom.status === 'loading' ? (
                <span className={styles.zoomSpinner} aria-hidden="true" />
              ) : (
                <svg
                  aria-hidden="true"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="11" cy="11" r="7" />
                  <line x1="21" y1="21" x2="16" y2="16" />
                  <line x1="8" y1="11" x2="14" y2="11" />
                  {!zoom.zoomed && <line x1="11" y1="8" x2="11" y2="14" />}
                </svg>
              )}
            </button>
          )}
          {showExifToggle && (
            <button
              type="button"
              className={styles.mobileProofTopBtn}
              onClick={handleExifToggle}
              aria-expanded={showExif}
              aria-controls="exif-panel"
              aria-label={t.lightbox.toggleInfo}
            >
              {showExif ? t.lightbox.hideInfo : t.lightbox.info}
            </button>
          )}
        </div>
      )}

      {/* Mobile-only thumb-zone proofing dock (<= 640px) */}
      {isProofCuration && proofSession && current && (
        <div
          className={styles.mobileProofDock}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          <div className={styles.mobileProofRow}>
            <button
              type="button"
              className={`${styles.mobileProofBtn} ${styles.mobileProofBtnPrimary}${
                hasMyBookVote ? ` ${styles.mobileProofBtnBookActive}` : ''
              }`}
              onClick={() => proofSession.toggleBookVote(current.id)}
              disabled={isProofLocked}
              aria-pressed={hasMyBookVote}
              aria-label={isProofLocked ? t.proofSession.locked : t.proofSession.bookVoteToggle}
              title={isProofLocked ? t.proofSession.locked : t.proofSession.bookVoteToggle}
            >
              <IconBook size={18} aria-hidden="true" />
              <span>{t.proofSession.bookVoteShort}</span>
              {proofSession.collaborative &&
                (!proofSession.allowOpenGuests && proofSession.reviewers.length > 0 ? (
                  <span
                    className={`${styles.mobileVoteBadge}${
                      isAgreedPhoto && !hasMyBookVote ? ` ${styles.voteBadgeAgreed}` : ''
                    }`}
                  >
                    {currentVotes.length}/{proofSession.reviewers.length}
                  </span>
                ) : currentVotes.length > 0 ? (
                  <span className={styles.mobileVoteBadge}>{currentVotes.length}</span>
                ) : null)}
            </button>

            <button
              type="button"
              className={`${styles.mobileProofBtn}${
                isNeedsEdit ? ` ${styles.mobileProofBtnEditActive}` : ''
              }`}
              onClick={() => proofSession.toggleNeedsEdit(current.id)}
              disabled={isProofLocked}
              aria-pressed={isNeedsEdit}
              aria-label={t.proofSession.needsEditToggle}
              title={isProofLocked ? t.proofSession.locked : t.proofSession.needsEditToggle}
            >
              <IconPencil size={18} aria-hidden="true" />
              <span>{t.proofSession.needsEditShort}</span>
            </button>

            <button
              type="button"
              className={`${styles.mobileProofBtn} ${styles.mobileProofBtnIcon}${
                showComments || assetComments.length > 0
                  ? ` ${styles.mobileProofBtnCommentActive}`
                  : ''
              }`}
              onClick={handleCommentsToggle}
              aria-expanded={showComments}
              aria-controls="proof-comments-panel"
              aria-label={t.proofSession.commentsToggle}
            >
              <IconMessageSquare size={18} aria-hidden="true" />
              {assetComments.length > 0 && <span>{assetComments.length}</span>}
            </button>
          </div>

          {assets.length > 1 && (
            <div className={styles.mobileProofRow}>
              <button
                type="button"
                className={`${styles.mobileProofBtn} ${styles.mobileProofBtnNav}`}
                onClick={manualPrev}
                aria-label={t.lightbox.previous}
              >
                <svg
                  aria-hidden="true"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="15 18 9 12 15 6" />
                </svg>
                <span>{t.proofSession.prevShort}</span>
              </button>

              <button
                type="button"
                className={`${styles.mobileProofBtn} ${styles.mobileProofBtnNav}`}
                onClick={manualNext}
                aria-label={t.lightbox.next}
              >
                <span>{t.proofSession.nextShort}</span>
                <svg
                  aria-hidden="true"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="9 6 15 12 9 18" />
                </svg>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Clipboard unavailable — show the link rather than fail quietly */}
      {copyState === 'manual' && (
        <div className={styles.copyManual} role="status" data-swipe-ignore>
          <label className={styles.copyManualLabel} htmlFor="lightbox-permalink">
            {t.lightbox.copyManual}
          </label>
          <input
            id="lightbox-permalink"
            className={styles.copyManualInput}
            type="text"
            readOnly
            autoFocus
            value={permalink()}
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
      )}

      {/* Proofing comments drawer */}
      {showComments && proofSession && current && (
        <div id="proof-comments-panel" className={styles.commentPanel} data-swipe-ignore>
          <div className={styles.commentHeader}>
            <span className={styles.shortcutsTitle} style={{ margin: 0 }}>
              {t.proofSession.commentsTitle}
            </span>
            {proofSession.collaborative && currentVotes.length > 0 && (
              <span className={styles.commentVoters}>
                {t.proofSession.votedBy(currentVotes.join(', '))}
              </span>
            )}
          </div>
          {assetComments.length === 0 ? (
            <p className={styles.commentEmpty}>{t.proofSession.commentsEmpty}</p>
          ) : (
            <ul className={styles.commentList}>
              {assetComments.map((c) => (
                <li key={c.id} className={styles.commentItem}>
                  <div className={styles.commentMeta}>
                    <span className={styles.commentAuthor}>{c.author}</span>
                    <span className={styles.commentTime}>
                      {new Date(c.createdAt).toLocaleString(t.dateLocale, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {!proofSession.submitted && c.author === proofSession.activeReviewer && (
                      <button
                        type="button"
                        className={styles.commentDelete}
                        onClick={() => void proofSession.deleteComment(current.id, c.id)}
                        aria-label={t.proofSession.commentDelete}
                        title={t.proofSession.commentDelete}
                      >
                        <IconTrash size={12} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <p className={styles.commentBody}>{c.text}</p>
                </li>
              ))}
            </ul>
          )}
          {!proofSession.submitted && (
            <form className={styles.commentForm} onSubmit={handleAddComment}>
              <textarea
                ref={commentInputRef}
                className={styles.commentInput}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void handleAddComment();
                  }
                }}
                placeholder={t.proofSession.commentPlaceholder}
                aria-label={t.proofSession.commentPlaceholder}
                maxLength={500}
                rows={2}
                disabled={commentBusy}
              />
              <button
                type="submit"
                className={styles.commentSubmit}
                disabled={commentBusy || !commentText.trim()}
              >
                {t.proofSession.commentSend}
              </button>
            </form>
          )}
        </div>
      )}

      {/* EXIF panel */}
      {showExif && (
        <div id="exif-panel" className={styles.exifPanel} data-swipe-ignore>
          {exifLoading ? (
            <div className={styles.exifRow}>
              <span className={styles.exifLabel}>{t.lightbox.loading}</span>
            </div>
          ) : exifData ? (
            <>
              {exifData.description && <p className={styles.exifCaption}>{exifData.description}</p>}
              {exifData.model && (
                <div className={styles.exifRow}>
                  <span className={styles.exifLabel}>{t.lightbox.camera}</span>
                  <span className={styles.exifValue}>
                    {formatCamera(exifData.make, exifData.model)}
                  </span>
                </div>
              )}
              {formatLens(exifData.lensModel, exifData.model) && (
                <div className={styles.exifRow}>
                  <span className={styles.exifLabel}>{t.lightbox.lens}</span>
                  <span className={styles.exifValue}>
                    {formatLens(exifData.lensModel, exifData.model)}
                  </span>
                </div>
              )}
              {exifData.focalLength && (
                <div className={styles.exifRow}>
                  <span className={styles.exifLabel}>{t.lightbox.focalLength}</span>
                  <span className={styles.exifValue}>{exifData.focalLength}mm</span>
                </div>
              )}
              {exifData.fNumber && (
                <div className={styles.exifRow}>
                  <span className={styles.exifLabel}>{t.lightbox.aperture}</span>
                  <span className={styles.exifValue}>
                    <span className="exif-fsign">{APERTURE_SIGN}</span>/{exifData.fNumber}
                  </span>
                </div>
              )}
              {exifData.exposureTime && (
                <div className={styles.exifRow}>
                  <span className={styles.exifLabel}>{t.lightbox.shutter}</span>
                  <span className={styles.exifValue}>{exifData.exposureTime}s</span>
                </div>
              )}
              {exifData.iso && (
                <div className={`${styles.exifRow} ${styles.exifRowIso}`}>
                  <span className={styles.exifLabel}>{t.lightbox.iso}</span>
                  <span className={styles.exifValue}>{exifData.iso}</span>
                </div>
              )}
              {(exifData.city || exifData.country) && (
                <div className={styles.exifRow}>
                  <span className={styles.exifLabel}>{t.lightbox.location}</span>
                  <span className={styles.exifValue}>
                    {[exifData.city, exifData.country].filter(Boolean).join(', ')}
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className={styles.exifRow}>
              <span className={styles.exifLabel}>{t.lightbox.noExif}</span>
            </div>
          )}
        </div>
      )}

      {/*
        The shortcuts have no control of their own and are not advertised: a
        permanent button in the corner of a photograph costs every visitor
        something, and the keys are worth nothing to the ones who would never
        press them anyway. Whoever tries `?` or `h` finds them.
      */}
      {showShortcuts && (
        <div id="lightbox-shortcuts" className={styles.shortcutsPanel} data-swipe-ignore>
          <p className={styles.shortcutsTitle}>{t.lightbox.shortcuts}</p>
          <dl className={styles.shortcutsList}>
            {shortcutRows.map((row) => (
              <div key={row.label} className={styles.shortcutsRow}>
                <dt className={styles.shortcutsKeys}>
                  {row.keys.map((key) => (
                    <kbd key={key} className={styles.kbd}>
                      {key}
                    </kbd>
                  ))}
                </dt>
                <dd className={styles.shortcutsLabel}>{row.label}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {/* Quiet museum-style placard for exhibition / slideshow mode */}
      {showPlacard &&
        slideshowSeconds !== null &&
        !zoom.zoomed &&
        !showExif &&
        !showComments &&
        placardMeta.hasContent && (
          <aside
            key={current.id}
            className={`${styles.exhibitionPlacard}${chromeHidden ? '' : ` ${styles.exhibitionRaised}`}${activeSlideshowMenu !== null ? ` ${styles.exhibitionHidden}` : ''}`}
            aria-label={t.lightbox.slideshowPlacard}
          >
            {placardMeta.title && <p className={styles.placardTitle}>{placardMeta.title}</p>}
            {(placardMeta.gear || placardMeta.exposure) && (
              <p className={styles.placardSpecs}>
                {[placardMeta.gear, placardMeta.exposure].filter(Boolean).join(' · ')}
              </p>
            )}
            {placardMeta.location && (
              <p className={styles.placardLocation}>{placardMeta.location}</p>
            )}
          </aside>
        )}

      {/* Optional offline SVG QR code pointing to the clean album URL */}
      {showQrOverlay &&
        slideshowSeconds !== null &&
        !zoom.zoomed &&
        !showExif &&
        !showComments &&
        qrData && (
          <div
            className={`${styles.kioskQr}${chromeHidden ? '' : ` ${styles.exhibitionRaised}`}`}
            title={qrData.url}
            data-qr-url={qrData.url}
          >
            <div className={styles.kioskQrFrame}>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox={`-2 -2 ${qrData.size + 4} ${qrData.size + 4}`}
                width="88"
                height="88"
                shapeRendering="crispEdges"
                role="img"
                aria-label={t.lightbox.kioskQrCaption}
              >
                <rect
                  x="-2"
                  y="-2"
                  width={qrData.size + 4}
                  height={qrData.size + 4}
                  fill="#ffffff"
                />
                <path d={qrData.path} fill="#000000" />
              </svg>
            </div>
            <span className={styles.kioskQrCaption}>{t.lightbox.kioskQrCaption}</span>
          </div>
        )}
    </div>
  );

  if (!mounted) return null;
  return createPortal(lightboxJsx, document.body);
}
