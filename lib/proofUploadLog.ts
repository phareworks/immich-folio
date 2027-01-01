/**
 * Process-wide in-memory upload error log and counters for guest/proofing uploads.
 *
 * Uses `globalThis` via `Symbol.for(...)` (matching `lib/rate-limit.ts` and
 * `lib/publishedAssets.ts`) so all Next.js server route chunks share one store.
 * Every failure is also emitted as a single sanitized line to stdout/stderr
 * so Docker container logs retain a full history across restarts.
 *
 * Security: never stores share tokens, Immich share keys/slugs, API keys,
 * cookies, or raw client IPs.
 */

export type ProofUploadLogStage =
  | 'access'
  | 'rate-limit'
  | 'slot-limit'
  | 'parse'
  | 'validate'
  | 'immich-upload'
  | 'immich-verify'
  | 'immich-link'
  | 'server'
  | 'client';

export interface ProofUploadLogEntry {
  id: string;
  timestamp: string;
  source: 'server' | 'client';
  stage: ProofUploadLogStage;
  statusCode: number;
  message: string;
  sessionId?: string;
  sessionLabel?: string;
  uploader?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  upstreamStatus?: number;
  upstreamDetail?: string;
  attempts?: number;
  userAgent?: string;
}

export interface ProofUploadLogSnapshot {
  counts: {
    succeeded: number;
    duplicates: number;
    failed: number;
  };
  recentErrors: ProofUploadLogEntry[];
}

const MAX_LOG_ENTRIES = 50;
const STORE_KEY = Symbol.for('immich-folio.proof-upload-log.v1');

interface ProofUploadLogState {
  seq: number;
  counts: {
    succeeded: number;
    duplicates: number;
    failed: number;
  };
  recentErrors: ProofUploadLogEntry[];
}

function getState(): ProofUploadLogState {
  const g = globalThis as unknown as Record<symbol, ProofUploadLogState | undefined>;
  g[STORE_KEY] ??= {
    seq: 0,
    counts: { succeeded: 0, duplicates: 0, failed: 0 },
    recentErrors: [],
  };
  return g[STORE_KEY]!;
}

const ANSI_ESCAPE_RE = /\u001b\[[0-9;]*[A-Za-z]/g;
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;
const CREDENTIAL_PARAM_RE = /([?&](?:key|slug)=)[^&\s]+/gi;

function sanitizeLogString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value
    .replace(ANSI_ESCAPE_RE, '')
    .replace(CONTROL_CHARS_RE, ' ')
    .replace(CREDENTIAL_PARAM_RE, '$1[redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, maxLen);
}

function sanitizeFileName(value: unknown): string | undefined {
  const cleaned = sanitizeLogString(value, 240);
  if (!cleaned) return undefined;
  const normalized = cleaned.replace(/\\/g, '/');
  const base = normalized.slice(normalized.lastIndexOf('/') + 1).trim();
  if (!base) return undefined;
  return base.slice(0, 120);
}

function sanitizeNonNegativeInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return Math.floor(value);
}

function formatConsoleLine(entry: ProofUploadLogEntry): string {
  const parts = [
    '[ProofUpload] FAIL',
    `source=${entry.source}`,
    `stage=${entry.stage}`,
    `status=${entry.statusCode}`,
  ];
  if (entry.upstreamStatus !== undefined) parts.push(`upstream=${entry.upstreamStatus}`);
  if (entry.attempts !== undefined) parts.push(`attempts=${entry.attempts}`);
  if (entry.sessionId) parts.push(`session=${entry.sessionId}`);
  if (entry.fileName) parts.push(`file=${JSON.stringify(entry.fileName)}`);
  if (entry.fileSize !== undefined) parts.push(`size=${entry.fileSize}`);
  if (entry.fileType) parts.push(`type=${JSON.stringify(entry.fileType)}`);
  if (entry.uploader) parts.push(`uploader=${JSON.stringify(entry.uploader)}`);
  parts.push(`msg=${JSON.stringify(entry.message)}`);
  if (entry.upstreamDetail) parts.push(`detail=${JSON.stringify(entry.upstreamDetail)}`);
  return parts.join(' ');
}

export function recordProofUploadSuccess(status: 'created' | 'duplicate'): void {
  const state = getState();
  if (status === 'duplicate') {
    state.counts.duplicates += 1;
  } else {
    state.counts.succeeded += 1;
  }
}

export function recordProofUploadError(
  input: Omit<ProofUploadLogEntry, 'id' | 'timestamp'>,
): ProofUploadLogEntry {
  const state = getState();
  state.seq += 1;

  const entry: ProofUploadLogEntry = {
    id: `pu-${Date.now()}-${state.seq}`,
    timestamp: new Date().toISOString(),
    source: input.source === 'client' ? 'client' : 'server',
    stage: input.stage,
    statusCode:
      Number.isInteger(input.statusCode) && input.statusCode >= 0 && input.statusCode <= 599
        ? input.statusCode
        : 0,
    message: sanitizeLogString(input.message, 240) ?? 'Upload failed',
  };

  const sessionId = sanitizeLogString(input.sessionId, 64);
  if (sessionId) entry.sessionId = sessionId;

  const sessionLabel = sanitizeLogString(input.sessionLabel, 80);
  if (sessionLabel) entry.sessionLabel = sessionLabel;

  const uploader = sanitizeLogString(input.uploader, 40);
  if (uploader) entry.uploader = uploader;

  const fileName = sanitizeFileName(input.fileName);
  if (fileName) entry.fileName = fileName;

  const fileSize = sanitizeNonNegativeInt(input.fileSize);
  if (fileSize !== undefined) entry.fileSize = fileSize;

  const fileType = sanitizeLogString(input.fileType, 80);
  if (fileType) entry.fileType = fileType;

  if (
    typeof input.upstreamStatus === 'number' &&
    Number.isInteger(input.upstreamStatus) &&
    input.upstreamStatus >= 100 &&
    input.upstreamStatus <= 599
  ) {
    entry.upstreamStatus = input.upstreamStatus;
  }

  const upstreamDetail = sanitizeLogString(input.upstreamDetail, 200);
  if (upstreamDetail) entry.upstreamDetail = upstreamDetail;

  if (
    typeof input.attempts === 'number' &&
    Number.isInteger(input.attempts) &&
    input.attempts >= 1 &&
    input.attempts <= 100
  ) {
    entry.attempts = input.attempts;
  }

  const userAgent = sanitizeLogString(input.userAgent, 160);
  if (userAgent) entry.userAgent = userAgent;

  state.counts.failed += 1;
  state.recentErrors.unshift(entry);
  if (state.recentErrors.length > MAX_LOG_ENTRIES) {
    state.recentErrors.length = MAX_LOG_ENTRIES;
  }

  const line = formatConsoleLine(entry);
  if (entry.statusCode >= 500 || entry.stage === 'server') {
    console.error(line);
  } else {
    console.warn(line);
  }

  return { ...entry };
}

export function getProofUploadLogSnapshot(): ProofUploadLogSnapshot {
  const state = getState();
  return {
    counts: { ...state.counts },
    recentErrors: state.recentErrors.map((entry) => ({ ...entry })),
  };
}

export function clearProofUploadLog(): void {
  const state = getState();
  state.counts.succeeded = 0;
  state.counts.duplicates = 0;
  state.counts.failed = 0;
  state.recentErrors.length = 0;
}
