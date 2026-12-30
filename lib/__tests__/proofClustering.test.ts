import { describe, it, expect } from 'vitest';
import type { ImmichAsset } from '../immich';
import { clusterProofAssets, shouldDefaultToClusters } from '../proofClustering';

function makeAsset(
  id: string,
  overrides: Partial<ImmichAsset> & {
    lat?: number | null;
    lng?: number | null;
    city?: string | null;
    state?: string | null;
    country?: string | null;
    date?: string;
  } = {},
): ImmichAsset {
  const { lat, lng, city, state, country, date, ...rest } = overrides;
  const iso = date ?? '2026-10-01T10:00:00';
  return {
    id,
    type: 'IMAGE',
    originalFileName: `${id}.jpg`,
    originalMimeType: 'image/jpeg',
    thumbhash: null,
    width: 4000,
    height: 3000,
    fileCreatedAt: iso,
    localDateTime: iso,
    isTrashed: false,
    exifInfo: {
      make: 'Fujifilm',
      model: 'X-T5',
      lensModel: '23mm',
      focalLength: 23,
      fNumber: 2,
      exposureTime: '1/250',
      iso: 200,
      exifImageWidth: 4000,
      exifImageHeight: 3000,
      latitude: lat === undefined ? null : lat,
      longitude: lng === undefined ? null : lng,
      city: city ?? null,
      state: state ?? null,
      country: country ?? null,
      dateTimeOriginal: iso,
      description: null,
    },
    ...rest,
  };
}

