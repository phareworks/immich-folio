import { describe, it, expect } from 'vitest';
import {
  canSplitStopByAreas,
  canSplitStopByDay,
  composeTravelJournal,
  computeTripStats,
  detectTripStops,
  groupIntoBursts,
  mergeAdjacentStops,
  reorderStops,
  splitStopAtBurst,
  splitStopByAreas,
  splitStopByDay,
  suggestHighlights,
} from '@/lib/travelJournal';
import type { AdminAssetMeta } from '@/lib/journalAutoCompose';
import { parseJournalMarkdown, serializeJournalMarkdown } from '@/lib/journal';

function makeAsset(
  id: string,
  captureTime: string,
  overrides: Partial<AdminAssetMeta> = {},
): AdminAssetMeta {
  return {
    id,
    type: 'IMAGE',
    originalFileName: `${id}.jpg`,
    fileCreatedAt: captureTime,
    captureTime,
    isFavorite: false,
    aspectRatio: 1.5,
    width: 3000,
    ...overrides,
  };
}

function indexById(assets: readonly AdminAssetMeta[]): Record<string, AdminAssetMeta> {
  const out: Record<string, AdminAssetMeta> = {};
  for (const a of assets) out[a.id] = a;
  return out;
}

describe('groupIntoBursts', () => {
  it('collapses shots within 90s and picks the highest-scoring representative', () => {
    const assets = [
      makeAsset('b1', '2026-05-01T10:00:00Z'),
      makeAsset('b2', '2026-05-01T10:00:30Z', { isFavorite: true, description: 'Golden light' }),
      makeAsset('b3', '2026-05-01T10:01:00Z'),
      makeAsset('later', '2026-05-01T10:15:00Z'),
    ];
    const bursts = groupIntoBursts(assets);
    expect(bursts).toHaveLength(2);
    expect(bursts[0].assetIds).toEqual(['b1', 'b2', 'b3']);
    expect(bursts[0].representativeId).toBe('b2');
    expect(bursts[1].assetIds).toEqual(['later']);
  });

  it('keeps videos as standalone bursts so they are never hidden behind photos', () => {
    const assets = [
      makeAsset('p1', '2026-05-01T10:00:00Z'),
      makeAsset('v1', '2026-05-01T10:00:10Z', { type: 'VIDEO' }),
      makeAsset('p2', '2026-05-01T10:00:20Z'),
    ];
    const bursts = groupIntoBursts(assets);
    expect(bursts).toHaveLength(3);
    expect(bursts[1].assetIds).toEqual(['v1']);
  });
});

