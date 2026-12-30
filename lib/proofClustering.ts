/**
 * Server-side visual travel & time clustering for large proofing galleries.
 *
 * Pure TypeScript (no `fs` or Node-only dependencies): runs on the server from
 * Immich EXIF metadata, quantises stage centroids through `mapPrecision.ts`
 * so raw GPS coordinates never reach the browser, and produces two-level
 * groups:
 *   - Level 1: Chronological trip stages / metro areas (~25 km radius)
 *   - Level 2: Expandable day / time-of-day sub-groups inside each stage
 */

import type { ImmichAsset } from './immich';
import { haversineKm } from './journalAutoCompose';
import {
  applyPrecision,
  placeLabel,
  strictestPrecision,
  type LocationPrecision,
} from './mapPrecision';
import type { ProofClusteringMode } from './proofSessions';

export type DayPart = 'morning' | 'afternoon' | 'evening' | 'all-day';

export interface ServerProofDayGroup {
  id: string;
  date: string | null;
  dayPart: DayPart;
  assetIds: string[];
}

export interface ServerProofCluster {
  id: string;
  kind: 'stage' | 'unlocated';
  label: string;
  country?: string;
  startDate: string | null;
  endDate: string | null;
  lat: number | null;
  lng: number | null;
  coverAssetId: string | null;
  assetIds: string[];
  subGroups: ServerProofDayGroup[];
}

export interface ClientProofDayGroup {
  id: string;
  date: string | null;
  dayPart: DayPart;
  assetTokens: string[];
}

export interface ClientProofCluster {
  id: string;
  kind: 'stage' | 'unlocated';
  label: string;
  country?: string;
  startDate: string | null;
  endDate: string | null;
  lat: number | null;
  lng: number | null;
  coverThumbUrl: string | null;
  coverBlurDataURL?: string;
  coverDominantColor?: string;
  assetCount: number;
  assetTokens: string[];
  subGroups: ClientProofDayGroup[];
}

export interface ProofClusterOptions {
  /** Merge radius in km for Level-1 trip stages (default 25 km). */
  radiusKm?: number;
  /** Album-level privacy precision from gallery.yaml (default 'exact'). */
  locationPrecision?: LocationPrecision;
  /** Split a day into morning/afternoon/evening once it hits this many photos. */
  dayPartThreshold?: number;
}

const DEFAULT_RADIUS_KM = 25;
const DEFAULT_DAY_PART_THRESHOLD = 120;
const TINY_CLUSTER_MAX_ASSETS = 4;
const TRANSIT_ABSORB_KM = 40;

function captureIso(asset: ImmichAsset): string {
  return asset.localDateTime || asset.exifInfo?.dateTimeOriginal || asset.fileCreatedAt || '';
}

/**
 * Local capture timestamp (no timezone conversion) — the same source the
 * stage/day clustering uses, so flat-view day groups match the stage days.
 */
export function proofCaptureIso(asset: ImmichAsset): string {
  return captureIso(asset);
}

