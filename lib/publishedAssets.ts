/**
 * The set of Immich assets the site currently publishes, split into:
 *   - `publicAssets`: reachable without any album/subpage/journal/page password
 *     or proofing link (eligible for public immutable caching & disk caching
 *     when no global site password is set).
 *   - `restrictedAssets`: reachable only behind an object-level password gate
 *     or an active (unexpired) client proofing link (must be verified per
 *     request and served with `Cache-Control: private, no-store`).
 *
 * Draft journal entries and draft content pages are deliberately excluded:
 * only a signed-in admin can view drafts, and the media routes already allow
 * authenticated admins to preview unpublished assets with `private, no-store`.
 *
 * Built lazily, cached for `config.cacheTtl` (already in milliseconds), and
 * rebuilt immediately when:
 *   - any watched content file's `mtimeMs` (or proofing publication signature)
 *     changes,
 *   - the earliest active proofing session's `expiresOn` timestamp elapses, or
 *   - `invalidatePublishedAssets()` is called (e.g. from `/api/webhook` or
 *     `immich.invalidateAlbum` / `invalidateAll`) via a process-wide `globalThis`
 *     epoch shared across Next.js route bundles.
 */

import fs from 'fs/promises';
import path from 'path';
import yaml from 'js-yaml';
import { getConfig } from './config';
import { onlineAlbumIds } from './config/schema';
import { getProofReviewer, isAuthenticated } from './auth';
import {
  bumpPublishedAssetsEpoch,
  getPublishedAssetsEpoch,
  resetPublishedAssetsEpochForTest,
} from './cache';
import { gatePhotoIds } from './gate';
import { immich } from './immich';
import { collectAssetIds, parseJournalMarkdown, type JournalBlock } from './journal';
import { listJournalEntries, readJournalEntry } from './admin/journal-service';
import { listPages, readPage } from './admin/pages-service';
import { isExpired, listSessions, requiresProofGate, type ProofSession } from './proofSessions';

/** A forced rebuild on a miss at most this often, so misses cannot hammer Immich. */
const MIN_REBUILD_MS = 10_000;

function contentDir(): string {
  return path.join(process.cwd(), 'content');
}
const WATCHED = [
  'gallery.yaml',
  'settings.yaml',
  'about.md',
  'proofing.json',
  'journal',
  'essays',
  'pages',
];

export type AssetGate =
  | { kind: 'album'; albumId: string }
  | { kind: 'subpage-album'; subpageSlug: string; albumId: string }
  | { kind: 'subpage'; subpageSlug: string }
  | { kind: 'journal'; slug: string }
  | { kind: 'page'; slug: string }
  | {
      kind: 'proof';
      session?: Pick<
        ProofSession,
        'id' | 'clientName' | 'reviewers' | 'passwordHash' | 'allowOpenGuests'
      >;
    };

export interface AssetAccessResult {
  allowed: boolean;
  /** True only when the asset is publicly reachable without any object/site lock. */
  isPublic: boolean;
}

interface PublishedIndex {
  publicAssets: Set<string>;
  restrictedAssets: Map<string, AssetGate[]>;
  /** Earliest end-of-day expiry timestamp among open proofing sessions, if any. */
  nextExpiryAt: number | null;
}

/**
 * Signal every route bundle in this process to rebuild its published-asset set
 * on the next lookup (e.g. after a webhook notifies of album edits in Immich).
 */
export function invalidatePublishedAssets(): void {
  bumpPublishedAssetsEpoch();
}

let current: {
  index: PublishedIndex;
  builtAt: number;
  stamp: string;
  startedAt: number;
  epoch: number;
} | null = null;
let building: Promise<PublishedIndex> | null = null;
let lastForcedAt = 0;
let lastProofingSig: { mtimeMs: number; sig: string } | null = null;
/**
 * Orders file checks and build starts. A set whose `startedAt` is above a
 * request's check read the files after that request did, and so answers for
 * it whatever the stamps say.
 */
let clock = 0;

function albumBlockIds(blocks: readonly JournalBlock[]): string[] {
  return blocks.flatMap((b) => (b.type === 'album' && b.albumId ? [b.albumId] : []));
}

async function aboutPortrait(): Promise<string | null> {
  try {
    const raw = await fs.readFile(path.join(process.cwd(), 'content', 'about.md'), 'utf-8');
    const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    const meta = match ? (yaml.load(match[1]) as { portrait?: unknown } | null) : null;
    return typeof meta?.portrait === 'string' ? meta.portrait : null;
  } catch {
    return null;
  }
}