describe('detectTripStops and Tokyo splitting helpers', () => {
  const tokyoAssets = [
    // Day 1 — Asakusa
    makeAsset('t1', '2026-05-01T09:00:00Z', { city: 'Tokyo', lat: 35.71, lng: 139.79 }),
    makeAsset('t2', '2026-05-01T09:05:00Z', { city: 'Tokyo', lat: 35.71, lng: 139.79 }),
    // Day 1 — Shibuya (GPS jump ~10 km + >20 min gap)
    makeAsset('t3', '2026-05-01T13:00:00Z', { city: 'Tokyo', lat: 35.66, lng: 139.7 }),
    makeAsset('t4', '2026-05-01T13:10:00Z', { city: 'Tokyo', lat: 35.66, lng: 139.7 }),
    // Day 2 — Odaiba
    makeAsset('t5', '2026-05-02T11:00:00Z', { city: 'Tokyo', lat: 35.63, lng: 139.77 }),
    makeAsset('t6', '2026-05-02T11:10:00Z', { city: 'Tokyo', lat: 35.63, lng: 139.77 }),
    // Day 3 — Kyoto
    makeAsset('k1', '2026-05-03T10:00:00Z', { city: 'Kyoto', lat: 35.01, lng: 135.76 }),
    makeAsset('k2', '2026-05-03T10:05:00Z', { city: 'Kyoto', lat: 35.01, lng: 135.76 }),
  ];
  const meta = indexById(tokyoAssets);

  it('merges consecutive days in the same city in by-place mode', () => {
    const stops = detectTripStops(tokyoAssets, 'by-place');
    expect(stops).toHaveLength(2);
    expect(stops[0].title).toContain('Tokyo');
    expect(stops[0].title).toContain('1–2');
    expect(stops[1].title).toContain('Kyoto');
  });

  it('splits on day change in smart and by-day modes', () => {
    expect(detectTripStops(tokyoAssets, 'smart')).toHaveLength(3);
    expect(detectTripStops(tokyoAssets, 'by-day')).toHaveLength(3);
  });

  it('splits only the chosen Tokyo stop by day', () => {
    const initial = detectTripStops(tokyoAssets, 'by-place');
    expect(canSplitStopByDay(initial[0], meta)).toBe(true);
    expect(canSplitStopByDay(initial[1], meta)).toBe(false);

    const split = splitStopByDay(initial, initial[0].id, meta);
    expect(split).toHaveLength(3);
    expect(split[0].title).toBe('Day 1 · Tokyo');
    expect(split[1].title).toBe('Day 2 · Tokyo');
    expect(split[2].title).toContain('Kyoto');
  });

  it('splits an intra-city stop by areas (Asakusa / Shibuya / Odaiba)', () => {
    const initial = detectTripStops(tokyoAssets, 'by-place');
    expect(canSplitStopByAreas(initial[0], meta)).toBe(true);
    const split = splitStopByAreas(initial, initial[0].id, meta, { partPrefix: 'Part' });
    expect(split.length).toBeGreaterThanOrEqual(4); // 3 Tokyo areas + Kyoto
    expect(split[0].title).toBe('Tokyo — Part 1');
    expect(split[1].title).toBe('Tokyo — Part 2');
    expect(split[2].title).toBe('Tokyo — Part 3');
  });

  it('supports manual splitAtBurst, mergeAdjacentStops, and reorderStops', () => {
    const initial = detectTripStops(tokyoAssets, 'by-place');
    const afterBurstSplit = splitStopAtBurst(initial, initial[0].id, 1, meta);
    expect(afterBurstSplit).toHaveLength(3);

    const reordered = reorderStops(afterBurstSplit, 0, 2);
    expect(reordered[2].id).toBe(afterBurstSplit[0].id);

    const merged = mergeAdjacentStops(initial, 0, meta);
    expect(merged).toHaveLength(1);
    expect(merged[0].assetIds).toHaveLength(tokyoAssets.length);
  });
});

