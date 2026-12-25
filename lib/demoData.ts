/**
 * Bundled demo fixtures for `DEMO_MODE=true` (#494).
 *
 * Lets anyone run Immich Folio without an Immich server or `content/` config,
 * and powers deterministic public-gallery Playwright tests in CI.
 *
 * Photos live under `/public/demo/*.jpg` (6 baseline JPEGs, ~516 KB total)
 * with pre-computed real ThumbHashes, realistic camera EXIF, and GPS coords.
 */

import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { GalleryYaml } from './config/schema';
import type { ImmichAlbum, ImmichAsset } from './immich';

export const DEMO_ALBUM_NORDIC = '10000000-0000-4000-8000-000000000001';
export const DEMO_ALBUM_HIGHLANDS = '10000000-0000-4000-8000-000000000002';
export const DEMO_ALBUM_URBAN = '10000000-0000-4000-8000-000000000003';

/**
 * Dynamic check for `DEMO_MODE=true` so tests can toggle `process.env.DEMO_MODE`
 * without re-importing modules or breaking existing `@/lib/env` mocks.
 */
export function isDemoMode(): boolean {
  return process.env.DEMO_MODE?.trim().toLowerCase() === 'true';
}

interface DemoAssetSpec {
  file: string;
  asset: ImmichAsset;
}

