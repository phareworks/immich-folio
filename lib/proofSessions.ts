/**
 * Client proofing sessions — "Proofing 2.0".
 *
 * The anonymous proofing on public albums keeps everything in the visitor's
 * browser: favourites in localStorage, a bitmask in the URL, and a mailto the
 * photographer may or may not receive. A proofing session is the handover
 * version of that: the photographer creates a link for one client and one
 * album, the client's picks are saved here as they make them, and a final
 * "submit" locks the selection and tells the photographer.
 *
 * Storage is one JSON file, `content/proofing.json`, next to analytics.json —
 * a portfolio has a handful of these at a time, not thousands. The file holds
 * the link tokens, which are capabilities, so it is written 0600.
 *
 * The link token is the only credential a client has. It is 192 random bits,
 * compared as an exact string lookup, and never derived from anything else.
 * Admin routes address a session by its separate, non-secret `id`, so an admin
 * URL in a log or a browser history does not leak a working client link.
 *
 * Selections are stored as Immich asset IDs. Clients only ever see the opaque
 * asset tokens (lib/tokens.ts); the routes decode them and check that every
 * one belongs to the session's album before anything is written.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { atomicWrite } from './atomicWrite';
import { generateScryptHash } from './password';
import { isUuid } from './uuid';

/** What a session lets its client download as a ZIP of originals. */
export type ProofDownload = 'none' | 'selection' | 'album';

/** Purpose of a session: classic selection/proofing or pure event/collection (upload + browse + download). */
export type ProofSessionMode = 'proofing' | 'collect';

/** How a proofing gallery groups large albums into trip stages. */
export type ProofClusteringMode = 'auto' | 'always' | 'off';

/** A single collaboration or retouching note attached to an asset. */
export interface ProofComment {
  id: string;
  author: string;
  text: string;
  createdAt: string;
}

/** Optional extra album merged into a session (read-only or with upload share). */
export interface ProofContributorAlbum {
  albumId: string;
  label: string;
  /** Server-only Immich shared-link key (`allowUpload: true`). Never exposed to clients. */
  shareKey?: string;
  /** Server-only Immich custom share slug (`allowUpload: true`). Never exposed to clients. */
  shareSlug?: string;
}

/** Client-safe upload destination shown in the proofing UI. */
export interface ProofClientUploadTarget {
  /** Opaque encoded album token. */
  id: string;
  label: string;
}

export interface ProofSession {
  /** Non-secret handle for the admin panel. */
  id: string;
  /** The client link's capability: /proof/<token>. */
  token: string;
  /** Who the link is for, as the photographer wants to see it. */
  clientName: string;
  /** Session purpose (`proofing` when omitted for backwards compatibility). */
  mode?: ProofSessionMode;
  albumId: string;
  /** Optional contributor albums merged chronologically alongside `albumId`. */
  contributorAlbums?: ProofContributorAlbum[];
  createdAt: string;
  /** Last day the link works (YYYY-MM-DD, inclusive), or absent for no expiry. */
  expiresOn?: string;
  download: ProofDownload;
  /** How many ZIP downloads the link allows; absent means unlimited. */
  downloadLimit?: number;
  /**
   * Explicit 1:1 original zoom permission for this proofing link. When unset,
   * zoom is allowed if originals download is enabled (`download !== 'none'`)
   * or site-wide zoom is enabled (`config.zoom === true`).
   */
  allowZoom?: boolean;
  downloadsUsed: number;
  /** Selected Immich asset IDs, in the order the client picked them. */
  selection: string[];
  /** Optional list of reviewer names for collaborative curation. */
  reviewers?: string[];
  /** When true, guests can join with their own free-text name (event / wedding mode). */
  allowOpenGuests?: boolean;
  /** When false, guests cannot submit & lock the selection (default true). */
  allowSubmit?: boolean;
  /** Per-asset uploader attribution (assetId -> guest name) for shared inbox albums. */
  uploadedBy?: Record<string, string>;
  /** Per-asset ISO upload timestamp (assetId -> ISO date) recorded on guest upload. */
  uploadedAt?: Record<string, string>;
  /** Optional scrypt hash of a session PIN/password. */
  passwordHash?: string;
  /** Visual geo/time clustering mode for the proofing gallery. */
  clustering?: ProofClusteringMode;
  /** Per-asset "include in photo book" votes mapped by asset ID -> reviewer names. */
  bookVotes?: Record<string, string[]>;
  /** Asset IDs flagged as needing editing / retouching before printing. */
  needsEdit?: string[];
  /** Per-asset collaboration notes mapped by asset ID. */
  comments?: Record<string, ProofComment[]>;
  /** Monotonic revision counter bumped on every selection or metadata mutation. */
  revision?: number;
  /** When the client last changed the selection. */
  updatedAt?: string;
  /** Set once the client submits; the selection is read-only from then on. */
  submittedAt?: string;
}

