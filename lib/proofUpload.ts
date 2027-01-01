/**
 * Server-only Immich Shared-Link upload helper for collaborative proofing.
 *
 * Keeps IMMICH_API_KEY strictly read-only and never modifies the photographer's
 * primary album: all uploads authenticate exclusively with a scoped Immich
 * shared-link `key` or `slug` (`allowUpload: true`) pointing at a dedicated
 * contributor album.
 */

import { getConfig } from './config';
import { isDemoMode } from './demoData';
import { safeDownloadName } from './downloadName';
import type { ProofUploadLogStage } from './proofUploadLog';
import { isUuid } from './uuid';

export const MAX_PROOF_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB per file

const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{3,128}$/;
const BARE_SHARE_KEY_RE = /^[A-Za-z0-9_-]{12,128}$/;

const ALLOWED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.heic',
  '.heif',
  '.avif',
  '.gif',
  '.tif',
  '.tiff',
  '.dng',
  '.mp4',
  '.mov',
  '.m4v',
  '.webm',
]);

export type ShareCredential = { kind: 'key' | 'slug'; value: string };

export interface ResolvedShareAlbum {
  albumId: string;
  albumName: string;
  allowUpload: boolean;
  shareKey?: string;
  shareSlug?: string;
}

/** Public-safe metadata for an upload-enabled Immich shared album detected via API key. */
export interface ImmichUploadableSharedAlbum {
  shareId: string;
  albumId: string;
  albumName: string;
  expiresAt: string | null;
}

export interface ShareUploadResult {
  assetId: string;
  status: 'created' | 'duplicate';
}

export interface ProofUploadErrorMeta {
  stage?: ProofUploadLogStage;
  upstreamStatus?: number;
  upstreamDetail?: string;
}

export class ProofUploadError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly meta?: ProofUploadErrorMeta,
  ) {
    super(message);
    this.name = 'ProofUploadError';
  }
}

async function readImmichErrorDetail(res: Response): Promise<string | undefined> {
  const raw = await res.text().catch(() => '');
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = JSON.parse(trimmed) as { message?: unknown; error?: unknown };
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim().slice(0, 200);
    }
    if (Array.isArray(parsed.message) && parsed.message.length > 0) {
      return parsed.message.map(String).join('; ').trim().slice(0, 200);
    }
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim().slice(0, 200);
    }
  } catch {
    // Plain text error body.
  }
  return trimmed.slice(0, 200);
}

/**
 * Parse a user-supplied Immich shared link URL (e.g. `https://immich.../share/<key>`
 * or `/s/<slug>`) or bare share key into `{ kind, value }`.
 */
export function parseImmichShareInput(raw: string): ShareCredential | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return null;

  if (trimmed.includes('://') || trimmed.startsWith('/')) {
    try {
      const url = trimmed.startsWith('/') ? new URL(trimmed, 'http://localhost') : new URL(trimmed);

      const queryKey = url.searchParams.get('key');
      if (queryKey && SHARE_TOKEN_RE.test(queryKey)) {
        return { kind: 'key', value: queryKey };
      }
      const querySlug = url.searchParams.get('slug');
      if (querySlug && SHARE_TOKEN_RE.test(querySlug)) {
        return { kind: 'slug', value: querySlug };
      }

      const parts = url.pathname.split('/').filter(Boolean);
      const shareIdx = parts.findIndex((seg) => seg === 'share');
      if (shareIdx >= 0 && parts[shareIdx + 1] && SHARE_TOKEN_RE.test(parts[shareIdx + 1])) {
        return { kind: 'key', value: parts[shareIdx + 1] };
      }
      const slugIdx = parts.findIndex((seg) => seg === 's');
      if (slugIdx >= 0 && parts[slugIdx + 1] && SHARE_TOKEN_RE.test(parts[slugIdx + 1])) {
        return { kind: 'slug', value: parts[slugIdx + 1] };
      }
      return null;
    } catch {
      return null;
    }
  }

  if (BARE_SHARE_KEY_RE.test(trimmed)) {
    return { kind: 'key', value: trimmed };
  }
  return null;
}

/**
 * Validate file size and photo/video type before forwarding to Immich.
 * Note: mobile Safari frequently leaves `mimeType` blank on `.heic` files,
 * so extension checks are essential alongside safe MIME checks.
 */
