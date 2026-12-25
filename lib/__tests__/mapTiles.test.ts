import { describe, expect, it } from 'vitest';
import {
  getMapTileLayerOptions,
  MAP_TILE_PROVIDERS,
  MAP_TILE_PROVIDER_IDS,
  resolveMapTiles,
  resolveRenderer,
} from '../mapTiles';

describe('runtime map tile providers (#853)', () => {
  it('defaults to OpenStreetMap with no API key and CSS tile filtering enabled', () => {
    const config = resolveMapTiles();
    const options = getMapTileLayerOptions(config);

    expect(config).toEqual({ provider: 'osm' });
    expect(options.id).toBe('osm');
    expect(options.url).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    expect(options.cspOrigin).toBe('https://tile.openstreetmap.org');
    expect(options.filterTiles).toBe(true);
    expect(options.privacyName).toBe('OpenStreetMap Foundation, UK');
    expect(options.privacyShortName).toBe('OSM');
  });

  it('never leaks CARTO_API_KEY when OpenStreetMap is selected', () => {
    const config = resolveMapTiles({ provider: 'osm', apiKey: 'yaml-key' }, 'env-secret-key');
    expect(config).toEqual({ provider: 'osm' });
    expect('apiKey' in config).toBe(false);

    const defaultConfig = resolveMapTiles(undefined, 'env-secret-key');
    expect(defaultConfig).toEqual({ provider: 'osm' });
    expect('apiKey' in defaultConfig).toBe(false);
  });

  it('falls back to OpenStreetMap when a CARTO style is selected without a key', () => {
    expect(resolveMapTiles({ provider: 'carto-voyager' })).toEqual({ provider: 'osm' });
    expect(resolveMapTiles({ provider: 'carto-positron', apiKey: '   ' }, '  ')).toEqual({
      provider: 'osm',
    });
    expect(resolveMapTiles({ provider: 'carto-dark-matter' })).toEqual({ provider: 'osm' });

    // Defense in depth: even a manually constructed unkeyed CARTO config falls back.
    const unkeyed = getMapTileLayerOptions({ provider: 'carto-voyager' });
    expect(unkeyed.id).toBe('osm');
    expect(unkeyed.url).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    expect(unkeyed.cspOrigin).toBe('https://tile.openstreetmap.org');
    expect(unkeyed.filterTiles).toBe(true);
  });

  it('builds ?key= retina tile URLs for all CARTO styles without CSS inversion', () => {
    const key = 'test/key value';
    const voyager = getMapTileLayerOptions({ provider: 'carto-voyager', apiKey: key });
    const positron = getMapTileLayerOptions({ provider: 'carto-positron', apiKey: key });
    const dark = getMapTileLayerOptions({ provider: 'carto-dark-matter', apiKey: key });

    expect(voyager.url).toBe(
      'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=test%2Fkey%20value',
    );
    expect(positron.url).toBe(
      'https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}{r}.png?key=test%2Fkey%20value',
    );
    expect(dark.url).toBe(
      'https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}{r}.png?key=test%2Fkey%20value',
    );

    for (const opts of [voyager, positron, dark]) {
      expect(opts.cspOrigin).toBe('https://basemaps.cartocdn.com');
      expect(opts.filterTiles).toBe(false);
      expect(opts.maxZoom).toBe(20);
      expect(opts.privacyName).toBe('CARTO');
    }
  });

  it('prefers the runtime CARTO_API_KEY env var and falls back for unknown providers', () => {
    expect(
      resolveMapTiles({ provider: 'carto-voyager', apiKey: 'settings-key' }, ' env-key '),
    ).toEqual({ provider: 'carto-voyager', apiKey: 'env-key' });
    expect(resolveMapTiles({ provider: 'carto-positron', apiKey: ' settings-key ' })).toEqual({
      provider: 'carto-positron',
      apiKey: 'settings-key',
    });
    expect(resolveMapTiles({ provider: 'future-provider', apiKey: 'k' }, 'env-k')).toEqual({
      provider: 'osm',
    });
  });

  it('exposes every supported provider in the central table', () => {
    expect(MAP_TILE_PROVIDER_IDS).toEqual([
      'osm',
      'carto-voyager',
      'carto-positron',
      'carto-dark-matter',
      'eox-s2cloudless',
      'custom',
    ]);
    expect(MAP_TILE_PROVIDERS.osm.attribution).toContain('OpenStreetMap');
    expect(MAP_TILE_PROVIDERS['carto-dark-matter'].attribution).toContain('CARTO');
    expect(MAP_TILE_PROVIDERS['eox-s2cloudless'].attribution).toContain('EOX');
    expect(MAP_TILE_PROVIDERS.custom.label).toBe('Custom tile server');
  });
});