interface ProofStore {
  sessions: ProofSession[];
}

/** The largest selection a session stores — far above any real proofing round. */
export const MAX_SELECTION = 2000;

/** Upper bound on sessions, so a runaway script cannot grow the file forever. */
export const MAX_SESSIONS = 500;

/** Maximum length of a single per-asset comment. */
export const MAX_COMMENT_LENGTH = 500;

/** Maximum comments stored on a single asset. */
export const MAX_COMMENTS_PER_ASSET = 50;

/** Maximum configured reviewer names per session. */
export const MAX_REVIEWERS = 50;

/** Maximum contributor albums merged into a session. */
export const MAX_CONTRIBUTOR_ALBUMS = 25;

/** Maximum per-asset uploader attribution entries stored per session. */
export const MAX_UPLOADED_BY = 5000;

// ── Pure helpers ────────────────────────────────────────────────────

export type ProofState = 'open' | 'submitted' | 'expired';

/** Whether this session uses collaborative reviewer identities. */
export function isCollaborative(
  session: Pick<ProofSession, 'reviewers' | 'allowOpenGuests'>,
): boolean {
  return Boolean((session.reviewers && session.reviewers.length > 0) || session.allowOpenGuests);
}

/** Whether opening this session requires passing the reviewer/PIN gate. */
export function requiresProofGate(
  session: Pick<ProofSession, 'reviewers' | 'passwordHash' | 'allowOpenGuests'>,
): boolean {
  return isCollaborative(session) || Boolean(session.passwordHash);
}

/** Whether this session is a pure Event / Collection album (upload, browse, download). */
export function isCollectMode(session: Pick<ProofSession, 'mode'>): boolean {
  return session.mode === 'collect';
}

/** Whether guests are allowed to submit and lock the session. */
export function isSubmitAllowed(session: Pick<ProofSession, 'allowSubmit'>): boolean {
  return session.allowSubmit !== false;
}

/**
 * Asset IDs that every configured reviewer voted for (when at least two
 * reviewers are configured).
 */
export function agreedAssetIds(session: Pick<ProofSession, 'reviewers' | 'bookVotes'>): string[] {
  const reviewers = session.reviewers ?? [];
  if (reviewers.length < 2 || !session.bookVotes) return [];
  const out: string[] = [];
  for (const [assetId, voters] of Object.entries(session.bookVotes)) {
    if (reviewers.every((r) => voters.includes(r))) {
      out.push(assetId);
    }
  }
  return out;
}

/** Trim and case-insensitively deduplicate reviewer names (max `MAX_REVIEWERS`). */
export function normalizeReviewers(input?: readonly string[] | null): string[] | undefined {
  if (!input || input.length === 0) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed.slice(0, 40));
    if (out.length >= MAX_REVIEWERS) break;
  }
  return out.length > 0 ? out : undefined;
}

const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{3,128}$/;

export interface ContributorAlbumInput {
  albumId: string;
  label: string;
  shareKey?: string;
  shareSlug?: string;
  clearShare?: boolean;
}

