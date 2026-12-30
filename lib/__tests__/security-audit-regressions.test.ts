import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  composeJournalFromAssets,
  shuffleStoryPhotoRhythm,
  type AdminAssetMeta,
} from '@/lib/journalAutoCompose';
import { composeTravelJournal } from '@/lib/travelJournal';
import { isProofZoomAllowed } from '@/lib/proofSessions';
import { readJsonBodyCapped } from '@/lib/requestBody';
import {
  MAX_CONCURRENT_OG_RENDERS,
  MAX_OG_CACHE_ENTRIES,
  __ogStateForTests,
  __resetOgCacheForTests,
  acquireOgRenderSlot,
  getCachedOgCard,
  setCachedOgCard,
} from '@/lib/ogCache';
import {
  MAX_GLOBAL_IMAGE_STREAMS,
  MAX_GLOBAL_MEDIA_STREAMS,
  MAX_IMAGE_STREAMS_PER_IP,
  MAX_MEDIA_STREAMS_PER_IP,
  __imageStreamsInFlight,
  __mediaStreamsInFlight,
  __resetMediaStreamsForTests,
  acquireImageStreamSlot,
  acquireMediaStreamSlot,
  guardMediaStream,
} from '@/lib/mediaStreamGuard';
import { pruneMarkdownBackups } from '@/lib/admin/markdownBackups';
import { __resetFontsForTests, getFontFile, getGoogleCss } from '@/lib/fonts';

const makeAsset = (id: string, overrides: Partial<AdminAssetMeta> = {}): AdminAssetMeta => ({
  id,
  type: 'IMAGE',
  originalFileName: `${id}.jpg`,
  fileCreatedAt: '2026-05-01T12:00:00.000Z',
  width: 3000,
  aspectRatio: 1.5,
  isFavorite: false,
  lat: 53.5511,
  lng: 9.9937,
  city: 'Hamburg',
  country: 'Germany',
  camera: 'Leica Q3',
  ...overrides,
});

describe('Batch 1 regression: EXIF & user input escaping in journal composers (F-07)', () => {
  const XSS = '<img src=x onerror=alert(1)>';

  it('escapes raw EXIF description, city, country and gear in composeJournalFromAssets', () => {
    const assets = [
      makeAsset('11111111-1111-4111-8111-111111111111', {
        description: `Caption ${XSS}`,
        city: `City ${XSS}`,
        country: `Land ${XSS}`,
        camera: `Camera ${XSS}`,
        lens: `Lens ${XSS}`,
      }),
      makeAsset('22222222-2222-4222-8222-222222222222', {
        description: `Second ${XSS}`,
      }),
    ];

    const composed = composeJournalFromAssets(assets, {
      title: 'Trip',
      autoFacts: true,
      autoMap: true,
      mapEnabled: true,
      useDescriptionsAsCaptions: true,
    });

    const serialized = JSON.stringify(composed.blocks);
    expect(serialized).not.toContain('<img');
    expect(serialized).toContain('&lt;img');
  });

  it('does not leak raw EXIF descriptions or double-escape captions when shuffling rhythm', () => {
    const asset1 = makeAsset('11111111-1111-4111-8111-111111111111', {
      description: `Unsafe ${XSS}`,
    });
    const asset2 = makeAsset('22222222-2222-4222-8222-222222222222', {
      description: `Also unsafe ${XSS}`,
    });

    const initial = composeJournalFromAssets([asset1, asset2], {
      title: 'Trip',
      useDescriptionsAsCaptions: false,
      autoFacts: false,
      autoMap: false,
    });
    const shuffled = shuffleStoryPhotoRhythm(
      initial.blocks,
      { [asset1.id]: asset1, [asset2.id]: asset2 },
      'magazine',
    );
    const serialized = JSON.stringify(shuffled);
    expect(serialized).not.toContain('onerror=');
    expect(serialized).not.toContain('Unsafe');
  });

  it('escapes EXIF descriptions, stop places and notes in composeTravelJournal', () => {
    const assets = [
      makeAsset('11111111-1111-4111-8111-111111111111', {
        description: `Note ${XSS}`,
        city: `Harbor ${XSS}`,
        camera: `Cam ${XSS}`,
      }),
    ];

    const parsed = composeTravelJournal({
      title: 'North Sea',
      intro: `Welcome ${XSS}`,
      stops: [
        {
          id: 'stop-1',
          title: `Stop ${XSS}`,
          places: [`Place ${XSS}`],
          dateStart: '2026-05-01T10:00:00.000Z',
          dateEnd: '2026-05-01T12:00:00.000Z',
          assetIds: [assets[0].id],
          centroid: { lat: 53.5511, lng: 9.9937 },
          note: `Stop note ${XSS}`,
          bursts: [],
          included: true,
        },
      ],
      selectedIds: new Set([assets[0].id]),
      metaById: { [assets[0].id]: assets[0] },
      includeFacts: true,
      useDescriptionsAsCaptions: true,
      mapPlacement: 'top',
      mapEnabled: true,
      rhythmStyle: 'editorial',
      draft: true,
    });

    // Check every dangerouslySetInnerHTML-rendered field (paragraphs, facts, photo captions).
    // Heading blocks render `text` as a React text node, so only HTML-bearing fields must entity-escape.
    const htmlBlocks = parsed.blocks.filter((b) => b.type !== 'heading');
    const serialized = JSON.stringify(htmlBlocks);
    expect(serialized).not.toContain('<img');
    expect(serialized).toContain('&lt;img');
  });
});

