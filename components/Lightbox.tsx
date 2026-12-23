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

import { useState, useEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { PhotoItem } from '@/app/[...path]/PhotoGrid';
import { useExif } from '@/hooks/useExif';
import { useSwipe } from '@/hooks/useSwipe';
import { useWakeLock } from '@/hooks/useWakeLock';
import { useZoom } from '@/hooks/useZoom';
import { zoomFitsDevice } from '@/lib/zoom';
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
import { buildPhotoPermalink } from '@/lib/photoHash';
import { trapTabKey } from '@/lib/focusTrap';
import { canonicalImageUrl } from '@/lib/imageSize';
import {
  LIVING_ROOM_SPEEDS,
  nextSlideshowSpeed,
  pickRandomNextIndex,
  type SlideshowSpeed,
} from '@/lib/slideshow';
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
  albumName?: string;
  watermark?: LightboxWatermark;
  /**
   * Show the EXIF ("Info") toggle. Off for editorial contexts such as journal
   * entries, where a technical data panel interrupts the story.
   */
  showExifToggle?: boolean;
}

const COARSE_POINTER = '(pointer: coarse)';

function subscribeCoarsePointer(onChange: () => void): () => void {
  const query = window.matchMedia?.(COARSE_POINTER);
  query?.addEventListener?.('change', onChange);
  return () => query?.removeEventListener?.('change', onChange);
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

/**
 * Whether this browser can put an element in fullscreen. `fullscreenEnabled`
 * is the honest gate: iPhone Safari implements the API on `<video>` only, so
 * the key and its shortcut row are simply absent there rather than failing
 * silently.
 */
function useCanFullscreen(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => !!document.fullscreenEnabled,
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
  albumName,
  watermark,
  showExifToggle = true,
}: LightboxProps) {
  const t = useDictionary();
  const [showExif, setShowExif] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const canFullscreen = useCanFullscreen();
  const canShare = useCanShare();
  const { exifData, exifLoading, fetchExif, clearExif } = useExif();
  const [imageLoaded, setImageLoaded] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [speedToast, setSpeedToast] = useState<string | null>(null);
  const speedToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * 'manual' is the honest outcome when the clipboard is unavailable — which is
   * not a rarity here: `navigator.clipboard` is undefined outside a secure
   * context, and a self-hosted portfolio reached over plain http on a LAN is
   * exactly that. The link is then shown for the visitor to copy by hand
   * rather than the button appearing to do nothing.
   */
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');
  /**
   * Slideshow interval in seconds, or null for off. Controlled both via the
   * living-room Play/Pause + speed controls and the `s` keyboard shortcut.
   */
  const [slideshowSeconds, setSlideshowSeconds] = useState<SlideshowSpeed>(() =>
    initialSlideshow && assets.length > 1 ? 5 : null,
  );
  const [slideshowShuffle, setSlideshowShuffle] = useState(false);
  const [chromeHidden, setChromeHidden] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const commentInputRef = useRef<HTMLTextAreaElement>(null);
  // State, not a ref: useZoom attaches its listeners when this element
  // appears, which is after the portal mounts.
  const [imageContainer, setImageContainer] = useState<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLImageElement>(null);

  const current = assets[currentIndex];
  const coarsePointer = useCoarsePointer();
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
  const isFav = proofing && current ? proofing.isFavorite(current.id) : false;
  const isProofLocked = Boolean(proofSession?.submitted);
  const hasMyBookVote = proofSession && current ? proofSession.hasBookVote(current.id) : false;
  const currentVotes = proofSession && current ? (proofSession.bookVotes[current.id] ?? []) : [];
  const isAgreedPhoto = proofSession && current ? proofSession.isAgreed(current.id) : false;
  const isNeedsEdit = proofSession && current ? proofSession.isNeedsEdit(current.id) : false;
  const assetComments = proofSession && current ? proofSession.getComments(current.id) : [];
  // Mount guard — createPortal needs document.body (client-only)
  const mounted = useIsClient();

  /*
   * What belongs to the photo on screen starts over when another one is
   * shown: its load state, and a "Copied" that was about the previous photo.
   * Reset while rendering rather than in an effect, so the new photo is never
   * drawn for a frame with the old one's state.
   */
  const [shownIndex, setShownIndex] = useState(currentIndex);
  if (shownIndex !== currentIndex) {
    setShownIndex(currentIndex);
    setImageLoaded(false);
    setMediaError(false);
    setRetryCount(0);
    setCopyState('idle');
    setCommentText('');
  }

  /*
   * Focus stays inside the dialog while it is open, and goes back to the grid
   * when it closes (#696) — to the tile of the photo that was on screen last,
   * not necessarily the one that opened the viewer, so a keyboard visitor who
   * browsed ahead continues from where they are. Tiles mark themselves with
   * `data-lightbox-index` inside a `data-lightbox-group`; without them the
   * opener gets focus back.
   *
   * The opener must be captured before anything inside the lightbox takes
   * focus (the close button auto-focuses in an effect). Capturing during the
   * initial render pass guarantees we see what was active before mount (#900).
   */
  const [opener] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );

  const indexRef = useRef(currentIndex);
  useEffect(() => {
    indexRef.current = currentIndex;
  }, [currentIndex]);

  useEffect(() => {
    const onTab = (e: KeyboardEvent) => {
      if (overlayRef.current) trapTabKey(overlayRef.current, e);
    };
    document.addEventListener('keydown', onTab);
    return () => {
      document.removeEventListener('keydown', onTab);
      const group = opener?.closest('[data-lightbox-group]');
      const tile = group?.querySelector<HTMLElement>(`[data-lightbox-index="${indexRef.current}"]`);
      const target = tile ?? opener;
      if (target?.isConnected) target.focus();
    };
  }, [opener]);

  // Auto-focus the close button when the modal mounts
  useEffect(() => {
    if (mounted) {
      closeBtnRef.current?.focus();
    }
  }, [mounted]);

  // Reset EXIF data when switching images; refetch if panel is open
  useEffect(() => {
    clearExif();
    if (showExif && current) {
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

  /** Keep the screen awake on tablets/TVs while the slideshow is running. */
  useWakeLock(slideshowSeconds !== null);

  /**
   * Auto-advance, so a gallery can run unattended at an exhibition, a fair
   * booth or on a second screen (#473), or in living-room shuffle mode.
   */
  useEffect(
    () => () => {
      if (speedToastTimerRef.current !== null) clearTimeout(speedToastTimerRef.current);
    },
    [],
  );

  const cycleSlideshow = useCallback(() => {
    const next = nextSlideshowSpeed(slideshowSeconds);
    setSlideshowSeconds(next);
    setSpeedToast(next === null ? t.lightbox.slideshowStopped : t.lightbox.slideshowSpeed(next));
    if (speedToastTimerRef.current !== null) clearTimeout(speedToastTimerRef.current);
    speedToastTimerRef.current = setTimeout(() => setSpeedToast(null), 1800);
  }, [slideshowSeconds, t.lightbox]);

  const toggleSlideshow = useCallback(() => {
    setSlideshowSeconds((speed) => (speed === null ? 5 : null));
  }, []);

  // Paused, not stopped, while zoomed or while a video plays to completion.
  const advanceSlide = useCallback(() => {
    if (slideshowShuffle && assets.length > 1 && onJumpTo) {
      onJumpTo(pickRandomNextIndex(currentIndex, assets.length));
      return;
    }
    onNext();
  }, [slideshowShuffle, assets.length, onJumpTo, currentIndex, onNext]);

  useEffect(() => {
    if (slideshowSeconds === null || zoom.zoomed || current.type === 'video') return;
    const timer = setInterval(advanceSlide, slideshowSeconds * 1000);
    return () => clearInterval(timer);
  }, [slideshowSeconds, advanceSlide, zoom.zoomed, current.type]);

  // Auto-hide chrome & cursor after 3s of inactivity during a running slideshow.
  useEffect(() => {
    const canHide =
      slideshowSeconds !== null &&
      !showExif &&
      !showComments &&
      !showShortcuts &&
      copyState === 'idle' &&
      !zoom.zoomed;
    if (!canHide) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setChromeHidden(false);
      return;
    }

    let idleTimer: number;
    const resetIdle = () => {
      setChromeHidden(false);
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => setChromeHidden(true), 3000);
    };

    idleTimer = window.setTimeout(() => setChromeHidden(true), 3000);
    window.addEventListener('pointermove', resetIdle);
    window.addEventListener('pointerdown', resetIdle);
    window.addEventListener('keydown', resetIdle);
    window.addEventListener('touchstart', resetIdle, { passive: true });

    return () => {
      window.clearTimeout(idleTimer);
      window.removeEventListener('pointermove', resetIdle);
      window.removeEventListener('pointerdown', resetIdle);
      window.removeEventListener('keydown', resetIdle);
      window.removeEventListener('touchstart', resetIdle);
    };
  }, [slideshowSeconds, showExif, showComments, showShortcuts, copyState, zoom.zoomed]);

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
    setSlideshowSeconds(null);
    onNext();
  }, [assets.length, onNext]);

  const manualPrev = useCallback(() => {
    if (assets.length <= 1) return;
    setSlideshowSeconds(null);
    onPrev();
  }, [assets.length, onPrev]);

  useEffect(() => {
    if (copyState !== 'copied') return;
    const timer = setTimeout(() => setCopyState('idle'), 2000);
    return () => clearTimeout(timer);
  }, [copyState]);

  /*
   * Real fullscreen. The overlay already covers the viewport, but the browser's
   * own chrome sits above it — tab strip, URL bar, bookmarks — which is exactly
   * the frame a photograph should not be shown in. Whether it is offered at
   * all is useCanFullscreen().
   */

  const toggleFullscreen = useCallback(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    // Every rejection here is a decision the browser is entitled to make
    // (denied permission, gesture requirement, already exiting) — the state
    // then simply stays where it was.
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void overlay.requestFullscreen().catch(() => {});
    }
  }, []);

  /*
   * The state is derived from the event, never from the click: F11, the browser
   * Esc and the window manager all leave fullscreen without asking us.
   */
  useEffect(() => {
    const syncFullscreen = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  /*
   * Leaving the lightbox by any route — X, backdrop click, Esc, a navigation —
   * unmounts this component while the document is still fullscreen. Without
   * this the visitor is left in a fullscreen *gallery page* with no obvious way
   * back. Only ever exits a fullscreen this component asked for.
   */
  useEffect(() => {
    const overlay = overlayRef.current;
    return () => {
      if (overlay && document.fullscreenElement === overlay) {
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  // Preload adjacent images (skip videos — they stream on demand)
  useEffect(() => {
    const preload = (index: number) => {
      if (index >= 0 && index < assets.length && assets[index].type !== 'video') {
        const img = new Image();
        img.src = canonicalImageUrl(assets[index].previewUrl);
      }
    };
    preload(currentIndex + 1);
    preload(currentIndex - 1);
  }, [currentIndex, assets]);

  // While zoomed one finger pans the photo, so it must not also navigate.
  const { handleTouchStart, handleTouchEnd } = useSwipe({
    onSwipeLeft: manualNext,
    onSwipeRight: manualPrev,
    enabled: !zoom.zoomed,
  });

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
          // Innermost layer first: Esc dismisses the comment drawer or shortcut
          // list, then leaves the zoom, then fullscreen, and only closes the
          // viewer once nothing is stacked on top of it.
          if (showComments) setShowComments(false);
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
          if (proofSession && current && !proofSession.submitted) {
            e.preventDefault();
            proofSession.toggleBookVote(current.id);
          }
          break;
        case 'toggleNeedsEdit':
          if (proofSession && current && !proofSession.submitted) {
            e.preventDefault();
            proofSession.toggleNeedsEdit(current.id);
          }
          break;
        case 'focusComment':
          if (proofSession && current) {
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
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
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
    toggleFullscreen,
    toggleShortcuts,
  ]);

  // Click on overlay background → close
  const handleOverlayClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === overlayRef.current) {
        onClose();
      }
    },
    [onClose],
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
    if (shortcut.availability === 'proofing') return Boolean(proofSession);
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

  const lightboxJsx = (
    <div
      className={[
        styles.overlay,
        proofSession ? styles.overlayProofing : '',
        zoom.requested ? styles.overlayZoom : '',
        chromeHidden ? styles.overlayIdle : '',
      ]
        .filter(Boolean)
        .join(' ')}
      ref={overlayRef}
      onClick={handleOverlayClick}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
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
          canZoom ? styles.zoomable : '',
          zoom.zoomed ? styles.zoomed : '',
          zoom.requested ? styles.zoomEngaged : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={{
          backgroundColor: current.dominantColor || '#000',
          backgroundImage:
            current.type !== 'video' && current.blurDataURL
              ? `url(${current.blurDataURL})`
              : undefined,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      >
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
            className={`${styles.image}${imageLoaded ? ` ${styles.imageLoaded}` : ''}`}
            src={canonicalImageUrl(current.previewUrl)}
            alt={current.caption ?? ''}
            draggable={false}
            style={zoom.imageStyle}
            onLoad={() => {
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
              <button
                type="button"
                className={`${styles.infoToggle} ${slideshowSeconds !== null ? styles.slideshowActive : ''}`}
                onClick={toggleSlideshow}
                aria-pressed={slideshowSeconds !== null}
                aria-label={
                  slideshowSeconds !== null ? t.lightbox.slideshowPause : t.lightbox.slideshowPlay
                }
                title={
                  slideshowSeconds !== null ? t.lightbox.slideshowPause : t.lightbox.slideshowPlay
                }
              >
                {slideshowSeconds !== null ? (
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
                ) : (
                  <svg
                    aria-hidden="true"
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <polygon points="6 4 20 12 6 20 6 4" />
                  </svg>
                )}
              </button>

              {slideshowSeconds !== null && (
                <>
                  {LIVING_ROOM_SPEEDS.map((seconds) => (
                    <button
                      key={seconds}
                      type="button"
                      className={`${styles.slideshowSpeedBtn}${
                        slideshowSeconds === seconds ? ` ${styles.slideshowSpeedActive}` : ''
                      }`}
                      onClick={() => setSlideshowSeconds(seconds)}
                      aria-pressed={slideshowSeconds === seconds}
                      aria-label={t.lightbox.slideshowSpeed(seconds)}
                    >
                      {seconds}s
                    </button>
                  ))}
                  {onJumpTo && (
                    <button
                      type="button"
                      className={`${styles.slideshowSpeedBtn}${
                        slideshowShuffle ? ` ${styles.slideshowSpeedActive}` : ''
                      }`}
                      onClick={() => setSlideshowShuffle((s) => !s)}
                      aria-pressed={slideshowShuffle}
                      aria-label={t.lightbox.slideshowShuffle}
                      title={t.lightbox.slideshowShuffle}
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
                        <polyline points="16 3 21 3 21 8" />
                        <line x1="4" y1="20" x2="21" y2="3" />
                        <polyline points="21 16 21 21 16 21" />
                        <line x1="15" y1="15" x2="21" y2="21" />
                        <line x1="4" y1="4" x2="9" y2="9" />
                      </svg>
                    </button>
                  )}
                  {canFullscreen && (
                    <button
                      type="button"
                      className={`${styles.slideshowSpeedBtn}${
                        isFullscreen ? ` ${styles.slideshowSpeedActive}` : ''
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
                  )}
                </>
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
              title={t.lightbox.downloadTitle}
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
              {t.lightbox.downloadShort}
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
                {proofSession.collaborative && (
                  <span
                    className={`${styles.voteBadge}${isAgreedPhoto ? ` ${styles.voteBadgeAgreed}` : ''}`}
                  >
                    {currentVotes.length}/{proofSession.reviewers.length}
                  </span>
                )}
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
            </>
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
      {proofSession && current && (
        <div
          className={styles.mobileProofTopBar}
          onTouchStart={(e) => e.stopPropagation()}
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
      {proofSession && current && (
        <div
          className={styles.mobileProofDock}
          onTouchStart={(e) => e.stopPropagation()}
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
              {proofSession.collaborative && (
                <span
                  className={`${styles.mobileVoteBadge}${
                    isAgreedPhoto && !hasMyBookVote ? ` ${styles.voteBadgeAgreed}` : ''
                  }`}
                >
                  {currentVotes.length}/{proofSession.reviewers.length}
                </span>
              )}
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
        <div className={styles.copyManual} role="status">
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
        <div id="proof-comments-panel" className={styles.commentPanel}>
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
        <div id="exif-panel" className={styles.exifPanel}>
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
        <div id="lightbox-shortcuts" className={styles.shortcutsPanel}>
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

      {slideshowSeconds !== null && !zoom.zoomed && current.type === 'image' && (
        <div
          key={`${current.id}-${slideshowSeconds}`}
          className={styles.slideshowProgress}
          style={{ animationDuration: `${slideshowSeconds}s` }}
          aria-hidden="true"
        />
      )}
    </div>
  );

  if (!mounted) return null;
  return createPortal(lightboxJsx, document.body);
}