function normalizeContributorAlbums(
  primaryAlbumId: string,
  input?: ContributorAlbumInput[] | null,
  existing?: readonly ProofContributorAlbum[],
  allowSamePrimary = false,
): ProofContributorAlbum[] | undefined {
  if (!input || input.length === 0) return undefined;
  const prevById = new Map((existing ?? []).map((entry) => [entry.albumId, entry]));
  const seen = new Set<string>();
  const out: ProofContributorAlbum[] = [];

  for (const item of input) {
    if (
      !item.albumId ||
      (!allowSamePrimary && item.albumId === primaryAlbumId) ||
      seen.has(item.albumId)
    ) {
      continue;
    }
    const label = item.label.trim().slice(0, 60);
    if (!label) continue;
    seen.add(item.albumId);

    const prev = prevById.get(item.albumId);
    let shareKey = item.shareKey?.trim() || undefined;
    let shareSlug = item.shareSlug?.trim() || undefined;
    if (!shareKey && !shareSlug && !item.clearShare && prev) {
      shareKey = prev.shareKey;
      shareSlug = prev.shareSlug;
    }

    out.push({
      albumId: item.albumId,
      label,
      ...(shareKey ? { shareKey } : {}),
      ...(shareSlug ? { shareSlug } : {}),
    });
    if (out.length >= MAX_CONTRIBUTOR_ALBUMS) break;
  }

  return out.length > 0 ? out : undefined;
}

/** Deduplicated Immich album IDs belonging to a proofing session (primary + contributors). */
export function sessionAlbumIds(
  session: Pick<ProofSession, 'albumId' | 'contributorAlbums'>,
): string[] {
  const seen = new Set<string>([session.albumId]);
  const out = [session.albumId];
  for (const entry of session.contributorAlbums ?? []) {
    if (!seen.has(entry.albumId)) {
      seen.add(entry.albumId);
      out.push(entry.albumId);
    }
  }
  return out;
}

/** Contributor albums configured with an Immich shared-link upload credential. */
export function uploadTargetsForSession(
  session: Pick<ProofSession, 'contributorAlbums'>,
): ProofContributorAlbum[] {
  return (session.contributorAlbums ?? []).filter((entry) =>
    Boolean(entry.shareKey || entry.shareSlug),
  );
}

/**
 * Whether a session still works on `now`. `expiresOn` is inclusive: a link
 * "valid until 12 May" still opens on the evening of 12 May, in the server's
 * time zone.
 */
export function isExpired(session: Pick<ProofSession, 'expiresOn'>, now = new Date()): boolean {
  if (!session.expiresOn) return false;
  const end = new Date(`${session.expiresOn}T23:59:59.999`);
  return Number.isNaN(end.getTime()) ? false : now.getTime() > end.getTime();
}

export function sessionState(session: ProofSession, now = new Date()): ProofState {
  if (isExpired(session, now)) return 'expired';
  return session.submittedAt ? 'submitted' : 'open';
}

/** ZIP downloads left, or null for unlimited. */
export function downloadsRemaining(session: ProofSession): number | null {
  if (session.downloadLimit === undefined) return null;
  return Math.max(0, session.downloadLimit - session.downloadsUsed);
}

/** Whether 1:1 original zoom is enabled for a proofing session. */
export function isProofZoomAllowed(
  session: Pick<ProofSession, 'download' | 'allowZoom'>,
  siteZoom: boolean,
): boolean {
  if (typeof session.allowZoom === 'boolean') return session.allowZoom;
  return session.download !== 'none' || siteZoom;
}

/** A 192-bit URL-safe token. */
export function newToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;

/** Cheap shape check before any file is read for a token from a URL. */
export function isTokenShaped(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}

export const contributorAlbumInputSchema = z.object({
  albumId: z.string().refine(isUuid, 'Not an Immich album ID'),
  label: z.string().trim().min(1).max(60),
  shareKey: z.string().trim().regex(SHARE_TOKEN_RE).optional(),
  shareSlug: z.string().trim().regex(SHARE_TOKEN_RE).optional(),
  clearShare: z.boolean().optional(),
});