describe('Batch 2 regression: Proofing zoom policy (F-34)', () => {
  it('defaults to false when download is none and siteZoom is false, while respecting allowZoom override', () => {
    expect(isProofZoomAllowed({ download: 'none' }, false)).toBe(false);
    expect(isProofZoomAllowed({ download: 'none' }, true)).toBe(true);
    expect(isProofZoomAllowed({ download: 'selection' }, false)).toBe(true);
    expect(isProofZoomAllowed({ download: 'none', allowZoom: true }, false)).toBe(true);
    expect(isProofZoomAllowed({ download: 'album', allowZoom: false }, true)).toBe(false);
  });
});

describe('Batch 3 regression: Capped chunked JSON reading (F-09)', () => {
  it('returns too-large on chunked streams exceeding the byte cap without Content-Length', async () => {
    const chunk = new TextEncoder().encode('{"a":"' + 'x'.repeat(200) + '"}');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk.subarray(0, 80));
        controller.enqueue(chunk.subarray(80));
        controller.close();
      },
    });
    const req = new NextRequest('http://localhost/api/test', {
      method: 'POST',
      body: stream,
      duplex: 'half',
    } as ConstructorParameters<typeof NextRequest>[1]);

    const res = await readJsonBodyCapped(req, 100);
    expect(res).toEqual({ ok: false, reason: 'too-large' });
  });

  it('returns invalid on malformed JSON within the byte cap', async () => {
    const req = new NextRequest('http://localhost/api/test', {
      method: 'POST',
      body: '{bad json',
    });
    expect(await readJsonBodyCapped(req, 100)).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('Batch 3 regression: OG concurrency & LRU cache bounds (F-10)', () => {
  beforeEach(() => __resetOgCacheForTests());

  it('caps concurrent OG renders at MAX_CONCURRENT_OG_RENDERS and releases cleanly', () => {
    const slots = [];
    for (let i = 0; i < MAX_CONCURRENT_OG_RENDERS; i++) {
      const release = acquireOgRenderSlot();
      expect(release).toBeTruthy();
      slots.push(release!);
    }
    expect(acquireOgRenderSlot()).toBeNull();
    slots[0]();
    slots[0](); // idempotent
    expect(__ogStateForTests().activeRenders).toBe(MAX_CONCURRENT_OG_RENDERS - 1);
    const next = acquireOgRenderSlot();
    expect(next).toBeTruthy();
    next!();
    slots.slice(1).forEach((r) => r());
    expect(__ogStateForTests().activeRenders).toBe(0);
  });

  it('evicts oldest entries past MAX_OG_CACHE_ENTRIES', () => {
    for (let i = 0; i < MAX_OG_CACHE_ENTRIES + 5; i++) {
      setCachedOgCard(`k-${i}`, {
        bytes: new Uint8Array([i]),
        contentType: 'image/png',
        cacheControl: 'public, max-age=3600',
        cachedAt: Date.now(),
      });
    }
    expect(__ogStateForTests().cacheSize).toBe(MAX_OG_CACHE_ENTRIES);
    expect(getCachedOgCard('k-0')).toBeNull();
    expect(getCachedOgCard(`k-${MAX_OG_CACHE_ENTRIES + 4}`)).not.toBeNull();
  });
});

describe('Batch 3 regression: Media stream concurrency & abort/stall cleanup (F-29)', () => {
  beforeEach(() => __resetMediaStreamsForTests());
  afterEach(() => vi.useRealTimers());

  it('enforces per-IP and global ceilings across clients', () => {
    const releases: Array<() => void> = [];
    for (let i = 0; i < MAX_MEDIA_STREAMS_PER_IP; i++) {
      const rel = acquireMediaStreamSlot('10.0.0.1');
      expect(rel).toBeTruthy();
      releases.push(rel!);
    }
    expect(acquireMediaStreamSlot('10.0.0.1')).toBeNull();

    // Fill remaining global slots from distinct IPs.
    let ipIdx = 2;
    while (__mediaStreamsInFlight() < MAX_GLOBAL_MEDIA_STREAMS) {
      const rel = acquireMediaStreamSlot(`10.0.0.${ipIdx++}`);
      expect(rel).toBeTruthy();
      releases.push(rel!);
    }
    expect(acquireMediaStreamSlot('10.0.0.250')).toBeNull();

    releases.forEach((r) => r());
    expect(__mediaStreamsInFlight()).toBe(0);
  });

  it('keeps image rendition slots isolated from heavy media slots and enforces image ceilings', () => {
    const mediaReleases: Array<() => void> = [];
    for (let i = 0; i < MAX_MEDIA_STREAMS_PER_IP; i++) {
      mediaReleases.push(acquireMediaStreamSlot('10.0.0.5')!);
    }
    expect(acquireMediaStreamSlot('10.0.0.5')).toBeNull();

    const imageReleases: Array<() => void> = [];
    for (let i = 0; i < MAX_IMAGE_STREAMS_PER_IP; i++) {
      const rel = acquireImageStreamSlot('10.0.0.5');
      expect(rel).toBeTruthy();
      imageReleases.push(rel!);
    }
    expect(acquireImageStreamSlot('10.0.0.5')).toBeNull();
    expect(__imageStreamsInFlight('10.0.0.5')).toBe(MAX_IMAGE_STREAMS_PER_IP);

    // Fill remaining global image slots from distinct IPs.
    let ipIdx = 10;
    while (__imageStreamsInFlight() < MAX_GLOBAL_IMAGE_STREAMS) {
      const rel = acquireImageStreamSlot(`10.0.1.${ipIdx++}`);
      expect(rel).toBeTruthy();
      imageReleases.push(rel!);
    }
    expect(acquireImageStreamSlot('10.0.1.250')).toBeNull();

    // Media slots from another IP remain unaffected while the image pool is full.
    const unaffectedMedia = acquireMediaStreamSlot('10.0.2.1');
    expect(unaffectedMedia).toBeTruthy();
    unaffectedMedia!();

    imageReleases.forEach((r) => r());
    mediaReleases.forEach((r) => r());
    expect(__imageStreamsInFlight()).toBe(0);
    expect(__mediaStreamsInFlight()).toBe(0);
  });

  it('cancels upstream stream and releases slot on client abort', async () => {
    let upstreamCancelled = false;
    const source = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
      },
      cancel() {
        upstreamCancelled = true;
      },
    });
    const rel = acquireMediaStreamSlot('10.0.0.9')!;
    const ac = new AbortController();
    const guarded = guardMediaStream(source, rel, { signal: ac.signal, stallMs: 60_000 });
    const reader = guarded.getReader();
    await reader.read();
    expect(__mediaStreamsInFlight('10.0.0.9')).toBe(1);

    ac.abort();
    await expect(reader.read()).rejects.toThrow(/disconnected/i);
    await vi.waitFor(() => expect(upstreamCancelled).toBe(true));
    expect(__mediaStreamsInFlight('10.0.0.9')).toBe(0);
  });
});

