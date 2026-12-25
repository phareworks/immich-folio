'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { AdminAssetMeta } from '@/lib/journalAutoCompose';
import type { PhotoBurst, TripStop } from '@/lib/travelJournal';
import { IconCheck, IconEye, IconFilm, IconSearch, IconSparkles, IconStar } from '../../Icons';
import { useAdminDictionary } from '../../AdminI18n';
import { TravelLoupeModal } from './TravelLoupeModal';
import { withBasePath } from '@/lib/basePath';

type CurateFilter = 'moments' | 'picked' | 'favorites' | 'videos' | 'all';

const CHUNK_SIZE = 80;

interface TravelCurateStepProps {
  stops: TripStop[];
  activeStopId: string | null;
  metaById: Record<string, AdminAssetMeta>;
  selectedIds: ReadonlySet<string>;
  coverAssetId?: string;
  onSelectStop: (stopId: string) => void;
  onRenameStop: (stopId: string, title: string) => void;
  onUpdateNote: (stopId: string, note: string) => void;
  onTogglePick: (assetId: string) => void;
  onToggleHero: (stopId: string, assetId: string) => void;
  onSetCover: (assetId: string) => void;
  onAutoPickStop: (stopId: string) => void;
  onSelectStopFavorites: (stopId: string) => void;
  onClearStop: (stopId: string) => void;
  onSplitAtBurst: (stopId: string, burstIndex: number) => void;
}