/** Input the admin panel may send when creating or editing a session. */
export const sessionInputSchema = z.object({
  clientName: z.string().trim().min(1).max(120),
  mode: z.enum(['proofing', 'collect']).optional(),
  albumId: z.string().refine(isUuid, 'Not an Immich album ID'),
  expiresOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  download: z.enum(['none', 'selection', 'album']).default('none'),
  downloadLimit: z.number().int().min(1).max(1000).nullable().optional(),
  allowZoom: z.boolean().optional(),
  reviewers: z.array(z.string().trim().min(1).max(40)).max(MAX_REVIEWERS).optional(),
  allowOpenGuests: z.boolean().optional(),
  allowSubmit: z.boolean().optional(),
  password: z.string().min(4).max(120).nullable().optional(),
  clustering: z.enum(['auto', 'always', 'off']).optional(),
  contributorAlbums: z.array(contributorAlbumInputSchema).max(MAX_CONTRIBUTOR_ALBUMS).optional(),
});

export type SessionInput = z.infer<typeof sessionInputSchema>;

export const sessionPatchSchema = sessionInputSchema
  .omit({ albumId: true })
  .partial()
  .extend({
    reviewers: z.array(z.string().trim().min(1).max(40)).max(MAX_REVIEWERS).nullable().optional(),
    contributorAlbums: z
      .array(contributorAlbumInputSchema)
      .max(MAX_CONTRIBUTOR_ALBUMS)
      .nullable()
      .optional(),
    /** Unlock a submitted selection so the client can change it again. */
    reopen: z.literal(true).optional(),
    /** Reset the download counter, e.g. after a failed download. */
    resetDownloads: z.literal(true).optional(),
  });

export type SessionPatch = z.infer<typeof sessionPatchSchema>;

// ── Storage ─────────────────────────────────────────────────────────

function storeFile(): string {
  return path.join(process.cwd(), 'content', 'proofing.json');
}

