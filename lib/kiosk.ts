/**
 * Client-safe helpers for kiosk / exhibition mode (#886).
 *
 * Parses `?kiosk=1` launch parameters, strips kiosk state when closing back
 * to the album or generating a visitor QR code, and formats the quiet
 * museum-style placard lines from EXIF data with PhotoItem fallbacks.
 */

import type { ExifData } from '@/hooks/useExif';
import { APERTURE_SIGN, formatCamera, formatLens } from '@/lib/exif';
import type { SlideshowSpeed } from '@/lib/slideshow';

export const KIOSK_QUERY_PARAMS = [
  'kiosk',
  'interval',
  'shuffle',
  'placard',
  'qr',
  'kenburns',
] as const;

const VALID_INTERVALS = new Set<number>([3, 5, 10, 30]);

export interface KioskConfig {
  enabled: boolean;
  interval: Exclude<SlideshowSpeed, null>;
  shuffle: boolean;
  placard: boolean;
  qr: boolean;
  kenBurns: boolean;
}

export interface PlacardMeta {
  title: string;
  gear: string;
  exposure: string;
  location: string;
  hasContent: boolean;
}

function isTruthyParam(value: string | null): boolean {
  if (value === null) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

function isFalsyParam(value: string | null): boolean {
  if (value === null) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === '0' || normalized === 'false' || normalized === 'no';
}

function parseInterval(
  raw: string | null,
  fallback: Exclude<SlideshowSpeed, null>,
): Exclude<SlideshowSpeed, null> {
  if (raw === null) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (VALID_INTERVALS.has(parsed)) {
    return parsed as Exclude<SlideshowSpeed, null>;
  }
  return fallback;
}

/**
 * Parses kiosk / exhibition parameters from a URL query string.
 */
export function parseKioskQuery(search: string): KioskConfig {
  const params = new URLSearchParams(search);
  const enabled = isTruthyParam(params.get('kiosk'));
  const interval = parseInterval(params.get('interval'), enabled ? 10 : 5);
  const shuffle = isTruthyParam(params.get('shuffle'));
  const placard = enabled
    ? !isFalsyParam(params.get('placard'))
    : isTruthyParam(params.get('placard'));
  const qr = isTruthyParam(params.get('qr'));
  const kenBurns = isTruthyParam(params.get('kenburns'));

  return {
    enabled,
    interval,
    shuffle,
    placard,
    qr,
    kenBurns,
  };
}

/**
 * Removes all kiosk-specific query parameters while leaving other params intact.
 */
export function stripKioskQuery(search: string): string {
  const params = new URLSearchParams(search);
  for (const key of KIOSK_QUERY_PARAMS) {
    params.delete(key);
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

function normalizeHttpOrigin(raw: string | null | undefined): string {
  const trimmed = raw?.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

/**
 * Builds the clean visitor-facing album URL encoded in the exhibition QR code.
 * Drops all query parameters so kiosk flags, `?photo=` deep links, and any
 * capability/token params (e.g. `?proof=` or `?unlock=`) are never embedded in
 * a displayed QR code.
 */
export function buildKioskCleanAlbumUrl(
  location: {
    origin: string;
    pathname: string;
    search: string;
  },
  siteUrl?: string | null,
): string {
  const base = normalizeHttpOrigin(siteUrl) || normalizeHttpOrigin(location.origin);
  const path = `/${location.pathname.replace(/^\/+/, '')}`;
  return base ? `${base}${path}` : path;
}

/**
 * Formats the museum-style placard lines for the current photograph.
 */
export function formatPlacardMeta(
  exif: ExifData | null,
  asset?: {
    caption?: string;
    camera?: string;
    lens?: string;
    focalLength?: string;
  },
): PlacardMeta {
  const title = exif?.description?.trim() || asset?.caption?.trim() || '';

  const camera = exif ? formatCamera(exif.make, exif.model) : (asset?.camera?.trim() ?? '');
  const lens = exif ? formatLens(exif.lensModel, exif.model) : (asset?.lens?.trim() ?? '');
  const gear = [camera, lens].filter(Boolean).join(' · ');

  const rawFallbackFocal = asset?.focalLength?.trim() ?? '';
  const focal = exif?.focalLength
    ? `${exif.focalLength}mm`
    : !exif && rawFallbackFocal
      ? rawFallbackFocal.endsWith('mm')
        ? rawFallbackFocal
        : `${rawFallbackFocal}mm`
      : '';
  const aperture = exif?.fNumber ? `${APERTURE_SIGN}/${exif.fNumber}` : '';
  const shutter = exif?.exposureTime ? `${exif.exposureTime}s` : '';
  const iso = exif?.iso ? `ISO ${exif.iso}` : '';
  const exposure = [focal, aperture, shutter, iso].filter(Boolean).join(' · ');

  const location = [exif?.city?.trim(), exif?.country?.trim()].filter(Boolean).join(', ');

  return {
    title,
    gear,
    exposure,
    location,
    hasContent: Boolean(title || gear || exposure || location),
  };
}