function sessionExpiryMs(expiresOn: string | undefined): number | null {
  if (!expiresOn) return null;
  const end = new Date(`${expiresOn}T23:59:59.999`).getTime();
  return Number.isNaN(end) ? null : end;
}

/**
 * Fingerprint for `proofing.json` covering only fields that affect asset
 * publication & gating (`id`, `albumId`, `contributorAlbums`, `expiresOn`,
 * `passwordHash`, `reviewers`, `allowOpenGuests`), so per-asset votes and
 * comments do not trigger a site-wide asset-set rebuild on every click.
 */
async function proofingStamp(filePath: string): Promise<string> {
  let mtimeMs = 0;
  try {
    mtimeMs = (await fs.stat(filePath)).mtimeMs;
  } catch {
    lastProofingSig = null;
    return '0';
  }
  if (lastProofingSig && lastProofingSig.mtimeMs === mtimeMs) {
    return lastProofingSig.sig;
  }
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as {
      sessions?: Array<{
        id?: string;
        albumId?: string;
        expiresOn?: string;
        passwordHash?: string;
        allowOpenGuests?: boolean;
        reviewers?: string[];
        contributorAlbums?: Array<{ albumId?: string }>;
      }>;
    };
    if (!Array.isArray(parsed.sessions)) return String(mtimeMs);
    const sig = parsed.sessions
      .map((s) => {
        const extra = (s.contributorAlbums ?? []).map((c) => c.albumId ?? '').join('+');
        const reviewers = (s.reviewers ?? []).join('|');
        return `${s.id ?? ''}:${s.albumId ?? ''}:${extra}:${s.expiresOn ?? ''}:${s.passwordHash ? '1' : '0'}:${s.allowOpenGuests ? '1' : '0'}:${reviewers}`;
      })
      .sort()
      .join(',');
    lastProofingSig = { mtimeMs, sig };
    return sig;
  } catch {
    return String(mtimeMs);
  }
}

/** Modification times of everything the set is built from. */
async function contentStamp(): Promise<string> {
  const dir = contentDir();
  const times = await Promise.all(
    WATCHED.map((name) => {
      const target = path.join(dir, name);
      if (name === 'proofing.json') return proofingStamp(target);
      return fs.stat(target).then(
        (st) => st.mtimeMs,
        () => 0,
      );
    }),
  );
  return times.join(':');
}

