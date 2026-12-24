'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sanitizeSlug, serializeJournalMarkdown } from '@/lib/journal';
import type { AdminAssetMeta, RhythmStyle } from '@/lib/journalAutoCompose';
import type { MapTilesConfig } from '@/lib/mapTiles';
import {
  composeTravelJournal,
  detectTripStops,
  mergeAdjacentStops,
  reorderStops,
  splitStopAtBurst,
  splitStopByAreas,
  splitStopByDay,
  suggestHighlights,
  suggestHighlightsForStop,
  type HighlightPreset,
  type MapPlacement,
  type StopGroupingMode,
  type TripStop,
} from '@/lib/travelJournal';
import AdminLoadState from '../../AdminLoadState';
import { IconArrowUp } from '../../Icons';
import { adminGet, adminMutate } from '../../useAdminFetch';
import { useAdminDictionary } from '../../AdminI18n';
import { TravelStopsStep, type TravelAlbumSummary } from './TravelStopsStep';
import { TravelCurateStep } from './TravelCurateStep';
import { TravelPreviewStep } from './TravelPreviewStep';
import './travel-assistant.css';

type Step = 1 | 2 | 3;

interface SavedWizardState {
  step: Step;
  groupingMode: StopGroupingMode;
  includeVideos: boolean;
  activePreset: HighlightPreset;
  stops: TripStop[];
  selectedIds: string[];
  pinnedIds: string[];
  excludedIds: string[];
  title: string;
  slug: string;
  subtitle: string;
  intro: string;
  coverAssetId?: string;
  rhythmStyle: RhythmStyle;
  mapPlacement: MapPlacement;
  includeFacts: boolean;
  useDescriptionsAsCaptions: boolean;
  draft: boolean;
  hidden?: boolean;
}

interface TravelAssistantProps {
  initialAlbumId?: string;
  mapEnabled: boolean;
  mapTiles?: MapTilesConfig;
}

function storageKey(albumId: string): string {
  return `travel-wizard-v2-${albumId}`;
}

function readSavedState(albumId: string): SavedWizardState | null {
  try {
    const raw = window.sessionStorage.getItem(storageKey(albumId));
    if (!raw) return null;
    return JSON.parse(raw) as SavedWizardState;
  } catch {
    return null;
  }
}