describe('suggestHighlights on a synthetic 1,200-photo trip', () => {
  it('distributes budget fairly across stops and honors manual pin/exclude sets', () => {
    const assets: AdminAssetMeta[] = [];
    const cities = [
      { name: 'Tokyo', lat: 35.68, lng: 139.76, days: 4 },
      { name: 'Hakone', lat: 35.23, lng: 139.1, days: 2 },
      { name: 'Kyoto', lat: 35.01, lng: 135.76, days: 4 },
      { name: 'Osaka', lat: 34.69, lng: 135.5, days: 2 },
    ];
    let day = 1;
    let counter = 0;
    for (const city of cities) {
      for (let d = 0; d < city.days; d++) {
        for (let i = 0; i < 100; i++) {
          counter += 1;
          const hour = String(8 + Math.floor(i / 10)).padStart(2, '0');
          const min = String((i % 10) * 5).padStart(2, '0');
          const date = `2026-05-${String(day).padStart(2, '0')}T${hour}:${min}:00Z`;
          assets.push(
            makeAsset(`img-${counter}`, date, {
              city: city.name,
              lat: city.lat,
              lng: city.lng,
              isFavorite: i === 25 || i === 75,
            }),
          );
        }
        day += 1;
      }
    }
    expect(assets).toHaveLength(1200);

    const meta = indexById(assets);
    const stops = detectTripStops(assets, 'by-place');
    expect(stops).toHaveLength(4);

    const balanced = suggestHighlights(stops, meta, 'balanced');
    expect(balanced.length).toBeGreaterThanOrEqual(35);
    expect(balanced.length).toBeLessThanOrEqual(42);

    const pinned = new Set(['img-1']);
    const excluded = new Set([balanced[0]]);
    const adjusted = suggestHighlights(stops, meta, 'compact', { pinned, excluded });
    expect(adjusted).toContain('img-1');
    expect(adjusted).not.toContain(balanced[0]);

    const stats = computeTripStats(assets, stops);
    expect(stats.photoCount).toBe(1200);
    expect(stats.dayCount).toBe(12);
    expect(stats.distanceKm).toBeGreaterThan(300);
  });

  it('consolidates nearby metro boroughs in by-place mode while keeping distant stops separate', () => {
    const metroAssets: AdminAssetMeta[] = [
      // Distant airport departure (Berlin Schönefeld ~930 km from London)
      makeAsset('dep1', '2026-06-01T07:00:00Z', { city: 'Schönefeld', lat: 52.37, lng: 13.5 }),
      makeAsset('dep2', '2026-06-01T07:20:00Z', { city: 'Schönefeld', lat: 52.37, lng: 13.5 }),
      // London boroughs bouncing back and forth (all within ~3–8 km)
      makeAsset('l1', '2026-06-01T12:00:00Z', { city: 'Camberwell', lat: 51.47, lng: -0.09 }),
      makeAsset('l2', '2026-06-01T12:15:00Z', { city: 'Camberwell', lat: 51.47, lng: -0.09 }),
      makeAsset('l3', '2026-06-01T15:00:00Z', { city: 'Kensington', lat: 51.5, lng: -0.19 }),
      makeAsset('l4', '2026-06-01T15:10:00Z', { city: 'Kensington', lat: 51.5, lng: -0.19 }),
      makeAsset('l5', '2026-06-01T15:20:00Z', { city: 'Kensington', lat: 51.5, lng: -0.19 }),
      makeAsset('l6', '2026-06-01T15:30:00Z', { city: 'Kensington', lat: 51.5, lng: -0.19 }),
      makeAsset('l7', '2026-06-02T10:00:00Z', { city: 'Westminster', lat: 51.5, lng: -0.13 }),
      makeAsset('l8', '2026-06-02T10:15:00Z', { city: 'Westminster', lat: 51.5, lng: -0.13 }),
      makeAsset('l9', '2026-06-02T14:00:00Z', { city: 'City of London', lat: 51.51, lng: -0.09 }),
      makeAsset('l10', '2026-06-02T14:15:00Z', { city: 'City of London', lat: 51.51, lng: -0.09 }),
      makeAsset('l11', '2026-06-02T18:00:00Z', { city: 'Kensington', lat: 51.5, lng: -0.19 }),
      // Distant day trip (Oxford ~83 km away)
      makeAsset('ox1', '2026-06-03T11:00:00Z', { city: 'Oxford', lat: 51.75, lng: -1.25 }),
      makeAsset('ox2', '2026-06-03T11:15:00Z', { city: 'Oxford', lat: 51.75, lng: -1.25 }),
      makeAsset('ox3', '2026-06-03T12:00:00Z', { city: 'Oxford', lat: 51.75, lng: -1.25 }),
      makeAsset('ox4', '2026-06-03T12:15:00Z', { city: 'Oxford', lat: 51.75, lng: -1.25 }),
    ];
    const meta = indexById(metroAssets);
    const stops = detectTripStops(metroAssets, 'by-place');

    expect(stops).toHaveLength(3);
    expect(stops[0].title).toContain('Schönefeld');
    expect(stops[1].title).toContain('Kensington'); // dominant borough (5 shots)
    expect(stops[1].assetIds).toHaveLength(11);
    expect(stops[2].title).toContain('Oxford');

    // User can still split the consolidated metro stop into boroughs on demand.
    expect(canSplitStopByAreas(stops[1], meta)).toBe(true);
    const split = splitStopByAreas(stops, stops[1].id, meta);
    expect(split.length).toBeGreaterThan(stops.length);
  });

  it('absorbs a short 2-photo transit blip sandwiched between the same city', () => {
    const assets: AdminAssetMeta[] = [
      makeAsset('d1', '2026-07-01T09:00:00Z', { city: 'Doha', lat: 25.29, lng: 51.53 }),
      makeAsset('d2', '2026-07-01T09:10:00Z', { city: 'Doha', lat: 25.29, lng: 51.53 }),
      makeAsset('d3', '2026-07-01T09:20:00Z', { city: 'Doha', lat: 25.29, lng: 51.53 }),
      makeAsset('d4', '2026-07-01T09:30:00Z', { city: 'Doha', lat: 25.29, lng: 51.53 }),
      // 2-photo transit blip ~38 km away between two Doha blocks
      makeAsset('m1', '2026-07-01T12:00:00Z', { city: 'Al Khor', lat: 25.68, lng: 51.5 }),
      makeAsset('m2', '2026-07-01T12:05:00Z', { city: 'Al Khor', lat: 25.68, lng: 51.5 }),
      // Back in Doha
      makeAsset('d5', '2026-07-01T15:00:00Z', { city: 'Doha', lat: 25.29, lng: 51.53 }),
      makeAsset('d6', '2026-07-01T15:10:00Z', { city: 'Doha', lat: 25.29, lng: 51.53 }),
      makeAsset('d7', '2026-07-01T15:20:00Z', { city: 'Doha', lat: 25.29, lng: 51.53 }),
      makeAsset('d8', '2026-07-02T10:00:00Z', { city: 'Doha', lat: 25.29, lng: 51.53 }),
    ];

    const stops = detectTripStops(assets, 'by-place');
    expect(stops).toHaveLength(1);
    expect(stops[0].title).toContain('Doha');
    expect(stops[0].assetIds).toHaveLength(10);
  });

  it('strictly caps highlight presets when stop count exceeds preset target', () => {
    const assets: AdminAssetMeta[] = [];
    for (let i = 0; i < 60; i++) {
      const day = String(Math.floor(i / 2) + 1).padStart(2, '0');
      const hour = String((i % 2) * 10 + 8).padStart(2, '0');
      // Space each stop far apart (~2 degrees ≈ 220 km) so they stay 60 separate stops.
      assets.push(
        makeAsset(`s-${i}-a`, `2026-08-${day}T${hour}:00:00Z`, {
          city: `City-${i}`,
          lat: 35 + i * 0.5,
          lng: 135,
          isFavorite: i < 5,
        }),
        makeAsset(`s-${i}-b`, `2026-08-${day}T${hour}:10:00Z`, {
          city: `City-${i}`,
          lat: 35 + i * 0.5,
          lng: 135,
        }),
      );
    }
    const meta = indexById(assets);
    const stops = detectTripStops(assets, 'by-place');
    expect(stops.length).toBeGreaterThanOrEqual(55);

    const compact = suggestHighlights(stops, meta, 'compact');
    const balanced = suggestHighlights(stops, meta, 'balanced');
    const rich = suggestHighlights(stops, meta, 'rich');

    expect(compact.length).toBeLessThanOrEqual(20);
    expect(balanced.length).toBeLessThanOrEqual(40);
    expect(rich.length).toBeLessThanOrEqual(65);
    // Favorite stops must win top slots under tight budget.
    for (let i = 0; i < 5; i++) {
      expect(compact).toContain(`s-${i}-a`);
    }

    // Manual pins are still preserved even when stop budget is 0.
    const withPin = suggestHighlights(stops, meta, 'compact', {
      pinned: new Set(['s-59-b']),
      excluded: new Set(['s-0-a']),
    });
    expect(withPin).toContain('s-59-b');
    expect(withPin).not.toContain('s-0-a');
  });
});