describe('clusterProofAssets', () => {
  it('merges nearby wards and returning visits within 25 km into unified destination stages (Tokyo, Kyoto, unlocated)', () => {
    const assets: ImmichAsset[] = [
      makeAsset('t1', {
        lat: 35.6595,
        lng: 139.7004,
        city: 'Shibuya',
        state: 'Tokyo',
        country: 'Japan',
        date: '2026-10-01T10:00:00',
      }),
      makeAsset('t2', {
        lat: 35.6938,
        lng: 139.7034,
        city: 'Shinjuku',
        state: 'Tokyo',
        country: 'Japan',
        date: '2026-10-02T14:00:00',
      }),
      makeAsset('t3', {
        lat: 35.7148,
        lng: 139.7967,
        city: 'Taito',
        state: 'Tokyo',
        country: 'Japan',
        date: '2026-10-03T18:00:00',
      }),
      makeAsset('k1', {
        lat: 35.0116,
        lng: 135.7681,
        city: 'Kyoto',
        state: 'Kyoto',
        country: 'Japan',
        date: '2026-10-05T09:00:00',
      }),
      makeAsset('k2', {
        lat: 35.0394,
        lng: 135.7292,
        city: 'Kyoto',
        state: 'Kyoto',
        country: 'Japan',
        date: '2026-10-06T16:00:00',
      }),
      makeAsset('t4', {
        lat: 35.6762,
        lng: 139.6503,
        city: 'Meguro',
        state: 'Tokyo',
        country: 'Japan',
        date: '2026-10-08T11:00:00',
      }),
      makeAsset('no-gps', { lat: null, lng: null, date: '2026-10-04T12:00:00' }),
    ];

    const clusters = clusterProofAssets(assets);
    expect(clusters).toHaveLength(3);

    // Stage 1: Tokyo (returning visit t4 stays in Tokyo; 4 wards -> state 'Tokyo')
    expect(clusters[0].kind).toBe('stage');
    expect(clusters[0].label).toBe('Tokyo');
    expect(clusters[0].country).toBe('Japan');
    expect(clusters[0].assetIds).toEqual(['t1', 't2', 't3', 't4']);
    expect(clusters[0].subGroups).toHaveLength(4);

    // Stage 2: Kyoto
    expect(clusters[1].label).toBe('Kyoto');
    expect(clusters[1].assetIds).toEqual(['k1', 'k2']);

    // Fallback stage for unlocated photos
    expect(clusters[2].kind).toBe('unlocated');
    expect(clusters[2].id).toBe('no-location');
    expect(clusters[2].lat).toBeNull();
    expect(clusters[2].assetIds).toEqual(['no-gps']);
  });

  it('quantises coordinates to at least city precision and respects country/hidden privacy rules', () => {
    const assets = [
      makeAsset('a1', { lat: 52.520008, lng: 13.404954, city: 'Berlin', country: 'Germany' }),
      makeAsset('eq', {
        lat: 0,
        lng: 0,
        city: 'Null Island',
        country: 'Ocean',
        date: '2026-10-02T10:00:00',
      }),
    ];

    const cityClusters = clusterProofAssets(assets, { locationPrecision: 'exact' });
    // Even with 'exact', client coordinates are snapped to 0.05° (~5 km)
    expect(cityClusters[0].lat).toBe(52.5);
    expect(cityClusters[0].lng).toBe(13.4);
    // Equator 0,0 is treated as valid coordinates, not unlocated
    expect(cityClusters[1].kind).toBe('stage');
    expect(cityClusters[1].lat).toBe(0);
    expect(cityClusters[1].lng).toBe(0);

    const countryClusters = clusterProofAssets(assets, { locationPrecision: 'country' });
    expect(countryClusters[0].label).toBe('Germany');
    expect(countryClusters[0].lat).toBe(53);
    expect(countryClusters[0].lng).toBe(13);

    const hiddenClusters = clusterProofAssets(assets, { locationPrecision: 'hidden' });
    expect(hiddenClusters).toHaveLength(1);
    expect(hiddenClusters[0].kind).toBe('unlocated');
    expect(hiddenClusters[0].lat).toBeNull();
    expect(hiddenClusters[0].label).toBe('');
  });

  it('keeps normal travel days intact and splits large bursts (>= 120 photos) into morning/afternoon/evening sub-groups', () => {
    const normalDayAssets: ImmichAsset[] = [
      ...Array.from({ length: 20 }, (_, i) =>
        makeAsset(`nm${i}`, {
          lat: 48.8566,
          lng: 2.3522,
          city: 'Paris',
          date: `2026-06-02T09:${String(i).padStart(2, '0')}:00`,
        }),
      ),
      ...Array.from({ length: 20 }, (_, i) =>
        makeAsset(`na${i}`, {
          lat: 48.8566,
          lng: 2.3522,
          city: 'Paris',
          date: `2026-06-02T14:${String(i).padStart(2, '0')}:00`,
        }),
      ),
      ...Array.from({ length: 20 }, (_, i) =>
        makeAsset(`ne${i}`, {
          lat: 48.8566,
          lng: 2.3522,
          city: 'Paris',
          date: `2026-06-02T20:${String(i).padStart(2, '0')}:00`,
        }),
      ),
    ];

    const normalClusters = clusterProofAssets(normalDayAssets);
    expect(normalClusters).toHaveLength(1);
    expect(normalClusters[0].subGroups.map((g) => [g.dayPart, g.assetIds.length])).toEqual([
      ['all-day', 60],
    ]);

    const assets: ImmichAsset[] = [
      ...Array.from({ length: 45 }, (_, i) =>
        makeAsset(`m${i}`, {
          lat: 48.8566,
          lng: 2.3522,
          city: 'Paris',
          date: `2026-06-01T09:${String(i).padStart(2, '0')}:00`,
        }),
      ),
      ...Array.from({ length: 45 }, (_, i) =>
        makeAsset(`a${i}`, {
          lat: 48.8566,
          lng: 2.3522,
          city: 'Paris',
          date: `2026-06-01T14:${String(i).padStart(2, '0')}:00`,
        }),
      ),
      ...Array.from({ length: 45 }, (_, i) =>
        makeAsset(`e${i}`, {
          lat: 48.8566,
          lng: 2.3522,
          city: 'Paris',
          date: `2026-06-01T20:${String(i).padStart(2, '0')}:00`,
        }),
      ),
    ];

    const clusters = clusterProofAssets(assets);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].subGroups.map((g) => [g.dayPart, g.assetIds.length])).toEqual([
      ['morning', 45],
      ['afternoon', 45],
      ['evening', 45],
    ]);
  });

  it('keeps base hotel and day-trip desert excursion unified despite stray GPS ping-pong and absorbs tiny transit stops', () => {
    const assets: ImmichAsset[] = [
      // Departure in Schönefeld (Germany)
      ...Array.from({ length: 13 }, (_, i) =>
        makeAsset(`ber-${i}`, {
          lat: 52.3667,
          lng: 13.5033,
          city: 'Schönefeld',
          country: 'Germany',
          date: `2025-06-08T08:${String(i).padStart(2, '0')}:00`,
        }),
      ),
      // Hotel / Doha before desert trip
      ...Array.from({ length: 10 }, (_, i) =>
        makeAsset(`doha-pre-${i}`, {
          lat: 25.3,
          lng: 51.52,
          city: 'Doha',
          state: 'Baladīyat ad Dawḩah',
          country: 'Qatar',
          date: `2025-06-08T18:${String(i).padStart(2, '0')}:00`,
        }),
      ),
      // Desert excursion part 1 (~61 km south of Doha)
      ...Array.from({ length: 6 }, (_, i) =>
        makeAsset(`desert-1-${i}`, {
          lat: 24.75,
          lng: 51.52,
          city: 'Musay‘īd',
          state: 'Al Wakrah',
          country: 'Qatar',
          date: `2025-06-10T10:${String(i).padStart(2, '0')}:00`,
        }),
      ),
      // Stray Doha photo in between (e.g. second phone clock / cached GPS)
      makeAsset('doha-stray', {
        lat: 25.3,
        lng: 51.52,
        city: 'Doha',
        state: 'Baladīyat ad Dawḩah',
        country: 'Qatar',
        date: '2025-06-10T11:30:00',
      }),
      // Desert excursion part 2
      ...Array.from({ length: 10 }, (_, i) =>
        makeAsset(`desert-2-${i}`, {
          lat: 24.75,
          lng: 51.52,
          city: 'Musay‘īd',
          state: 'Al Wakrah',
          country: 'Qatar',
          date: `2025-06-10T13:${String(i).padStart(2, '0')}:00`,
        }),
      ),
      // Tiny transit stop (~26.7 km south of Doha, ~34.5 km north of desert)
      ...Array.from({ length: 3 }, (_, i) =>
        makeAsset(`transit-${i}`, {
          lat: 25.06,
          lng: 51.52,
          city: 'Al Wakrah',
          state: 'Al Wakrah',
          country: 'Qatar',
          date: `2025-06-10T17:${String(i).padStart(2, '0')}:00`,
        }),
      ),
      // Return to Doha hotel for remainder of week
      ...Array.from({ length: 12 }, (_, i) =>
        makeAsset(`doha-post-${i}`, {
          lat: 25.3,
          lng: 51.52,
          city: 'Doha',
          state: 'Baladīyat ad Dawḩah',
          country: 'Qatar',
          date: `2025-06-11T19:${String(i).padStart(2, '0')}:00`,
        }),
      ),
    ];

    const clusters = clusterProofAssets(assets);
    expect(clusters).toHaveLength(3);
    expect(clusters.map((c) => [c.label, c.assetIds.length])).toEqual([
      ['Schönefeld', 13],
      ['Doha', 26],
      ['Musay‘īd', 16],
    ]);
  });

  it('keeps dominant city name instead of overriding with regional state (Doha vs Baladīyat ad Dawḩah)', () => {
    const assets: ImmichAsset[] = [
      ...Array.from({ length: 8 }, (_, i) =>
        makeAsset(`d${i}`, {
          lat: 25.29,
          lng: 51.53,
          city: 'Doha',
          state: 'Baladīyat ad Dawḩah',
          country: 'Qatar',
          date: `2025-06-12T10:${String(i).padStart(2, '0')}:00`,
        }),
      ),
      makeAsset('lusail', {
        lat: 25.41,
        lng: 51.49,
        city: 'Lusail',
        state: 'Baladīyat ad Dawḩah',
        country: 'Qatar',
        date: '2025-06-12T14:00:00',
      }),
      makeAsset('rayyan', {
        lat: 25.26,
        lng: 51.44,
        city: 'Al Rayyan',
        state: 'Baladīyat ad Dawḩah',
        country: 'Qatar',
        date: '2025-06-12T16:00:00',
      }),
    ];

    const clusters = clusterProofAssets(assets);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].label).toBe('Doha');
    expect(clusters[0].country).toBe('Qatar');
  });

  it('defaults to All photos unless clustering mode is explicitly set to always', () => {
    const oneCluster = [{ id: 'stage-1' }];
    const twoClusters = [{ id: 'stage-1' }, { id: 'stage-2' }];
    expect(shouldDefaultToClusters(oneCluster, 20, 'auto')).toBe(false);
    expect(shouldDefaultToClusters(oneCluster, 100, 'auto')).toBe(false);
    expect(shouldDefaultToClusters(twoClusters, 10, 'auto')).toBe(false);
    expect(shouldDefaultToClusters(twoClusters, 200, 'off')).toBe(false);
    expect(shouldDefaultToClusters(oneCluster, 5, 'always')).toBe(true);
    expect(shouldDefaultToClusters([], 5, 'always')).toBe(false);
  });
});