async function build(): Promise<PublishedIndex> {
  const config = getConfig();
  const publicAssets = new Set<string>();
  const restrictedAssets = new Map<string, AssetGate[]>();

  const addPublic = (id: string | null | undefined) => {
    if (id) publicAssets.add(id);
  };
  const addRestricted = (id: string | null | undefined, gate: AssetGate) => {
    if (!id) return;
    const list = restrictedAssets.get(id);
    if (list) list.push(gate);
    else restrictedAssets.set(id, [gate]);
  };

  // Track which albums are referenced by album blocks (and under which gate, or null for public).
  const rawAlbumGates = new Map<string, { isPublic: boolean; gates: AssetGate[] }>();
  const queueRawAlbum = (albumId: string, gate: AssetGate | null) => {
    let entry = rawAlbumGates.get(albumId);
    if (!entry) {
      entry = { isPublic: false, gates: [] };
      rawAlbumGates.set(albumId, entry);
    }
    if (gate === null) entry.isPublic = true;
    else entry.gates.push(gate);
  };

  const albumSettings = config.albumSettings ?? {};
  const albumHasPassword = (id: string) => Boolean(albumSettings[id]?.password);
  const online = onlineAlbumIds(config);

  // Classify each online album into public routes vs gated routes.
  const albumVisibility = new Map<string, { isPublic: boolean; gates: AssetGate[] }>();
  const markAlbumRoute = (albumId: string, gate: AssetGate | null) => {
    let entry = albumVisibility.get(albumId);
    if (!entry) {
      entry = { isPublic: false, gates: [] };
      albumVisibility.set(albumId, entry);
    }
    if (gate === null) entry.isPublic = true;
    else entry.gates.push(gate);
  };

  for (const id of config.standaloneAlbums ?? []) {
    if (!online.has(id)) continue;
    markAlbumRoute(id, albumHasPassword(id) ? { kind: 'album', albumId: id } : null);
  }
  for (const sp of config.subpages ?? []) {
    if (sp.enabled === false) continue;
    for (const id of sp.albumIds) {
      if (!online.has(id)) continue;
      if (sp.password || albumHasPassword(id)) {
        markAlbumRoute(id, { kind: 'subpage-album', subpageSlug: sp.slug, albumId: id });
      } else {
        markAlbumRoute(id, null);
      }
    }
  }

  const addAlbumAsset = (albumId: string, assetId: string | null | undefined) => {
    if (!assetId) return;
    const vis = albumVisibility.get(albumId);
    if (!vis || vis.isPublic) {
      addPublic(assetId);
    } else {
      for (const gate of vis.gates) addRestricted(assetId, gate);
    }
  };

  // Published albums. A failing album must not empty the whole set.
  await Promise.all(
    [...online].map(async (id) => {
      const album = await immich.getAlbum(id).catch(() => null);
      if (!album) return;
      addAlbumAsset(id, album.albumThumbnailAssetId);
      for (const a of album.assets) addAlbumAsset(id, a.id);
    }),
  );

  (config.heroImages ?? []).forEach(addPublic);
  // A photo picked for the password page need not be in any album on the site.
  gatePhotoIds(config).forEach(addPublic);
  for (const [albumId, settings] of Object.entries(albumSettings)) {
    if (settings.heroImage && online.has(albumId)) addAlbumAsset(albumId, settings.heroImage);
  }
  // Only expose the about portrait when the About page is enabled.
  if (config.aboutEnabled !== false) {
    addPublic(await aboutPortrait());
  }

  // Published journal entries: drafts stay out (admins access drafts via
  // isAdminAuthenticated() with private, no-store); locked entries carry a gate.
  const entries = await listJournalEntries().catch(() => []);
  await Promise.all(
    entries.map(async (entry) => {
      const read = await readJournalEntry(entry.slug).catch(() => null);
      if (!read) return;
      if (read.parsed.frontmatter.draft) return;
      const gate: AssetGate | null = read.parsed.frontmatter.password
        ? { kind: 'journal', slug: entry.slug }
        : null;
      const addForEntry = (id: string | null | undefined) =>
        gate ? addRestricted(id, gate) : addPublic(id);
      addForEntry(read.parsed.frontmatter.coverAssetId);
      collectAssetIds(read.parsed.blocks).forEach(addForEntry);
      albumBlockIds(read.parsed.blocks).forEach((id) => queueRawAlbum(id, gate));
    }),
  );

  // Published content pages: drafts stay out; locked pages carry a gate. Map
  // blocks are dropped before a page renders, so their photos do not count.
  const pages = await listPages().catch(() => []);
  await Promise.all(
    pages.map(async (page) => {
      const read = await readPage(page.slug).catch(() => null);
      if (!read) return;
      if (read.parsed.frontmatter.draft) return;
      const gate: AssetGate | null = read.parsed.frontmatter.password
        ? { kind: 'page', slug: page.slug }
        : null;
      const blocks = read.parsed.blocks.filter((b) => b.type !== 'map');
      const addForPage = (id: string | null | undefined) =>
        gate ? addRestricted(id, gate) : addPublic(id);
      collectAssetIds(blocks).forEach(addForPage);
      albumBlockIds(blocks).forEach((id) => queueRawAlbum(id, gate));
    }),
  );

  // Inline essays in gallery.yaml: only their album blocks add assets; a photo
  // block outside the subpage's albums is dropped before it becomes a URL.
  for (const sp of config.subpages ?? []) {
    if (sp.enabled !== false && sp.essayText) {
      const gate: AssetGate | null = sp.password ? { kind: 'subpage', subpageSlug: sp.slug } : null;
      albumBlockIds(parseJournalMarkdown(sp.essayText).blocks).forEach((id) =>
        queueRawAlbum(id, gate),
      );
    }
  }

  // Open proofing links (primary + contributor albums). Always restricted (private, no-store).
  const sessions = await listSessions().catch(() => []);
  let nextExpiryAt: number | null = null;
  const proofAlbumGates = new Map<string, AssetGate[]>();
  const addProofAlbumGate = (albumId: string, gate: AssetGate) => {
    const list = proofAlbumGates.get(albumId);
    if (list) list.push(gate);
    else proofAlbumGates.set(albumId, [gate]);
  };

  for (const s of sessions) {
    if (isExpired(s)) continue;
    const exp = sessionExpiryMs(s.expiresOn);
    if (exp !== null && (nextExpiryAt === null || exp < nextExpiryAt)) {
      nextExpiryAt = exp;
    }
    const needsGate =
      typeof requiresProofGate === 'function'
        ? requiresProofGate(s)
        : Boolean(s.passwordHash || s.allowOpenGuests || (s.reviewers && s.reviewers.length > 0));
    const gate: AssetGate = needsGate
      ? {
          kind: 'proof',
          session: {
            id: s.id,
            clientName: s.clientName,
            reviewers: s.reviewers,
            passwordHash: s.passwordHash,
            allowOpenGuests: s.allowOpenGuests,
          },
        }
      : { kind: 'proof' };
    addProofAlbumGate(s.albumId, gate);
    for (const extra of s.contributorAlbums ?? []) {
      if (extra.albumId) addProofAlbumGate(extra.albumId, gate);
    }
  }

  await Promise.all(
    [...proofAlbumGates.entries()].map(async ([id, gates]) => {
      const album = await immich.getProofingAlbum(id).catch(() => null);
      for (const a of album?.assets ?? []) {
        for (const gate of gates) addRestricted(a.id, gate);
      }
    }),
  );

  await Promise.all(
    [...rawAlbumGates.entries()].map(async ([id, vis]) => {
      const list = await immich.getAlbumAssetsRaw(id).catch(() => []);
      for (const a of list) {
        if (vis.isPublic) addPublic(a.id);
        else {
          for (const gate of vis.gates) addRestricted(a.id, gate);
        }
      }
    }),
  );

  return { publicAssets, restrictedAssets, nextExpiryAt };
}