export function isAllowedUploadFile(filename: string, mimeType: string, size: number): boolean {
  if (!Number.isFinite(size) || size <= 0 || size > MAX_PROOF_UPLOAD_BYTES) return false;
  const mime = mimeType.trim().toLowerCase();
  if (mime) {
    if (mime.includes('svg') || mime.includes('xml') || mime.includes('html')) return false;
    if (
      !mime.startsWith('image/') &&
      !mime.startsWith('video/') &&
      mime !== 'application/octet-stream'
    ) {
      return false;
    }
  }

  const dot = filename.lastIndexOf('.');
  const ext = dot >= 0 ? filename.slice(dot).toLowerCase() : '';
  if (ext && ext.length > 1) return ALLOWED_EXTENSIONS.has(ext);

  return mime.startsWith('image/') || mime.startsWith('video/');
}

function shareQueryString(cred: ShareCredential): string {
  return `${cred.kind}=${encodeURIComponent(cred.value)}`;
}

function immichApiBase(): string {
  const apiUrl = getConfig().immich.apiUrl;
  if (!apiUrl) {
    throw new ProofUploadError(503, 'Immich API URL is not configured.');
  }
  return apiUrl;
}

interface ImmichSharedLinkMeResponse {
  type?: string;
  allowUpload?: boolean;
  album?: {
    id?: string;
    albumName?: string;
  } | null;
}

/**
 * Resolve an Immich shared link via `/shared-links/me` without sending the
 * global `x-api-key`, and verify it points to an album with uploads enabled.
 */