describe('Batch 3 regression: Font proxy prototype safety & mtime cache (F-08)', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-sec-fonts-'));
    vi.spyOn(process, 'cwd').mockReturnValue(tmpDir);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    __resetFontsForTests();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('handles Object.prototype family names like "toString" safely without crashing', async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await getGoogleCss(['toString'])).toBeNull();
    // Should use default FONT_WEIGHTS rather than Function.prototype.toString.
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('family=toString:wght@300;400;500;600');
  });

  it('caches rebuildKnownFiles per directory mtime so repeated 404 probes do not rescan disk', async () => {
    const dir = path.join(tmpDir, 'content', '.fonts');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(
      path.join(dir, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.css'),
      '@font-face { src: url(https://fonts.gstatic.com/s/test/a.woff2); }',
    );
    const readdirSpy = vi.spyOn(fs, 'readdir');

    expect(await getFontFile('0'.repeat(32) + '.woff2')).toBeNull();
    expect(await getFontFile('1'.repeat(32) + '.woff2')).toBeNull();
    expect(await getFontFile('2'.repeat(32) + '.woff2')).toBeNull();

    expect(readdirSpy).toHaveBeenCalledTimes(1);
  });
});

describe('Batch 3 regression: Markdown pre-restore backup pruning (F-43)', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-sec-bak-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('caps pre-restore snapshots at maxBackups while keeping deleted snapshots untouched', async () => {
    for (let i = 1; i <= 14; i++) {
      const ts = `2026-05-${String(i).padStart(2, '0')}T12-00-00-000Z`;
      await fs.writeFile(path.join(tmpDir, `trip.md.${ts}.pre-restore.bak`), `v${i}`);
    }
    await fs.writeFile(path.join(tmpDir, 'trip.md.2026-05-01T00-00-00-000Z.deleted.bak'), 'gone');

    await pruneMarkdownBackups(tmpDir, 'trip.md', 10);

    const remaining = (await fs.readdir(tmpDir)).sort();
    const preRestores = remaining.filter((f) => f.includes('.pre-restore.bak'));
    const deleted = remaining.filter((f) => f.includes('.deleted.bak'));
    expect(preRestores).toHaveLength(10);
    expect(preRestores).toContain('trip.md.2026-05-14T12-00-00-000Z.pre-restore.bak');
    expect(preRestores).not.toContain('trip.md.2026-05-01T12-00-00-000Z.pre-restore.bak');
    expect(deleted).toEqual(['trip.md.2026-05-01T00-00-00-000Z.deleted.bak']);
  });
});
