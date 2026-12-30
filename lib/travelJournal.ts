/**
 * Deterministic Travel Journal curation & composer engine.
 *
 * Designed for large Immich vacation albums (1,000+ photos across many days
 * and stations): collapses rapid-fire bursts into moments, groups frames into
 * editable trip stops (with intra-city split helpers for places like Tokyo),
 * suggests time-balanced highlights per stop, and composes a valid
 * `ParsedJournal` ready for live preview and Markdown serialization.
 *
 * Pure TypeScript, client-safe (no `fs` or Node-only dependencies).
 */

import type { JournalBlock, JournalFrontmatter, ParsedJournal } from './journal';
import { collectAssetIds, renderInlineMarkdown, sanitizeHtml } from './journal';
import {
  composePhotoRhythm,
  DEFAULT_AUTO_COMPOSE_LABELS,
  haversineKm,
  pickBestCoverAsset,
  type AdminAssetMeta,
  type AutoComposeLabels,
  type RhythmStyle,
} from './journalAutoCompose';

export type StopGroupingMode = 'by-place' | 'smart' | 'by-day';
export type HighlightPreset = 'compact' | 'balanced' | 'rich' | 'favorites';
export type MapPlacement = 'top' | 'bottom' | 'off';

export interface PhotoBurst {
  id: string;
  assetIds: string[];
  representativeId: string;
  startTime?: string;
}

export interface TripStop {
  id: string;
  title: string;
  note: string;
  included: boolean;
  dateStart: string;
  dateEnd: string;
  places: string[];
  centroid?: { lat: number; lng: number };
  assetIds: string[];
  heroAssetId?: string;
  bursts: PhotoBurst[];
}

export interface TripStats {
  photoCount: number;
  videoCount: number;
  favoriteCount: number;
  dayCount: number;
  placeCount: number;
  distanceKm: number;
  cameras: string[];
  dateRange: string;
}

export interface TravelSplitLabels {
  partPrefix: string;
}

export interface ComposeTravelJournalParams {
  title: string;
  subtitle?: string;
  intro?: string;
  stops: readonly TripStop[];
  selectedIds: ReadonlySet<string>;
  metaById: Record<string, AdminAssetMeta>;
  coverAssetId?: string;
  rhythmStyle: RhythmStyle;
  mapPlacement: MapPlacement;
  mapEnabled: boolean;
  includeFacts: boolean;
  useDescriptionsAsCaptions: boolean;
  draft: boolean;
  hidden?: boolean;
  labels?: Partial<AutoComposeLabels>;
}

const PRESET_TARGETS: Record<Exclude<HighlightPreset, 'favorites'>, number> = {
  compact: 20,
  balanced: 40,
  rich: 65,
};

const METRO_MERGE_KM = 25;
const SINGLE_SHOT_JUMP_KM = 35;
const TRANSIT_BLIP_MAX_ASSETS = 3;
const TRANSIT_ABSORB_MAX_KM = 50;