const DEMO_ASSET_SPECS: DemoAssetSpec[] = [
  {
    file: 'nordic-coast.jpg',
    asset: {
      id: '20000000-0000-4000-8000-000000000001',
      type: 'IMAGE',
      originalFileName: 'nordic-coast.jpg',
      originalMimeType: 'image/jpeg',
      thumbhash: '2NYJFYIUVnarh3eQiblmhZpgmAl1',
      width: 1200,
      height: 800,
      fileCreatedAt: '2026-02-14T18:40:00.000Z',
      localDateTime: '2026-02-14T18:40:00.000Z',
      isTrashed: false,
      exifInfo: {
        make: 'LEICA',
        model: 'LEICA Q3',
        lensModel: 'SUMMILUX 1:1.7/28 ASPH.',
        focalLength: 28,
        fNumber: 4,
        exposureTime: '1.6',
        iso: 100,
        exifImageWidth: 1200,
        exifImageHeight: 800,
        orientation: '1',
        latitude: 63.4186,
        longitude: -19.006,
        city: 'Vík',
        state: 'Southern Region',
        country: 'Iceland',
        dateTimeOriginal: '2026-02-14T18:40:00.000Z',
        description: 'Basalt sea stacks and black volcanic sand at blue hour in southern Iceland.',
      },
    },
  },
  {
    file: 'harbor-dusk.jpg',
    asset: {
      id: '20000000-0000-4000-8000-000000000002',
      type: 'IMAGE',
      originalFileName: 'harbor-dusk.jpg',
      originalMimeType: 'image/jpeg',
      thumbhash: 'VucNFYKHiXefiHeJd1h2hYxgsEcH',
      width: 1200,
      height: 800,
      fileCreatedAt: '2026-02-19T17:15:00.000Z',
      localDateTime: '2026-02-19T18:15:00.000Z',
      isTrashed: false,
      exifInfo: {
        make: 'LEICA',
        model: 'LEICA M11',
        lensModel: 'SUMMICRON-M 1:2/35 ASPH.',
        focalLength: 35,
        fNumber: 2.8,
        exposureTime: '1/30',
        iso: 400,
        exifImageWidth: 1200,
        exifImageHeight: 800,
        orientation: '1',
        latitude: 67.9325,
        longitude: 13.0886,
        city: 'Reine',
        state: 'Nordland',
        country: 'Norway',
        dateTimeOriginal: '2026-02-19T17:15:00.000Z',
        description: 'Wooden fishing cabins reflecting across calm twilight waters in Lofoten.',
      },
    },
  },
  {
    file: 'alpine-ridge.jpg',
    asset: {
      id: '20000000-0000-4000-8000-000000000003',
      type: 'IMAGE',
      originalFileName: 'alpine-ridge.jpg',
      originalMimeType: 'image/jpeg',
      thumbhash: 'IfcFDYItXIW9i3l6aIeIgAuLkrBH',
      width: 1200,
      height: 800,
      fileCreatedAt: '2026-03-08T06:22:00.000Z',
      localDateTime: '2026-03-08T07:22:00.000Z',
      isTrashed: false,
      exifInfo: {
        make: 'SONY',
        model: 'ILCE-7CR',
        lensModel: 'FE 24-70mm F2.8 GM II',
        focalLength: 70,
        fNumber: 5.6,
        exposureTime: '1/500',
        iso: 100,
        exifImageWidth: 1200,
        exifImageHeight: 800,
        orientation: '1',
        latitude: 46.0207,
        longitude: 7.7491,
        city: 'Zermatt',
        state: 'Valais',
        country: 'Switzerland',
        dateTimeOriginal: '2026-03-08T06:22:00.000Z',
        description:
          'First golden alpenglow sweeping across high Alpine ridges above valley clouds.',
      },
    },
  },
  {
    file: 'coastal-lighthouse.jpg',
    asset: {
      id: '20000000-0000-4000-8000-000000000004',
      type: 'IMAGE',
      originalFileName: 'coastal-lighthouse.jpg',
      originalMimeType: 'image/jpeg',
      thumbhash: 'YAgKHYRiZod/eHimZ3iGlXpgqAaW',
      width: 1200,
      height: 800,
      fileCreatedAt: '2026-04-12T15:05:00.000Z',
      localDateTime: '2026-04-12T17:05:00.000Z',
      isTrashed: false,
      exifInfo: {
        make: 'FUJIFILM',
        model: 'GFX100S II',
        lensModel: 'GF55mmF1.7 R WR',
        focalLength: 55,
        fNumber: 8,
        exposureTime: '1/250',
        iso: 160,
        exifImageWidth: 1200,
        exifImageHeight: 800,
        orientation: '1',
        latitude: 54.9079,
        longitude: 8.3309,
        city: 'Sylt',
        state: 'Schleswig-Holstein',
        country: 'Germany',
        dateTimeOriginal: '2026-04-12T15:05:00.000Z',
        description: 'A solitary white beacon standing above windswept North Sea dunes.',
      },
    },
  },
  {
    file: 'tokyo-rain.jpg',
    asset: {
      id: '20000000-0000-4000-8000-000000000005',
      type: 'IMAGE',
      originalFileName: 'tokyo-rain.jpg',
      originalMimeType: 'image/jpeg',
      thumbhash: 'TAgGDQIU0GadSKeYppeWWVVycCMI',
      width: 900,
      height: 1200,
      fileCreatedAt: '2026-05-03T13:18:00.000Z',
      localDateTime: '2026-05-03T22:18:00.000Z',
      isTrashed: false,
      exifInfo: {
        make: 'LEICA',
        model: 'LEICA Q3',
        lensModel: 'SUMMILUX 1:1.7/28 ASPH.',
        focalLength: 28,
        fNumber: 1.7,
        exposureTime: '1/125',
        iso: 1600,
        exifImageWidth: 900,
        exifImageHeight: 1200,
        orientation: '1',
        latitude: 35.6762,
        longitude: 139.6503,
        city: 'Tokyo',
        state: 'Tokyo',
        country: 'Japan',
        dateTimeOriginal: '2026-05-03T13:18:00.000Z',
        description: 'Paper lantern reflections along a rain-slicked alley after midnight.',
      },
    },
  },
  {
    file: 'studio-still.jpg',
    asset: {
      id: '20000000-0000-4000-8000-000000000006',
      type: 'IMAGE',
      originalFileName: 'studio-still.jpg',
      originalMimeType: 'image/jpeg',
      thumbhash: 'pxgGBQALTptXN4d4dph4Z8RQSgum',
      width: 900,
      height: 1200,
      fileCreatedAt: '2026-05-20T09:10:00.000Z',
      localDateTime: '2026-05-20T11:10:00.000Z',
      isTrashed: false,
      exifInfo: {
        make: 'HASSELBLAD',
        model: 'X2D 100C',
        lensModel: 'XCD 55V',
        focalLength: 55,
        fNumber: 4,
        exposureTime: '1/125',
        iso: 64,
        exifImageWidth: 900,
        exifImageHeight: 1200,
        orientation: '1',
        latitude: 53.5511,
        longitude: 9.9937,
        city: 'Hamburg',
        state: 'Hamburg',
        country: 'Germany',
        dateTimeOriginal: '2026-05-20T09:10:00.000Z',
        description: 'Matte stoneware and dried botanical study in soft northern window light.',
      },
    },
  },
];