async function readStore(): Promise<ProofStore> {
  let raw: string;
  try {
    raw = await fs.readFile(storeFile(), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { sessions: [] };
    throw err;
  }
  // A file that exists but does not parse is not treated as empty: the next
  // write would replace every session with nothing. Let the caller fail.
  const parsed = JSON.parse(raw) as Partial<ProofStore>;
  return { sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [] };
}

/**
 * Serialises read-modify-write within this process, like the analytics store:
 * the atomic rename keeps the file whole, but without the queue two concurrent
 * saves would each write their own copy and one client's heart would vanish.
 */
const WRITE_QUEUE_KEY = Symbol.for('immich-folio.proof-write-queue.v1');

interface WriteQueueHolder {
  tail: Promise<unknown>;
}

function getWriteQueue(): WriteQueueHolder {
  const g = globalThis as unknown as Record<symbol, WriteQueueHolder | undefined>;
  g[WRITE_QUEUE_KEY] ??= { tail: Promise.resolve() };
  return g[WRITE_QUEUE_KEY]!;
}

function mutate<T>(fn: (store: ProofStore) => T): Promise<T> {
  const queue = getWriteQueue();
  const run = queue.tail.then(async () => {
    const store = await readStore();
    const result = fn(store);
    await fs.mkdir(path.dirname(storeFile()), { recursive: true });
    await atomicWrite(storeFile(), JSON.stringify(store, null, 2), { mode: 0o600 });
    return result;
  });
  // The queue must survive a failed write, or every later save would reject too.
  queue.tail = run.catch(() => {});
  return run;
}

export async function listSessions(): Promise<ProofSession[]> {
  return (await readStore()).sessions;
}

export async function getSessionById(id: string): Promise<ProofSession | null> {
  return (await readStore()).sessions.find((s) => s.id === id) ?? null;
}

/**
 * Constant-time token comparison. With 192 random bits a timing attack is not
 * practical, but the link token is the client's only credential and the
 * comparison costs nothing to harden.
 */
function tokenMatches(stored: string, given: string): boolean {
  const a = Buffer.from(stored);
  const b = Buffer.from(given);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function findSessionByToken(token: string): Promise<ProofSession | null> {
  if (!isTokenShaped(token)) return null;
  return (await readStore()).sessions.find((s) => tokenMatches(s.token, token)) ?? null;
}

export class ProofError extends Error {
  constructor(
    public readonly code:
      | 'not-found'
      | 'expired'
      | 'submitted'
      | 'limit'
      | 'too-many'
      | 'empty'
      | 'invalid'
      | 'forbidden',
    message: string,
  ) {
    super(message);
  }
}

export async function createSession(input: SessionInput): Promise<ProofSession> {
  const passwordHash = input.password ? await generateScryptHash(input.password) : undefined;
  const isCollect = input.mode === 'collect';
  const reviewers = normalizeReviewers(input.reviewers);
  const contributorAlbums = normalizeContributorAlbums(
    input.albumId,
    input.contributorAlbums,
    undefined,
    isCollect,
  );
  const allowOpenGuests = isCollect
    ? input.allowOpenGuests !== false
    : Boolean(input.allowOpenGuests);
  const allowSubmit = isCollect ? false : input.allowSubmit;

  return mutate((store) => {
    if (store.sessions.length >= MAX_SESSIONS) {
      throw new ProofError('too-many', `At most ${MAX_SESSIONS} proofing links can exist.`);
    }
    const session: ProofSession = {
      id: crypto.randomBytes(8).toString('hex'),
      token: newToken(),
      clientName: input.clientName,
      ...(isCollect ? { mode: 'collect' as const } : {}),
      albumId: input.albumId,
      createdAt: new Date().toISOString(),
      ...(input.expiresOn ? { expiresOn: input.expiresOn } : {}),
      download: input.download,
      ...(input.downloadLimit ? { downloadLimit: input.downloadLimit } : {}),
      ...(typeof input.allowZoom === 'boolean' ? { allowZoom: input.allowZoom } : {}),
      downloadsUsed: 0,
      selection: [],
      ...(contributorAlbums ? { contributorAlbums } : {}),
      ...(reviewers ? { reviewers } : {}),
      ...(allowOpenGuests ? { allowOpenGuests: true } : {}),
      ...(allowSubmit === false ? { allowSubmit: false } : {}),
      ...(passwordHash ? { passwordHash } : {}),
      ...(input.clustering && input.clustering !== 'auto' ? { clustering: input.clustering } : {}),
    };
    store.sessions.push(session);
    return session;
  });
}

export async function updateSession(id: string, patch: SessionPatch): Promise<ProofSession> {
  const passwordHash =
    typeof patch.password === 'string' ? await generateScryptHash(patch.password) : undefined;

  return mutate((store) => {
    const session = store.sessions.find((s) => s.id === id);
    if (!session) throw new ProofError('not-found', 'No such proofing link.');

    if (patch.mode === 'collect') session.mode = 'collect';
    else if (patch.mode === 'proofing') delete session.mode;
    const isCollect = session.mode === 'collect';

    if (patch.clientName !== undefined) session.clientName = patch.clientName;
    if (patch.download !== undefined) session.download = patch.download;
    // `null` clears, `undefined` leaves alone.
    if (patch.expiresOn === null) delete session.expiresOn;
    else if (patch.expiresOn !== undefined) session.expiresOn = patch.expiresOn;
    if (patch.downloadLimit === null) delete session.downloadLimit;
    else if (patch.downloadLimit !== undefined) session.downloadLimit = patch.downloadLimit;
    if (patch.allowZoom !== undefined) session.allowZoom = patch.allowZoom;
    if (patch.reviewers === null) {
      delete session.reviewers;
    } else if (patch.reviewers !== undefined) {
      const normalized = normalizeReviewers(patch.reviewers);
      if (normalized) session.reviewers = normalized;
      else delete session.reviewers;
    }
    if (patch.allowOpenGuests === true) session.allowOpenGuests = true;
    else if (patch.allowOpenGuests === false) delete session.allowOpenGuests;
    if (isCollect && patch.allowSubmit === undefined) {
      session.allowSubmit = false;
    } else if (patch.allowSubmit === false) {
      session.allowSubmit = false;
    } else if (patch.allowSubmit === true) {
      delete session.allowSubmit;
    }
    if (patch.password === null) {
      delete session.passwordHash;
    } else if (passwordHash !== undefined) {
      session.passwordHash = passwordHash;
    }
    if (patch.clustering !== undefined) {
      if (patch.clustering === 'auto') delete session.clustering;
      else session.clustering = patch.clustering;
    }
    if (patch.contributorAlbums === null) {
      delete session.contributorAlbums;
    } else if (patch.contributorAlbums !== undefined) {
      const normalized = normalizeContributorAlbums(
        session.albumId,
        patch.contributorAlbums,
        session.contributorAlbums,
        isCollect,
      );
      if (normalized) session.contributorAlbums = normalized;
      else delete session.contributorAlbums;
    }
    if (patch.reopen) {
      delete session.submittedAt;
      session.revision = (session.revision ?? 0) + 1;
    }
    if (patch.resetDownloads) session.downloadsUsed = 0;
    return session;
  });
}

export async function deleteSession(id: string): Promise<void> {
  await mutate((store) => {
    const before = store.sessions.length;
    store.sessions = store.sessions.filter((s) => s.id !== id);
    if (store.sessions.length === before) {
      throw new ProofError('not-found', 'No such proofing link.');
    }
  });
}

/** Find the session for a token and refuse anything that may not change. */
function openSession(store: ProofStore, token: string): ProofSession {
  const session = isTokenShaped(token)
    ? store.sessions.find((s) => tokenMatches(s.token, token))
    : undefined;
  if (!session) throw new ProofError('not-found', 'No such proofing link.');
  if (isExpired(session)) throw new ProofError('expired', 'This proofing link has expired.');
  return session;
}

/**
 * Replace the client's selection. The caller has already checked that every ID
 * belongs to the session's album; this re-checks the session's own state inside
 * the write lock, so a save racing a submit cannot slip in after it.
 */
export async function saveSelection(token: string, assetIds: string[]): Promise<ProofSession> {
  return mutate((store) => {
    const session = openSession(store, token);
    if (session.submittedAt) {
      throw new ProofError('submitted', 'This selection has already been submitted.');
    }
    session.selection = Array.from(new Set(assetIds)).slice(0, MAX_SELECTION);
    session.updatedAt = new Date().toISOString();
    session.revision = (session.revision ?? 0) + 1;
    return session;
  });
}

export type ProofAssetPatchOp =
  | { op: 'toggleBookVote'; assetId: string; reviewer: string; value?: boolean }
  | { op: 'toggleNeedsEdit'; assetId: string; value?: boolean }
  | { op: 'addComment'; assetId: string; author: string; text: string }
  | { op: 'deleteComment'; assetId: string; commentId: string; author: string };

/**
 * Atomically update a single asset's proofing metadata inside the write lock.
 * Safe for concurrent curation by multiple reviewers.
 */
export async function patchProofAsset(token: string, op: ProofAssetPatchOp): Promise<ProofSession> {
  return mutate((store) => {
    const session = openSession(store, token);
    if (session.submittedAt) {
      throw new ProofError('submitted', 'This selection has already been submitted.');
    }

    switch (op.op) {
      case 'toggleBookVote': {
        const bookVotes = { ...(session.bookVotes ?? {}) };
        const voters = new Set(bookVotes[op.assetId] ?? []);
        const currentlyVoted = isCollaborative(session)
          ? voters.has(op.reviewer)
          : voters.has(op.reviewer) || session.selection.includes(op.assetId);
        const want = op.value !== undefined ? op.value : !currentlyVoted;
        if (want) {
          if (!voters.has(op.reviewer) && voters.size >= MAX_REVIEWERS) {
            throw new ProofError('limit', `At most ${MAX_REVIEWERS} voters per photo.`);
          }
          voters.add(op.reviewer);
        } else voters.delete(op.reviewer);

        if (voters.size > 0) {
          bookVotes[op.assetId] = Array.from(voters);
        } else {
          delete bookVotes[op.assetId];
        }

        if (Object.keys(bookVotes).length > 0) {
          session.bookVotes = bookVotes;
        } else {
          delete session.bookVotes;
        }

        if (isCollaborative(session)) {
          const votedIds = new Set(
            Object.entries(bookVotes)
              .filter(([, list]) => list.length > 0)
              .map(([id]) => id),
          );
          const next = session.selection.filter((id) => votedIds.has(id));
          const nextSet = new Set(next);
          for (const id of votedIds) {
            if (!nextSet.has(id)) {
              nextSet.add(id);
              next.push(id);
            }
          }
          session.selection = next.slice(0, MAX_SELECTION);
        } else {
          const next = new Set(session.selection);
          if (voters.size > 0) next.add(op.assetId);
          else next.delete(op.assetId);
          session.selection = Array.from(next).slice(0, MAX_SELECTION);
        }
        break;
      }

      case 'toggleNeedsEdit': {
        const set = new Set(session.needsEdit ?? []);
        const want = op.value !== undefined ? op.value : !set.has(op.assetId);
        if (want) {
          if (!set.has(op.assetId) && set.size >= MAX_SELECTION) {
            throw new ProofError('limit', `At most ${MAX_SELECTION} items can be flagged.`);
          }
          set.add(op.assetId);
        } else set.delete(op.assetId);
        if (set.size > 0) {
          session.needsEdit = Array.from(set);
        } else {
          delete session.needsEdit;
        }
        break;
      }

      case 'addComment': {
        const text = op.text.trim();
        if (!text || text.length > MAX_COMMENT_LENGTH) {
          throw new ProofError('invalid', `Comment must be 1–${MAX_COMMENT_LENGTH} characters.`);
        }
        const comments = { ...(session.comments ?? {}) };
        const list = [...(comments[op.assetId] ?? [])];
        if (list.length >= MAX_COMMENTS_PER_ASSET) {
          throw new ProofError('limit', `At most ${MAX_COMMENTS_PER_ASSET} comments per photo.`);
        }
        const totalComments = Object.values(comments).reduce((sum, items) => sum + items.length, 0);
        if (totalComments >= 500) {
          throw new ProofError('limit', 'At most 500 comments per proofing session.');
        }
        list.push({
          id: crypto.randomBytes(6).toString('hex'),
          author: op.author,
          text,
          createdAt: new Date().toISOString(),
        });
        comments[op.assetId] = list;
        session.comments = comments;
        break;
      }

      case 'deleteComment': {
        const comments = { ...(session.comments ?? {}) };
        const existing = comments[op.assetId];
        if (!existing || existing.length === 0) break;
        const next = existing.filter((c) => !(c.id === op.commentId && c.author === op.author));
        if (next.length === existing.length) break;
        if (next.length > 0) {
          comments[op.assetId] = next;
        } else {
          delete comments[op.assetId];
        }
        if (Object.keys(comments).length > 0) {
          session.comments = comments;
        } else {
          delete session.comments;
        }
        break;
      }
    }

    session.updatedAt = new Date().toISOString();
    session.revision = (session.revision ?? 0) + 1;
    return session;
  });
}

export interface ClientProofSnapshot {
  selection: string[];
  bookVotes: Record<string, string[]>;
  needsEdit: string[];
  comments: Record<string, ProofComment[]>;
  submitted: boolean;
  revision: number;
  updatedAt: string | null;
  uploadTargets: ProofClientUploadTarget[];
}

/**
 * Convert a session's internal asset-ID-keyed state into an opaque-token-keyed
 * snapshot for the browser, dropping any assets no longer in the album.
 */
export function buildClientProofSnapshot(
  session: ProofSession,
  albumAssets: readonly { id: string }[],
  encodeToken: (assetId: string) => string,
): ClientProofSnapshot {
  const tokenById = new Map<string, string>();
  for (const asset of albumAssets) {
    tokenById.set(asset.id, encodeToken(asset.id));
  }

  const selection: string[] = [];
  for (const id of session.selection) {
    const tok = tokenById.get(id);
    if (tok) selection.push(tok);
  }

  const bookVotes: Record<string, string[]> = {};
  if (session.bookVotes) {
    for (const [id, voters] of Object.entries(session.bookVotes)) {
      const tok = tokenById.get(id);
      if (tok && voters.length > 0) {
        bookVotes[tok] = [...voters];
      }
    }
  }

  const needsEdit: string[] = [];
  for (const id of session.needsEdit ?? []) {
    const tok = tokenById.get(id);
    if (tok) needsEdit.push(tok);
  }

  const comments: Record<string, ProofComment[]> = {};
  if (session.comments) {
    for (const [id, list] of Object.entries(session.comments)) {
      const tok = tokenById.get(id);
      if (tok && list.length > 0) {
        comments[tok] = list.map((c) => ({ ...c }));
      }
    }
  }

  return {
    selection,
    bookVotes,
    needsEdit,
    comments,
    submitted: Boolean(session.submittedAt),
    revision: session.revision ?? 0,
    updatedAt: session.updatedAt ?? null,
    uploadTargets: uploadTargetsForSession(session).map((entry) => ({
      id: encodeToken(entry.albumId),
      label: entry.label,
    })),
  };
}

/**
 * Record the guest name that uploaded an asset into a shared contributor album.
 * Stored inside the session write lock so concurrent wedding uploads never clobber.
 */
export async function recordUploadedAsset(
  token: string,
  assetId: string,
  uploaderName = '',
): Promise<void> {
  const cleanName = uploaderName.trim().slice(0, 40);
  if (!assetId) return;
  await mutate((store) => {
    const session = openSession(store, token);
    if (session.submittedAt) return;
    let changed = false;
    const now = new Date().toISOString();
    const uploadedAt = { ...(session.uploadedAt ?? {}) };
    if (!Object.hasOwn(uploadedAt, assetId) && Object.keys(uploadedAt).length < MAX_UPLOADED_BY) {
      uploadedAt[assetId] = now;
      session.uploadedAt = uploadedAt;
      changed = true;
    }
    if (cleanName) {
      const uploadedBy = { ...(session.uploadedBy ?? {}) };
      // Never overwrite existing attribution (prevents duplicate re-uploads from hijacking credit).
      if (!Object.hasOwn(uploadedBy, assetId) && Object.keys(uploadedBy).length < MAX_UPLOADED_BY) {
        uploadedBy[assetId] = cleanName;
        session.uploadedBy = uploadedBy;
        changed = true;
      }
    }
    if (changed) {
      session.updatedAt = now;
      session.revision = (session.revision ?? 0) + 1;
    }
  });
}

/**
 * Lock the selection. Returns the session and whether this call was the one
 * that submitted it, so a double click notifies the photographer only once.
 */
export async function submitSelection(
  token: string,
): Promise<{ session: ProofSession; firstSubmit: boolean }> {
  return mutate((store) => {
    const session = openSession(store, token);
    if (!isSubmitAllowed(session)) {
      throw new ProofError('forbidden', 'Submitting is disabled for this session.');
    }
    if (session.submittedAt) return { session, firstSubmit: false };
    // Checked here, under the write lock: a save of an empty selection racing
    // the submit would otherwise lock nothing and still fire the webhook.
    if (session.selection.length === 0) throw new ProofError('empty', 'Nothing selected.');
    session.submittedAt = new Date().toISOString();
    session.revision = (session.revision ?? 0) + 1;
    return { session, firstSubmit: true };
  });
}

/** Count one ZIP download against the link's limit, refusing past it. */
export async function claimDownload(
  token: string,
  scope: 'selection' | 'album' = 'selection',
): Promise<ProofSession> {
  return mutate((store) => {
    const session = openSession(store, token);
    // Re-checked under the lock: the admin may have narrowed the link since
    // the request read its snapshot.
    if (session.download === 'none' || (scope === 'album' && session.download !== 'album')) {
      throw new ProofError('not-found', 'This proofing link offers no downloads.');
    }
    if (session.downloadLimit !== undefined && session.downloadsUsed >= session.downloadLimit) {
      throw new ProofError('limit', 'The download limit for this link has been reached.');
    }
    session.downloadsUsed += 1;
    return session;
  });
}
