'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AdminAssetMeta } from '@/lib/journalAutoCompose';
import type { MapTilesConfig } from '@/lib/mapTiles';
import {
  canSplitStopByAreas,
  canSplitStopByDay,
  computeTripStats,
  type HighlightPreset,
  type StopGroupingMode,
  type TripStop,
} from '@/lib/travelJournal';
import { escapeHtml } from '@/lib/escapeHtml';
import { IconArrowDown, IconArrowUp, IconSearch, IconSparkles } from '../../Icons';
import { useAdminDictionary } from '../../AdminI18n';
import { withBasePath } from '@/lib/basePath';

const LeafletMap = dynamic(() => import('@/components/LeafletMap').then((m) => m.LeafletMap), {
  ssr: false,
  loading: () => <div className="travel-map-frame" />,
});

const ALBUM_CHUNK_SIZE = 48;

export interface TravelAlbumSummary {
  id: string;
  albumName: string;
  assetCount: number;
  thumbnailAssetId: string | null;
}

interface TravelStopsStepProps {
  albums: TravelAlbumSummary[];
  albumsLoading: boolean;
  albumId: string | null;
  onSelectAlbum: (albumId: string) => void;
  assets: AdminAssetMeta[];
  metaById: Record<string, AdminAssetMeta>;
  stops: TripStop[];
  selectedIds: ReadonlySet<string>;
  groupingMode: StopGroupingMode;
  includeVideos: boolean;
  activePreset: HighlightPreset;
  mapEnabled: boolean;
  mapTiles?: MapTilesConfig;
  onChangeGrouping: (mode: StopGroupingMode) => void;
  onToggleIncludeVideos: (next: boolean) => void;
  onApplyPreset: (preset: HighlightPreset) => void;
  onRenameStop: (stopId: string, title: string) => void;
  onToggleStopIncluded: (stopId: string) => void;
  onMoveStop: (index: number, direction: -1 | 1) => void;
  onMergeWithNext: (index: number) => void;
  onSplitByDay: (stopId: string) => void;
  onSplitByAreas: (stopId: string) => void;
  onOpenStop: (stopId: string) => void;
}