export async function resolveImmichShareLink(
  cred: ShareCredential,
  fetchFn: typeof fetch = fetch,
): Promise<ResolvedShareAlbum> {
  const base = immichApiBase();
  const url = `${base}/shared-links/me?${shareQueryString(cred)}`;

  let res: Response;
  try {
    res = await fetchFn(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new ProofUploadError(
      502,
      `Could not reach Immich to verify shared link: ${(err as Error).message}`,
    );
  }

  if (res.status === 401 || res.status === 403 || res.status === 404) {
    throw new ProofUploadError(400, 'Immich rejected that shared link or it is password-locked.');
  }
  if (!res.ok) {
    throw new ProofUploadError(502, `Immich returned HTTP ${res.status} for shared link.`);
  }

  const data = (await res.json()) as ImmichSharedLinkMeResponse;
  if (data.type !== 'ALBUM' || !data.album?.id || !isUuid(data.album.id)) {
    throw new ProofUploadError(400, 'Shared link must point to a specific Immich album.');
  }
  if (data.allowUpload !== true) {
    throw new ProofUploadError(
      400,
      'Uploads are disabled on that Immich shared link. Enable "Allow upload" in Immich first.',
    );
  }

  return {
    albumId: data.album.id,
    albumName: data.album.albumName?.trim() || 'Shared Album',
    allowUpload: true,
    ...(cred.kind === 'key' ? { shareKey: cred.value } : { shareSlug: cred.value }),
  };
}

interface ImmichSharedLinkListEntry {
  id?: string;
  type?: string;
  key?: string;
  slug?: string | null;
  password?: string | null;
  allowUpload?: boolean;
  expiresAt?: string | null;
  album?: {
    id?: string;
    albumName?: string;
  } | null;
}

function isUnexpired(expiresAt: string | null | undefined, nowMs: number): boolean {
  if (!expiresAt) return true;
  const parsed = Date.parse(expiresAt);
  return !Number.isFinite(parsed) || parsed > nowMs;
}

/**
 * List Immich shared links pointing to an album with `allowUpload: true`
 * (excluding expired or password-locked links). Returns `[]` silently when
 * demo mode is active or the API key lacks `sharedLink.read` permission.
 */
export async function listImmichUploadSharedAlbums(
  fetchFn: typeof fetch = fetch,
): Promise<ImmichUploadableSharedAlbum[]> {
  if (isDemoMode()) return [];
  const { apiUrl, apiKey } = getConfig().immich;
  if (!apiUrl || !apiKey) return [];

  let res: Response;
  try {
    res = await fetchFn(`${apiUrl}/shared-links`, {
      method: 'GET',
      headers: { Accept: 'application/json', 'x-api-key': apiKey },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return [];
  }
  if (!res.ok) return [];

  const data = (await res.json().catch(() => null)) as unknown;
  if (!Array.isArray(data)) return [];

  const nowMs = Date.now();
  const seenAlbums = new Set<string>();
  const out: ImmichUploadableSharedAlbum[] = [];

  for (const raw of data as ImmichSharedLinkListEntry[]) {
    if (
      raw?.type !== 'ALBUM' ||
      raw.allowUpload !== true ||
      typeof raw.id !== 'string' ||
      !raw.id.trim() ||
      !raw.album?.id ||
      !isUuid(raw.album.id) ||
      Boolean(raw.password) ||
      !isUnexpired(raw.expiresAt, nowMs) ||
      !(raw.key || raw.slug) ||
      seenAlbums.has(raw.album.id)
    ) {
      continue;
    }
    seenAlbums.add(raw.album.id);
    out.push({
      shareId: raw.id,
      albumId: raw.album.id,
      albumName: raw.album.albumName?.trim() || 'Shared Album',
      expiresAt: raw.expiresAt ?? null,
    });
  }

  return out.sort((a, b) => a.albumName.localeCompare(b.albumName));
}

/**
 * Resolve one Immich upload-enabled shared album by its Immich shared-link ID,
 * returning the scoped `key`/`slug` credential for server-side storage only.
 */
export async function resolveImmichShareById(
  shareId: string,
  fetchFn: typeof fetch = fetch,
): Promise<ResolvedShareAlbum> {
  if (isDemoMode()) {
    throw new ProofUploadError(400, 'Immich shared links are unavailable in demo mode.');
  }
  const { apiUrl, apiKey } = getConfig().immich;
  if (!apiUrl || !apiKey) {
    throw new ProofUploadError(503, 'Immich API credentials are not configured.');
  }

  let res: Response;
  try {
    res = await fetchFn(`${apiUrl}/shared-links`, {
      method: 'GET',
      headers: { Accept: 'application/json', 'x-api-key': apiKey },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    throw new ProofUploadError(
      502,
      `Could not reach Immich to list shared links: ${(err as Error).message}`,
    );
  }
  if (!res.ok) {
    throw new ProofUploadError(502, `Immich returned HTTP ${res.status} for shared links.`);
  }

  const data = (await res.json().catch(() => null)) as unknown;
  const entry = Array.isArray(data)
    ? (data as ImmichSharedLinkListEntry[]).find((item) => item?.id === shareId)
    : undefined;
  if (!entry) {
    throw new ProofUploadError(404, 'That Immich shared link no longer exists.');
  }
  if (entry.type !== 'ALBUM' || !entry.album?.id || !isUuid(entry.album.id)) {
    throw new ProofUploadError(400, 'Shared link must point to a specific Immich album.');
  }
  if (entry.allowUpload !== true) {
    throw new ProofUploadError(
      400,
      'Uploads are disabled on that Immich shared link. Enable "Allow upload" in Immich first.',
    );
  }
  if (entry.password) {
    throw new ProofUploadError(400, 'Password-protected shared links cannot be used for uploads.');
  }
  if (!isUnexpired(entry.expiresAt, Date.now())) {
    throw new ProofUploadError(400, 'That Immich shared link has expired.');
  }
  const shareSlug = typeof entry.slug === 'string' && entry.slug.trim() ? entry.slug.trim() : '';
  const shareKey = typeof entry.key === 'string' && entry.key.trim() ? entry.key.trim() : '';
  if (!shareSlug && !shareKey) {
    throw new ProofUploadError(400, 'That Immich shared link has no usable key or slug.');
  }

  return {
    albumId: entry.album.id,
    albumName: entry.album.albumName?.trim() || 'Shared Album',
    allowUpload: true,
    ...(shareSlug ? { shareSlug } : { shareKey }),
  };
}

interface ImmichUploadResponse {
  id?: string;
  status?: string;
}

/**
 * Proxy one photo/video into an Immich album using ONLY the scoped shared-link
 * credential (`?key=` or `?slug=`), never passing `x-api-key`.
 */
export async function uploadFileViaShareLink(
  options: {
    shareKey?: string;
    shareSlug?: string;
    albumId: string;
    file: File;
    reviewer: string;
    sessionId: string;
    lastModified?: number;
  },
  fetchFn: typeof fetch = fetch,
): Promise<ShareUploadResult> {
  const cred: ShareCredential | null = options.shareKey
    ? { kind: 'key', value: options.shareKey }
    : options.shareSlug
      ? { kind: 'slug', value: options.shareSlug }
      : null;

  if (!cred) {
    throw new ProofUploadError(403, 'Upload link credentials are not configured for this album.', {
      stage: 'validate',
    });
  }

  const filename = options.file.name || 'photo.jpg';
  if (!isAllowedUploadFile(filename, options.file.type || '', options.file.size)) {
    throw new ProofUploadError(
      options.file.size > MAX_PROOF_UPLOAD_BYTES ? 413 : 400,
      'Unsupported file type or file exceeds 100 MB limit.',
      { stage: 'validate' },
    );
  }
  const safeFilename = safeDownloadName(filename, 'photo.jpg');

  const base = immichApiBase();
  const qs = shareQueryString(cred);
  const MAX_VALID_MS = 8.64e15;
  const isValidMs = (v: number | undefined): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX_VALID_MS;
  const mtimeMs = isValidMs(options.lastModified)
    ? options.lastModified
    : isValidMs(options.file.lastModified)
      ? options.file.lastModified
      : Date.now();
  const isoTime = new Date(mtimeMs).toISOString();

  const form = new FormData();
  form.set('assetData', options.file, safeFilename);
  form.set('fileCreatedAt', isoTime);
  form.set('fileModifiedAt', isoTime);

  let uploadRes: Response;
  try {
    uploadRes = await fetchFn(`${base}/assets?${qs}`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
  } catch (err) {
    throw new ProofUploadError(502, 'Immich upload failed.', {
      stage: 'immich-upload',
      upstreamDetail: err instanceof Error ? err.message : String(err),
    });
  }

  if (uploadRes.status === 401 || uploadRes.status === 403) {
    const upstreamDetail = await readImmichErrorDetail(uploadRes);
    throw new ProofUploadError(403, 'Immich rejected the upload link for this album.', {
      stage: 'immich-upload',
      upstreamStatus: uploadRes.status,
      upstreamDetail,
    });
  }
  if (!uploadRes.ok) {
    const upstreamDetail = await readImmichErrorDetail(uploadRes);
    throw new ProofUploadError(502, `Immich upload failed with HTTP ${uploadRes.status}.`, {
      stage: 'immich-upload',
      upstreamStatus: uploadRes.status,
      upstreamDetail,
    });
  }

  const uploaded = (await uploadRes.json()) as ImmichUploadResponse;
  if (!uploaded.id || !isUuid(uploaded.id)) {
    throw new ProofUploadError(502, 'Immich returned an invalid asset ID.', {
      stage: 'immich-upload',
      upstreamStatus: uploadRes.status,
    });
  }
  const status: 'created' | 'duplicate' = uploaded.status === 'duplicate' ? 'duplicate' : 'created';

  // Modern Immich auto-links both created and duplicate assets inside POST /assets?key=...
  // while PUT /albums/:id/assets rejects shared-link auth with 403 (no sharedLink: true).
  // Verify membership via GET /assets/:id?key=... first (supports sharedLink: true).
  let verifiedInShare = false;
  try {
    const verifyRes = await fetchFn(`${base}/assets/${encodeURIComponent(uploaded.id)}?${qs}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    verifiedInShare = verifyRes.ok;
  } catch {
    verifiedInShare = false;
  }

  if (verifiedInShare) {
    return { assetId: uploaded.id, status };
  }

  // Fallback for older Immich versions where POST /assets did not auto-link into the album.
  try {
    const albumRes = await fetchFn(
      `${base}/albums/${encodeURIComponent(options.albumId)}/assets?${qs}`,
      {
        method: 'PUT',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ids: [uploaded.id] }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (
      !albumRes.ok &&
      (status === 'duplicate' || (albumRes.status !== 401 && albumRes.status !== 403))
    ) {
      const upstreamDetail = await readImmichErrorDetail(albumRes);
      const statusCode = albumRes.status === 401 || albumRes.status === 403 ? 403 : 502;
      throw new ProofUploadError(
        statusCode,
        `Could not link uploaded photo to contributor album (HTTP ${albumRes.status}).`,
        {
          stage: 'immich-link',
          upstreamStatus: albumRes.status,
          upstreamDetail,
        },
      );
    }
  } catch (err) {
    if (err instanceof ProofUploadError) throw err;
    throw new ProofUploadError(502, 'Could not link uploaded photo to contributor album.', {
      stage: 'immich-link',
      upstreamDetail: err instanceof Error ? err.message : String(err),
    });
  }

  return { assetId: uploaded.id, status };
}
