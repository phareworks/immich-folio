/**
 * Runtime map tile providers (#853, #947).
 *
 * One table drives the Leaflet/MapLibre tile URL, attribution, CSP origin,
 * CSS colour-filter opt-in and privacy policy facts, so they cannot drift
 * apart. Client-safe and import-free so `scripts/doctor.mts` can load it under
 * Node's type stripping as well.
 */

export const MAP_TILE_PROVIDER_IDS = [
  'osm',
  'carto-voyager',
  'carto-positron',
  'carto-dark-matter',
  'eox-s2cloudless',
  'custom',
] as const;

export type MapTileProviderId = (typeof MAP_TILE_PROVIDER_IDS)[number];

export const CUSTOM_TILE_MAX_ZOOM_MIN = 1;
export const CUSTOM_TILE_MAX_ZOOM_MAX = 22;
export const CUSTOM_TILE_DEFAULT_MAX_ZOOM = 18;

export interface MapTileProviderDefinition {
  id: MapTileProviderId;
  label: string;
  tileUrl: string;
  attribution: string;
  cspOrigin: string;
  maxZoom: number;
  /** Apply the muted/inverted CSS filter in `app/leaflet.css`. */
  filterTiles: boolean;
  /** Provider name for privacy policy processing facts (`lib/privacy.ts`). */
  privacyName: string;
  /** Short name used in the second sentence of the privacy fact. */
  privacyShortName: string;
  requiresApiKey: boolean;
}

const CARTO_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

export const MAP_TILE_PROVIDERS: Record<MapTileProviderId, MapTileProviderDefinition> = {
  // Satellite raster (#945): the natural basemap for the globe renderer, and
  // immune to OSM's datacenter-IP blocks. Free tier, CORS enabled, no key.
  'eox-s2cloudless': {
    id: 'eox-s2cloudless',
    label: 'Satellite (Sentinel-2 cloudless)',
    tileUrl: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg',
    attribution:
      '&copy; <a href="https://s2maps.eu">Sentinel-2 cloudless</a> by EOX IT Services (Contains modified Copernicus Sentinel data)',
    cspOrigin: 'https://tiles.maps.eox.at',
    maxZoom: 14,
    filterTiles: false,
    privacyName: 'EOX IT Services, AT',
    privacyShortName: 'EOX',
    requiresApiKey: false,
  },
  osm: {
    id: 'osm',
    label: 'OpenStreetMap',
    tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    cspOrigin: 'https://tile.openstreetmap.org',
    maxZoom: 19,
    filterTiles: true,
    privacyName: 'OpenStreetMap Foundation, UK',
    privacyShortName: 'OSM',
    requiresApiKey: false,
  },
  // `{r}` already substitutes `@2x` on high-DPI displays in Leaflet — do NOT
  // pair it with `detectRetina: true`, which would also step up a zoom level
  // and fetch four half-size @2x tiles.
  'carto-voyager': {
    id: 'carto-voyager',
    label: 'CARTO Voyager',
    tileUrl: 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    attribution: CARTO_ATTRIBUTION,
    cspOrigin: 'https://basemaps.cartocdn.com',
    maxZoom: 20,
    filterTiles: false,
    privacyName: 'CARTO',
    privacyShortName: 'CARTO',
    requiresApiKey: true,
  },
  'carto-positron': {
    id: 'carto-positron',
    label: 'CARTO Positron',
    tileUrl: 'https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}{r}.png',
    attribution: CARTO_ATTRIBUTION,
    cspOrigin: 'https://basemaps.cartocdn.com',
    maxZoom: 20,
    filterTiles: false,
    privacyName: 'CARTO',
    privacyShortName: 'CARTO',
    requiresApiKey: true,
  },
  'carto-dark-matter': {
    id: 'carto-dark-matter',
    label: 'CARTO Dark Matter',
    tileUrl: 'https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}{r}.png',
    attribution: CARTO_ATTRIBUTION,
    cspOrigin: 'https://basemaps.cartocdn.com',
    maxZoom: 20,
    filterTiles: false,
    privacyName: 'CARTO',
    privacyShortName: 'CARTO',
    requiresApiKey: true,
  },
  custom: {
    id: 'custom',
    label: 'Custom tile server',
    tileUrl: '',
    attribution: '',
    cspOrigin: '',
    maxZoom: CUSTOM_TILE_DEFAULT_MAX_ZOOM,
    filterTiles: false,
    privacyName: 'Custom tile server',
    privacyShortName: 'Custom',
    requiresApiKey: false,
  },
};

