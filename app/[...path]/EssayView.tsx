'use client';

import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import type { LightboxWatermark } from '@/components/Lightbox';
import { IconHeart } from '@/components/Icons';
import { BackLink } from '@/components/BackLink';
import { parsePhotoQuery, buildPhotoQuery } from '@/lib/photoHash';

const Lightbox = dynamic(
  () => import('@/components/Lightbox').then((m) => ({ default: m.Lightbox })),
  { ssr: false },
);
import { useProofing } from '@/components/useProofing';
import { ProofingProvider, ProofingModal } from '@/components/ProofingLazy';
import { FadeIn } from '@/components/FadeIn';
import { escapeHtml } from '@/lib/escapeHtml';
import type { ParsedEssay, EssayBlock } from '@/lib/essay';
import { renderInlineMarkdown } from '@/lib/essay';
import { essayPhotoSequence } from '@/lib/essaySequence';
import { extractEssayChapters, groupChapterChips } from '@/lib/essayChapters';
import type { PhotoItem } from './PhotoGrid';
import './essay.css';
import { useDictionary } from '@/components/I18nProvider';
import { formatJournalDate, journalDateTime } from '@/lib/journalDate';
import type { MapTilesConfig } from '@/lib/mapTiles';

/**
 * The map block is the only thing in an essay that needs Leaflet, and most
 * essays have none. Imported statically, LeafletMap put its wrapper and
 * Leaflet's stylesheet (render-blocking CSS) on every album, subpage and
 * journal page. The map only ever drew on the client — Leaflet itself was
 * already imported inside an effect — so the server renders the same empty
 * container it rendered before, and the wrapper arrives with the map.
 */
const LeafletMap = dynamic(() => import('@/components/LeafletMap').then((m) => m.LeafletMap), {
  ssr: false,
  loading: () => <div className="essay-map" />,
});

interface EssayViewProps {
  essay: ParsedEssay;
  assets: PhotoItem[];
  title?: string;
  subtitle?: string;
  watermark?: LightboxWatermark;
  /**
   * Client proofing — favorite hearts, the selection bar and the send-off modal.
   * Off by default: proofing is a delivery workflow for album handovers, and a
   * published story is not one. Album views opt in.
   */
  proofing?: boolean;
  /** Offer the "send by email" button in the proofing modal. */
  allowMailto?: boolean;
  /** `encodeEmail()` of the proofing recipient, when one is configured (#736). */
  encodedMailto?: string;
  /** Runtime tile-provider config for map blocks (#853). */
  mapTiles?: MapTilesConfig;
  /** Optional back link rendered above the header (#933). */
  backLinkHref?: string;
  backLinkLabel?: string;
  /** Optional footer slot (e.g., SubpageFootNav) rendered at the bottom (#933). */
  footer?: React.ReactNode;
  /**
   * Sync the open Lightbox photo with `?photo=<token>` in the address bar so
   * visitors can share direct links to any image. Disable inside admin live
   * previews so clicks there never mutate `/admin/...` URLs.
   */
  syncPhotoUrl?: boolean;
  /** Stable identifier scoping anonymous proofing favorites (#932). */
  storageId?: string;
}

function VideoPlayBadge() {
  return (
    <div className="photo-grid__item-play" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="currentColor">
        <circle cx="12" cy="12" r="12" fillOpacity="0.55" />
        <polygon points="10,8 10,16 17,12" fill="white" />
      </svg>
    </div>
  );
}