function rebuild(): Promise<PublishedIndex> {
  if (!building) {
    const startedAt = ++clock;
    const epoch = getPublishedAssetsEpoch();
    // Stamp first, content second: a save landing mid-build then leaves the
    // set stamped older than the files, and the next check rebuilds. Read in
    // parallel, the stamp could come back newer than the content it labels.
    building = contentStamp()
      .then(async (stamp) => {
        const index = await build();
        current = { index, builtAt: Date.now(), stamp, startedAt, epoch };
        return index;
      })
      .finally(() => {
        building = null;
      });
  }
  return building;
}

const UPLOADED_ASSETS_KEY = Symbol.for('immich-folio.uploaded-proof-assets.v2');
const UPLOADED_GRACE_MS = 30_000;

interface UploadedGraceEntry {
  expiresAt: number;
  stamp: string;
}

function uploadedAssetsMap(): Map<string, UploadedGraceEntry> {
  const holder = globalThis as unknown as Record<symbol, Map<string, UploadedGraceEntry>>;
  holder[UPLOADED_ASSETS_KEY] ??= new Map();
  return holder[UPLOADED_ASSETS_KEY];
}

function pruneUploadedAssets(map: Map<string, UploadedGraceEntry>, now: number): void {
  for (const [id, entry] of map) {
    if (entry.expiresAt <= now) map.delete(id);
  }
  if (map.size > 2000) map.clear();
}

/**
 * Drop all short-lived upload grace entries (used on admin reload and when
 * testing revocation).
 */
export function clearUploadedPublishedAssets(): void {
  uploadedAssetsMap().clear();
  current = null;
}

/**
 * Register a freshly uploaded proofing asset briefly across all route module
 * instances so thumbnail requests do not wait for MIN_REBUILD_MS. Entries
 * expire after 30s and are invalidated as soon as contentStamp() changes.
 */
export function markPublishedAsset(assetId: string): void {
  const now = Date.now();
  const map = uploadedAssetsMap();
  pruneUploadedAssets(map, now);
  map.set(assetId, { expiresAt: now + UPLOADED_GRACE_MS, stamp: current?.stamp ?? '' });
}

function hasValidUploadGrace(assetId: string, stamp: string | null): boolean {
  const grace = uploadedAssetsMap().get(assetId);
  if (!grace) return false;
  if (
    grace.expiresAt <= Date.now() ||
    (stamp !== null && grace.stamp !== '' && grace.stamp !== stamp)
  ) {
    uploadedAssetsMap().delete(assetId);
    return false;
  }
  return true;
}

async function ensureIndex(): Promise<{ index: PublishedIndex | null; stamp: string | null }> {
  // `config.cacheTtl` is already in milliseconds (lib/config/index.ts: env.CACHE_TTL * 1000).
  const ttlMs = getConfig().cacheTtl;
  let stamp: string | null = null;
  try {
    const checkedAt = ++clock;
    stamp = await contentStamp();
    const epoch = getPublishedAssetsEpoch();
    const stale = () =>
      !current ||
      Date.now() - current.builtAt > ttlMs ||
      current.epoch !== epoch ||
      (current.index.nextExpiryAt !== null && Date.now() > current.index.nextExpiryAt) ||
      (current.stamp !== stamp && current.startedAt < checkedAt);
    // Twice at most: the first rebuild may join a build that started before
    // this check; any build started after that one finished is recent enough.
    for (let i = 0; i < 2 && stale(); i++) await rebuild();
    return { index: current?.index ?? null, stamp };
  } catch {
    return { index: current?.index ?? null, stamp };
  }
}

