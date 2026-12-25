/**
 * Low-concurrency background pre-warmer for the persistent disk image cache (#890).
 *
 * When `CACHE_DIR` is enabled, webhook updates and admin saves enqueue missing
 * `thumbnail` and `preview` renditions so the first visitor on a Raspberry Pi,
 * NAS, or sleeping HDD does not wait for Immich to wake up and stream them one
 * by one. Work runs sequentially across at most `CONCURRENCY` workers so live
 * visitor traffic and small single-board computers are never starved.
 */

import { getConfig } from './config';
import { onlineAlbumIds } from './config/schema';
import { diskImageCache, sanitizeImageContentType } from './diskCache';
import { env } from './env';
import { immich } from './immich';
import { collectAssetIds } from './journal';
import { listJournalEntries, readJournalEntry } from './admin/journal-service';
import { encodeAssetId } from './tokens';
import { editMarker, type ImageRef } from './urls';

export interface PrewarmStatus {
  running: boolean;
  queued: number;
  warmed: number;
  skipped: number;
  failed: number;
  lastRunAt: string | null;
  lastReason: string | null;
}

interface PrewarmItem {
  key: string;
  assetId: string;
  edit: string | null;
  bulk: boolean;
}

interface PrewarmState {
  queue: PrewarmItem[];
  queueHead: number;
  pendingIds: Set<string>;
  activeIds: Set<string>;
  running: boolean;
  warmed: number;
  skipped: number;
  failed: number;
  lastRunAt: string | null;
  lastReason: string | null;
  runnerPromise: Promise<void> | null;
  schedulePromises: Set<Promise<void>>;
  publishedRunning: boolean;
  publishedPendingReason: string | null;
}

const CONCURRENCY = 2;
const STREAM_READ_TIMEOUT_MS = 30_000;
const BULK_CAPACITY_RATIO = 0.9;
const TIERS = ['thumbnail', 'preview'] as const;
const STATE_KEY = Symbol.for('immich-folio.disk-cache-prewarm.v1');

function itemKey(assetId: string, edit: string | null): string {
  return `${assetId}\0${edit ?? ''}`;
}

function getState(): PrewarmState {
  const holder = globalThis as unknown as Record<symbol, PrewarmState | undefined>;
  if (!holder[STATE_KEY]) {
    holder[STATE_KEY] = {
      queue: [],
      queueHead: 0,
      pendingIds: new Set(),
      activeIds: new Set(),
      running: false,
      warmed: 0,
      skipped: 0,
      failed: 0,
      lastRunAt: null,
      lastReason: null,
      runnerPromise: null,
      schedulePromises: new Set(),
      publishedRunning: false,
      publishedPendingReason: null,
    };
  }
  return holder[STATE_KEY];
}

function remainingQueue(state: PrewarmState): number {
  return Math.max(0, state.queue.length - state.queueHead);
}

async function warmOneAsset(state: PrewarmState, item: PrewarmItem): Promise<void> {
  const token = encodeAssetId(item.assetId);
  for (const tier of TIERS) {
    if (!diskImageCache.isEnabled()) return;
    if (item.bulk && diskImageCache.isNearCapacity(BULK_CAPACITY_RATIO)) {
      state.skipped++;
      continue;
    }
    const key = diskImageCache.keyFor({
      token,
      size: tier,
      edit: item.edit,
      cacheVersion: env.IMAGE_CACHE_VERSION,
    });
    if (await diskImageCache.has(key, tier)) {
      state.skipped++;
      continue;
    }
    try {
      const res = await immich.streamAsset(item.assetId, tier, true);
      if (!res) {
        state.failed++;
        continue;
      }
      const contentType = sanitizeImageContentType(res.contentType);
      const stored = await diskImageCache.storeStream(key, tier, res.stream, contentType, {
        readTimeoutMs: STREAM_READ_TIMEOUT_MS,
      });
      if (stored) {
        state.warmed++;
      } else {
        state.failed++;
      }
    } catch {
      state.failed++;
    }
  }
}

async function runWorker(state: PrewarmState): Promise<void> {
  while (state.queueHead < state.queue.length && diskImageCache.isEnabled()) {
    const item = state.queue[state.queueHead++];
    if (state.queueHead >= state.queue.length) {
      state.queue = [];
      state.queueHead = 0;
    }
    if (!item) break;
    state.pendingIds.delete(item.key);
    state.activeIds.add(item.key);
    try {
      if (item.bulk && diskImageCache.isNearCapacity(BULK_CAPACITY_RATIO)) {
        state.skipped += TIERS.length;
        continue;
      }
      await warmOneAsset(state, item);
    } finally {
      state.activeIds.delete(item.key);
    }
  }
}

function ensureRunner(state: PrewarmState): Promise<void> {
  if (state.runnerPromise) return state.runnerPromise;
  state.running = true;
  const workerCount = Math.min(CONCURRENCY, Math.max(1, remainingQueue(state)));
  const promise = Promise.all(Array.from({ length: workerCount }, () => runWorker(state)))
    .then(() => {
      state.running = false;
      state.lastRunAt = new Date().toISOString();
    })
    .finally(() => {
      state.runnerPromise = null;
      // Pick up anything enqueued right as the previous batch finished.
      if (remainingQueue(state) > 0 && diskImageCache.isEnabled()) {
        void ensureRunner(state);
      }
    });
  state.runnerPromise = promise;
  return promise;
}

/**
 * Enqueue assets for low-concurrency background pre-warming. Returns
 * immediately after starting workers; no-op when `CACHE_DIR` is not enabled.
 */