export function TravelCurateStep({
  stops,
  activeStopId,
  metaById,
  selectedIds,
  coverAssetId,
  onSelectStop,
  onRenameStop,
  onUpdateNote,
  onTogglePick,
  onToggleHero,
  onSetCover,
  onAutoPickStop,
  onSelectStopFavorites,
  onClearStop,
  onSplitAtBurst,
}: TravelCurateStepProps) {
  const dict = useAdminDictionary();
  const t = dict.journal.travelAssistant.curate;
  const includedStops = useMemo(() => stops.filter((s) => s.included), [stops]);
  const activeStop = useMemo(
    () => includedStops.find((s) => s.id === activeStopId) ?? includedStops[0] ?? null,
    [includedStops, activeStopId],
  );

  const [filter, setFilter] = useState<CurateFilter>('moments');
  const [query, setQuery] = useState('');
  const [expandedBurstId, setExpandedBurstId] = useState<string | null>(null);
  const [loupeAssetId, setLoupeAssetId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(CHUNK_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Reset pagination & expanded burst when changing stop or filter.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVisibleCount(CHUNK_SIZE);
    setExpandedBurstId(null);
  }, [activeStop?.id, filter, query]);

  // `[` / `]` keyboard navigation between stops.
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (loupeAssetId) return;
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
      if (!activeStop || includedStops.length < 2) return;
      const idx = includedStops.findIndex((s) => s.id === activeStop.id);
      if (e.key === '[' && idx > 0) {
        e.preventDefault();
        onSelectStop(includedStops[idx - 1].id);
      } else if (e.key === ']' && idx < includedStops.length - 1) {
        e.preventDefault();
        onSelectStop(includedStops[idx + 1].id);
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [activeStop, includedStops, loupeAssetId, onSelectStop]);

  const stopCounts = useMemo(() => {
    if (!activeStop) return { picked: 0, favorites: 0, videos: 0, moments: 0, all: 0 };
    let picked = 0;
    let favorites = 0;
    let videos = 0;
    for (const id of activeStop.assetIds) {
      if (selectedIds.has(id)) picked += 1;
      const m = metaById[id];
      if (m?.isFavorite) favorites += 1;
      if (m?.type === 'VIDEO') videos += 1;
    }
    return {
      picked,
      favorites,
      videos,
      moments: activeStop.bursts.length,
      all: activeStop.assetIds.length,
    };
  }, [activeStop, metaById, selectedIds]);

  const items = useMemo(() => {
    if (!activeStop) return [];
    const q = query.trim().toLowerCase();
    const matchesQuery = (id: string) => {
      if (!q) return true;
      const m = metaById[id];
      if (!m) return false;
      return [m.originalFileName, m.city, m.country, m.description]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    };

    if (filter === 'moments') {
      return activeStop.bursts
        .map((burst, burstIndex) => {
          const pickedInBurst = burst.assetIds.find((id) => selectedIds.has(id));
          const displayId = pickedInBurst ?? burst.representativeId;
          return { kind: 'burst' as const, burst, burstIndex, assetId: displayId };
        })
        .filter((entry) => entry.burst.assetIds.some(matchesQuery));
    }

    return activeStop.assetIds
      .filter((id) => {
        const m = metaById[id];
        if (filter === 'picked' && !selectedIds.has(id)) return false;
        if (filter === 'favorites' && !m?.isFavorite) return false;
        if (filter === 'videos' && m?.type !== 'VIDEO') return false;
        return matchesQuery(id);
      })
      .map((assetId) => ({ kind: 'asset' as const, assetId }));
  }, [activeStop, filter, query, metaById, selectedIds]);

  const visibleItems = items.slice(0, visibleCount);
  const hasMore = visibleCount < items.length;

  useEffect(() => {
    if (!hasMore || !sentinelRef.current || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((c) => c + CHUNK_SIZE);
        }
      },
      { rootMargin: '200px' },
    );
    obs.observe(sentinelRef.current);
    return () => obs.disconnect();
  }, [hasMore, visibleItems.length]);

  if (!activeStop) {
    return (
      <div className="travel-curate-stage">
        <p className="empty-hint">{t.noIncludedStops}</p>
      </div>
    );
  }

  const loupeAssetIds = items.map((item) => item.assetId);

  const renderBurstTray = (burst: PhotoBurst, burstIndex: number) => (
    <div className="travel-burst-tray">
      <div className="travel-burst-tray__head">
        <span>{t.burstHeader(burst.assetIds.length)}</span>
        <div className="travel-toolbar__group">
          {burstIndex > 0 && (
            <button
              type="button"
              className="admin-btn admin-btn-xs admin-btn-secondary"
              onClick={() => onSplitAtBurst(activeStop.id, burstIndex)}
            >
              {t.splitHere}
            </button>
          )}
          <button
            type="button"
            className="admin-btn admin-btn-xs admin-btn-ghost"
            onClick={() => setExpandedBurstId(null)}
          >
            {dict.common.close}
          </button>
        </div>
      </div>
      <div className="travel-burst-tray__grid">
        {burst.assetIds.map((id) => {
          const picked = selectedIds.has(id);
          const meta = metaById[id];
          const isBest = id === burst.representativeId;
          return (
            <div key={id} className={`travel-moment-card${picked ? ' is-picked' : ''}`}>
              <button
                type="button"
                className="travel-moment-card__pick"
                aria-pressed={picked}
                aria-label={meta?.originalFileName ?? id}
                onClick={() => onTogglePick(id)}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={withBasePath(`/api/admin/thumbnail/${encodeURIComponent(id)}`)}
                  alt=""
                  width={240}
                  height={180}
                  decoding="async"
                />
              </button>
              {picked && (
                <span className="travel-badge travel-badge--check" aria-hidden="true">
                  <IconCheck size={12} />
                </span>
              )}
              {isBest && !picked && (
                <span className="travel-badge travel-badge--hero">{t.bestFrame}</span>
              )}
              <button
                type="button"
                className="travel-loupe-btn"
                aria-label={t.openLoupe}
                onClick={() => setLoupeAssetId(id)}
              >
                <IconEye size={12} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="travel-curate-layout">
      <aside className="travel-stop-rail" aria-label={t.stopRailAria}>
        {includedStops.map((stop) => {
          const pickedCount = stop.assetIds.filter((id) => selectedIds.has(id)).length;
          return (
            <button
              key={stop.id}
              type="button"
              className={`travel-rail-item${stop.id === activeStop.id ? ' is-active' : ''}`}
              aria-current={stop.id === activeStop.id ? 'true' : undefined}
              onClick={() => onSelectStop(stop.id)}
            >
              <span className="travel-rail-item__name">{stop.title}</span>
              <span className={`travel-rail-item__count${pickedCount > 0 ? ' has-picks' : ''}`}>
                {pickedCount}/{stop.assetIds.length}
              </span>
            </button>
          );
        })}
      </aside>

      <div className="travel-curate-stage">
        <div className="travel-curate-header">
          <div className="travel-stop-card__head">
            <input
              type="text"
              className="travel-stop-title-input"
              value={activeStop.title}
              aria-label={t.stopTitle}
              onChange={(e) => onRenameStop(activeStop.id, e.target.value)}
            />
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-secondary"
              onClick={() => onAutoPickStop(activeStop.id)}
            >
              <IconSparkles size={13} /> {t.autoPickStop}
            </button>
            {stopCounts.favorites > 0 && (
              <button
                type="button"
                className="admin-btn admin-btn-sm admin-btn-secondary"
                onClick={() => onSelectStopFavorites(activeStop.id)}
              >
                <IconStar size={13} /> {t.pickFavorites}
              </button>
            )}
            {stopCounts.picked > 0 && (
              <button
                type="button"
                className="admin-btn admin-btn-sm admin-btn-ghost"
                onClick={() => onClearStop(activeStop.id)}
              >
                {t.clearStop}
              </button>
            )}
          </div>

          <textarea
            className="travel-curate-note"
            rows={2}
            value={activeStop.note}
            placeholder={t.notePlaceholder}
            aria-label={t.noteLabel}
            onChange={(e) => onUpdateNote(activeStop.id, e.target.value)}
          />

          <div className="travel-toolbar" style={{ margin: 0 }}>
            <div className="travel-toolbar__group" role="group" aria-label={t.filterLabel}>
              {(
                [
                  ['moments', t.filterMoments(stopCounts.moments)],
                  ['picked', t.filterPicked(stopCounts.picked)],
                  ['favorites', t.filterFavorites(stopCounts.favorites)],
                  ...(stopCounts.videos > 0
                    ? [['videos', t.filterVideos(stopCounts.videos)] as const]
                    : []),
                  ['all', t.filterAll(stopCounts.all)],
                ] as Array<[CurateFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`admin-btn admin-btn-xs ${filter === key ? 'admin-btn-primary' : 'admin-btn-secondary'}`}
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="settings-filter" style={{ minWidth: 200 }}>
              <IconSearch size={13} />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.searchPlaceholder}
                aria-label={t.searchPlaceholder}
              />
            </div>
          </div>
        </div>

        {visibleItems.length === 0 ? (
          <p className="empty-hint">{t.emptyFilter}</p>
        ) : (
          <div className="travel-photo-grid">
            {visibleItems.map((entry, itemIdx) => {
              const id = entry.assetId;
              const meta = metaById[id];
              const picked =
                entry.kind === 'burst'
                  ? entry.burst.assetIds.some((bid) => selectedIds.has(bid))
                  : selectedIds.has(id);
              const isHero = activeStop.heroAssetId === id;
              const isVideo = meta?.type === 'VIDEO';
              const day = (meta?.captureTime || meta?.fileCreatedAt)?.slice(0, 10) ?? '';
              const prevEntry = itemIdx > 0 ? visibleItems[itemIdx - 1] : null;
              const prevMeta = prevEntry ? metaById[prevEntry.assetId] : undefined;
              const prevDay =
                (prevMeta?.captureTime || prevMeta?.fileCreatedAt)?.slice(0, 10) ?? '';
              const showDayDivider =
                filter === 'moments' && itemIdx > 0 && Boolean(day) && day !== prevDay;

              const burstCount = entry.kind === 'burst' ? entry.burst.assetIds.length : 1;
              const isExpanded =
                entry.kind === 'burst' && expandedBurstId === entry.burst.id && burstCount > 1;

              return (
                <Fragment key={entry.kind === 'burst' ? entry.burst.id : id}>
                  {showDayDivider && (
                    <div className="travel-day-divider" style={{ gridColumn: '1 / -1' }}>
                      <span>{day}</span>
                      {entry.kind === 'burst' && entry.burstIndex > 0 && (
                        <button
                          type="button"
                          className="admin-btn admin-btn-xs admin-btn-secondary"
                          onClick={() => onSplitAtBurst(activeStop.id, entry.burstIndex)}
                        >
                          {t.splitHere}
                        </button>
                      )}
                    </div>
                  )}

                  <div className={`travel-moment-card${picked ? ' is-picked' : ''}`}>
                    <button
                      type="button"
                      className="travel-moment-card__pick"
                      aria-pressed={picked}
                      aria-label={meta?.originalFileName ?? id}
                      onClick={() => onTogglePick(id)}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={withBasePath(`/api/admin/thumbnail/${encodeURIComponent(id)}`)}
                        alt=""
                        width={320}
                        height={240}
                        decoding="async"
                        loading={itemIdx < 24 ? 'eager' : 'lazy'}
                      />
                    </button>

                    {picked && (
                      <span className="travel-badge travel-badge--check" aria-hidden="true">
                        <IconCheck size={12} />
                      </span>
                    )}
                    {meta?.isFavorite && (
                      <span className="travel-badge travel-badge--fav" aria-hidden="true">
                        <IconStar size={11} />
                      </span>
                    )}
                    {isHero && (
                      <span className="travel-badge travel-badge--hero">{t.heroBadge}</span>
                    )}
                    {!isHero && isVideo && (
                      <span className="travel-badge travel-badge--video" aria-label={t.video}>
                        <IconFilm size={11} />
                      </span>
                    )}

                    {burstCount > 1 && entry.kind === 'burst' && (
                      <button
                        type="button"
                        className="travel-burst-btn"
                        aria-expanded={isExpanded}
                        aria-label={t.expandBurst(burstCount)}
                        onClick={() => setExpandedBurstId(isExpanded ? null : entry.burst.id)}
                      >
                        ×{burstCount}
                      </button>
                    )}

                    <button
                      type="button"
                      className="travel-loupe-btn"
                      aria-label={t.openLoupe}
                      onClick={() => setLoupeAssetId(id)}
                    >
                      <IconEye size={12} />
                    </button>
                  </div>

                  {isExpanded &&
                    entry.kind === 'burst' &&
                    renderBurstTray(entry.burst, entry.burstIndex)}
                </Fragment>
              );
            })}
          </div>
        )}

        {hasMore && (
          <div ref={sentinelRef} className="travel-sentinel">
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-secondary"
              onClick={() => setVisibleCount((c) => c + CHUNK_SIZE)}
            >
              {t.loadMore(items.length - visibleCount)}
            </button>
          </div>
        )}
      </div>

      {loupeAssetId && (
        <TravelLoupeModal
          assetIds={loupeAssetIds}
          currentAssetId={loupeAssetId}
          metaById={metaById}
          selectedIds={selectedIds}
          heroAssetId={activeStop.heroAssetId}
          coverAssetId={coverAssetId}
          bursts={activeStop.bursts}
          onNavigate={setLoupeAssetId}
          onTogglePick={onTogglePick}
          onToggleHero={(assetId) => onToggleHero(activeStop.id, assetId)}
          onSetCover={onSetCover}
          onClose={() => setLoupeAssetId(null)}
        />
      )}
    </div>
  );
}