function EssayViewContent({
  essay,
  assets,
  title,
  subtitle,
  watermark,
  proofing: proofingEnabled = false,
  mapTiles,
  backLinkHref,
  backLinkLabel,
  footer,
  syncPhotoUrl = true,
}: EssayViewProps) {
  const t = useDictionary();
  const proofing = useProofing();
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const pushedHistoryRef = useRef(false);
  const chapters = useMemo(() => extractEssayChapters(essay.blocks), [essay.blocks]);
  const chapterChips = useMemo(() => groupChapterChips(chapters), [chapters]);
  const chapterIdByBlock = useMemo(
    () => new Map(chapters.map((c) => [c.blockIndex, c.id])),
    [chapters],
  );
  const showChapterNav = chapterChips.length >= 3;
  const [activeChapterId, setActiveChapterId] = useState<string | null>(
    () => chapters[0]?.id ?? null,
  );
  const activeChipId = useMemo(
    () =>
      chapterChips.find((chip) => chip.memberIds.includes(activeChapterId ?? ''))?.id ??
      chapterChips[0]?.id ??
      null,
    [chapterChips, activeChapterId],
  );
  const chaptersListRef = useRef<HTMLDivElement | null>(null);
  const chipRefs = useRef<Map<string, HTMLAnchorElement>>(new Map());

  // Map assetId / index to PhotoItem and its index in `assets`
  const assetMap = useMemo(() => {
    const map = new Map<string, { item: PhotoItem; index: number }>();
    assets.forEach((item, index) => {
      map.set(item.id, { item, index });
      // Also map by 1-based index string ("1", "2") for convenience
      map.set(`${index + 1}`, { item, index });
    });
    return map;
  }, [assets]);

  const displayTitle = title || essay.frontmatter.title;
  const displaySubtitle = subtitle || essay.frontmatter.subtitle;

  // Cover photo if specified
  const coverAsset = essay.frontmatter.coverAssetId
    ? assetMap.get(essay.frontmatter.coverAssetId)
    : undefined;

  // The lightbox walks only the photos this essay shows, in reading order —
  // not every photo of the subpage's albums (`assets`).
  const sequence = useMemo(
    () =>
      essayPhotoSequence(
        essay.blocks,
        essay.frontmatter.coverAssetId,
        (key) => assetMap.get(key)?.item,
      ),
    [essay.blocks, essay.frontmatter.coverAssetId, assetMap],
  );
  const openPhoto = useCallback(
    (item: PhotoItem) => {
      const at = sequence.findIndex((p) => p.id === item.id);
      if (at === -1) return;
      setLightboxIndex(at);
      if (syncPhotoUrl) {
        const url = window.location.pathname + buildPhotoQuery(window.location.search, item.id);
        if (pushedHistoryRef.current) {
          window.history.replaceState(null, '', url);
        } else {
          pushedHistoryRef.current = true;
          window.history.pushState(null, '', url);
        }
      }
    },
    [sequence, syncPhotoUrl],
  );

  const handleLightboxNext = useCallback(() => {
    setLightboxIndex((prev) => (prev !== null ? (prev + 1) % sequence.length : null));
  }, [sequence.length]);

  const handleLightboxPrev = useCallback(() => {
    setLightboxIndex((prev) =>
      prev !== null ? (prev - 1 + sequence.length) % sequence.length : null,
    );
  }, [sequence.length]);

  const closeLightbox = useCallback(() => {
    setLightboxIndex(null);
    if (!syncPhotoUrl) return;
    if (pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      window.history.back();
      return;
    }
    window.history.replaceState(
      null,
      '',
      window.location.pathname + buildPhotoQuery(window.location.search, null),
    );
  }, [syncPhotoUrl]);

  // Initial `?photo=<token>` deep-link check, matching PhotoGrid (#588, #933).
  useEffect(() => {
    if (!syncPhotoUrl) return;
    const token = parsePhotoQuery(window.location.search);
    if (token === null) return;
    const at = sequence.findIndex((p) => p.id === token);
    if (at >= 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLightboxIndex(at);
      return;
    }
    window.history.replaceState(
      null,
      '',
      window.location.pathname +
        buildPhotoQuery(window.location.search, null) +
        window.location.hash,
    );
  }, [sequence, syncPhotoUrl]);

  // Keep `?photo=<token>` synced when stepping Next/Prev/Jump inside Lightbox.
  useEffect(() => {
    if (!syncPhotoUrl || lightboxIndex === null) return;
    const current = sequence[lightboxIndex];
    if (!current) return;
    const query = buildPhotoQuery(window.location.search, current.id);
    const url = window.location.pathname + query;
    if (window.location.pathname + window.location.search !== url || window.location.hash) {
      window.history.replaceState(null, '', url);
    }
  }, [lightboxIndex, sequence, syncPhotoUrl]);

  // Listen for browser back/forward so Back closes the Lightbox cleanly.
  useEffect(() => {
    if (!syncPhotoUrl) return;
    const handlePopState = () => {
      const token = parsePhotoQuery(window.location.search);
      const at = token ? sequence.findIndex((p) => p.id === token) : -1;
      if (at < 0) pushedHistoryRef.current = false;
      setLightboxIndex(at >= 0 ? at : null);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [sequence, syncPhotoUrl]);

  // Track the visible chapter heading as the visitor scrolls.
  useEffect(() => {
    if (!showChapterNav) return;

    let rafId: number | null = null;
    if (syncPhotoUrl && window.location.hash) {
      const hashId = decodeURIComponent(window.location.hash.slice(1));
      if (chapters.some((c) => c.id === hashId)) {
        rafId = window.requestAnimationFrame(() => setActiveChapterId(hashId));
      }
    }

    if (typeof IntersectionObserver === 'undefined') {
      return () => {
        if (rafId !== null) window.cancelAnimationFrame(rafId);
      };
    }

    const targets = chapters
      .map((c) => document.getElementById(c.id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (targets.length === 0) {
      return () => {
        if (rafId !== null) window.cancelAnimationFrame(rafId);
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveChapterId(visible[0].target.id);
        }
      },
      { rootMargin: '-120px 0px -65% 0px', threshold: 0 },
    );
    for (const el of targets) observer.observe(el);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [chapters, showChapterNav, syncPhotoUrl]);

  // Gently center the active chip horizontally inside the strip (never scroll page vertically).
  useEffect(() => {
    if (!showChapterNav || !activeChipId) return;
    const list = chaptersListRef.current;
    const chip = chipRefs.current.get(activeChipId);
    if (!list || !chip || typeof list.scrollTo !== 'function') return;
    const targetLeft = chip.offsetLeft - list.clientWidth / 2 + chip.offsetWidth / 2;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    list.scrollTo({ left: Math.max(0, targetLeft), behavior: reduced ? 'auto' : 'smooth' });
  }, [activeChipId, showChapterNav]);

  const photoTriggerProps = (item: PhotoItem) => {
    const seqIdx = sequence.findIndex((p) => p.id === item.id);
    return {
      role: 'button' as const,
      tabIndex: 0,
      'aria-haspopup': 'dialog' as const,
      'aria-label': t.lightbox.openPhoto(seqIdx >= 0 ? seqIdx + 1 : 1),
      onClick: () => openPhoto(item),
      onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openPhoto(item);
        }
      },
    };
  };

  /**
   * One photo tile of a pair or a grid: sized by its real ratio (see
   * .essay-pair-grid), opens the lightbox, carries the proofing heart. The pair
   * used to spell this out a second time next to the photo case; a third copy
   * for the grid is where that stops.
   */
  const renderTile = ({ item }: { item: PhotoItem }, key: number) => {
    const isFav = proofing ? proofing.isFavorite(item.id) : false;
    return (
      <div
        key={key}
        className="essay-image-wrapper photo-grid__item"
        {...photoTriggerProps(item)}
        style={{
          ...(item.dominantColor ? { backgroundColor: item.dominantColor } : {}),
          flexGrow: item.aspectRatio ?? 1.5,
          aspectRatio: `${item.aspectRatio ?? 1.5}`,
        }}
      >
        <Image
          src={item.previewUrl || item.thumbUrl}
          alt=""
          fill
          sizes="(max-width: 640px) 100vw, 550px"
          loading="lazy"
          {...(item.blurDataURL
            ? { placeholder: 'blur' as const, blurDataURL: item.blurDataURL }
            : {})}
        />
        {item.type === 'video' && <VideoPlayBadge />}
        {proofing && (
          <button
            type="button"
            className="photo-grid__fav-btn"
            disabled={Boolean(proofing.session?.submitted)}
            aria-pressed={isFav}
            onClick={(e) => {
              e.stopPropagation();
              proofing.toggleFavorite(item.id);
            }}
            aria-label={
              proofing.session?.submitted
                ? t.proofSession.locked
                : isFav
                  ? t.proofing.removeFavorite
                  : t.proofing.addFavorite
            }
            style={{
              position: 'absolute',
              top: '12px',
              right: '12px',
              zIndex: 5,
              width: '44px',
              height: '44px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'none',
              border: 'none',
              cursor: proofing.session?.submitted ? 'default' : 'pointer',
              opacity: proofing.session?.submitted ? (isFav ? 0.85 : 0.35) : 1,
              color: isFav ? 'var(--lightbox-fav)' : 'rgba(255,255,255,0.85)',
              filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.6))',
            }}
          >
            <IconHeart
              size={24}
              fill={isFav ? 'currentColor' : 'none'}
              strokeWidth={2}
              aria-hidden="true"
            />
          </button>
        )}
      </div>
    );
  };

  const renderBlock = (block: EssayBlock, idx: number) => {
    switch (block.type) {
      case 'heading': {
        const Tag = `h${Math.min(block.level + 1, 4)}` as keyof React.JSX.IntrinsicElements;
        const chapterId = chapterIdByBlock.get(idx);
        return (
          <Tag key={idx} id={chapterId} className={`essay-heading essay-heading--${block.level}`}>
            {block.text}
          </Tag>
        );
      }

      case 'paragraph':
        return (
          <div key={idx} className="essay-prose" dangerouslySetInnerHTML={{ __html: block.html }} />
        );

      case 'quote':
        return (
          <blockquote key={idx} className="essay-quote">
            <div dangerouslySetInnerHTML={{ __html: block.text }} />
            {block.author && (
              <span
                className="essay-quote__author"
                // The attribution keeps its Markdown and is rendered here, like
                // the quote body, so `[link](…)` becomes an anchor (#559).
                // renderInlineMarkdown escapes everything it does not emit.
                dangerouslySetInnerHTML={{ __html: `— ${renderInlineMarkdown(block.author)}` }}
              />
            )}
          </blockquote>
        );

      case 'photo': {
        const resolved = assetMap.get(block.assetId);
        if (!resolved) return null;
        const { item } = resolved;
        const isFav = proofing ? proofing.isFavorite(item.id) : false;

        return (
          <FadeIn key={idx}>
            <figure className={`essay-figure essay-figure--${block.layout}`}>
              <div
                className="essay-image-wrapper photo-grid__item"
                {...photoTriggerProps(item)}
                style={{
                  ...(item.dominantColor ? { backgroundColor: item.dominantColor } : {}),
                  ...(item.aspectRatio ? { aspectRatio: `${item.aspectRatio}` } : {}),
                }}
              >
                <Image
                  src={item.previewUrl || item.thumbUrl}
                  alt={block.caption || ''}
                  fill
                  sizes={
                    block.layout === 'fullbleed'
                      ? '100vw'
                      : block.layout === 'wide'
                        ? '(max-width: 1100px) 100vw, 1100px'
                        : '(max-width: 768px) 100vw, 680px'
                  }
                  loading={idx < 4 ? 'eager' : 'lazy'}
                  {...(item.blurDataURL
                    ? { placeholder: 'blur' as const, blurDataURL: item.blurDataURL }
                    : {})}
                />
                {item.type === 'video' && <VideoPlayBadge />}

                {proofing && (
                  <button
                    type="button"
                    className="photo-grid__fav-btn"
                    disabled={Boolean(proofing.session?.submitted)}
                    aria-pressed={isFav}
                    onClick={(e) => {
                      e.stopPropagation();
                      proofing.toggleFavorite(item.id);
                    }}
                    aria-label={
                      proofing.session?.submitted
                        ? t.proofSession.locked
                        : isFav
                          ? t.proofing.removeFavorite
                          : t.proofing.addFavorite
                    }
                    style={{
                      position: 'absolute',
                      top: '12px',
                      right: '12px',
                      zIndex: 5,
                      width: '44px',
                      height: '44px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: 'none',
                      border: 'none',
                      cursor: proofing.session?.submitted ? 'default' : 'pointer',
                      opacity: proofing.session?.submitted ? (isFav ? 0.85 : 0.35) : 1,
                      color: isFav ? 'var(--lightbox-fav)' : 'rgba(255,255,255,0.85)',
                      filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.6))',
                    }}
                  >
                    <IconHeart
                      size={24}
                      fill={isFav ? 'currentColor' : 'none'}
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  </button>
                )}
              </div>
              {block.caption && (
                <figcaption
                  className="essay-figcaption"
                  dangerouslySetInnerHTML={{ __html: block.caption }}
                />
              )}
            </figure>
          </FadeIn>
        );
      }

      case 'photo-pair': {
        const res1 = assetMap.get(block.assetIds[0]);
        const res2 = assetMap.get(block.assetIds[1]);
        if (!res1 || !res2) return null;

        return (
          <FadeIn key={idx}>
            <div className="essay-figure essay-figure--wide">
              <div className="essay-pair-grid">{[res1, res2].map(renderTile)}</div>
              {block.caption && (
                <figcaption
                  className="essay-figcaption"
                  dangerouslySetInnerHTML={{ __html: block.caption }}
                />
              )}
            </div>
          </FadeIn>
        );
      }

      case 'photo-grid': {
        // Unresolved ids drop out individually; a grid with fewer than two
        // photos left is not a grid any more and renders as nothing, like a
        // pair with a missing half.
        const resolved = block.assetIds.flatMap((id) => {
          const r = assetMap.get(id);
          return r ? [r] : [];
        });
        if (resolved.length < 2) return null;

        // Rows of three, each justified like a pair: one shared height, widths
        // from the real ratios, nothing cropped.
        const rows: (typeof resolved)[] = [];
        for (let i = 0; i < resolved.length; i += 3) rows.push(resolved.slice(i, i + 3));

        return (
          <FadeIn key={idx}>
            <div className="essay-figure essay-figure--wide">
              <div className="essay-grid">
                {rows.map((row, rIdx) => (
                  <div key={rIdx} className="essay-grid-row">
                    {row.map(renderTile)}
                  </div>
                ))}
              </div>
              {block.caption && (
                <figcaption
                  className="essay-figcaption"
                  dangerouslySetInnerHTML={{ __html: block.caption }}
                />
              )}
            </div>
          </FadeIn>
        );
      }

      case 'facts':
        if (block.items.length === 0) return null;
        return (
          <FadeIn key={idx}>
            <dl className="essay-facts">
              {block.items.map((item, i) => (
                <div key={i} className="essay-facts__item">
                  <dt className="essay-facts__label">{item.label}</dt>
                  <dd
                    className="essay-facts__value"
                    dangerouslySetInnerHTML={{ __html: item.value }}
                  />
                </div>
              ))}
            </dl>
          </FadeIn>
        );

      case 'map': {
        // The server page attaches `pins` (typed points as typed, photo pins
        // quantised). Without them — the studio preview — the typed points
        // still show, so an author sees the map take shape while writing;
        // photo pins appear on the live page. No pins at all: no map.
        const pins =
          block.pins ??
          block.items.flatMap((item) =>
            item.kind === 'point'
              ? [
                  item.label
                    ? { lat: item.lat, lng: item.lng, label: item.label }
                    : { lat: item.lat, lng: item.lng },
                ]
              : [],
          );
        if (pins.length === 0) return null;
        return (
          <FadeIn key={idx}>
            <figure className="essay-figure essay-figure--wide">
              <LeafletMap
                className="essay-map"
                embedded
                fitMaxZoom={13}
                tileConfig={mapTiles}
                line={block.line}
                markers={pins.map((pin, i) => ({
                  lat: pin.lat,
                  lng: pin.lng,
                  html: `<div class="map-marker">${i + 1}</div>`,
                  ...(pin.label
                    ? {
                        popupHtml: `<div class="map-popup"><div class="map-popup__body"><h3 class="map-popup__city">${escapeHtml(pin.label)}</h3></div></div>`,
                      }
                    : {}),
                }))}
              />
              {block.caption && (
                <figcaption
                  className="essay-figcaption"
                  dangerouslySetInnerHTML={{ __html: block.caption }}
                />
              )}
            </figure>
          </FadeIn>
        );
      }

      default:
        return null;
    }
  };

  // The story's photos that are selected, not the whole stored set (see PhotoGrid).
  const selectedCount = proofing ? proofing.getSelectedTokens().length : 0;

  const dateText = formatJournalDate(essay.frontmatter.date, t.dateLocale);
  const dateTime = journalDateTime(essay.frontmatter.date);

  return (
    <div className="essay-container">
      <header className="essay-header">
        {backLinkHref && <BackLink href={backLinkHref} label={backLinkLabel ?? ''} />}
        {displayTitle && <h1 className="essay-header__title">{displayTitle}</h1>}
        {displaySubtitle && <p className="essay-header__subtitle">{displaySubtitle}</p>}
        {(essay.frontmatter.author || dateText) && (
          <div className="essay-header__meta">
            {essay.frontmatter.author}
            {essay.frontmatter.author && dateText && ' • '}
            {dateText && (dateTime ? <time dateTime={dateTime}>{dateText}</time> : dateText)}
          </div>
        )}
      </header>

      {coverAsset && (
        <figure className="essay-figure essay-figure--wide" style={{ marginBottom: '4rem' }}>
          <div
            className="essay-image-wrapper photo-grid__item"
            {...photoTriggerProps(coverAsset.item)}
            style={{
              ...(coverAsset.item.dominantColor
                ? { backgroundColor: coverAsset.item.dominantColor }
                : {}),
              ...(coverAsset.item.aspectRatio
                ? { aspectRatio: `${coverAsset.item.aspectRatio}` }
                : {}),
            }}
          >
            <Image
              src={coverAsset.item.previewUrl || coverAsset.item.thumbUrl}
              alt=""
              fill
              priority
              sizes="(max-width: 1100px) 100vw, 1100px"
              {...(coverAsset.item.blurDataURL
                ? { placeholder: 'blur' as const, blurDataURL: coverAsset.item.blurDataURL }
                : {})}
            />
            {coverAsset.item.type === 'video' && <VideoPlayBadge />}
          </div>
        </figure>
      )}

      {showChapterNav && (
        <nav className="essay-chapters" aria-label={t.journal.chaptersAria}>
          <div className="essay-chapters__list" ref={chaptersListRef}>
            {chapterChips.map((chip) => {
              const active = activeChipId === chip.id;
              return (
                <a
                  key={chip.id}
                  href={`#${chip.id}`}
                  ref={(el) => {
                    if (el) chipRefs.current.set(chip.id, el);
                    else chipRefs.current.delete(chip.id);
                  }}
                  className={`essay-chapters__chip${active ? ' is-active' : ''}`}
                  aria-current={active ? 'location' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    setActiveChapterId(chip.id);
                    const target = document.getElementById(chip.id);
                    if (target && typeof target.scrollIntoView === 'function') {
                      const reduced =
                        typeof window.matchMedia === 'function' &&
                        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                      target.scrollIntoView({
                        behavior: reduced ? 'auto' : 'smooth',
                        block: 'start',
                      });
                    }
                    if (syncPhotoUrl) {
                      window.history.replaceState(
                        null,
                        '',
                        `${window.location.pathname}${window.location.search}#${chip.id}`,
                      );
                    }
                  }}
                >
                  {chip.label}
                </a>
              );
            })}
          </div>
        </nav>
      )}

      <div>{essay.blocks.map(renderBlock)}</div>

      {proofing && !proofing.session && proofing.mergedProofCount > 0 && (
        <div className="proofing-merge-notice" role="status" aria-live="polite">
          <span>{t.proofing.sharedSelectionMerged(proofing.mergedProofCount)}</span>
          <button
            type="button"
            className="proofing-merge-notice__dismiss"
            onClick={proofing.dismissMergedNotice}
            aria-label={t.proofing.closeModal}
          >
            &times;
          </button>
        </div>
      )}

      {proofing && selectedCount > 0 && (
        <div className="proofing-sticky-bar">
          {/* A count, not the album grid's filter toggle: a story's layout is
              authored, so there is nothing for "show favourites" to narrow. */}
          <span className="proofing-bar__count-label">
            <IconHeart size={14} fill="currentColor" aria-hidden="true" />
            {t.proofing.selected(selectedCount)}
          </span>
          <button
            type="button"
            className="proofing-bar__share-btn"
            onClick={() => proofing.setIsModalOpen(true)}
          >
            {t.proofing.shareSelection}
          </button>
        </div>
      )}

      {proofingEnabled && <ProofingModal />}

      {footer}

      {lightboxIndex !== null && (
        <Lightbox
          assets={sequence}
          currentIndex={lightboxIndex}
          onClose={closeLightbox}
          onNext={handleLightboxNext}
          onPrev={handleLightboxPrev}
          onJumpTo={setLightboxIndex}
          albumName={displayTitle}
          watermark={watermark}
          showExifToggle={false}
        />
      )}
    </div>
  );
}

export function EssayView(props: EssayViewProps) {
  const albumTokens = useMemo(() => props.assets.map((a) => a.id), [props.assets]);

  // Without the provider useProofing() returns null, and every proofing control
  // (hearts in the grid and in the lightbox, selection bar) drops out on its own.
  if (!props.proofing) {
    return <EssayViewContent {...props} />;
  }

  return (
    <ProofingProvider
      albumTokens={albumTokens}
      // The essay's own title, so its favourites do not share the provider's
      // default key with every album (and story) on the site.
      albumName={props.title || props.essay.frontmatter.title}
      storageId={props.storageId}
      allowMailto={props.allowMailto ?? true}
      encodedMailto={props.encodedMailto}
    >
      <EssayViewContent {...props} />
    </ProofingProvider>
  );
}