function parseTimestamp(asset: AdminAssetMeta | undefined): number | null {
  if (!asset) return null;
  const raw = asset.captureTime || asset.fileCreatedAt;
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

function localDayKey(asset: AdminAssetMeta | undefined): string | null {
  if (!asset) return null;
  const raw = asset.captureTime || asset.fileCreatedAt;
  if (!raw) return null;
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function localHour(asset: AdminAssetMeta | undefined): number | null {
  if (!asset) return null;
  const raw = asset.captureTime || asset.fileCreatedAt;
  if (!raw) return null;
  const match = raw.match(/^\d{4}-\d{2}-\d{2}[T ](\d{2})/);
  if (!match) return null;
  const hour = Number(match[1]);
  return Number.isFinite(hour) ? hour : null;
}

function placeName(asset: AdminAssetMeta | undefined): string {
  if (!asset) return '';
  return asset.city?.trim() || asset.country?.trim() || '';
}

function hasUsableCoords(
  asset: AdminAssetMeta | undefined,
): asset is AdminAssetMeta & { lat: number; lng: number } {
  return Boolean(
    asset &&
    typeof asset.lat === 'number' &&
    Number.isFinite(asset.lat) &&
    typeof asset.lng === 'number' &&
    Number.isFinite(asset.lng),
  );
}

function sortAssetsChronologically(assets: readonly AdminAssetMeta[]): AdminAssetMeta[] {
  return [...assets].sort((a, b) => {
    const ta = parseTimestamp(a);
    const tb = parseTimestamp(b);
    if (ta !== null && tb !== null && ta !== tb) return ta - tb;
    if (ta !== null && tb === null) return -1;
    if (ta === null && tb !== null) return 1;
    return a.originalFileName.localeCompare(b.originalFileName);
  });
}

function dayDiff(a: string, b: string): number {
  const ta = Date.parse(`${a}T12:00:00Z`);
  const tb = Date.parse(`${b}T12:00:00Z`);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return 0;
  return Math.round(Math.abs(tb - ta) / (24 * 60 * 60 * 1000));
}

function formatDaySpanLabel(
  dateStart: string,
  dateEnd: string,
  dayIndexMap: Map<string, number>,
  dayPrefix: string,
): string {
  if (!dateStart) return '';
  const startNum = dayIndexMap.get(dateStart);
  const endNum = dayIndexMap.get(dateEnd);
  if (!startNum) return dateStart;
  if (!endNum || startNum === endNum) return `${dayPrefix} ${startNum}`;
  return `${dayPrefix} ${startNum}–${endNum}`;
}

function computeCentroid(
  assets: readonly AdminAssetMeta[],
): { lat: number; lng: number } | undefined {
  let latSum = 0;
  let lngSum = 0;
  let count = 0;
  for (const asset of assets) {
    if (hasUsableCoords(asset)) {
      latSum += asset.lat;
      lngSum += asset.lng;
      count += 1;
    }
  }
  if (count === 0) return undefined;
  return {
    lat: Number((latSum / count).toFixed(4)),
    lng: Number((lngSum / count).toFixed(4)),
  };
}

function collectPlaces(assets: readonly AdminAssetMeta[]): string[] {
  const places: string[] = [];
  for (const asset of assets) {
    const place = placeName(asset);
    if (place && !places.includes(place)) places.push(place);
  }
  return places;
}

/** Most frequent non-empty place name in `assets` (tie-breaking by first appearance). */
function dominantPlace(assets: readonly AdminAssetMeta[]): string {
  const counts = new Map<string, number>();
  let best = '';
  let bestCount = 0;
  for (const asset of assets) {
    const place = placeName(asset);
    if (!place) continue;
    const next = (counts.get(place) ?? 0) + 1;
    counts.set(place, next);
    if (next > bestCount) {
      best = place;
      bestCount = next;
    }
  }
  return best;
}

function clusterDistanceKm(
  a: readonly AdminAssetMeta[],
  b: readonly AdminAssetMeta[],
): number | null {
  const ca = computeCentroid(a);
  const cb = computeCentroid(b);
  if (!ca || !cb) return null;
  return haversineKm(ca.lat, ca.lng, cb.lat, cb.lng);
}

interface StopCluster {
  dayStart: string;
  dayEnd: string;
  place: string;
  assets: AdminAssetMeta[];
}

function mergeTwoClusters(a: StopCluster, b: StopCluster): StopCluster {
  const combined = sortAssetsChronologically([...a.assets, ...b.assets]);
  const days = combined.map(localDayKey).filter((d): d is string => Boolean(d));
  return {
    dayStart: days[0] ?? (a.dayStart <= b.dayStart ? a.dayStart : b.dayStart),
    dayEnd: days[days.length - 1] ?? (a.dayEnd >= b.dayEnd ? a.dayEnd : b.dayEnd),
    place: dominantPlace(combined) || a.place || b.place,
    assets: combined,
  };
}

/**
 * Post-walk consolidation for `by-place` mode: absorbs brief transit blips
 * (<= 3 assets) and merges adjacent clusters within the same city/metro area
 * (< 25 km), while preserving distinct cities and distant airport stops.
 */
function consolidateByPlaceClusters(raw: StopCluster[]): StopCluster[] {
  const clusters = raw.map((c) => ({ ...c, assets: [...c.assets] }));

  // Pass 1: absorb short transit blips when sandwiched or close to a neighbour.
  let absorbed = true;
  while (absorbed && clusters.length >= 3) {
    absorbed = false;
    for (let i = 0; i < clusters.length; i++) {
      const curr = clusters[i];
      if (curr.assets.length > TRANSIT_BLIP_MAX_ASSETS) continue;

      const prev = i > 0 ? clusters[i - 1] : null;
      const next = i < clusters.length - 1 ? clusters[i + 1] : null;
      const prevPlace = prev ? dominantPlace(prev.assets) : '';
      const nextPlace = next ? dominantPlace(next.assets) : '';
      const sandwichedSamePlace = Boolean(prevPlace && prevPlace === nextPlace);

      const dPrev = prev ? clusterDistanceKm(curr.assets, prev.assets) : null;
      const dNext = next ? clusterDistanceKm(curr.assets, next.assets) : null;
      const nearPrev = dPrev !== null && dPrev < TRANSIT_ABSORB_MAX_KM;
      const nearNext = dNext !== null && dNext < TRANSIT_ABSORB_MAX_KM;

      if (!sandwichedSamePlace && !nearPrev && !nearNext) continue;

      let target: 'prev' | 'next';
      if (sandwichedSamePlace) {
        target = 'prev';
      } else if (nearPrev && nearNext) {
        target = (dPrev ?? Infinity) <= (dNext ?? Infinity) ? 'prev' : 'next';
      } else if (nearPrev) {
        target = 'prev';
      } else {
        target = 'next';
      }

      if (target === 'prev' && prev) {
        clusters[i - 1] = mergeTwoClusters(prev, curr);
        clusters.splice(i, 1);
      } else if (next) {
        clusters[i + 1] = mergeTwoClusters(curr, next);
        clusters.splice(i, 1);
      }
      absorbed = true;
      break;
    }
  }

  // Pass 2: merge adjacent clusters sharing a dominant place or within metro radius.
  const merged: StopCluster[] = [];
  for (const cluster of clusters) {
    const last = merged[merged.length - 1];
    if (!last) {
      merged.push(cluster);
      continue;
    }
    const lastPlace = dominantPlace(last.assets);
    const currPlace = dominantPlace(cluster.assets);
    const dist = clusterDistanceKm(last.assets, cluster.assets);
    const samePlace = Boolean(lastPlace && lastPlace === currPlace);
    const sameMetro = dist !== null && dist < METRO_MERGE_KM;

    if (samePlace || sameMetro) {
      merged[merged.length - 1] = mergeTwoClusters(last, cluster);
    } else {
      merged.push(cluster);
    }
  }

  return merged;
}

function buildStop(
  id: string,
  title: string,
  assets: readonly AdminAssetMeta[],
  note = '',
  included = true,
  heroAssetId?: string,
): TripStop {
  const sorted = sortAssetsChronologically(assets);
  const days = sorted.map(localDayKey).filter((d): d is string => Boolean(d));
  const dateStart = days[0] ?? '';
  const dateEnd = days[days.length - 1] ?? dateStart;
  const places = collectPlaces(sorted);
  const centroid = computeCentroid(sorted);
  const bursts = groupIntoBursts(sorted);
  const validHero =
    heroAssetId && sorted.some((a) => a.id === heroAssetId) ? heroAssetId : undefined;

  return {
    id,
    title,
    note,
    included,
    dateStart,
    dateEnd,
    places,
    ...(centroid ? { centroid } : {}),
    assetIds: sorted.map((a) => a.id),
    ...(validHero ? { heroAssetId: validHero } : {}),
    bursts,
  };
}

let stopCounter = 0;
function nextStopId(prefix = 'stop'): string {
  stopCounter += 1;
  return `${prefix}-${stopCounter}`;
}

/**
 * Score an asset deterministically for highlight & burst representative selection.
 * Photos slightly outrank videos so stills carry burst covers and hero slots.
 */
export function scoreAssetForHighlight(asset: AdminAssetMeta): number {
  let score = 0;
  if (asset.isFavorite) score += 50;
  if (asset.description?.trim()) score += 25;
  if (asset.aspectRatio !== undefined) {
    if (asset.aspectRatio >= 1.2 && asset.aspectRatio <= 2.1) score += 15;
    else if (asset.aspectRatio >= 0.75 && asset.aspectRatio < 1.2) score += 6;
  }
  if ((asset.width ?? 0) >= 2000) score += 10;
  if (asset.type === 'VIDEO') score -= 15;
  return score;
}

/**
 * Collapse consecutive photos taken within `windowSeconds` into a single moment
 * burst. Videos stay standalone 1-item bursts so they are never hidden behind
 * a still photograph.
 */
export function groupIntoBursts(
  assets: readonly AdminAssetMeta[],
  windowSeconds = 90,
): PhotoBurst[] {
  if (assets.length === 0) return [];
  const sorted = sortAssetsChronologically(assets);
  const windowMs = windowSeconds * 1000;
  const groups: AdminAssetMeta[][] = [];

  for (const asset of sorted) {
    if (asset.type === 'VIDEO') {
      groups.push([asset]);
      continue;
    }

    const prevGroup = groups[groups.length - 1];
    if (!prevGroup || prevGroup[0].type === 'VIDEO') {
      groups.push([asset]);
      continue;
    }

    const prev = prevGroup[prevGroup.length - 1];
    const prevTs = parseTimestamp(prev);
    const currTs = parseTimestamp(asset);
    if (prevTs !== null && currTs !== null && Math.abs(currTs - prevTs) <= windowMs) {
      prevGroup.push(asset);
    } else {
      groups.push([asset]);
    }
  }

  return groups.map((group, idx) => {
    let best = group[0];
    let bestScore = scoreAssetForHighlight(best);
    for (let i = 1; i < group.length; i++) {
      const s = scoreAssetForHighlight(group[i]);
      if (s > bestScore) {
        best = group[i];
        bestScore = s;
      }
    }
    return {
      id: `burst-${group[0].id}-${idx}`,
      assetIds: group.map((a) => a.id),
      representativeId: best.id,
      ...(group[0].captureTime || group[0].fileCreatedAt
        ? { startTime: group[0].captureTime || group[0].fileCreatedAt }
        : {}),
    };
  });
}

function splitSingleDayByGap(
  sorted: readonly AdminAssetMeta[],
  labels: AutoComposeLabels,
): TripStop[] {
  const GAP_MS = 90 * 60 * 1000;
  const groups: AdminAssetMeta[][] = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i++) {
    const prevTs = parseTimestamp(sorted[i - 1]);
    const currTs = parseTimestamp(sorted[i]);
    if (prevTs !== null && currTs !== null && currTs - prevTs >= GAP_MS) {
      groups.push([sorted[i]]);
    } else {
      groups[groups.length - 1].push(sorted[i]);
    }
  }

  if (groups.length < 2) {
    const places = collectPlaces(sorted);
    const day = localDayKey(sorted[0]) ?? '';
    const title = places[0] || day || `${labels.dayPrefix} 1`;
    return [buildStop(nextStopId('stop'), title, sorted)];
  }

  const seenParts = new Map<string, number>();
  return groups.map((group, i) => {
    const h = localHour(group[0]);
    const basePart =
      h === null
        ? `${labels.dayPrefix} 1`
        : h < 12
          ? labels.morning
          : h < 17
            ? labels.afternoon
            : labels.evening;
    const count = (seenParts.get(basePart) ?? 0) + 1;
    seenParts.set(basePart, count);
    const place = collectPlaces(group)[0];
    const partLabel = count > 1 ? `${basePart} ${count}` : basePart;
    const title = place ? `${partLabel} · ${place}` : partLabel;
    return buildStop(`stop-${i + 1}`, title, group);
  });
}

/**
 * Group trip assets into editable stops.
 *
 * - `by-place` (default): merges consecutive days in the same primary city
 *   (e.g. `"Day 1–3 · Tokyo"`).
 * - `smart`: splits on calendar day change OR sustained place change.
 * - `by-day`: strict calendar day grouping.
 */
export function detectTripStops(
  assets: readonly AdminAssetMeta[],
  mode: StopGroupingMode = 'by-place',
  labels?: Partial<AutoComposeLabels>,
): TripStop[] {
  if (assets.length === 0) return [];
  const l = { ...DEFAULT_AUTO_COMPOSE_LABELS, ...labels };
  const sorted = sortAssetsChronologically(assets);

  if (sorted.length < 2) {
    const title = placeName(sorted[0]) || localDayKey(sorted[0]) || `${l.dayPrefix} 1`;
    return [buildStop('stop-1', title, sorted)];
  }

  const distinctDays = Array.from(
    new Set(sorted.map(localDayKey).filter((d): d is string => Boolean(d))),
  ).sort();

  // Single-day album (or no timestamps): fall back to >= 90 min gaps.
  if (distinctDays.length < 2) {
    return splitSingleDayByGap(sorted, l);
  }

  const dayIndexMap = new Map(distinctDays.map((d, i) => [d, i + 1]));

  if (mode === 'by-day') {
    const byDay = new Map<string, AdminAssetMeta[]>();
    for (const item of sorted) {
      const day = localDayKey(item) ?? distinctDays[0];
      const bucket = byDay.get(day);
      if (bucket) bucket.push(item);
      else byDay.set(day, [item]);
    }
    return distinctDays.map((day, idx) => {
      const group = byDay.get(day) ?? [];
      const place = collectPlaces(group)[0];
      const title = place
        ? `${l.dayPrefix} ${idx + 1} · ${place}`
        : `${l.dayPrefix} ${idx + 1} · ${day}`;
      return buildStop(`stop-day-${idx + 1}`, title, group);
    });
  }

  // `smart` and `by-place` walk chronologically and detect sustained place/GPS changes.
  const rawClusters: StopCluster[] = [];

  for (let idx = 0; idx < sorted.length; idx++) {
    const item = sorted[idx];
    const day = localDayKey(item) ?? distinctDays[0];
    const place = placeName(item);
    const last = rawClusters[rawClusters.length - 1];

    if (!last) {
      rawClusters.push({ dayStart: day, dayEnd: day, place, assets: [item] });
      continue;
    }

    const dayChanged = day !== last.dayEnd;
    let placeChanged = false;
    if (place && last.place && place !== last.place) {
      const nextItem = sorted[idx + 1];
      const nextMatches = nextItem ? placeName(nextItem) === place : false;
      if (mode === 'by-place') {
        const anchor = computeCentroid(last.assets);
        if (anchor && hasUsableCoords(item)) {
          const distKm = haversineKm(anchor.lat, anchor.lng, item.lat, item.lng);
          placeChanged = (distKm >= METRO_MERGE_KM && nextMatches) || distKm >= SINGLE_SHOT_JUMP_KM;
        } else {
          placeChanged = nextMatches;
        }
      } else {
        const prevAsset = last.assets[last.assets.length - 1];
        const jumpedFar =
          hasUsableCoords(prevAsset) &&
          hasUsableCoords(item) &&
          haversineKm(prevAsset.lat, prevAsset.lng, item.lat, item.lng) > 15;
        placeChanged = nextMatches || jumpedFar;
      }
    }

    const gapBreak = mode === 'by-place' && !place && !last.place && dayDiff(last.dayEnd, day) > 1;
    const shouldSplit = mode === 'smart' ? dayChanged || placeChanged : placeChanged || gapBreak;

    if (shouldSplit) {
      rawClusters.push({ dayStart: day, dayEnd: day, place: place || '', assets: [item] });
    } else {
      last.dayEnd = day;
      if (!last.place && place) last.place = place;
      last.assets.push(item);
    }
  }

  const clusters = mode === 'by-place' ? consolidateByPlaceClusters(rawClusters) : rawClusters;

  return clusters.map((cluster, idx) => {
    const dayLabel = formatDaySpanLabel(cluster.dayStart, cluster.dayEnd, dayIndexMap, l.dayPrefix);
    const place =
      (mode === 'by-place' ? dominantPlace(cluster.assets) : cluster.place) ||
      cluster.place ||
      collectPlaces(cluster.assets)[0] ||
      '';
    const title = place
      ? dayLabel
        ? `${dayLabel} · ${place}`
        : place
      : dayLabel || `${l.dayPrefix} ${idx + 1}`;
    return buildStop(`stop-${idx + 1}`, title, cluster.assets);
  });
}

function stopAssets(stop: TripStop, metaById: Record<string, AdminAssetMeta>): AdminAssetMeta[] {
  return stop.assetIds.map((id) => metaById[id]).filter((a): a is AdminAssetMeta => Boolean(a));
}

function distinctDaysInStop(stop: TripStop, metaById: Record<string, AdminAssetMeta>): string[] {
  const days = new Set<string>();
  for (const asset of stopAssets(stop, metaById)) {
    const d = localDayKey(asset);
    if (d) days.add(d);
  }
  return Array.from(days).sort();
}

/** True when a stop spans at least 2 calendar days and can be split per day. */
export function canSplitStopByDay(
  stop: TripStop,
  metaById: Record<string, AdminAssetMeta>,
): boolean {
  return distinctDaysInStop(stop, metaById).length >= 2;
}

/** Replace only `stopId` with one stop per calendar day inside it. */
export function splitStopByDay(
  stops: readonly TripStop[],
  stopId: string,
  metaById: Record<string, AdminAssetMeta>,
  labels?: Partial<AutoComposeLabels>,
): TripStop[] {
  const l = { ...DEFAULT_AUTO_COMPOSE_LABELS, ...labels };
  const idx = stops.findIndex((s) => s.id === stopId);
  if (idx === -1) return [...stops];
  const target = stops[idx];
  const days = distinctDaysInStop(target, metaById);
  if (days.length < 2) return [...stops];

  const assets = sortAssetsChronologically(stopAssets(target, metaById));
  const grouped = new Map<string, AdminAssetMeta[]>();
  for (const a of assets) {
    const d = localDayKey(a) ?? days[0];
    const bucket = grouped.get(d);
    if (bucket) bucket.push(a);
    else grouped.set(d, [a]);
  }

  const basePlace = target.places[0] ?? '';
  const replacement = days.map((d, i) => {
    const group = grouped.get(d) ?? [];
    const title = basePlace
      ? `${l.dayPrefix} ${i + 1} · ${basePlace}`
      : `${l.dayPrefix} ${i + 1} · ${d}`;
    return buildStop(
      nextStopId(`${target.id}-d${i + 1}`),
      title,
      group,
      i === 0 ? target.note : '',
      target.included,
    );
  });

  return [...stops.slice(0, idx), ...replacement, ...stops.slice(idx + 1)];
}

function areaGroupsForStop(
  stop: TripStop,
  metaById: Record<string, AdminAssetMeta>,
): AdminAssetMeta[][] {
  const assets = sortAssetsChronologically(stopAssets(stop, metaById));
  if (assets.length < 4) return [assets];

  const GPS_JUMP_KM = 1.5;
  const MIN_GPS_GAP_MS = 20 * 60 * 1000;
  const TIME_GAP_MS = 90 * 60 * 1000;

  const groups: AdminAssetMeta[][] = [[assets[0]]];
  for (let i = 1; i < assets.length; i++) {
    const prev = assets[i - 1];
    const curr = assets[i];
    const prevTs = parseTimestamp(prev);
    const currTs = parseTimestamp(curr);
    const gapMs = prevTs !== null && currTs !== null ? currTs - prevTs : 0;

    const gpsJump =
      hasUsableCoords(prev) &&
      hasUsableCoords(curr) &&
      gapMs >= MIN_GPS_GAP_MS &&
      haversineKm(prev.lat, prev.lng, curr.lat, curr.lng) >= GPS_JUMP_KM;
    const placeDiff =
      placeName(curr) !== '' && placeName(prev) !== '' && placeName(curr) !== placeName(prev);

    if (gpsJump || placeDiff || gapMs >= TIME_GAP_MS) {
      groups.push([curr]);
    } else {
      groups[groups.length - 1].push(curr);
    }
  }

  // Merge tiny 1-shot orphan groups into their neighbour so stations stay meaningful.
  const compacted: AdminAssetMeta[][] = [];
  for (const g of groups) {
    if (g.length < 2 && compacted.length > 0) {
      compacted[compacted.length - 1].push(...g);
    } else {
      compacted.push([...g]);
    }
  }
  if (compacted.length > 1 && compacted[0].length < 2) {
    compacted[1] = [...compacted[0], ...compacted[1]];
    compacted.shift();
  }
  return compacted;
}

/**
 * True when an intra-city stop (like multi-day Tokyo) can be split into >= 2
 * meaningful station groups via GPS jumps (>= 1.5 km with >= 20 min gap) or
 * >= 90 min breaks.
 */
export function canSplitStopByAreas(
  stop: TripStop,
  metaById: Record<string, AdminAssetMeta>,
): boolean {
  return areaGroupsForStop(stop, metaById).length >= 2;
}

/** Split one city stop into renameable station sub-stops (e.g. Tokyo — Part 1, 2, …). */
export function splitStopByAreas(
  stops: readonly TripStop[],
  stopId: string,
  metaById: Record<string, AdminAssetMeta>,
  splitLabels: TravelSplitLabels = { partPrefix: 'Part' },
): TripStop[] {
  const idx = stops.findIndex((s) => s.id === stopId);
  if (idx === -1) return [...stops];
  const target = stops[idx];
  const groups = areaGroupsForStop(target, metaById);
  if (groups.length < 2) return [...stops];

  const baseName = target.places[0] || target.title;
  const uniquePlaceCount = new Set(groups.map((g) => collectPlaces(g)[0]).filter(Boolean)).size;

  const replacement = groups.map((group, i) => {
    const groupPlace = collectPlaces(group)[0];
    const title =
      uniquePlaceCount > 1 && groupPlace
        ? groupPlace
        : `${baseName} — ${splitLabels.partPrefix} ${i + 1}`;
    return buildStop(
      nextStopId(`${target.id}-a${i + 1}`),
      title,
      group,
      i === 0 ? target.note : '',
      target.included,
    );
  });

  return [...stops.slice(0, idx), ...replacement, ...stops.slice(idx + 1)];
}

/** Split a stop manually right before `burstIndex` (used by day dividers & burst actions). */
export function splitStopAtBurst(
  stops: readonly TripStop[],
  stopId: string,
  burstIndex: number,
  metaById: Record<string, AdminAssetMeta>,
  splitLabels: TravelSplitLabels = { partPrefix: 'Part' },
): TripStop[] {
  const idx = stops.findIndex((s) => s.id === stopId);
  if (idx === -1) return [...stops];
  const target = stops[idx];
  if (burstIndex <= 0 || burstIndex >= target.bursts.length) return [...stops];

  const firstIds = target.bursts.slice(0, burstIndex).flatMap((b) => b.assetIds);
  const secondIds = target.bursts.slice(burstIndex).flatMap((b) => b.assetIds);
  const firstAssets = firstIds
    .map((id) => metaById[id])
    .filter((a): a is AdminAssetMeta => Boolean(a));
  const secondAssets = secondIds
    .map((id) => metaById[id])
    .filter((a): a is AdminAssetMeta => Boolean(a));
  if (firstAssets.length === 0 || secondAssets.length === 0) return [...stops];

  const first = buildStop(
    nextStopId(`${target.id}-p1`),
    `${target.title} — ${splitLabels.partPrefix} 1`,
    firstAssets,
    target.note,
    target.included,
    target.heroAssetId,
  );
  const second = buildStop(
    nextStopId(`${target.id}-p2`),
    `${target.title} — ${splitLabels.partPrefix} 2`,
    secondAssets,
    '',
    target.included,
    target.heroAssetId,
  );

  return [...stops.slice(0, idx), first, second, ...stops.slice(idx + 1)];
}

/** Merge `stops[index + 1]` into `stops[index]`. */
export function mergeAdjacentStops(
  stops: readonly TripStop[],
  index: number,
  metaById: Record<string, AdminAssetMeta>,
): TripStop[] {
  if (index < 0 || index >= stops.length - 1) return [...stops];
  const a = stops[index];
  const b = stops[index + 1];
  const seen = new Set<string>();
  const mergedAssets: AdminAssetMeta[] = [];
  for (const id of [...a.assetIds, ...b.assetIds]) {
    if (seen.has(id)) continue;
    seen.add(id);
    const meta = metaById[id];
    if (meta) mergedAssets.push(meta);
  }
  const mergedNote = [a.note.trim(), b.note.trim()].filter(Boolean).join('\n\n');
  const merged = buildStop(
    a.id,
    a.title,
    mergedAssets,
    mergedNote,
    a.included || b.included,
    a.heroAssetId ?? b.heroAssetId,
  );
  return [...stops.slice(0, index), merged, ...stops.slice(index + 2)];
}

/** Move a stop from `fromIndex` to `toIndex`. */
export function reorderStops(
  stops: readonly TripStop[],
  fromIndex: number,
  toIndex: number,
): TripStop[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= stops.length ||
    toIndex >= stops.length
  ) {
    return [...stops];
  }
  const next = [...stops];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Pick a time-balanced highlight selection across included stops using at most
 * one photo per burst (unless manually pinned).
 */
export function suggestHighlights(
  stops: readonly TripStop[],
  metaById: Record<string, AdminAssetMeta>,
  preset: HighlightPreset,
  manual?: { pinned?: ReadonlySet<string>; excluded?: ReadonlySet<string> },
): string[] {
  const pinned = manual?.pinned ?? new Set<string>();
  const excluded = manual?.excluded ?? new Set<string>();
  const activeStops = stops.filter((s) => s.included && s.bursts.length > 0);
  const picked = new Set<string>();

  if (preset === 'favorites') {
    for (const stop of activeStops) {
      for (const id of stop.assetIds) {
        if (pinned.has(id)) {
          picked.add(id);
          continue;
        }
        if (excluded.has(id)) continue;
        if (metaById[id]?.isFavorite) picked.add(id);
      }
    }
    return Array.from(picked);
  }

  const targetTotal = PRESET_TARGETS[preset];
  const totalBursts = activeStops.reduce((acc, s) => acc + s.bursts.length, 0);
  if (totalBursts === 0) return Array.from(pinned);

  // Allocate budget proportional to sqrt(bursts) so short scenic stops still shine.
  const weights = activeStops.map((s) => Math.sqrt(s.bursts.length));
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const rawBudgets = activeStops.map((s, i) => {
    const share = Math.round((weights[i] / weightSum) * targetTotal);
    const min = Math.min(2, s.bursts.length);
    return Math.min(s.bursts.length, Math.max(min, share));
  });

  // Gently pull total down toward targetTotal if min-clamping overshot.
  let currentSum = rawBudgets.reduce((a, b) => a + b, 0);
  while (currentSum > targetTotal) {
    let bestIdx = -1;
    let maxBudget = 1;
    for (let i = 0; i < rawBudgets.length; i++) {
      if (rawBudgets[i] > maxBudget) {
        maxBudget = rawBudgets[i];
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    rawBudgets[bestIdx] -= 1;
    currentSum -= 1;
  }

  // Pass 2: if stop count exceeds targetTotal, keep the top-ranked stops only
  // so presets strictly respect their target budget even on fragmented trips.
  if (currentSum > targetTotal) {
    const ranked = activeStops
      .map((stop, idx) => {
        let bestScore = -Infinity;
        for (const id of stop.assetIds) {
          if (excluded.has(id)) continue;
          const meta = metaById[id];
          if (!meta) continue;
          const s = scoreAssetForHighlight(meta);
          if (s > bestScore) bestScore = s;
        }
        const score =
          bestScore === -Infinity ? -Infinity : bestScore + Math.log2(stop.bursts.length + 1) * 4;
        return { idx, score };
      })
      .sort((a, b) => b.score - a.score);

    for (let r = targetTotal; r < ranked.length; r++) {
      rawBudgets[ranked[r].idx] = 0;
    }
  }

  for (let sIdx = 0; sIdx < activeStops.length; sIdx++) {
    const stop = activeStops[sIdx];
    const budget = rawBudgets[sIdx];
    const bursts = stop.bursts;

    // First preserve any manually pinned assets inside this stop.
    for (const id of stop.assetIds) {
      if (pinned.has(id)) picked.add(id);
    }

    const buckets = Math.min(budget, bursts.length);
    for (let b = 0; b < buckets; b++) {
      const start = Math.floor((b * bursts.length) / buckets);
      const end = Math.max(start + 1, Math.floor(((b + 1) * bursts.length) / buckets));

      let bestId: string | null = null;
      let bestScore = -Infinity;
      for (let i = start; i < end; i++) {
        const burst = bursts[i];
        // Pick the highest-scoring non-excluded frame inside the burst.
        for (const id of burst.assetIds) {
          if (excluded.has(id)) continue;
          const meta = metaById[id];
          if (!meta) continue;
          const s = scoreAssetForHighlight(meta);
          if (s > bestScore) {
            bestScore = s;
            bestId = id;
          }
        }
      }
      if (bestId) picked.add(bestId);
    }
  }

  return Array.from(picked);
}

/** Suggest a balanced highlight subset for a single stop only. */
export function suggestHighlightsForStop(
  stop: TripStop,
  metaById: Record<string, AdminAssetMeta>,
  count = 8,
  excluded?: ReadonlySet<string>,
): string[] {
  const target = Math.min(count, stop.bursts.length);
  if (target === 0) return [];
  const picked: string[] = [];
  for (let b = 0; b < target; b++) {
    const start = Math.floor((b * stop.bursts.length) / target);
    const end = Math.max(start + 1, Math.floor(((b + 1) * stop.bursts.length) / target));
    let bestId: string | null = null;
    let bestScore = -Infinity;
    for (let i = start; i < end; i++) {
      for (const id of stop.bursts[i].assetIds) {
        if (excluded?.has(id)) continue;
        const meta = metaById[id];
        if (!meta) continue;
        const score = scoreAssetForHighlight(meta);
        if (score > bestScore) {
          bestScore = score;
          bestId = id;
        }
      }
    }
    if (bestId) picked.push(bestId);
  }
  return picked;
}

/** Compute trip-wide summary stats across the album and active stops. */
export function computeTripStats(
  assets: readonly AdminAssetMeta[],
  stops: readonly TripStop[],
): TripStats {
  const sorted = sortAssetsChronologically(assets);
  let photoCount = 0;
  let videoCount = 0;
  let favoriteCount = 0;
  const days = new Set<string>();
  const places = new Set<string>();
  const cameras = new Set<string>();
  let distanceKm = 0;
  let prevCoord: { lat: number; lng: number } | null = null;

  for (const a of sorted) {
    if (a.type === 'VIDEO') videoCount += 1;
    else photoCount += 1;
    if (a.isFavorite) favoriteCount += 1;
    const d = localDayKey(a);
    if (d) days.add(d);
    const p = placeName(a);
    if (p) places.add(p);
    if (a.camera?.trim()) cameras.add(a.camera.trim());
    if (hasUsableCoords(a)) {
      if (prevCoord) {
        const leg = haversineKm(prevCoord.lat, prevCoord.lng, a.lat, a.lng);
        if (leg >= 0.5) distanceKm += leg;
      }
      prevCoord = { lat: a.lat, lng: a.lng };
    }
  }

  const sortedDays = Array.from(days).sort();
  const dateRange =
    sortedDays.length === 0
      ? ''
      : sortedDays.length === 1
        ? sortedDays[0]
        : `${sortedDays[0]} – ${sortedDays[sortedDays.length - 1]}`;

  // Include active stop count sanity via places or active stops.
  const activePlaces = new Set<string>();
  for (const stop of stops) {
    if (!stop.included) continue;
    for (const p of stop.places) activePlaces.add(p);
  }

  return {
    photoCount,
    videoCount,
    favoriteCount,
    dayCount: sortedDays.length,
    placeCount: activePlaces.size || places.size,
    distanceKm: Math.round(distanceKm),
    cameras: Array.from(cameras),
    dateRange,
  };
}

function buildTravelFactsBlock(
  selectedAssets: readonly AdminAssetMeta[],
  labels: AutoComposeLabels,
): JournalBlock | null {
  const stats = computeTripStats(selectedAssets, []);
  const items: Array<{ label: string; value: string }> = [];

  if (stats.dateRange) items.push({ label: labels.date, value: stats.dateRange });

  const places: string[] = [];
  for (const a of sortAssetsChronologically(selectedAssets)) {
    const p = placeName(a);
    if (p && !places.includes(p)) places.push(p);
  }
  if (places.length > 0) {
    const placeValue =
      places.length <= 4
        ? places.join(' · ')
        : `${places.slice(0, 3).join(' · ')} +${places.length - 3}`;
    items.push({ label: labels.places, value: sanitizeHtml(placeValue) });
  }
  if (stats.distanceKm >= 5) {
    items.push({ label: labels.distance, value: `${stats.distanceKm} km` });
  }
  if (stats.cameras.length > 0) {
    items.push({ label: labels.gear, value: sanitizeHtml(stats.cameras.slice(0, 2).join(', ')) });
  }
  if (selectedAssets.length > 0) {
    items.push({ label: labels.photos, value: String(selectedAssets.length) });
  }

  return items.length > 0 ? { type: 'facts', items } : null;
}

function countDistinctCoords(assets: readonly AdminAssetMeta[]): number {
  const set = new Set<string>();
  for (const a of assets) {
    if (hasUsableCoords(a)) set.add(`${a.lat},${a.lng}`);
  }
  return set.size;
}

/**
 * Compose a valid `ParsedJournal` from curated `TripStop`s and selected assets.
 * Ready for both live `JournalPreview` and `serializeJournalMarkdown()`.
 */
export function composeTravelJournal(params: ComposeTravelJournalParams): ParsedJournal {
  const labels = { ...DEFAULT_AUTO_COMPOSE_LABELS, ...params.labels };
  const includedStops = params.stops.filter((s) => s.included);

  const selectedAssets: AdminAssetMeta[] = [];
  for (const stop of includedStops) {
    for (const id of stop.assetIds) {
      if (!params.selectedIds.has(id)) continue;
      const meta = params.metaById[id];
      if (meta) selectedAssets.push(meta);
    }
  }

  const sortedSelected = sortAssetsChronologically(selectedAssets);
  const earliestDate = localDayKey(sortedSelected[0]) ?? new Date().toISOString().slice(0, 10);
  const resolvedCover =
    params.coverAssetId && params.selectedIds.has(params.coverAssetId)
      ? params.coverAssetId
      : pickBestCoverAsset(sortedSelected);

  const frontmatter: JournalFrontmatter = {
    title: params.title.trim() || 'Untitled Journey',
    ...(params.subtitle?.trim() ? { subtitle: params.subtitle.trim() } : {}),
    date: earliestDate,
    ...(resolvedCover ? { coverAssetId: resolvedCover } : {}),
    draft: params.draft,
    ...(params.hidden ? { hidden: true } : {}),
  };

  const blocks: JournalBlock[] = [];

  if (params.intro?.trim()) {
    blocks.push({ type: 'paragraph', html: renderInlineMarkdown(params.intro.trim()) });
  }

  if (params.includeFacts && sortedSelected.length > 0) {
    const facts = buildTravelFactsBlock(sortedSelected, labels);
    if (facts) blocks.push(facts);
  }

  const canShowMap =
    params.mapEnabled && params.mapPlacement !== 'off' && countDistinctCoords(sortedSelected) >= 2;

  const mapBlock: JournalBlock | null = canShowMap
    ? (() => {
        const places = collectPlaces(sortedSelected);
        const rawCaption =
          places.length >= 2
            ? `${places[0]} → ${places[places.length - 1]}`
            : places[0] || undefined;
        const caption = rawCaption ? sanitizeHtml(rawCaption) : undefined;
        return {
          type: 'map' as const,
          ...(caption ? { caption } : {}),
          line: true,
          items: [{ kind: 'all-photos' as const }],
        };
      })()
    : null;

  if (mapBlock && params.mapPlacement === 'top') {
    blocks.push(mapBlock);
  }

  for (const stop of includedStops) {
    const stopSelected = stop.assetIds
      .filter((id) => params.selectedIds.has(id))
      .map((id) => params.metaById[id])
      .filter((a): a is AdminAssetMeta => Boolean(a));
    if (stopSelected.length === 0) continue;

    if (stop.title.trim()) {
      blocks.push({ type: 'heading', level: 2, text: stop.title.trim() });
    }
    if (stop.note.trim()) {
      blocks.push({ type: 'paragraph', html: renderInlineMarkdown(stop.note.trim()) });
    }

    const hero = stop.heroAssetId ? stopSelected.find((a) => a.id === stop.heroAssetId) : undefined;
    const rest = hero ? stopSelected.filter((a) => a.id !== hero.id) : stopSelected;

    if (hero) {
      const rawHeroCaption = params.useDescriptionsAsCaptions
        ? hero.description?.trim() || undefined
        : undefined;
      const heroCaption = rawHeroCaption ? sanitizeHtml(rawHeroCaption) : undefined;
      blocks.push({
        type: 'photo',
        assetId: hero.id,
        layout: 'fullbleed',
        ...(heroCaption ? { caption: heroCaption } : {}),
      });
    }

    if (rest.length > 0) {
      blocks.push(
        ...composePhotoRhythm(rest, params.rhythmStyle, {
          useDescriptionsAsCaptions: params.useDescriptionsAsCaptions,
        }),
      );
    }
  }

  if (mapBlock && params.mapPlacement === 'bottom') {
    blocks.push(mapBlock);
  }

  return {
    frontmatter,
    blocks,
    referencedAssetIds: collectAssetIds(blocks),
  };
}