describe('composeTravelJournal', () => {
  it('round-trips cleanly through serializeJournalMarkdown and parseJournalMarkdown', () => {
    const assets = [
      makeAsset('a1', '2026-05-01T10:00:00Z', {
        city: 'Tokyo',
        lat: 35.68,
        lng: 139.76,
        isFavorite: true,
        description: 'Morning temple',
      }),
      makeAsset('a2', '2026-05-01T14:00:00Z', {
        city: 'Tokyo',
        lat: 35.66,
        lng: 139.7,
      }),
      makeAsset('a3', '2026-05-02T11:00:00Z', {
        city: 'Kyoto',
        lat: 35.01,
        lng: 135.76,
      }),
    ];
    const meta = indexById(assets);
    const stops = detectTripStops(assets, 'by-place').map((s, i) => ({
      ...s,
      note: i === 0 ? 'Neon lights and quiet shrines.' : '',
      heroAssetId: i === 0 ? 'a1' : undefined,
    }));

    const composed = composeTravelJournal({
      title: 'Japan Spring',
      subtitle: 'Two weeks on the road',
      intro: 'An unforgettable loop.',
      stops,
      selectedIds: new Set(['a1', 'a2', 'a3']),
      metaById: meta,
      rhythmStyle: 'editorial',
      mapPlacement: 'top',
      mapEnabled: true,
      includeFacts: true,
      useDescriptionsAsCaptions: true,
      draft: true,
    });

    expect(composed.frontmatter.title).toBe('Japan Spring');
    expect(composed.blocks.some((b) => b.type === 'facts')).toBe(true);
    expect(composed.blocks.some((b) => b.type === 'map')).toBe(true);
    expect(
      composed.blocks.some(
        (b) => b.type === 'photo' && b.assetId === 'a1' && b.layout === 'fullbleed',
      ),
    ).toBe(true);

    const markdown = serializeJournalMarkdown(composed);
    const reparsed = parseJournalMarkdown(markdown);
    expect(reparsed.frontmatter.title).toBe('Japan Spring');
    expect(reparsed.referencedAssetIds).toEqual(expect.arrayContaining(['a1', 'a2', 'a3']));
  });
});