describe('custom raster tile provider (#947)', () => {
  it('resolves valid custom tiles, derives CSP origin and hostname fallback, and escapes attribution HTML', () => {
    const resolved = resolveMapTiles({
      provider: 'custom',
      tileUrl: 'https://tiles.example.org/{z}/{x}/{y}{r}.png',
      attribution: '© Maps <script>alert(1)</script> & Co',
      attributionUrl: 'https://example.org/about?a=1&b=2',
      maxZoom: 16,
      filterTiles: true,
    });
    expect(resolved.provider).toBe('custom');

    const opts = getMapTileLayerOptions(resolved);
    expect(opts.id).toBe('custom');
    expect(opts.url).toBe('https://tiles.example.org/{z}/{x}/{y}{r}.png');
    expect(opts.cspOrigin).toBe('https://tiles.example.org');
    expect(opts.maxZoom).toBe(16);
    expect(opts.filterTiles).toBe(true);
    expect(opts.privacyName).toBe('tiles.example.org');
    expect(opts.privacyShortName).toBe('tiles.example.org');
    expect(opts.attribution).not.toContain('<script>');
    expect(opts.attribution).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(opts.attribution).toContain('href="https://example.org/about?a=1&amp;b=2"');
  });

  it('uses explicit privacyName and substitutes {key} from env over settings', () => {
    const resolved = resolveMapTiles(
      {
        provider: 'custom',
        tileUrl: 'https://api.maptiler.com/maps/streets/{z}/{x}/{y}.png?key={key}',
        attribution: '© MapTiler',
        privacyName: 'MapTiler AG',
        apiKey: 'yaml-key',
      },
      'env/key',
    );
    const opts = getMapTileLayerOptions(resolved);
    expect(opts.url).toBe('https://api.maptiler.com/maps/streets/{z}/{x}/{y}.png?key=env%2Fkey');
    expect(opts.privacyName).toBe('MapTiler AG');
    expect(opts.cspOrigin).toBe('https://api.maptiler.com');
  });

  it('falls back to OSM for invalid custom URLs, template hostnames, missing attribution, or missing {key}', () => {
    const invalidCases = [
      { provider: 'custom', tileUrl: 'http://tiles.example.com/{z}/{x}/{y}.png', attribution: 'X' },
      { provider: 'custom', tileUrl: 'https://tiles.example.com/{z}/{x}.png', attribution: 'X' },
      {
        provider: 'custom',
        tileUrl: 'https://{s}.tile.example.com/{z}/{x}/{y}.png',
        attribution: 'X',
      },
      { provider: 'custom', tileUrl: 'https://tiles.example.com/{z}/{x}/{y}.png', attribution: '' },
      {
        provider: 'custom',
        tileUrl: 'https://tiles.example.com/{z}/{x}/{y}.png?key={key}',
        attribution: 'X',
      },
    ];
    for (const cfg of invalidCases) {
      expect(resolveMapTiles(cfg)).toEqual({ provider: 'osm' });
    }
  });

  it('rejects wildcard and CSP-directive-injection hostnames in tileUrl and attributionUrl', () => {
    const badTileUrls = [
      'https://*/{z}/{x}/{y}.png',
      'https://*.example.com/{z}/{x}/{y}.png',
      'https://a;sandbox/{z}/{x}/{y}.png',
      'https://a,b/{z}/{x}/{y}.png',
      'https://evil.com;script-src/{z}/{x}/{y}.png',
    ];
    for (const tileUrl of badTileUrls) {
      expect(resolveMapTiles({ provider: 'custom', tileUrl, attribution: '© Test' })).toEqual({
        provider: 'osm',
      });
    }

    const badAttrUrls = [
      'https://*/about',
      'https://*.example.com/about',
      'https://a;sandbox/about',
      'https://a,b/about',
    ];
    for (const attributionUrl of badAttrUrls) {
      const resolved = resolveMapTiles({
        provider: 'custom',
        tileUrl: 'https://tiles.example.net/{z}/{x}/{y}.png',
        attribution: '© Example',
        attributionUrl,
      });
      expect(getMapTileLayerOptions(resolved).attribution).not.toContain('<a ');
    }
  });

  it('ignores unsafe attributionUrl and clamps out-of-range maxZoom to 18', () => {
    const resolved = resolveMapTiles({
      provider: 'custom',
      tileUrl: 'https://tiles.example.net/{z}/{x}/{y}.png',
      attribution: '© Example',
      attributionUrl: 'javascript:alert(1)',
      maxZoom: 99,
    });
    const opts = getMapTileLayerOptions(resolved);
    expect(opts.maxZoom).toBe(18);
    expect(opts.attribution).toBe('© Example');
    expect(opts.attribution).not.toContain('<a ');
  });
});

describe('map renderer resolution (#945)', () => {
  it('omits the renderer unless globe is requested', () => {
    expect(resolveMapTiles()).toEqual({ provider: 'osm' });
    expect(resolveMapTiles({ provider: 'osm', renderer: '   ' })).toEqual({ provider: 'osm' });
    expect(resolveMapTiles({ provider: 'osm', renderer: 'cesium' })).toEqual({
      provider: 'osm',
    });
    expect(resolveRenderer(undefined)).toBe('leaflet');
    expect(resolveRenderer({ provider: 'osm' })).toBe('leaflet');
  });

  it('keeps the globe renderer through the API-key fallbacks', () => {
    // CARTO selected without a key falls back to OSM but keeps the renderer.
    expect(resolveMapTiles({ provider: 'carto-voyager', renderer: 'globe' })).toEqual({
      provider: 'osm',
      renderer: 'globe',
    });
    expect(resolveMapTiles({ provider: 'osm', renderer: 'globe' })).toEqual({
      provider: 'osm',
      renderer: 'globe',
    });
    expect(resolveRenderer({ provider: 'osm', renderer: 'globe' })).toBe('globe');
  });
});
