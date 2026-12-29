/**
 * Persistent on-disk LRU cache for proxied Immich thumbnails and previews (#490).
 *
 * Opt-in via `CACHE_DIR` (and `CACHE_MAX_MB`, default 500 MiB). Keeps repeated
 * cold-start requests off slow NAS/Raspberry Pi hardware and shields Immich
 * from redundant thumbnail/preview generation.
 *
 * File format:
 *   - 5-byte magic header: "IFDC\x01"
 *   - 2-byte uint16 BE: UTF-8 content-type byte length (<= 255)
 *   - N-byte UTF-8 content-type
 *   - Raw image bytes
 *
 * Cache keys are SHA-256 hex digests of (token, size, editMarker, cacheVersion)
 * so filenames are deterministic, filesystem-safe, and never leak raw Immich
 * UUIDs. Only `thumbnail` and `preview` tiers are cached here — `original` and
 * `fullsize` streams are never persisted on disk.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { env } from './env';

export type DiskCacheTier = 'thumbnail' | 'preview';

export interface DiskCacheEntry {
  stream: ReadableStream<Uint8Array>;
  contentType: string;
  contentLength: number;
}

export interface DiskCacheStats {
  enabled: boolean;
  entries: number;
  bytes: number;
  maxBytes: number;
  hits: number;
  misses: number;
  evictions: number;
}

const MAGIC = Buffer.from([0x49, 0x46, 0x44, 0x43, 0x01]); // "IFDC\x01"
const HEADER_PREFIX_BYTES = MAGIC.length + 2;
const MAX_CONTENT_TYPE_BYTES = 255;
const MAX_HEADER_BYTES = HEADER_PREFIX_BYTES + MAX_CONTENT_TYPE_BYTES;
const MAX_SINGLE_ENTRY_BYTES = 25 * 1024 * 1024;
const TOUCH_THROTTLE_MS = 60_000;
const HEX_KEY_RE = /^[0-9a-f]{64}$/;
const BIN_FILE_RE = /^([0-9a-f]{64})\.bin$/;
const TIERS: DiskCacheTier[] = ['thumbnail', 'preview'];

export function sanitizeImageContentType(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('application/octet-stream')) {
    return 'image/jpeg';
  }
  if (!lower.startsWith('image/') || lower.includes('svg') || lower.includes('xml')) {
    return 'application/octet-stream';
  }
  return lower;
}

function encodeHeader(contentType: string): Buffer {
  const safeCt = contentType.slice(0, MAX_CONTENT_TYPE_BYTES);
  const ctBuf = Buffer.from(safeCt, 'utf8').subarray(0, MAX_CONTENT_TYPE_BYTES);
  const header = Buffer.allocUnsafe(HEADER_PREFIX_BYTES + ctBuf.length);
  MAGIC.copy(header, 0);
  header.writeUInt16BE(ctBuf.length, MAGIC.length);
  ctBuf.copy(header, HEADER_PREFIX_BYTES);
  return header;
}

function decodeHeader(
  buf: Buffer,
  bytesRead: number,
): { contentType: string; dataOffset: number } | null {
  if (bytesRead < HEADER_PREFIX_BYTES) return null;
  if (!buf.subarray(0, MAGIC.length).equals(MAGIC)) return null;
  const ctLen = buf.readUInt16BE(MAGIC.length);
  if (ctLen > MAX_CONTENT_TYPE_BYTES) return null;
  const dataOffset = HEADER_PREFIX_BYTES + ctLen;
  if (bytesRead < dataOffset) return null;
  const contentType = buf.subarray(HEADER_PREFIX_BYTES, dataOffset).toString('utf8');
  if (!contentType) return null;
  return { contentType, dataOffset };
}

function isEnoent(err: unknown): boolean {
  return (err as NodeJS.ErrnoException | null)?.code === 'ENOENT';
}

interface CacheIndexEntry {
  relPath: string;
  bytes: number;
  accessedAt: number;
}

export class DiskImageCache {
  private dir: string | null = null;
  private maxBytes = 500 * 1024 * 1024;
  private entries = new Map<string, CacheIndexEntry>();
  private totalBytes = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private hydrated = false;
  private hydratePromise: Promise<void> | null = null;
  private hydrateRetryAfter = 0;
  private inFlightWrites = new Map<string, Promise<void>>();
  private evictChain: Promise<void> = Promise.resolve();
  private warnedWriteError = false;

  constructor(options: { dir?: string; maxBytes?: number } = {}) {
    this.configure(options);
  }

  /**
   * Re-bind this instance to a directory and size limit, resetting in-memory
   * accounting and counters. Used during tests to isolate temporary directories.
   */
  configure(options: { dir?: string; maxBytes?: number }): void {
    const trimmed = options.dir?.trim();
    this.dir = trimmed ? path.resolve(/* turbopackIgnore: true */ trimmed) : null;
    this.maxBytes = Math.max(1024, Math.floor(options.maxBytes ?? 500 * 1024 * 1024));
    this.entries.clear();
    this.totalBytes = 0;
    this.hits = 0;
    this.misses = 0;
    this.evictions = 0;
    this.hydrated = false;
    this.hydratePromise = null;
    this.hydrateRetryAfter = 0;
    this.inFlightWrites.clear();
    this.evictChain = Promise.resolve();
    this.warnedWriteError = false;
  }

  isEnabled(): boolean {
    return this.dir !== null;
  }

  isNearCapacity(ratio = 0.9): boolean {
    return this.hydrated && this.totalBytes >= this.maxBytes * ratio;
  }

  keyFor(params: {
    token: string;
    size: DiskCacheTier;
    edit?: string | null;
    cacheVersion?: string;
  }): string {
    return crypto
      .createHash('sha256')
      .update(`${params.token}\0${params.size}\0${params.edit ?? ''}\0${params.cacheVersion ?? ''}`)
      .digest('hex');
  }

  private entryPaths(
    tier: DiskCacheTier,
    key: string,
  ): { mapKey: string; shardDir: string; relPath: string; absPath: string } | null {
    if (!this.dir || !HEX_KEY_RE.test(key)) return null;
    const shard = key.slice(0, 2);
    const relPath = path.join(/* turbopackIgnore: true */ tier, shard, `${key}.bin`);
    return {
      mapKey: `${tier}/${key}`,
      shardDir: path.join(/* turbopackIgnore: true */ this.dir, tier, shard),
      relPath,
      absPath: path.join(/* turbopackIgnore: true */ this.dir, relPath),
    };
  }

  private ensureHydrated(): Promise<void> {
    if (!this.dir || this.hydrated) return Promise.resolve();
    if (Date.now() < this.hydrateRetryAfter) return Promise.resolve();
    if (!this.hydratePromise) {
      const rootDir = this.dir;
      this.hydratePromise = this.scanExisting(rootDir).catch((err) => {
        this.warnOnce(err);
        this.hydrateRetryAfter = Date.now() + 60_000;
        this.hydratePromise = null;
      });
    }
    return this.hydratePromise;
  }

  private async scanExisting(rootDir: string): Promise<void> {
    const discovered: Array<{ mapKey: string; relPath: string; bytes: number; mtimeMs: number }> =
      [];
    const SCAN_BATCH = 16;

    const shardTasks: Array<{ tier: DiskCacheTier; shard: string; shardDir: string }> = [];
    for (const tier of TIERS) {
      const tierDir = path.join(/* turbopackIgnore: true */ rootDir, tier);
      let shards: string[];
      try {
        shards = await fs.readdir(/* turbopackIgnore: true */ tierDir);
      } catch (err) {
        if (isEnoent(err)) continue;
        throw err;
      }
      for (const shard of shards) {
        shardTasks.push({
          tier,
          shard,
          shardDir: path.join(/* turbopackIgnore: true */ tierDir, shard),
        });
      }
    }

    const scanShard = async (task: { tier: DiskCacheTier; shard: string; shardDir: string }) => {
      let files: string[];
      try {
        files = await fs.readdir(/* turbopackIgnore: true */ task.shardDir);
      } catch {
        return;
      }

      const binFiles: Array<{ file: string; key: string; filePath: string }> = [];
      for (const file of files) {
        const filePath = path.join(/* turbopackIgnore: true */ task.shardDir, file);
        if (file.startsWith('.tmp-')) {
          await fs.unlink(/* turbopackIgnore: true */ filePath).catch(() => {});
          continue;
        }
        const match = BIN_FILE_RE.exec(file);
        if (!match) continue;
        binFiles.push({ file, key: match[1], filePath });
      }

      for (let i = 0; i < binFiles.length; i += SCAN_BATCH) {
        const batch = binFiles.slice(i, i + SCAN_BATCH);
        const results = await Promise.all(
          batch.map(async ({ file, key, filePath }) => {
            try {
              const st = await fs.stat(/* turbopackIgnore: true */ filePath);
              if (!st.isFile()) return null;
              return {
                mapKey: `${task.tier}/${key}`,
                relPath: path.join(/* turbopackIgnore: true */ task.tier, task.shard, file),
                bytes: st.size,
                mtimeMs: st.mtimeMs,
              };
            } catch {
              // File vanished between readdir and stat.
              return null;
            }
          }),
        );
        for (const item of results) {
          if (item) discovered.push(item);
        }
      }
    };

    for (let i = 0; i < shardTasks.length; i += SCAN_BATCH) {
      await Promise.all(shardTasks.slice(i, i + SCAN_BATCH).map(scanShard));
    }

    // Abort if configure() or clear() switched instances while scanning.
    if (this.dir !== rootDir) return;

    // Preserve entries touched/written during the scan at the MRU end so
    // eviction removes older cold files before hot startup hits.
    const hotEntries = new Map(this.entries);
    this.entries.clear();
    this.totalBytes = 0;

    // Oldest mtime first so insertion order matches LRU order.
    discovered.sort((a, b) => a.mtimeMs - b.mtimeMs);
    for (const item of discovered) {
      if (hotEntries.has(item.mapKey)) continue;
      this.entries.set(item.mapKey, {
        relPath: item.relPath,
        bytes: item.bytes,
        accessedAt: item.mtimeMs,
      });
      this.totalBytes += item.bytes;
    }
    for (const [k, v] of hotEntries) {
      this.entries.set(k, v);
      this.totalBytes += v.bytes;
    }

    this.hydrated = true;
    if (this.totalBytes > this.maxBytes) {
      void this.scheduleEviction();
    }
  }

  private touchEntry(mapKey: string, relPath: string, bytes: number, absPath: string): void {
    const now = Date.now();
    const prev = this.entries.get(mapKey);
    if (prev) {
      this.totalBytes -= prev.bytes;
      this.entries.delete(mapKey);
    }
    this.entries.set(mapKey, { relPath, bytes, accessedAt: now });
    this.totalBytes += bytes;

    if (!prev || now - prev.accessedAt > TOUCH_THROTTLE_MS) {
      const nowSec = now / 1000;
      void fs.utimes(/* turbopackIgnore: true */ absPath, nowSec, nowSec).catch(() => {});
    }
  }

  private recordEntry(mapKey: string, relPath: string, bytes: number): void {
    const prev = this.entries.get(mapKey);
    if (prev) {
      this.totalBytes -= prev.bytes;
      this.entries.delete(mapKey);
    }
    this.entries.set(mapKey, { relPath, bytes, accessedAt: Date.now() });
    this.totalBytes += bytes;
  }

  private dropEntry(mapKey: string): void {
    const prev = this.entries.get(mapKey);
    if (!prev) return;
    this.totalBytes = Math.max(0, this.totalBytes - prev.bytes);
    this.entries.delete(mapKey);
  }

  private warnOnce(err: unknown): void {
    if (this.warnedWriteError) return;
    this.warnedWriteError = true;
    console.warn('[DiskCache] Failed to write image cache entry:', err);
  }

  private scheduleEviction(): Promise<void> {
    this.evictChain = this.evictChain.then(async () => {
      if (!this.dir) return;
      while (this.totalBytes > this.maxBytes && this.entries.size > 0) {
        const oldest = this.entries.entries().next().value as [string, CacheIndexEntry] | undefined;
        if (!oldest) break;
        const [mapKey, entry] = oldest;
        this.entries.delete(mapKey);
        this.totalBytes = Math.max(0, this.totalBytes - entry.bytes);
        this.evictions++;
        await fs
          .unlink(path.join(/* turbopackIgnore: true */ this.dir, entry.relPath))
          .catch(() => {});
      }
    });
    return this.evictChain;
  }

  /**
   * Check whether a cached file already exists on disk without reading its
   * bytes or counting against hit/miss statistics.
   */
  async has(key: string, tier: DiskCacheTier): Promise<boolean> {
    const paths = this.entryPaths(tier, key);
    if (!paths) return false;
    try {
      const st = await fs.stat(/* turbopackIgnore: true */ paths.absPath);
      return st.isFile();
    } catch {
      return false;
    }
  }

  /**
   * Persist an upstream stream directly to disk without teeing or buffering it
   * in memory. Used by background cache pre-warming (#890).
   */
  async storeStream(
    key: string,
    tier: DiskCacheTier,
    stream: ReadableStream<Uint8Array>,
    contentType: string,
    options?: { readTimeoutMs?: number },
  ): Promise<boolean> {
    const paths = this.entryPaths(tier, key);
    if (!paths || this.inFlightWrites.has(paths.mapKey)) {
      await stream.cancel().catch(() => {});
      return false;
    }
    let stored = false;
    const writePromise = this.writeStreamToDisk(paths, stream, contentType, options?.readTimeoutMs)
      .then((ok) => {
        stored = ok;
      })
      .finally(() => {
        this.inFlightWrites.delete(paths.mapKey);
      });
    this.inFlightWrites.set(paths.mapKey, writePromise);
    await writePromise;
    return stored;
  }

  /**
   * Look up a cached rendition on disk and stream its image bytes.
   * Returns `null` on miss, disabled cache, or corrupt/truncated file.
   */
  async get(key: string, tier: DiskCacheTier): Promise<DiskCacheEntry | null> {
    const paths = this.entryPaths(tier, key);
    if (!paths) return null;

    // Warm the LRU index in the background without blocking this direct lookup.
    void this.ensureHydrated();

    let fh: fs.FileHandle | null = null;
    try {
      fh = await fs.open(/* turbopackIgnore: true */ paths.absPath, 'r');
      const st = await fh.stat();
      if (!st.isFile()) {
        this.misses++;
        this.dropEntry(paths.mapKey);
        return null;
      }

      const headerBuf = Buffer.allocUnsafe(MAX_HEADER_BYTES);
      const { bytesRead } = await fh.read(headerBuf, 0, MAX_HEADER_BYTES, 0);
      const parsed = decodeHeader(headerBuf, bytesRead);

      if (!parsed || st.size <= parsed.dataOffset) {
        await fh.close();
        fh = null;
        await fs.unlink(/* turbopackIgnore: true */ paths.absPath).catch(() => {});
        this.dropEntry(paths.mapKey);
        this.misses++;
        return null;
      }

      const contentLength = st.size - parsed.dataOffset;
      const nodeStream = fh.createReadStream({ start: parsed.dataOffset, autoClose: true });
      // Ownership of the file descriptor transferred to nodeStream.
      fh = null;
      const stream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
      this.touchEntry(paths.mapKey, paths.relPath, st.size, paths.absPath);
      this.hits++;
      return { stream, contentType: parsed.contentType, contentLength };
    } catch (err) {
      if (!isEnoent(err)) {
        await fs.unlink(/* turbopackIgnore: true */ paths.absPath).catch(() => {});
      }
      this.dropEntry(paths.mapKey);
      this.misses++;
      return null;
    } finally {
      if (fh) await fh.close().catch(() => {});
    }
  }

  /**
   * Fork a response stream so the client receives bytes immediately while a
   * background task persists them atomically to disk. Concurrent writes for the
   * same key are deduplicated by returning the original stream untouched.
   */
  teeAndStore(
    key: string,
    tier: DiskCacheTier,
    stream: ReadableStream<Uint8Array>,
    contentType: string,
  ): ReadableStream<Uint8Array> {
    const paths = this.entryPaths(tier, key);
    if (!paths) return stream;
    if (this.inFlightWrites.has(paths.mapKey)) return stream;
    // Cap concurrent background disk writes so bursty misses cannot open
    // unbounded `.tmp-*` files under memory/disk pressure.
    if (this.inFlightWrites.size >= 16) return stream;

    const [clientStream, cacheStream] = stream.tee();
    const writePromise = this.writeStreamToDisk(paths, cacheStream, contentType)
      .then(() => {})
      .finally(() => {
        this.inFlightWrites.delete(paths.mapKey);
      });
    this.inFlightWrites.set(paths.mapKey, writePromise);
    return clientStream;
  }

  /**
   * Persist an in-memory image buffer atomically on disk (used by tests and
   * background cache pre-warming).
   */
  async putBuffer(
    key: string,
    tier: DiskCacheTier,
    data: Uint8Array,
    contentType: string,
  ): Promise<boolean> {
    const paths = this.entryPaths(tier, key);
    if (!paths || data.byteLength === 0) return false;

    const header = encodeHeader(contentType);
    const totalSize = header.length + data.byteLength;
    const entryLimit = Math.min(MAX_SINGLE_ENTRY_BYTES, this.maxBytes);
    if (totalSize > entryLimit) return false;

    await this.ensureHydrated();
    const tmpPath = path.join(
      /* turbopackIgnore: true */ paths.shardDir,
      `.tmp-${key}-${crypto.randomBytes(6).toString('hex')}`,
    );
    let fh: fs.FileHandle | null = null;
    try {
      await fs.mkdir(/* turbopackIgnore: true */ paths.shardDir, { recursive: true });
      fh = await fs.open(/* turbopackIgnore: true */ tmpPath, 'w', 0o600);
      await fh.writeFile(header);
      await fh.writeFile(data);
      await fh.close();
      fh = null;
      await fs.rename(
        /* turbopackIgnore: true */ tmpPath,
        /* turbopackIgnore: true */ paths.absPath,
      );
      this.recordEntry(paths.mapKey, paths.relPath, totalSize);
      await this.scheduleEviction();
      return true;
    } catch (err) {
      if (fh) await fh.close().catch(() => {});
      await fs.unlink(/* turbopackIgnore: true */ tmpPath).catch(() => {});
      this.warnOnce(err);
      return false;
    }
  }

  private async writeStreamToDisk(
    paths: { mapKey: string; shardDir: string; relPath: string; absPath: string },
    stream: ReadableStream<Uint8Array>,
    contentType: string,
    readTimeoutMs?: number,
  ): Promise<boolean> {
    const header = encodeHeader(contentType);
    const entryLimit = Math.min(MAX_SINGLE_ENTRY_BYTES, this.maxBytes);
    if (header.length >= entryLimit) {
      await stream.cancel().catch(() => {});
      return false;
    }

    // Drain immediately without blocking on cold-start directory scans so
    // tee()'s cache branch never buffers full images in RAM.
    void this.ensureHydrated();
    const fileName = path.basename(paths.absPath, '.bin');
    const tmpPath = path.join(
      /* turbopackIgnore: true */ paths.shardDir,
      `.tmp-${fileName}-${crypto.randomBytes(6).toString('hex')}`,
    );
    const reader = stream.getReader();
    let fh: fs.FileHandle | null = null;
    let payloadBytes = 0;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let timedOut = false;
    const deadlinePromise =
      readTimeoutMs && readTimeoutMs > 0
        ? new Promise<never>((_, reject) => {
            timeoutId = setTimeout(() => {
              timedOut = true;
              reject(new Error(`Disk cache stream read timed out after ${readTimeoutMs}ms`));
            }, readTimeoutMs);
          })
        : null;

    try {
      await fs.mkdir(/* turbopackIgnore: true */ paths.shardDir, { recursive: true });
      fh = await fs.open(/* turbopackIgnore: true */ tmpPath, 'w', 0o600);
      await fh.writeFile(header);

      while (true) {
        const readResult = deadlinePromise
          ? await Promise.race([reader.read(), deadlinePromise])
          : await reader.read();
        const { done, value } = readResult;
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        payloadBytes += value.byteLength;
        if (header.length + payloadBytes > entryLimit) {
          await reader.cancel().catch(() => {});
          await fh.close().catch(() => {});
          fh = null;
          await fs.unlink(/* turbopackIgnore: true */ tmpPath).catch(() => {});
          return false;
        }
        await fh.writeFile(value);
      }

      if (payloadBytes === 0) {
        await fh.close().catch(() => {});
        fh = null;
        await fs.unlink(/* turbopackIgnore: true */ tmpPath).catch(() => {});
        return false;
      }

      await fh.close();
      fh = null;
      await fs.rename(
        /* turbopackIgnore: true */ tmpPath,
        /* turbopackIgnore: true */ paths.absPath,
      );
      this.recordEntry(paths.mapKey, paths.relPath, header.length + payloadBytes);
      if (this.hydrated || this.totalBytes > this.maxBytes) {
        await this.scheduleEviction();
      }
      return true;
    } catch (err) {
      if (timedOut) {
        void reader.cancel().catch(() => {});
      } else {
        await reader.cancel().catch(() => {});
      }
      if (fh) await fh.close().catch(() => {});
      await fs.unlink(/* turbopackIgnore: true */ tmpPath).catch(() => {});
      this.warnOnce(err);
      return false;
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
      reader.releaseLock();
    }
  }

  /** Wait for any pending hydration, in-flight writes, and LRU evictions. */
  async flush(): Promise<void> {
    if (this.hydratePromise) {
      await this.hydratePromise;
    }
    if (this.inFlightWrites.size > 0) {
      await Promise.allSettled(Array.from(this.inFlightWrites.values()));
    }
    await this.evictChain;
  }

  /**
   * Remove all cached tier subdirectories without deleting `CACHE_DIR` itself
   * (it may be a Docker volume mount point).
   */
  async clear(): Promise<void> {
    if (!this.dir) return;
    await this.flush();
    for (const tier of TIERS) {
      await fs
        .rm(path.join(/* turbopackIgnore: true */ this.dir, tier), { recursive: true, force: true })
        .catch(() => {});
    }
    this.entries.clear();
    this.totalBytes = 0;
    this.hits = 0;
    this.misses = 0;
    this.evictions = 0;
    this.hydrated = true;
    this.hydratePromise = null;
  }

  async stats(): Promise<DiskCacheStats> {
    if (!this.dir) {
      return {
        enabled: false,
        entries: 0,
        bytes: 0,
        maxBytes: this.maxBytes,
        hits: 0,
        misses: 0,
        evictions: 0,
      };
    }
    await this.ensureHydrated();
    return {
      enabled: true,
      entries: this.entries.size,
      bytes: this.totalBytes,
      maxBytes: this.maxBytes,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
    };
  }
}

const STORE_KEY = Symbol.for('immich-folio.disk-image-cache.v1');

function sharedDiskCache(): DiskImageCache {
  const holder = globalThis as unknown as Record<symbol, DiskImageCache | undefined>;
  if (!holder[STORE_KEY]) {
    holder[STORE_KEY] = new DiskImageCache({
      dir: env.CACHE_DIR,
      maxBytes: env.CACHE_MAX_MB * 1024 * 1024,
    });
  }
  return holder[STORE_KEY];
}

export const diskImageCache = sharedDiskCache();