export interface MapTilesConfig {
  provider: MapTileProviderId;
  /** Present only when the resolved provider requires a key (or custom uses `{key}`). */
  apiKey?: string;
  /**
   * Map renderer for the /map page (#945): 'globe' opts into the MapLibre
   * globe; absent or 'leaflet' keeps the flat Leaflet map. Narrowed by
   * resolveMapTiles, which drops unknown values.
   */
  renderer?: MapRendererId;
  /** Custom raster tile URL template (`provider: 'custom'`). */
  tileUrl?: string;
  /** Plain-text attribution for `provider: 'custom'` (HTML-escaped on output). */
  attribution?: string;
  /** Optional `https://` link wrapping the custom attribution text. */
  attributionUrl?: string;
  /** Maximum zoom level for `provider: 'custom'` (1–22, default 18). */
  maxZoom?: number;
  /** Apply the muted/inverted CSS filter in `app/leaflet.css` for `provider: 'custom'`. */
  filterTiles?: boolean;
  /** Human-readable provider name for privacy facts (`provider: 'custom'`). */
  privacyName?: string;
}

export interface MapTilesSettings {
  provider?: string;
  apiKey?: string;
  renderer?: string;
  tileUrl?: string;
  attribution?: string;
  attributionUrl?: string;
  maxZoom?: number;
  filterTiles?: boolean;
  privacyName?: string;
}

const MAP_RENDERER_IDS = ['leaflet', 'globe'] as const;

export type MapRendererId = (typeof MAP_RENDERER_IDS)[number];

const CONTROL_OR_WS_RE = /[\s\u0000-\u001f\u007f]/;

function isMapRenderer(value: string): value is MapRendererId {
  return (MAP_RENDERER_IDS as readonly string[]).includes(value);
}

export function isMapTileProvider(value: string): value is MapTileProviderId {
  return Object.hasOwn(MAP_TILE_PROVIDERS, value);
}

/** Escape plain text before embedding inside attribution HTML. */
export function escapeHtmlText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

const SAFE_HOSTNAME_RE =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+|\[[0-9a-f:]+\])$/i;
const SAFE_HTTPS_ORIGIN_RE =
  /^https:\/\/(?:[a-z0-9-]+(?:\.[a-z0-9-]+)+|\[[0-9a-f:]+\])(?::\d{1,5})?$/i;

/** Validate an optional `https://` link URL with no embedded credentials. */
export function validateHttpsUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_OR_WS_RE.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (!SAFE_HOSTNAME_RE.test(parsed.hostname) || !SAFE_HTTPS_ORIGIN_RE.test(parsed.origin)) {
    return null;
  }
  return parsed.toString();
}

/**
 * Validate a custom raster tile URL template:
 * - `https://` only, no whitespace/control chars, no credentials, no fragment
 * - concrete hostname without template braces (so CSP origin is never wildcarded)
 * - must include `{z}`, `{x}`, and `{y}` placeholders
 */