export async function enqueuePrewarmAssets(
  items: Array<string | ImageRef>,
  reason: string,
  options?: { bulk?: boolean },
): Promise<void> {
  if (!diskImageCache.isEnabled() || items.length === 0) return;

  const state = getState();
  if (!state.running && remainingQueue(state) === 0) {
    state.warmed = 0;
    state.skipped = 0;
    state.failed = 0;
  }
  state.lastReason = reason;
  const bulk = options?.bulk === true;

  for (const raw of items) {
    const ref: ImageRef = typeof raw === 'string' ? { id: raw } : raw;
    if (!ref.id) continue;
    const edit = editMarker(ref);
    const key = itemKey(ref.id, edit);
    if (state.pendingIds.has(key) || state.activeIds.has(key)) continue;
    state.pendingIds.add(key);
    state.queue.push({ key, assetId: ref.id, edit, bulk });
  }

  if (remainingQueue(state) > 0) {
    void ensureRunner(state);
  }
}

function trackSchedule(task: Promise<void>): void {
  const state = getState();
  state.schedulePromises.add(task);
  void task.finally(() => {
    state.schedulePromises.delete(task);
  });
}

function collectAlbumRefs(
  album: { albumThumbnailAssetId?: string | null; assets: Array<ImageRef & { type: string }> },
  refs: Array<string | ImageRef>,
): void {
  const seenIds = new Set<string>();
  // Full asset objects carry edit markers (isEdited/updatedAt), so enqueue
  // them before falling back to a bare albumThumbnailAssetId string.
  for (const asset of album.assets) {
    if (asset.type === 'IMAGE' || asset.type === 'VIDEO') {
      seenIds.add(asset.id);
      refs.push(asset);
    }
  }
  if (album.albumThumbnailAssetId && !seenIds.has(album.albumThumbnailAssetId)) {
    refs.push(album.albumThumbnailAssetId);
  }
}

/**
 * Fire-and-forget pre-warming for a single Immich album (e.g. after a webhook
 * reports `album.updated` or `album.assetAdded`).
 */
export function schedulePrewarmAlbum(albumId: string, reason = 'webhook-album'): void {
  if (!diskImageCache.isEnabled() || !albumId) return;
  trackSchedule(
    (async () => {
      try {
        const album = await immich.getAlbum(albumId).catch(() => null);
        if (!album) return;
        const refs: Array<string | ImageRef> = [];
        collectAlbumRefs(album, refs);
        await enqueuePrewarmAssets(refs, reason);
      } catch {
        // Background pre-warming is best-effort and must never crash a request.
      }
    })(),
  );
}

/**
 * Fire-and-forget pre-warming for all currently published albums, hero images,
 * and journal entries (e.g. after saving `gallery.yaml`, a journal entry, or a
 * wildcard webhook). Concurrent calls coalesce into a single follow-up pass.
 */
export function schedulePrewarmPublished(reason: string): void {
  if (!diskImageCache.isEnabled()) return;
  const state = getState();
  if (state.publishedRunning) {
    state.publishedPendingReason = reason;
    return;
  }
  state.publishedRunning = true;
  trackSchedule(
    (async () => {
      let currentReason: string | null = reason;
      try {
        while (currentReason && diskImageCache.isEnabled()) {
          const activeReason = currentReason;
          state.publishedPendingReason = null;

          const config = getConfig();
          const refs: Array<string | ImageRef> = [];
          const online = onlineAlbumIds(config);

          const [albums, entries] = await Promise.all([
            Promise.all([...online].map((id) => immich.getAlbum(id).catch(() => null))),
            listJournalEntries().catch(() => []),
          ]);
          for (const album of albums) {
            if (album) collectAlbumRefs(album, refs);
          }

          for (const heroId of config.heroImages) refs.push(heroId);
          for (const [albumId, settings] of Object.entries(config.albumSettings)) {
            if (settings.heroImage && online.has(albumId)) refs.push(settings.heroImage);
          }

          const reads = await Promise.all(
            entries.map((entry) => readJournalEntry(entry.slug).catch(() => null)),
          );
          for (const read of reads) {
            if (!read) continue;
            if (read.parsed.frontmatter.coverAssetId) {
              refs.push(read.parsed.frontmatter.coverAssetId);
            }
            for (const id of collectAssetIds(read.parsed.blocks)) {
              refs.push(id);
            }
          }

          await enqueuePrewarmAssets(refs, activeReason, { bulk: true });
          currentReason = state.publishedPendingReason;
        }
      } catch {
        // Background pre-warming is best-effort and must never crash a request.
      } finally {
        state.publishedRunning = false;
      }
    })(),
  );
}

export function getPrewarmStatus(): PrewarmStatus {
  const state = getState();
  return {
    running: state.running,
    queued: remainingQueue(state) + state.activeIds.size,
    warmed: state.warmed,
    skipped: state.skipped,
    failed: state.failed,
    lastRunAt: state.lastRunAt,
    lastReason: state.lastReason,
  };
}

/** Test hook: wait for all scheduled loads, active workers, and disk writes. */
export async function flushPrewarm(): Promise<void> {
  const state = getState();
  while (state.schedulePromises.size > 0 || state.runnerPromise !== null) {
    if (state.schedulePromises.size > 0) {
      await Promise.allSettled(Array.from(state.schedulePromises));
    }
    if (state.runnerPromise) {
      await state.runnerPromise;
    }
  }
  await diskImageCache.flush();
}

/** Test hook: clear queue and counters. */
export function resetPrewarmForTest(): void {
  const state = getState();
  state.queue = [];
  state.queueHead = 0;
  state.pendingIds.clear();
  state.activeIds.clear();
  state.running = false;
  state.warmed = 0;
  state.skipped = 0;
  state.failed = 0;
  state.lastRunAt = null;
  state.lastReason = null;
  state.runnerPromise = null;
  state.schedulePromises.clear();
  state.publishedRunning = false;
  state.publishedPendingReason = null;
}