export function TravelStopsStep({
  albums,
  albumsLoading,
  albumId,
  onSelectAlbum,
  assets,
  metaById,
  stops,
  selectedIds,
  groupingMode,
  includeVideos,
  activePreset,
  mapEnabled,
  mapTiles,
  onChangeGrouping,
  onToggleIncludeVideos,
  onApplyPreset,
  onRenameStop,
  onToggleStopIncluded,
  onMoveStop,
  onMergeWithNext,
  onSplitByDay,
  onSplitByAreas,
  onOpenStop,
}: TravelStopsStepProps) {
  const dict = useAdminDictionary();
  const t = dict.journal.travelAssistant;
  const ts = t.stops;
  const [albumQuery, setAlbumQuery] = useState('');
  const [visibleAlbumCount, setVisibleAlbumCount] = useState(ALBUM_CHUNK_SIZE);
  const albumSentinelRef = useRef<HTMLDivElement | null>(null);

  const filteredAlbums = useMemo(() => {
    const q = albumQuery.trim().toLowerCase();
    const sorted = [...albums].sort((a, b) => b.assetCount - a.assetCount);
    if (!q) return sorted;
    return sorted.filter((a) => a.albumName.toLowerCase().includes(q));
  }, [albums, albumQuery]);

  const visibleAlbums = filteredAlbums.slice(0, visibleAlbumCount);
  const hasMoreAlbums = visibleAlbumCount < filteredAlbums.length;

  useEffect(() => {
    if (
      albumId ||
      !hasMoreAlbums ||
      !albumSentinelRef.current ||
      typeof IntersectionObserver === 'undefined'
    ) {
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleAlbumCount((c) => c + ALBUM_CHUNK_SIZE);
        }
      },
      { rootMargin: '200px' },
    );
    obs.observe(albumSentinelRef.current);
    return () => obs.disconnect();
  }, [albumId, hasMoreAlbums, visibleAlbums.length]);

  const stats = useMemo(() => computeTripStats(assets, stops), [assets, stops]);

  const includedNumberById = useMemo(() => {
    const map = new Map<string, number>();
    let count = 0;
    for (const stop of stops) {
      if (stop.included) {
        count += 1;
        map.set(stop.id, count);
      }
    }
    return map;
  }, [stops]);

  const mapMarkers = useMemo(
    () =>
      stops
        .filter((stop) => stop.included && stop.centroid)
        .map((stop, i) => {
          const n = i + 1;
          const centroid = stop.centroid!;
          const pickedCount = stop.assetIds.filter((id) => selectedIds.has(id)).length;
          return {
            lat: centroid.lat,
            lng: centroid.lng,
            html: `<div class="map-marker">${n}</div>`,
            label: `${n}. ${stop.title}`,
            popupHtml: `<div class="map-popup"><div class="map-popup__body"><h3 class="map-popup__city">${escapeHtml(stop.title)}</h3><p class="map-popup__count">${escapeHtml(ts.stopPicked(pickedCount, stop.assetIds.length))}</p></div></div>`,
          };
        }),
    [stops, selectedIds, ts],
  );

  if (!albumId) {
    return (
      <div className="travel-album-select">
        <div className="travel-album-select__head">
          <div>
            <h1>{t.title}</h1>
            <p>{ts.albumSelectHint}</p>
          </div>
          <div className="settings-filter" style={{ minWidth: 240 }}>
            <IconSearch size={14} />
            <input
              type="search"
              value={albumQuery}
              onChange={(e) => {
                setAlbumQuery(e.target.value);
                setVisibleAlbumCount(ALBUM_CHUNK_SIZE);
              }}
              placeholder={ts.albumSearchPlaceholder}
              aria-label={ts.albumSearchPlaceholder}
            />
          </div>
        </div>
        {albumsLoading ? (
          <div className="admin-spinner" style={{ margin: '3rem auto' }} />
        ) : (
          <>
            <div className="travel-album-grid">
              {visibleAlbums.map((album, albumIdx) => (
                <button
                  key={album.id}
                  type="button"
                  className="travel-album-card"
                  onClick={() => onSelectAlbum(album.id)}
                >
                  <div className="travel-album-card__thumb">
                    {album.thumbnailAssetId && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={withBasePath(
                          `/api/admin/thumbnail/${encodeURIComponent(album.thumbnailAssetId)}`,
                        )}
                        alt=""
                        width={360}
                        height={240}
                        decoding="async"
                        loading={albumIdx < 12 ? 'eager' : 'lazy'}
                      />
                    )}
                  </div>
                  <div className="travel-album-card__body">
                    <div className="travel-album-card__name">{album.albumName}</div>
                    <div className="travel-album-card__meta">{ts.albumCount(album.assetCount)}</div>
                  </div>
                </button>
              ))}
            </div>
            {hasMoreAlbums && (
              <div ref={albumSentinelRef} className="travel-sentinel">
                <button
                  type="button"
                  className="admin-btn admin-btn-sm admin-btn-secondary"
                  onClick={() => setVisibleAlbumCount((c) => c + ALBUM_CHUNK_SIZE)}
                >
                  {t.curate.loadMore(filteredAlbums.length - visibleAlbumCount)}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="travel-stops-layout">
      <div>
        <div className="travel-toolbar">
          <div className="travel-toolbar__group">
            <span className="travel-toolbar__label">{ts.groupingLabel}</span>
            <div
              className="segmented-control segmented-control--sm"
              role="group"
              aria-label={ts.groupingLabel}
            >
              {(['by-place', 'smart', 'by-day'] as StopGroupingMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={`segment-btn${groupingMode === mode ? ' active' : ''}`}
                  aria-pressed={groupingMode === mode}
                  onClick={() => onChangeGrouping(mode)}
                >
                  {ts.grouping[mode]}
                </button>
              ))}
            </div>
          </div>

          <label className="journal-lighttable-toggle">
            <input
              type="checkbox"
              checked={includeVideos}
              onChange={(e) => onToggleIncludeVideos(e.target.checked)}
            />
            {ts.includeVideos}
          </label>
        </div>

        <div className="travel-toolbar">
          <div className="travel-toolbar__group">
            <span className="travel-toolbar__label">
              <IconSparkles size={12} /> {ts.presetsLabel}
            </span>
            {(['compact', 'balanced', 'rich', 'favorites'] as HighlightPreset[]).map((preset) => (
              <button
                key={preset}
                type="button"
                className={`admin-btn admin-btn-sm ${activePreset === preset ? 'admin-btn-primary' : 'admin-btn-secondary'}`}
                aria-pressed={activePreset === preset}
                onClick={() => onApplyPreset(preset)}
              >
                {ts.presets[preset]}
              </button>
            ))}
          </div>
        </div>

        <div className="travel-stop-list">
          {stops.map((stop, idx) => {
            const num = includedNumberById.get(stop.id);
            const badgeText = num !== undefined ? String(num) : '–';
            const pickedCount = stop.assetIds.filter((id) => selectedIds.has(id)).length;
            const previewIds = [
              ...stop.assetIds.filter((id) => selectedIds.has(id)),
              ...stop.bursts.map((b) => b.representativeId),
            ]
              .filter((id, pos, arr) => arr.indexOf(id) === pos)
              .slice(0, 4);
            const showSplitDay = canSplitStopByDay(stop, metaById);
            const showSplitAreas = canSplitStopByAreas(stop, metaById);

            return (
              <div
                key={stop.id}
                className={`travel-stop-card${stop.included ? '' : ' is-excluded'}`}
              >
                <div className="travel-stop-card__head">
                  <span className="travel-stop-num" aria-hidden="true">
                    {badgeText}
                  </span>
                  <input
                    type="text"
                    className="travel-stop-title-input"
                    value={stop.title}
                    aria-label={ts.stopTitleAria(idx + 1)}
                    onChange={(e) => onRenameStop(stop.id, e.target.value)}
                  />
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm admin-btn-ghost"
                    aria-pressed={stop.included}
                    onClick={() => onToggleStopIncluded(stop.id)}
                  >
                    {stop.included ? ts.included : ts.skipped}
                  </button>
                </div>

                <div className="travel-stop-meta">
                  <span>
                    {stop.dateStart && stop.dateEnd && stop.dateStart !== stop.dateEnd
                      ? `${stop.dateStart} – ${stop.dateEnd}`
                      : stop.dateStart || '—'}
                  </span>
                  <span>{ts.stopAssets(stop.assetIds.length, stop.bursts.length)}</span>
                  <span>{ts.stopPicked(pickedCount, stop.assetIds.length)}</span>
                </div>

                {previewIds.length > 0 && (
                  <div className="travel-stop-thumbs">
                    {previewIds.map((id) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={id}
                        src={withBasePath(`/api/admin/thumbnail/${encodeURIComponent(id)}`)}
                        alt=""
                        width={240}
                        height={160}
                        decoding="async"
                        loading={idx < 6 ? 'eager' : 'lazy'}
                      />
                    ))}
                  </div>
                )}

                <div className="travel-stop-actions">
                  <div className="travel-stop-actions__left">
                    <button
                      type="button"
                      className="admin-btn admin-btn-xs admin-btn-ghost"
                      disabled={idx === 0}
                      aria-label={ts.moveUp}
                      onClick={() => onMoveStop(idx, -1)}
                    >
                      <IconArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn-xs admin-btn-ghost"
                      disabled={idx === stops.length - 1}
                      aria-label={ts.moveDown}
                      onClick={() => onMoveStop(idx, 1)}
                    >
                      <IconArrowDown size={13} />
                    </button>
                    {showSplitDay && (
                      <button
                        type="button"
                        className="admin-btn admin-btn-xs admin-btn-secondary"
                        onClick={() => onSplitByDay(stop.id)}
                      >
                        {ts.splitByDay}
                      </button>
                    )}
                    {showSplitAreas && (
                      <button
                        type="button"
                        className="admin-btn admin-btn-xs admin-btn-secondary"
                        onClick={() => onSplitByAreas(stop.id)}
                      >
                        {ts.splitByAreas}
                      </button>
                    )}
                    {idx < stops.length - 1 && (
                      <button
                        type="button"
                        className="admin-btn admin-btn-xs admin-btn-ghost"
                        onClick={() => onMergeWithNext(idx)}
                      >
                        {ts.mergeNext}
                      </button>
                    )}
                  </div>
                  <div className="travel-stop-actions__right">
                    {stop.included && (
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-primary"
                        onClick={() => onOpenStop(stop.id)}
                      >
                        {ts.curateStop}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <aside className="travel-stops-aside">
        {mapEnabled && mapMarkers.length > 0 && (
          <div className="travel-map-card">
            <LeafletMap
              className="travel-map-frame"
              embedded
              fitMaxZoom={12}
              line
              tileConfig={mapTiles}
              markers={mapMarkers}
            />
          </div>
        )}
        <div className="travel-stats-card">
          <div className="travel-stats-grid">
            <div>
              <div className="travel-stat__label">{ts.stats.days}</div>
              <div className="travel-stat__value">{stats.dayCount || '—'}</div>
            </div>
            <div>
              <div className="travel-stat__label">{ts.stats.places}</div>
              <div className="travel-stat__value">{stats.placeCount || '—'}</div>
            </div>
            <div>
              <div className="travel-stat__label">{ts.stats.distance}</div>
              <div className="travel-stat__value">
                {stats.distanceKm > 0 ? `${stats.distanceKm} km` : '—'}
              </div>
            </div>
            <div>
              <div className="travel-stat__label">{ts.stats.favorites}</div>
              <div className="travel-stat__value">{stats.favoriteCount}</div>
            </div>
            <div>
              <div className="travel-stat__label">{ts.stats.media}</div>
              <div className="travel-stat__value">
                {stats.videoCount > 0
                  ? `${stats.photoCount} / ${stats.videoCount}`
                  : stats.photoCount}
              </div>
            </div>
            <div>
              <div className="travel-stat__label">{ts.stats.cameras}</div>
              <div className="travel-stat__value">
                {stats.cameras.length > 0 ? stats.cameras.slice(0, 2).join(', ') : '—'}
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