const DEMO_ALBUM_LIST: ImmichAlbum[] = [
  {
    id: DEMO_ALBUM_NORDIC,
    slug: 'nordic-coast',
    albumName: 'Nordic Coast',
    description: 'Blue-hour volcanic beaches in Iceland and quiet twilight harbors in Lofoten.',
    albumThumbnailAssetId: DEMO_ASSET_SPECS[0].asset.id,
    assetCount: 2,
    assets: [DEMO_ASSET_SPECS[0].asset, DEMO_ASSET_SPECS[1].asset],
    createdAt: '2026-02-20T10:00:00.000Z',
    updatedAt: '2026-02-20T10:00:00.000Z',
    order: 'asc',
  },
  {
    id: DEMO_ALBUM_HIGHLANDS,
    slug: 'highlands-coasts',
    albumName: 'Highlands & Coasts',
    description: 'From golden Alpine dawn above the clouds to windswept North Sea cliffs.',
    albumThumbnailAssetId: DEMO_ASSET_SPECS[2].asset.id,
    assetCount: 2,
    assets: [DEMO_ASSET_SPECS[2].asset, DEMO_ASSET_SPECS[3].asset],
    createdAt: '2026-04-15T10:00:00.000Z',
    updatedAt: '2026-04-15T10:00:00.000Z',
    order: 'asc',
  },
  {
    id: DEMO_ALBUM_URBAN,
    slug: 'urban-light',
    albumName: 'Urban & Light',
    description: 'Rain-lit nights in Tokyo and quiet daylight studies from the studio.',
    albumThumbnailAssetId: DEMO_ASSET_SPECS[4].asset.id,
    assetCount: 2,
    assets: [DEMO_ASSET_SPECS[4].asset, DEMO_ASSET_SPECS[5].asset],
    createdAt: '2026-05-22T10:00:00.000Z',
    updatedAt: '2026-05-22T10:00:00.000Z',
    order: 'asc',
  },
];

export const DEMO_GALLERY_YAML: GalleryYaml = {
  hero: [DEMO_ASSET_SPECS[0].asset.id, DEMO_ASSET_SPECS[2].asset.id, DEMO_ASSET_SPECS[4].asset.id],
  albums: [],
  subpages: [
    {
      name: 'Landscapes',
      albums: [
        { [DEMO_ALBUM_NORDIC]: { slug: 'nordic-coast', download: true, zoom: true } },
        { [DEMO_ALBUM_HIGHLANDS]: { slug: 'highlands-coasts', download: true, zoom: true } },
      ],
    },
    {
      name: 'Urban',
      albums: [{ [DEMO_ALBUM_URBAN]: { slug: 'urban-light', download: true, zoom: true } }],
    },
  ],
};

const ASSET_MAP = new Map<string, DemoAssetSpec>(DEMO_ASSET_SPECS.map((s) => [s.asset.id, s]));
const ALBUM_MAP = new Map<string, ImmichAlbum>(DEMO_ALBUM_LIST.map((a) => [a.id, a]));

export const DEMO_ASSET_FILES = DEMO_ASSET_SPECS.map((s) => s.file);

export function getDemoAlbums(): ImmichAlbum[] {
  return structuredClone(DEMO_ALBUM_LIST);
}

export function getDemoAlbum(albumId: string): ImmichAlbum | null {
  const album = ALBUM_MAP.get(albumId);
  return album ? structuredClone(album) : null;
}

export function getDemoAsset(assetId: string): ImmichAsset | null {
  const entry = ASSET_MAP.get(assetId);
  return entry ? structuredClone(entry.asset) : null;
}

/**
 * Stream a bundled demo JPEG from `/public/demo/<file>`.
 */
export async function demoStreamAsset(
  assetId: string,
): Promise<{ stream: ReadableStream; contentType: string; contentLength: string | null } | null> {
  const entry = ASSET_MAP.get(assetId);
  if (!entry) return null;

  const filePath = path.join(
    /* turbopackIgnore: true */ process.cwd(),
    'public',
    'demo',
    entry.file,
  );
  try {
    const st = await fs.stat(/* turbopackIgnore: true */ filePath);
    if (!st.isFile()) return null;
    const nodeStream = createReadStream(/* turbopackIgnore: true */ filePath);
    return {
      stream: Readable.toWeb(nodeStream) as ReadableStream,
      contentType: 'image/jpeg',
      contentLength: String(st.size),
    };
  } catch {
    return null;
  }
}