export function validateCustomTileUrl(
  raw: string,
): { valid: true; url: string; origin: string; hostname: string } | { valid: false } {
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_OR_WS_RE.test(trimmed)) return { valid: false };
  if (!trimmed.includes('{z}') || !trimmed.includes('{x}') || !trimmed.includes('{y}')) {
    return { valid: false };
  }

  // Reject any template syntax inside the authority/host part before substituting.
  const schemeIdx = trimmed.indexOf('://');
  if (schemeIdx === -1) return { valid: false };
  const afterScheme = trimmed.slice(schemeIdx + 3);
  const pathStart = afterScheme.search(/[/?#]/);
  const authority = pathStart === -1 ? afterScheme : afterScheme.slice(0, pathStart);
  if (!authority || authority.includes('{') || authority.includes('}') || authority.includes('@')) {
    return { valid: false };
  }

  const probe = trimmed.replace(/\{(?:z|x|y|r|key)\}/g, '0');
  let parsed: URL;
  try {
    parsed = new URL(probe);
  } catch {
    return { valid: false };
  }
  if (parsed.protocol !== 'https:') return { valid: false };
  if (parsed.username || parsed.password || parsed.hash) return { valid: false };
  if (!SAFE_HOSTNAME_RE.test(parsed.hostname) || !SAFE_HTTPS_ORIGIN_RE.test(parsed.origin)) {
    return { valid: false };
  }

  return { valid: true, url: trimmed, origin: parsed.origin, hostname: parsed.hostname };
}

function normalizeCustomMaxZoom(value: number | undefined): number {
  if (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= CUSTOM_TILE_MAX_ZOOM_MIN &&
    value <= CUSTOM_TILE_MAX_ZOOM_MAX
  ) {
    return value;
  }
  return CUSTOM_TILE_DEFAULT_MAX_ZOOM;
}

/**
 * Resolve runtime tile settings into what pages, CSP and privacy facts use.
 *
 * - Unknown providers fall back to OpenStreetMap.
 * - Providers that need no key never receive an `apiKey`, so `CARTO_API_KEY`
 *   or `MAP_TILE_API_KEY` cannot leak into page payloads while OpenStreetMap is selected.
 * - Providers that require a key (or custom templates using `{key}`) fall back
 *   to OpenStreetMap when no key is configured, avoiding broken tiles (#701).
 * - Invalid custom tile configurations fall back to OpenStreetMap.
 */
export function resolveMapTiles(settings?: MapTilesSettings, envApiKey?: string): MapTilesConfig {
  const requested: MapTileProviderId =
    settings?.provider && isMapTileProvider(settings.provider) ? settings.provider : 'osm';
  const def = MAP_TILE_PROVIDERS[requested];

  const renderer: MapRendererId | undefined =
    settings?.renderer && isMapRenderer(settings.renderer) ? settings.renderer : undefined;

  if (requested === 'custom') {
    const urlCheck = validateCustomTileUrl(settings?.tileUrl ?? '');
    const attribution = settings?.attribution?.trim() ?? '';
    if (!urlCheck.valid || !attribution) {
      return { provider: 'osm', ...(renderer ? { renderer } : {}) };
    }

    const usesKey = urlCheck.url.includes('{key}');
    const apiKey = usesKey ? envApiKey?.trim() || settings?.apiKey?.trim() : undefined;
    if (usesKey && !apiKey) {
      return { provider: 'osm', ...(renderer ? { renderer } : {}) };
    }

    const attributionUrl = settings?.attributionUrl
      ? validateHttpsUrl(settings.attributionUrl)
      : null;
    const maxZoom = normalizeCustomMaxZoom(settings?.maxZoom);
    const privacyName = settings?.privacyName?.trim() || undefined;

    return {
      provider: 'custom',
      tileUrl: urlCheck.url,
      attribution,
      ...(attributionUrl ? { attributionUrl } : {}),
      maxZoom,
      filterTiles: settings?.filterTiles === true,
      ...(privacyName ? { privacyName } : {}),
      ...(apiKey ? { apiKey } : {}),
      ...(renderer ? { renderer } : {}),
    };
  }

  if (!def.requiresApiKey) {
    return { provider: requested, ...(renderer ? { renderer } : {}) };
  }

  const apiKey = envApiKey?.trim() || settings?.apiKey?.trim();
  if (!apiKey) {
    return { provider: 'osm', ...(renderer ? { renderer } : {}) };
  }

  return { provider: requested, apiKey, ...(renderer ? { renderer } : {}) };
}

export function getMapTileLayerOptions(config?: MapTilesConfig) {
  if (config?.provider === 'custom') {
    const urlCheck = validateCustomTileUrl(config.tileUrl ?? '');
    const rawAttr = config.attribution?.trim() ?? '';
    const usesKey = urlCheck.valid && urlCheck.url.includes('{key}');
    const apiKey = config.apiKey?.trim();

    if (urlCheck.valid && rawAttr && (!usesKey || apiKey)) {
      const url = usesKey
        ? urlCheck.url.replaceAll('{key}', encodeURIComponent(apiKey!))
        : urlCheck.url;
      const safeAttr = escapeHtmlText(rawAttr);
      const validAttrUrl = config.attributionUrl ? validateHttpsUrl(config.attributionUrl) : null;
      const attribution = validAttrUrl
        ? `<a href="${escapeHtmlText(validAttrUrl)}" target="_blank" rel="noopener noreferrer">${safeAttr}</a>`
        : safeAttr;
      const privacy = config.privacyName?.trim() || urlCheck.hostname;

      return {
        id: 'custom' as MapTileProviderId,
        url,
        attribution,
        maxZoom: normalizeCustomMaxZoom(config.maxZoom),
        filterTiles: config.filterTiles === true,
        cspOrigin: urlCheck.origin,
        label: MAP_TILE_PROVIDERS.custom.label,
        privacyName: privacy,
        privacyShortName: privacy,
      };
    }
  }

  const requestedId: MapTileProviderId =
    config?.provider && isMapTileProvider(config.provider) && config.provider !== 'custom'
      ? config.provider
      : 'osm';
  const requested = MAP_TILE_PROVIDERS[requestedId];
  const apiKey = config?.apiKey?.trim();
  const provider = requested.requiresApiKey && !apiKey ? MAP_TILE_PROVIDERS.osm : requested;

  const url =
    provider.requiresApiKey && apiKey
      ? `${provider.tileUrl}?key=${encodeURIComponent(apiKey)}`
      : provider.tileUrl;

  return {
    id: provider.id,
    url,
    attribution: provider.attribution,
    maxZoom: provider.maxZoom,
    filterTiles: provider.filterTiles,
    cspOrigin: provider.cspOrigin,
    label: provider.label,
    privacyName: provider.privacyName,
    privacyShortName: provider.privacyShortName,
  };
}

/**
 * The /map renderer for a tile config: 'globe' when set, else 'leaflet'.
 * Kept next to resolveMapTiles so the CSP in proxy.ts and the map page read
 * the same resolved value (#945).
 */
export function resolveRenderer(config?: MapTilesConfig): MapRendererId {
  return config?.renderer === 'globe' ? 'globe' : 'leaflet';
}