function parseTimestamp(asset: ImmichAsset): number | null {
  const raw = captureIso(asset);
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

function localDayKey(asset: ImmichAsset): string | null {
  const match = captureIso(asset).match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function localHour(asset: ImmichAsset): number | null {
  const match = captureIso(asset).match(/^\d{4}-\d{2}-\d{2}[T ](\d{2})/);
  if (!match) return null;
  const hour = Number(match[1]);
  return Number.isFinite(hour) ? hour : null;
}

function hasUsableCoords(asset: ImmichAsset): asset is ImmichAsset & {
  exifInfo: NonNullable<ImmichAsset['exifInfo']> & { latitude: number; longitude: number };
} {
  const exif = asset.exifInfo;
  // `!= null`, never truthiness: 0° latitude/longitude is valid (#635).
  return (
    exif != null &&
    exif.latitude != null &&
    Number.isFinite(exif.latitude) &&
    exif.longitude != null &&
    Number.isFinite(exif.longitude)
  );
}

function sortChronologically(assets: readonly ImmichAsset[]): ImmichAsset[] {
  return assets
    .map((asset, index) => ({ asset, index, ts: parseTimestamp(asset) }))
    .sort((a, b) => {
      if (a.ts !== null && b.ts !== null && a.ts !== b.ts) return a.ts - b.ts;
      if (a.ts !== null && b.ts === null) return -1;
      if (a.ts === null && b.ts !== null) return 1;
      return a.index - b.index;
    })
    .map((entry) => entry.asset);
}

function dominantValue(counts: Map<string, number>): string | undefined {
  let best: string | undefined;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

function resolveStagePlace(
  assets: readonly ImmichAsset[],
  precision: LocationPrecision,
): { label: string; country?: string } {
  if (precision === 'hidden') return { label: '' };

  const cityCounts = new Map<string, number>();
  const stateCounts = new Map<string, number>();
  const countryCounts = new Map<string, number>();
  let cityTotal = 0;
  let stateTotal = 0;

  for (const asset of assets) {
    const place = placeLabel(precision, {
      city: asset.exifInfo?.city?.trim() ?? '',
      country: asset.exifInfo?.country?.trim() ?? '',
    });
    if (place.city) {
      cityCounts.set(place.city, (cityCounts.get(place.city) ?? 0) + 1);
      cityTotal += 1;
    }
    if (place.country)
      countryCounts.set(place.country, (countryCounts.get(place.country) ?? 0) + 1);

    const state = precision === 'country' ? '' : (asset.exifInfo?.state?.trim() ?? '');
    if (state) {
      stateCounts.set(state, (stateCounts.get(state) ?? 0) + 1);
      stateTotal += 1;
    }
  }

  const country = dominantValue(countryCounts);
  const topCity = dominantValue(cityCounts);
  const topState = dominantValue(stateCounts);

  // When a metro area is fragmented across >= 3 granular EXIF wards/sub-cities
  // with no single dominant city (>= 50% of tagged frames), fall back to the
  // metro/state name (e.g. Tokyo wards -> 'Tokyo') rather than a single ward.
  if (
    precision !== 'country' &&
    cityCounts.size >= 3 &&
    cityTotal > 0 &&
    (!topCity || (cityCounts.get(topCity) ?? 0) * 2 < cityTotal) &&
    topState &&
    (stateCounts.get(topState) ?? 0) * 2 >= stateTotal
  ) {
    return { label: topState, ...(country ? { country } : {}) };
  }

  const label = topCity || topState || country || '';
  return { label, ...(country ? { country } : {}) };
}

function pickStageCover(assets: readonly ImmichAsset[]): string | null {
  if (assets.length === 0) return null;
  let bestId = assets[0].id;
  let bestScore = -Infinity;

  for (const asset of assets) {
    let score = 0;
    if (asset.type === 'IMAGE') score += 50;
    else score -= 50;
    if (asset.isFavorite) score += 30;

    const w = asset.width ?? asset.exifInfo?.exifImageWidth ?? 0;
    const h = asset.height ?? asset.exifInfo?.exifImageHeight ?? 0;
    if (w > 0 && h > 0) {
      const ratio = w / h;
      if (ratio >= 1.2 && ratio <= 2.1) score += 25;
      else if (ratio < 0.9) score -= 20;
    }
    if (w >= 2000) score += 10;

    if (score > bestScore) {
      bestScore = score;
      bestId = asset.id;
    }
  }
  return bestId;
}

function buildDaySubGroups(
  stageId: string,
  assets: readonly ImmichAsset[],
  dayPartThreshold: number,
): ServerProofDayGroup[] {
  const byDay = new Map<string, ImmichAsset[]>();
  const dayOrder: string[] = [];

  for (const asset of assets) {
    const day = localDayKey(asset) ?? '__undated__';
    let list = byDay.get(day);
    if (!list) {
      list = [];
      byDay.set(day, list);
      dayOrder.push(day);
    }
    list.push(asset);
  }

  const groups: ServerProofDayGroup[] = [];

  for (const key of dayOrder) {
    const date = key === '__undated__' ? null : key;
    const dayAssets = byDay.get(key)!;

    if (dayAssets.length >= dayPartThreshold && date !== null) {
      const buckets: Record<DayPart, string[]> = {
        morning: [],
        afternoon: [],
        evening: [],
        'all-day': [],
      };
      for (const asset of dayAssets) {
        const h = localHour(asset);
        if (h === null) buckets['all-day'].push(asset.id);
        else if (h < 12) buckets.morning.push(asset.id);
        else if (h < 17) buckets.afternoon.push(asset.id);
        else buckets.evening.push(asset.id);
      }

      const activeParts = (['morning', 'afternoon', 'evening', 'all-day'] as const).filter(
        (part) => buckets[part].length > 0,
      );
      if (activeParts.length >= 2) {
        for (const part of activeParts) {
          groups.push({
            id: `${stageId}:${key}:${part}`,
            date,
            dayPart: part,
            assetIds: buckets[part],
          });
        }
        continue;
      }
    }

    groups.push({
      id: `${stageId}:${key}:all-day`,
      date,
      dayPart: 'all-day',
      assetIds: dayAssets.map((a) => a.id),
    });
  }

  return groups;
}

function dateSpan(assets: readonly ImmichAsset[]): {
  startDate: string | null;
  endDate: string | null;
} {
  let startDate: string | null = null;
  let endDate: string | null = null;
  for (const asset of assets) {
    const day = localDayKey(asset);
    if (!day) continue;
    if (!startDate || day < startDate) startDate = day;
    if (!endDate || day > endDate) endDate = day;
  }
  return { startDate, endDate };
}

/**
 * Group an album's assets into chronological Level-1 trip stages (~25 km) and
 * Level-2 day/time-of-day sub-groups, plus an unlocated fallback stage.
 */
export function clusterProofAssets(
  assets: readonly ImmichAsset[],
  options: ProofClusterOptions = {},
): ServerProofCluster[] {
  const radiusKm = options.radiusKm ?? DEFAULT_RADIUS_KM;
  const dayPartThreshold = options.dayPartThreshold ?? DEFAULT_DAY_PART_THRESHOLD;
  // Never leak exact single-photo coordinates to the proofing client: cap at `city` (≈5 km).
  const effectivePrecision = strictestPrecision([options.locationPrecision ?? 'exact', 'city']);

  const media = assets.filter((a) => a.type === 'IMAGE' || a.type === 'VIDEO');
  if (media.length === 0) return [];

  if (effectivePrecision === 'hidden') {
    const ordered = sortChronologically(media);
    const { startDate, endDate } = dateSpan(ordered);
    const id = 'no-location';
    return [
      {
        id,
        kind: 'unlocated',
        label: '',
        startDate,
        endDate,
        lat: null,
        lng: null,
        coverAssetId: pickStageCover(ordered),
        assetIds: ordered.map((a) => a.id),
        subGroups: buildDaySubGroups(id, ordered, dayPartThreshold),
      },
    ];
  }

  const locatedRaw: ImmichAsset[] = [];
  const unlocatedRaw: ImmichAsset[] = [];
  for (const asset of media) {
    if (hasUsableCoords(asset)) locatedRaw.push(asset);
    else unlocatedRaw.push(asset);
  }

  const located = sortChronologically(locatedRaw);
  const unlocated = sortChronologically(unlocatedRaw);

  interface StageAccumulator {
    assets: ImmichAsset[];
    sumLat: number;
    sumLng: number;
  }

  const stages: StageAccumulator[] = [];

  // 1. Spatial assignment: keep returning visits & base camps in the same stage.
  for (const asset of located) {
    const lat = asset.exifInfo!.latitude!;
    const lng = asset.exifInfo!.longitude!;
    let bestStage: StageAccumulator | null = null;
    let bestDist = Infinity;

    for (const candidate of stages) {
      const cLat = candidate.sumLat / candidate.assets.length;
      const cLng = candidate.sumLng / candidate.assets.length;
      const dist = haversineKm(cLat, cLng, lat, lng);
      if (dist < bestDist) {
        bestDist = dist;
        bestStage = candidate;
      }
    }

    if (bestStage && bestDist <= radiusKm) {
      bestStage.assets.push(asset);
      bestStage.sumLat += lat;
      bestStage.sumLng += lng;
    } else {
      stages.push({ assets: [asset], sumLat: lat, sumLng: lng });
    }
  }

  // 2. Consolidate nearby centroids that drifted within radiusKm of each other.
  let merged = true;
  while (merged && stages.length > 1) {
    merged = false;
    for (let i = 0; i < stages.length && !merged; i++) {
      for (let j = i + 1; j < stages.length; j++) {
        const a = stages[i];
        const b = stages[j];
        const dist = haversineKm(
          a.sumLat / a.assets.length,
          a.sumLng / a.assets.length,
          b.sumLat / b.assets.length,
          b.sumLng / b.assets.length,
        );
        if (dist <= radiusKm) {
          if (b.assets.length > a.assets.length) {
            b.assets.push(...a.assets);
            b.sumLat += a.sumLat;
            b.sumLng += a.sumLng;
            stages.splice(i, 1);
          } else {
            a.assets.push(...b.assets);
            a.sumLat += b.sumLat;
            a.sumLng += b.sumLng;
            stages.splice(j, 1);
          }
          merged = true;
          break;
        }
      }
    }
  }

  // 3. Absorb tiny drive-by/transit blips (<= 4 frames) into the nearest
  // nearby destination cluster within TRANSIT_ABSORB_KM (or 1.6x radiusKm).
  const absorbKm = Math.max(TRANSIT_ABSORB_KM, radiusKm * 1.6);
  let absorbed = true;
  while (absorbed && stages.length > 1) {
    absorbed = false;
    for (let i = 0; i < stages.length; i++) {
      const tiny = stages[i];
      if (tiny.assets.length > TINY_CLUSTER_MAX_ASSETS) continue;
      const tLat = tiny.sumLat / tiny.assets.length;
      const tLng = tiny.sumLng / tiny.assets.length;
      let targetIdx = -1;
      let targetDist = Infinity;

      for (let j = 0; j < stages.length; j++) {
        if (i === j || stages[j].assets.length <= TINY_CLUSTER_MAX_ASSETS) continue;
        const cand = stages[j];
        const dist = haversineKm(
          tLat,
          tLng,
          cand.sumLat / cand.assets.length,
          cand.sumLng / cand.assets.length,
        );
        if (dist <= absorbKm && dist < targetDist) {
          targetDist = dist;
          targetIdx = j;
        }
      }

      if (targetIdx >= 0) {
        const target = stages[targetIdx];
        target.assets.push(...tiny.assets);
        target.sumLat += tiny.sumLat;
        target.sumLng += tiny.sumLng;
        stages.splice(i, 1);
        absorbed = true;
        break;
      }
    }
  }

  // 4. Normalize internal chronological order and sort stages by first capture.
  for (const stage of stages) {
    stage.assets = sortChronologically(stage.assets);
  }
  stages.sort((a, b) => {
    const ta = parseTimestamp(a.assets[0]) ?? Infinity;
    const tb = parseTimestamp(b.assets[0]) ?? Infinity;
    return ta - tb;
  });

  const result: ServerProofCluster[] = stages.map((stage, index) => {
    const id = `stage-${index + 1}`;
    const meanLat = stage.sumLat / stage.assets.length;
    const meanLng = stage.sumLng / stage.assets.length;
    const quantised = applyPrecision({ lat: meanLat, lng: meanLng }, effectivePrecision);
    const { label, country } = resolveStagePlace(stage.assets, effectivePrecision);
    const { startDate, endDate } = dateSpan(stage.assets);

    return {
      id,
      kind: 'stage',
      label,
      ...(country ? { country } : {}),
      startDate,
      endDate,
      lat: quantised ? quantised.lat : null,
      lng: quantised ? quantised.lng : null,
      coverAssetId: pickStageCover(stage.assets),
      assetIds: stage.assets.map((a) => a.id),
      subGroups: buildDaySubGroups(id, stage.assets, dayPartThreshold),
    };
  });

  if (unlocated.length > 0) {
    const id = 'no-location';
    const { startDate, endDate } = dateSpan(unlocated);
    result.push({
      id,
      kind: 'unlocated',
      label: '',
      startDate,
      endDate,
      lat: null,
      lng: null,
      coverAssetId: pickStageCover(unlocated),
      assetIds: unlocated.map((a) => a.id),
      subGroups: buildDaySubGroups(id, unlocated, dayPartThreshold),
    });
  }

  return result;
}

/** Whether the proofing page should land on the Cluster Overview by default. */
export function shouldDefaultToClusters(
  clusters: readonly Pick<ServerProofCluster | ClientProofCluster, 'id'>[],
  _totalAssets: number,
  mode: ProofClusteringMode = 'auto',
): boolean {
  return mode === 'always' && clusters.length > 0;
}