export function TravelAssistant({ initialAlbumId, mapEnabled, mapTiles }: TravelAssistantProps) {
  const dict = useAdminDictionary();
  const t = dict.journal.travelAssistant;
  const labels = dict.journal.autoComposeLabels;
  const router = useRouter();

  const [step, setStep] = useState<Step>(1);
  const [albums, setAlbums] = useState<TravelAlbumSummary[]>([]);
  const [albumsLoading, setAlbumsLoading] = useState(true);
  const [albumId, setAlbumId] = useState<string | null>(initialAlbumId ?? null);

  const [assets, setAssets] = useState<AdminAssetMeta[]>([]);
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [assetsError, setAssetsError] = useState<string | null>(null);

  const [groupingMode, setGroupingMode] = useState<StopGroupingMode>('by-place');
  const [includeVideos, setIncludeVideos] = useState(false);
  const [activePreset, setActivePreset] = useState<HighlightPreset>('balanced');
  const [stops, setStops] = useState<TripStop[]>([]);
  const [activeStopId, setActiveStopId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(() => new Set());
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => new Set());

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [subtitle, setSubtitle] = useState('');
  const [intro, setIntro] = useState('');
  const [coverAssetId, setCoverAssetId] = useState<string | undefined>(undefined);
  const [rhythmStyle, setRhythmStyle] = useState<RhythmStyle>('editorial');
  const [mapPlacement, setMapPlacement] = useState<MapPlacement>('top');
  const [includeFacts, setIncludeFacts] = useState(true);
  const [useDescriptionsAsCaptions, setUseDescriptionsAsCaptions] = useState(false);
  const [draft, setDraft] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const scrollFrameRef = useRef<number | null>(null);

  useEffect(() => {
    const measure = () => {
      scrollFrameRef.current = null;
      setShowScrollTop(window.scrollY > 300);
    };
    const onScroll = () => {
      if (scrollFrameRef.current === null) {
        scrollFrameRef.current = window.requestAnimationFrame(measure);
      }
    };
    measure();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (scrollFrameRef.current !== null) window.cancelAnimationFrame(scrollFrameRef.current);
    };
  }, []);

  const handleScrollTop = () => {
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  };

  const metaById = useMemo(() => {
    const map: Record<string, AdminAssetMeta> = {};
    for (const a of assets) map[a.id] = a;
    return map;
  }, [assets]);

  // Load album list once.
  useEffect(() => {
    let live = true;
    adminGet<{ albums?: TravelAlbumSummary[] }>('/api/admin/albums', dict.shell).then((r) => {
      if (!live) return;
      if (r.error === null) setAlbums(r.data.albums ?? []);
      setAlbumsLoading(false);
    });
    return () => {
      live = false;
    };
  }, [dict.shell]);

  const loadAlbum = useCallback(
    async (targetId: string, withVideos: boolean, preserveSaved = true) => {
      setAssetsLoading(true);
      setAssetsError(null);
      const url = `/api/admin/albums/${encodeURIComponent(targetId)}/assets?meta=1${withVideos ? '&types=all' : ''}`;
      const r = await adminGet<{ assets?: AdminAssetMeta[] }>(url, dict.shell);
      if (r.error !== null) {
        setAssetsError(r.error);
        setAssetsLoading(false);
        return;
      }

      const loaded = r.data.assets ?? [];
      const metaMap: Record<string, AdminAssetMeta> = {};
      for (const a of loaded) metaMap[a.id] = a;
      setAssets(loaded);

      const saved = preserveSaved ? readSavedState(targetId) : null;
      if (saved && saved.stops.length > 0 && saved.includeVideos === withVideos) {
        setStep(saved.step);
        setGroupingMode(saved.groupingMode);
        setActivePreset(saved.activePreset);
        setStops(saved.stops);
        setActiveStopId(saved.stops.find((s) => s.included)?.id ?? saved.stops[0]?.id ?? null);
        setSelectedIds(new Set(saved.selectedIds));
        setPinnedIds(new Set(saved.pinnedIds));
        setExcludedIds(new Set(saved.excludedIds));
        setTitle(saved.title);
        setSlug(saved.slug);
        setSubtitle(saved.subtitle);
        setIntro(saved.intro);
        setCoverAssetId(saved.coverAssetId);
        setRhythmStyle(saved.rhythmStyle);
        setMapPlacement(saved.mapPlacement);
        setIncludeFacts(saved.includeFacts);
        setUseDescriptionsAsCaptions(saved.useDescriptionsAsCaptions);
        setDraft(saved.draft);
        setHidden(saved.hidden ?? false);
      } else {
        const nextStops = detectTripStops(loaded, groupingMode, labels);
        const suggested = suggestHighlights(nextStops, metaMap, 'balanced');
        setStops(nextStops);
        setActiveStopId(nextStops[0]?.id ?? null);
        setSelectedIds(new Set(suggested));
        setPinnedIds(new Set());
        setExcludedIds(new Set());
        setHidden(false);
        const albumMatch = albums.find((a) => a.id === targetId);
        if (albumMatch && !title) {
          setTitle(albumMatch.albumName);
          if (!slugTouched) setSlug(sanitizeSlug(albumMatch.albumName));
        }
      }

      setAssetsLoading(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dict.shell, labels],
  );

  // Sync default title once album list arrives for ?album=<uuid>.
  useEffect(() => {
    if (!albumId || title) return;
    const match = albums.find((a) => a.id === albumId);
    if (match) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTitle(match.albumName);
      if (!slugTouched) setSlug(sanitizeSlug(match.albumName));
    }
  }, [albumId, albums, title, slugTouched]);

  useEffect(() => {
    if (!albumId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAlbum(albumId, includeVideos, true);
  }, [albumId, includeVideos, loadAlbum]);

  // Persist wizard state in sessionStorage so refreshes never lose curation.
  useEffect(() => {
    if (!albumId || stops.length === 0) return;
    const state: SavedWizardState = {
      step,
      groupingMode,
      includeVideos,
      activePreset,
      stops,
      selectedIds: Array.from(selectedIds),
      pinnedIds: Array.from(pinnedIds),
      excludedIds: Array.from(excludedIds),
      title,
      slug,
      subtitle,
      intro,
      coverAssetId,
      rhythmStyle,
      mapPlacement,
      includeFacts,
      useDescriptionsAsCaptions,
      draft,
      hidden,
    };
    try {
      window.sessionStorage.setItem(storageKey(albumId), JSON.stringify(state));
    } catch {
      /* quota or private mode */
    }
  }, [
    albumId,
    step,
    groupingMode,
    includeVideos,
    activePreset,
    stops,
    selectedIds,
    pinnedIds,
    excludedIds,
    title,
    slug,
    subtitle,
    intro,
    coverAssetId,
    rhythmStyle,
    mapPlacement,
    includeFacts,
    useDescriptionsAsCaptions,
    draft,
    hidden,
  ]);

  const handleChangeGrouping = (mode: StopGroupingMode) => {
    setGroupingMode(mode);
    const nextStops = detectTripStops(assets, mode, labels);
    setStops(nextStops);
    setActiveStopId(nextStops[0]?.id ?? null);
    const suggested = suggestHighlights(nextStops, metaById, activePreset, {
      pinned: pinnedIds,
      excluded: excludedIds,
    });
    setSelectedIds(new Set(suggested));
  };

  const handleApplyPreset = (preset: HighlightPreset) => {
    setActivePreset(preset);
    const suggested = suggestHighlights(stops, metaById, preset, {
      pinned: pinnedIds,
      excluded: excludedIds,
    });
    setSelectedIds(new Set(suggested));
  };

  const handleTogglePick = (assetId: string) => {
    const isCurrentlyPicked = selectedIds.has(assetId);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (isCurrentlyPicked) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
    if (isCurrentlyPicked) {
      setPinnedIds((p) => {
        const next = new Set(p);
        next.delete(assetId);
        return next;
      });
      setExcludedIds((p) => new Set(p).add(assetId));
    } else {
      setExcludedIds((p) => {
        const next = new Set(p);
        next.delete(assetId);
        return next;
      });
      setPinnedIds((p) => new Set(p).add(assetId));
    }
  };

  const handleReset = () => {
    if (!albumId) return;
    try {
      window.sessionStorage.removeItem(storageKey(albumId));
    } catch {
      /* ignore */
    }
    const nextStops = detectTripStops(assets, groupingMode, labels);
    const suggested = suggestHighlights(nextStops, metaById, 'balanced');
    setStep(1);
    setActivePreset('balanced');
    setStops(nextStops);
    setActiveStopId(nextStops[0]?.id ?? null);
    setSelectedIds(new Set(suggested));
    setPinnedIds(new Set());
    setExcludedIds(new Set());
    setCoverAssetId(undefined);
    setHidden(false);
  };

  const selectedOrderedIds = useMemo(() => {
    const out: string[] = [];
    for (const stop of stops) {
      if (!stop.included) continue;
      for (const id of stop.assetIds) {
        if (selectedIds.has(id)) out.push(id);
      }
    }
    return out;
  }, [stops, selectedIds]);

  const includedStopCount = useMemo(() => stops.filter((s) => s.included).length, [stops]);

  const composed = useMemo(
    () =>
      composeTravelJournal({
        title: title || albums.find((a) => a.id === albumId)?.albumName || 'Journey',
        subtitle,
        intro,
        stops,
        selectedIds,
        metaById,
        coverAssetId,
        rhythmStyle,
        mapPlacement,
        mapEnabled,
        includeFacts,
        useDescriptionsAsCaptions,
        draft,
        hidden,
        labels,
      }),
    [
      title,
      albums,
      albumId,
      subtitle,
      intro,
      stops,
      selectedIds,
      metaById,
      coverAssetId,
      rhythmStyle,
      mapPlacement,
      mapEnabled,
      includeFacts,
      useDescriptionsAsCaptions,
      draft,
      hidden,
      labels,
    ],
  );

  const handleCreate = async () => {
    setCreating(true);
    setCreateError(null);
    const finalTitle = title.trim() || composed.frontmatter.title || 'Journey';
    const finalSlug = sanitizeSlug(slug || finalTitle);
    const markdown = serializeJournalMarkdown(composed);

    const r = await adminMutate<{ entry?: { slug?: string } }>(
      '/api/admin/journal',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: finalTitle,
          slug: finalSlug,
          content: markdown,
        }),
      },
      dict.shell,
    );
    setCreating(false);

    if (r.error !== null) {
      setCreateError(r.error);
      return;
    }

    if (albumId) {
      try {
        window.sessionStorage.removeItem(storageKey(albumId));
      } catch {
        /* ignore */
      }
    }
    const createdSlug = r.data?.entry?.slug || finalSlug;
    router.push(`/admin/journal/${encodeURIComponent(createdSlug)}`);
  };

  const splitLabels = { partPrefix: t.partPrefix };

  return (
    <div className="travel-assistant">
      <header className="travel-topbar">
        <div className="travel-topbar__left">
          <Link href="/admin/journal" className="admin-btn admin-btn-ghost admin-btn-sm">
            ← {t.backToJournal}
          </Link>
          <div className="travel-stepper" role="group" aria-label={t.stepperAria}>
            {([1, 2, 3] as Step[]).map((n) => (
              <button
                key={n}
                type="button"
                className={`travel-step-btn${step === n ? ' is-active' : ''}`}
                aria-current={step === n ? 'step' : undefined}
                disabled={n > 1 && (!albumId || stops.length === 0)}
                onClick={() => setStep(n)}
              >
                {t.steps[n]}
              </button>
            ))}
          </div>
        </div>

        <div className="travel-topbar__right">
          {albumId && stops.length > 0 && (
            <>
              <span className="travel-counter-pill">
                {t.counter(selectedOrderedIds.length, includedStopCount)}
              </span>
              <button
                type="button"
                className="admin-btn admin-btn-ghost admin-btn-sm"
                onClick={handleReset}
              >
                {t.reset}
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-ghost admin-btn-sm"
                onClick={() => {
                  setAlbumId(null);
                  setAssets([]);
                  setStops([]);
                  setStep(1);
                }}
              >
                {t.changeAlbum}
              </button>
            </>
          )}
        </div>
      </header>

      {assetsLoading || assetsError ? (
        <div style={{ padding: '3rem 2rem' }}>
          <AdminLoadState
            loading={assetsLoading}
            error={assetsError}
            onRetry={() => {
              if (albumId) void loadAlbum(albumId, includeVideos, true);
            }}
          />
        </div>
      ) : step === 1 ? (
        <TravelStopsStep
          albums={albums}
          albumsLoading={albumsLoading}
          albumId={albumId}
          onSelectAlbum={(id) => {
            setTitle('');
            setSlug('');
            setSlugTouched(false);
            setAlbumId(id);
          }}
          assets={assets}
          metaById={metaById}
          stops={stops}
          selectedIds={selectedIds}
          groupingMode={groupingMode}
          includeVideos={includeVideos}
          activePreset={activePreset}
          mapEnabled={mapEnabled}
          mapTiles={mapTiles}
          onChangeGrouping={handleChangeGrouping}
          onToggleIncludeVideos={(next) => setIncludeVideos(next)}
          onApplyPreset={handleApplyPreset}
          onRenameStop={(stopId, nextTitle) =>
            setStops((prev) => prev.map((s) => (s.id === stopId ? { ...s, title: nextTitle } : s)))
          }
          onToggleStopIncluded={(stopId) =>
            setStops((prev) =>
              prev.map((s) => (s.id === stopId ? { ...s, included: !s.included } : s)),
            )
          }
          onMoveStop={(idx, dir) => setStops((prev) => reorderStops(prev, idx, idx + dir))}
          onMergeWithNext={(idx) => setStops((prev) => mergeAdjacentStops(prev, idx, metaById))}
          onSplitByDay={(stopId) =>
            setStops((prev) => splitStopByDay(prev, stopId, metaById, labels))
          }
          onSplitByAreas={(stopId) =>
            setStops((prev) => splitStopByAreas(prev, stopId, metaById, splitLabels))
          }
          onOpenStop={(stopId) => {
            setActiveStopId(stopId);
            setStep(2);
          }}
        />
      ) : step === 2 ? (
        <TravelCurateStep
          stops={stops}
          activeStopId={activeStopId}
          metaById={metaById}
          selectedIds={selectedIds}
          coverAssetId={coverAssetId}
          onSelectStop={setActiveStopId}
          onRenameStop={(stopId, nextTitle) =>
            setStops((prev) => prev.map((s) => (s.id === stopId ? { ...s, title: nextTitle } : s)))
          }
          onUpdateNote={(stopId, note) =>
            setStops((prev) => prev.map((s) => (s.id === stopId ? { ...s, note } : s)))
          }
          onTogglePick={handleTogglePick}
          onToggleHero={(stopId, assetId) =>
            setStops((prev) =>
              prev.map((s) =>
                s.id === stopId
                  ? { ...s, heroAssetId: s.heroAssetId === assetId ? undefined : assetId }
                  : s,
              ),
            )
          }
          onSetCover={(assetId) => {
            setCoverAssetId(assetId);
            setSelectedIds((prev) => new Set(prev).add(assetId));
          }}
          onAutoPickStop={(stopId) => {
            const stop = stops.find((s) => s.id === stopId);
            if (!stop) return;
            const auto = suggestHighlightsForStop(stop, metaById, 8, excludedIds);
            setSelectedIds((prev) => {
              const next = new Set(prev);
              for (const id of auto) next.add(id);
              return next;
            });
          }}
          onSelectStopFavorites={(stopId) => {
            const stop = stops.find((s) => s.id === stopId);
            if (!stop) return;
            setSelectedIds((prev) => {
              const next = new Set(prev);
              for (const id of stop.assetIds) {
                if (metaById[id]?.isFavorite) next.add(id);
              }
              return next;
            });
          }}
          onClearStop={(stopId) => {
            const stop = stops.find((s) => s.id === stopId);
            if (!stop) return;
            const remove = new Set(stop.assetIds);
            setSelectedIds((prev) => new Set([...prev].filter((id) => !remove.has(id))));
          }}
          onSplitAtBurst={(stopId, burstIndex) => {
            const next = splitStopAtBurst(stops, stopId, burstIndex, metaById, splitLabels);
            setStops(next);
          }}
        />
      ) : (
        <TravelPreviewStep
          title={title}
          slug={slug}
          subtitle={subtitle}
          intro={intro}
          coverAssetId={coverAssetId}
          selectedAssetIds={selectedOrderedIds}
          rhythmStyle={rhythmStyle}
          mapPlacement={mapPlacement}
          mapEnabled={mapEnabled}
          includeFacts={includeFacts}
          useDescriptionsAsCaptions={useDescriptionsAsCaptions}
          draft={draft}
          hidden={hidden}
          creating={creating}
          createError={createError}
          composed={composed}
          metaById={metaById}
          mapTiles={mapTiles}
          onChangeTitle={(value) => {
            setTitle(value);
            if (!slugTouched) setSlug(sanitizeSlug(value));
          }}
          onChangeSlug={(value) => {
            setSlugTouched(true);
            setSlug(value);
          }}
          onChangeSubtitle={setSubtitle}
          onChangeIntro={setIntro}
          onChangeCover={setCoverAssetId}
          onChangeRhythm={setRhythmStyle}
          onChangeMapPlacement={setMapPlacement}
          onToggleFacts={setIncludeFacts}
          onToggleCaptions={setUseDescriptionsAsCaptions}
          onToggleDraft={setDraft}
          onToggleHidden={setHidden}
          onSubmit={() => void handleCreate()}
        />
      )}

      <button
        type="button"
        className={`travel-scroll-top${showScrollTop ? ' is-visible' : ''}`}
        aria-label={t.scrollToTop}
        title={t.scrollToTop}
        tabIndex={showScrollTop ? 0 : -1}
        aria-hidden={!showScrollTop}
        onClick={handleScrollTop}
      >
        <IconArrowUp size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