function satisfiesGate(gate: AssetGate, getCookie?: (name: string) => string | undefined): boolean {
  if (gate.kind === 'proof') {
    if (!gate.session) return true;
    if (!getCookie) return false;
    return getProofReviewer(gate.session, getCookie) !== null;
  }
  if (!getCookie) return false;
  switch (gate.kind) {
    case 'album':
      return isAuthenticated(gate.albumId, getCookie, 'album');
    case 'subpage-album':
      return (
        isAuthenticated(gate.subpageSlug, getCookie, 'subpage') &&
        isAuthenticated(gate.albumId, getCookie, 'album')
      );
    case 'subpage':
      return isAuthenticated(gate.subpageSlug, getCookie, 'subpage');
    case 'journal':
      return isAuthenticated(gate.slug, getCookie, 'journal');
    case 'page':
      return isAuthenticated(gate.slug, getCookie, 'page');
  }
}

function evaluateIndex(
  index: PublishedIndex,
  assetId: string,
  getCookie?: (name: string) => string | undefined,
): AssetAccessResult {
  if (index.publicAssets.has(assetId)) {
    const siteLocked = Boolean(getConfig().sitePassword);
    return { allowed: true, isPublic: !siteLocked };
  }
  const gates = index.restrictedAssets.get(assetId);
  if (gates && gates.some((gate) => satisfiesGate(gate, getCookie))) {
    return { allowed: true, isPublic: false };
  }
  return { allowed: false, isPublic: false };
}

/**
 * Determine whether the current request may access `assetId`, and whether the
 * response may be publicly cached (`isPublic`).
 *
 * Fails open only when the index cannot be built at all on cold start (matching
 * previous resilience behaviour when config is absent in partial mocks).
 */
export async function checkAssetAccess(
  assetId: string,
  getCookie?: (name: string) => string | undefined,
): Promise<AssetAccessResult> {
  const { index, stamp } = await ensureIndex();
  if (hasValidUploadGrace(assetId, stamp)) {
    return { allowed: true, isPublic: false };
  }
  if (!index) {
    let siteLocked = false;
    try {
      siteLocked = Boolean(getConfig().sitePassword);
    } catch {
      siteLocked = true;
    }
    return { allowed: true, isPublic: !siteLocked };
  }

  const first = evaluateIndex(index, assetId, getCookie);
  if (first.allowed) return first;

  // If the asset is already known to be restricted (not missing from Immich),
  // a missing/wrong cookie cannot be fixed by rebuilding from Immich.
  if (index.restrictedAssets.has(assetId)) return first;

  // Not in the set: it may have been published since the last build.
  if (!building) {
    if (Date.now() - lastForcedAt < MIN_REBUILD_MS) return first;
    lastForcedAt = Date.now();
  }
  try {
    const refreshed = await rebuild();
    return evaluateIndex(refreshed, assetId, getCookie);
  } catch {
    return { allowed: false, isPublic: false };
  }
}

/**
 * Whether the site currently publishes this asset (either publicly or behind
 * an active password/proofing gate; drafts are excluded).
 */
export async function isPublishedAsset(assetId: string): Promise<boolean> {
  const { index, stamp } = await ensureIndex();
  if (hasValidUploadGrace(assetId, stamp)) return true;
  if (!index) return true;
  if (index.publicAssets.has(assetId) || index.restrictedAssets.has(assetId)) return true;

  if (!building) {
    if (Date.now() - lastForcedAt < MIN_REBUILD_MS) return false;
    lastForcedAt = Date.now();
  }
  try {
    const refreshed = await rebuild();
    return refreshed.publicAssets.has(assetId) || refreshed.restrictedAssets.has(assetId);
  } catch {
    return false;
  }
}

/** Test hook. */
export function resetPublishedAssetsForTest(): void {
  current = null;
  building = null;
  lastForcedAt = 0;
  lastProofingSig = null;
  clock = 0;
  clearUploadedPublishedAssets();
  resetPublishedAssetsEpochForTest();
}
