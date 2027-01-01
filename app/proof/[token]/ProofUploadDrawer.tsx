'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDictionary } from '@/components/I18nProvider';
import { IconCheck, IconClock, IconUpload, IconX } from '@/components/Icons';
import { useModalDialog } from '@/hooks/useModalDialog';
import type { ProofClientUploadTarget, ProofSessionMode } from '@/lib/proofSessions';

export interface ProofUploadSummary {
  created: number;
  duplicate: number;
  targetLabel: string;
  needsRefresh?: boolean;
}

interface QueuedUpload {
  id: string;
  file: File;
  status: 'pending' | 'uploading' | 'created' | 'duplicate' | 'error';
  error?: string;
}

interface RecentThumb {
  id: string;
  name: string;
  url: string;
}

const MAX_CONCURRENCY = 2;
const MAX_429_RETRIES = 4;
const MAX_TRANSIENT_RETRIES = 3;
const MAX_RECENT_THUMBS = 6;
const UPLOADER_STORAGE_KEY = 'immich-folio:proof-uploader-name';

function isTransientNetworkError(err: unknown): boolean {
  if (!err || (err as Error).name === 'AbortError') return false;
  if (err instanceof TypeError) return true;
  const msg = (err as Error).message ?? '';
  return /load failed|failed to fetch|network/i.test(msg);
}

function isTransientStatus(status: number): boolean {
  return status === 408 || status === 502 || status === 503 || status === 504;
}

function transientDelayMs(attempt: number): number {
  return Math.min(8_000, 1200 * attempt + Math.floor(Math.random() * 400));
}

function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function retryDelayMs(res: Response, attempt: number): number {
  const raw = res.headers.get('retry-after');
  if (raw !== null) {
    const secs = Number.parseFloat(raw);
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.min(15_000, Math.round(secs * 1000));
    }
  }
  return Math.min(15_000, 2000 * attempt + Math.floor(Math.random() * 800));
}

export function ProofUploadDrawer({
  open,
  onClose,
  token,
  uploadTargets,
  activeReviewer,
  allowOpenGuests = false,
  mode = 'proofing',
  onBatchComplete,
  onUploadedAny,
}: {
  open: boolean;
  onClose: () => void;
  token: string;
  uploadTargets: ProofClientUploadTarget[];
  activeReviewer: string;
  allowOpenGuests?: boolean;
  mode?: ProofSessionMode;
  onBatchComplete?: (summary: ProofUploadSummary) => void;
  onUploadedAny: (summary: ProofUploadSummary) => void;
}) {
  const t = useDictionary();
  const p = t.proofSession;

  const defaultTargetId = useMemo(() => {
    const rev = activeReviewer.trim().toLowerCase();
    const matched = uploadTargets.find((u) => u.label.trim().toLowerCase() === rev);
    return matched?.id ?? uploadTargets[0]?.id ?? '';
  }, [uploadTargets, activeReviewer]);

  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [uploaderName, setUploaderName] = useState<string>(() => {
    const initial = activeReviewer.trim();
    if (initial) return initial;
    if (typeof window !== 'undefined') {
      try {
        return window.sessionStorage.getItem(UPLOADER_STORAGE_KEY) ?? '';
      } catch {
        return '';
      }
    }
    return '';
  });
  const [queue, setQueue] = useState<QueuedUpload[]>([]);
  const [recentThumbs, setRecentThumbs] = useState<RecentThumb[]>([]);
  const [running, setRunning] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cancelRef = useRef(false);
  const abortControllersRef = useRef<Set<AbortController>>(new Set());
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const uploadedSummaryRef = useRef<ProofUploadSummary>({
    created: 0,
    duplicate: 0,
    targetLabel: '',
  });
  const lastRefreshedTotalRef = useRef(0);

  const revokeAllObjectUrls = useCallback(() => {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      for (const url of objectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
    }
    objectUrlsRef.current.clear();
  }, []);

  useEffect(() => {
    return () => revokeAllObjectUrls();
  }, [revokeAllObjectUrls]);

  const recordRecentThumb = useCallback((id: string, file: File) => {
    if (
      !file.type.startsWith('image/') ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      return;
    }
    const url = URL.createObjectURL(file);
    objectUrlsRef.current.add(url);
    setRecentThumbs((prev) => {
      const next = [...prev.filter((item) => item.id !== id), { id, name: file.name, url }];
      if (next.length > MAX_RECENT_THUMBS) {
        const evicted = next.slice(0, next.length - MAX_RECENT_THUMBS);
        for (const item of evicted) {
          objectUrlsRef.current.delete(item.url);
          if (typeof URL.revokeObjectURL === 'function') {
            URL.revokeObjectURL(item.url);
          }
        }
        return next.slice(next.length - MAX_RECENT_THUMBS);
      }
      return next;
    });
  }, []);

  const effectiveTargetId = useMemo(() => {
    if (selectedTargetId && uploadTargets.some((u) => u.id === selectedTargetId)) {
      return selectedTargetId;
    }
    return defaultTargetId;
  }, [selectedTargetId, uploadTargets, defaultTargetId]);

  const stats = useMemo(() => {
    let created = 0;
    let duplicate = 0;
    let failed = 0;
    let pending = 0;
    let uploading = 0;
    for (const item of queue) {
      if (item.status === 'created') created += 1;
      else if (item.status === 'duplicate') duplicate += 1;
      else if (item.status === 'error') failed += 1;
      else if (item.status === 'uploading') uploading += 1;
      else pending += 1;
    }
    const processed = created + duplicate + failed;
    return { created, duplicate, failed, pending, uploading, processed, total: queue.length };
  }, [queue]);

  const runItems = useCallback(
    async (items: QueuedUpload[], chosenTargetId: string) => {
      if (items.length === 0 || !chosenTargetId) return;
      cancelRef.current = false;
      setRunning(true);

      let cursor = 0;
      let batchCreated = 0;
      let batchDuplicate = 0;
      const uploadUrl = `/api/proof/${encodeURIComponent(token)}/upload`;
      const trimmedUploader = uploaderName.trim().slice(0, 40);
      const targetLabel =
        trimmedUploader || (uploadTargets.find((u) => u.id === chosenTargetId)?.label ?? '');

      const worker = async () => {
        while (!cancelRef.current) {
          const idx = cursor;
          cursor += 1;
          if (idx >= items.length) break;
          const entry = items[idx];

          setQueue((prev) =>
            prev.map((q) =>
              q.id === entry.id ? { ...q, status: 'uploading', error: undefined } : q,
            ),
          );

          const ac = new AbortController();
          abortControllersRef.current.add(ac);
          let totalAttempts = 0;
          let lastStatus = 0;
          let serverReported = false;

          try {
            let res: Response | null = null;
            let rateLimitAttempts = 0;
            let transientAttempts = 0;
            while (true) {
              const form = new FormData();
              form.set('file', entry.file, entry.file.name);
              form.set('targetId', chosenTargetId);
              if (trimmedUploader) {
                form.set('uploaderName', trimmedUploader);
              }
              if (Number.isFinite(entry.file.lastModified) && entry.file.lastModified > 0) {
                form.set('lastModified', String(entry.file.lastModified));
              }

              totalAttempts += 1;
              try {
                res = await fetch(uploadUrl, {
                  method: 'POST',
                  body: form,
                  signal: ac.signal,
                });
              } catch (fetchErr) {
                if (
                  isTransientNetworkError(fetchErr) &&
                  transientAttempts < MAX_TRANSIENT_RETRIES
                ) {
                  transientAttempts += 1;
                  await sleepWithSignal(transientDelayMs(transientAttempts), ac.signal);
                  continue;
                }
                throw fetchErr;
              }

              lastStatus = res.status;
              if (res.status === 429 && rateLimitAttempts < MAX_429_RETRIES) {
                rateLimitAttempts += 1;
                await sleepWithSignal(retryDelayMs(res, rateLimitAttempts), ac.signal);
                continue;
              }
              if (isTransientStatus(res.status) && transientAttempts < MAX_TRANSIENT_RETRIES) {
                transientAttempts += 1;
                await sleepWithSignal(transientDelayMs(transientAttempts), ac.signal);
                continue;
              }
              break;
            }

            if (!res) throw new Error(p.uploadStatusFailed);
            const data = (await res.json().catch(() => ({}))) as {
              error?: string;
              status?: 'created' | 'duplicate';
            };
            if (!res.ok) {
              serverReported = typeof data.error === 'string' && data.error.length > 0;
              throw new Error(data.error || `HTTP ${res.status}`);
            }

            const nextStatus = data.status === 'duplicate' ? 'duplicate' : 'created';
            if (nextStatus === 'duplicate') {
              uploadedSummaryRef.current.duplicate += 1;
              batchDuplicate += 1;
            } else {
              uploadedSummaryRef.current.created += 1;
              batchCreated += 1;
            }
            if (targetLabel) {
              uploadedSummaryRef.current.targetLabel = targetLabel;
            }
            recordRecentThumb(entry.id, entry.file);
            setQueue((prev) =>
              prev.map((q) => (q.id === entry.id ? { ...q, status: nextStatus } : q)),
            );
          } catch (err) {
            const isAbort = (err as Error).name === 'AbortError';
            const message = isAbort
              ? p.uploadCancel
              : isTransientNetworkError(err)
                ? p.uploadNetworkError
                : (err as Error).message || p.uploadStatusFailed;
            if (!isAbort) {
              // eslint-disable-next-line no-console
              console.warn('[ProofUpload] File upload failed:', {
                fileName: entry.file.name,
                fileSize: entry.file.size,
                fileType: entry.file.type,
                status: lastStatus,
                attempts: totalAttempts,
                message,
              });
              if (!serverReported) {
                void fetch(`/api/proof/${encodeURIComponent(token)}/upload-error`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  keepalive: true,
                  body: JSON.stringify({
                    fileName: entry.file.name,
                    fileSize: entry.file.size,
                    fileType: entry.file.type,
                    statusCode: lastStatus,
                    message,
                    attempts: totalAttempts,
                    ...(trimmedUploader ? { uploaderName: trimmedUploader } : {}),
                  }),
                }).catch(() => {});
              }
            }
            setQueue((prev) =>
              prev.map((q) => (q.id === entry.id ? { ...q, status: 'error', error: message } : q)),
            );
          } finally {
            abortControllersRef.current.delete(ac);
          }
        }
      };

      const workers = Array.from({ length: Math.min(MAX_CONCURRENCY, items.length) }, () =>
        worker(),
      );
      await Promise.all(workers);
      setRunning(false);
      if (batchCreated + batchDuplicate > 0 && onBatchComplete) {
        lastRefreshedTotalRef.current =
          uploadedSummaryRef.current.created + uploadedSummaryRef.current.duplicate;
        onBatchComplete({
          created: batchCreated,
          duplicate: batchDuplicate,
          targetLabel,
          needsRefresh: false,
        });
      }
    },
    [
      token,
      uploadTargets,
      uploaderName,
      p.uploadCancel,
      p.uploadNetworkError,
      p.uploadStatusFailed,
      recordRecentThumb,
      onBatchComplete,
    ],
  );

  const enqueueFiles = useCallback(
    (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;
      const newEntries: QueuedUpload[] = files.map((file, i) => ({
        id: `${Date.now()}-${i}-${file.name}-${file.size}`,
        file,
        status: 'pending',
      }));
      setQueue((prev) => [...prev, ...newEntries]);
      void runItems(newEntries, effectiveTargetId);
    },
    [effectiveTargetId, runItems],
  );

  const retryFailed = useCallback(() => {
    const failed = queue.filter((q) => q.status === 'error');
    if (failed.length === 0) return;
    setQueue((prev) =>
      prev.map((q) => (q.status === 'error' ? { ...q, status: 'pending', error: undefined } : q)),
    );
    void runItems(failed, effectiveTargetId);
  }, [queue, effectiveTargetId, runItems]);

  const stopQueue = useCallback(() => {
    cancelRef.current = true;
    for (const ac of abortControllersRef.current) ac.abort();
    abortControllersRef.current.clear();
  }, []);

  const handleClose = useCallback(() => {
    if (running) stopQueue();
    const summary = { ...uploadedSummaryRef.current };
    const totalSucceeded = summary.created + summary.duplicate;
    if (totalSucceeded > 0) {
      const needsRefresh = lastRefreshedTotalRef.current < totalSucceeded;
      uploadedSummaryRef.current = { created: 0, duplicate: 0, targetLabel: '' };
      lastRefreshedTotalRef.current = 0;
      onUploadedAny({ ...summary, needsRefresh });
    } else {
      lastRefreshedTotalRef.current = 0;
    }
    setQueue([]);
    revokeAllObjectUrls();
    setRecentThumbs([]);
    onClose();
  }, [running, stopQueue, onUploadedAny, revokeAllObjectUrls, onClose]);

  const requestClose = useCallback(() => {
    if (running) return;
    handleClose();
  }, [running, handleClose]);

  const sheetRef = useModalDialog(requestClose, open);

  if (!open) return null;

  const pct = stats.total > 0 ? Math.round((stats.processed / stats.total) * 100) : 0;
  const hasQueue = stats.total > 0;
  const hasSucceeded = stats.created + stats.duplicate > 0;
  const isFinished = hasQueue && !running;
  const allSucceeded = isFinished && stats.failed === 0 && hasSucceeded;
  const partialSuccess = isFinished && stats.failed > 0 && hasSucceeded;
  const allFailed = isFinished && stats.failed > 0 && !hasSucceeded;
  const showSuccessDetailsInBanner = allSucceeded && stats.created > 0 && stats.duplicate > 0;

  return (
    <div
      className="proof-upload-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={sheetRef}
        className="proof-upload-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="proof-upload-title"
      >
        <div className="proof-upload-head">
          <div>
            <h2 id="proof-upload-title" className="proof-upload-title">
              {p.uploadTitle}
            </h2>
            <p className="proof-upload-subtitle">
              {mode === 'collect' ? p.collectUploadSubtitle : p.uploadSubtitle}
            </p>
          </div>
          <button
            type="button"
            className="proof-upload-close"
            disabled={running}
            onClick={requestClose}
            aria-label={p.uploadClose}
          >
            <IconX size={18} aria-hidden="true" />
          </button>
        </div>

        {(allowOpenGuests || !activeReviewer.trim()) && (
          <div className="proof-upload-target">
            <label htmlFor="proof-upload-name">{p.uploadNameLabel}</label>
            <input
              id="proof-upload-name"
              type="text"
              value={uploaderName}
              maxLength={40}
              disabled={running}
              placeholder={p.uploadNamePlaceholder}
              onChange={(e) => {
                const next = e.target.value;
                setUploaderName(next);
                try {
                  window.sessionStorage.setItem(UPLOADER_STORAGE_KEY, next);
                } catch {
                  // Ignore storage errors (private browsing)
                }
              }}
            />
          </div>
        )}

        {uploadTargets.length > 1 && (
          <div className="proof-upload-target">
            <label htmlFor="proof-upload-target-select">{p.uploadTargetLabel}</label>
            <select
              id="proof-upload-target-select"
              value={effectiveTargetId}
              disabled={running}
              onChange={(e) => setSelectedTargetId(e.target.value)}
            >
              {uploadTargets.map((target) => (
                <option key={target.id} value={target.id}>
                  {target.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <div
          className={`proof-upload-dropzone${dragOver ? ' proof-upload-dropzone--active' : ''}${
            hasQueue ? ' proof-upload-dropzone--compact' : ''
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (!running && e.dataTransfer.files.length > 0) {
              enqueueFiles(e.dataTransfer.files);
            }
          }}
        >
          {!hasQueue && (
            <>
              <IconUpload size={26} aria-hidden="true" />
              <p className="proof-upload-dropzone__hint">{p.uploadDropHint}</p>
            </>
          )}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*,.heic,.heif,.dng"
            className="sr-only"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                enqueueFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <button
            type="button"
            className={`proof-upload-pick-btn${
              isFinished && hasSucceeded ? ' proof-upload-pick-btn--secondary' : ''
            }`}
            disabled={running}
            onClick={() => fileInputRef.current?.click()}
          >
            {running ? (
              <>
                <span className="proof-upload-spinner" aria-hidden="true" />
                {p.uploadInProgress}
              </>
            ) : (
              <>
                <IconUpload size={16} aria-hidden="true" />
                {hasQueue ? p.uploadPickMore : p.uploadPickFiles}
              </>
            )}
          </button>
          <p className="proof-upload-dropzone__dedupe">{p.uploadDuplicateHint}</p>
        </div>

        {recentThumbs.length > 0 && (
          <div className="proof-upload-recent">
            <span className="proof-upload-recent__label">
              {p.uploadRecentLabel(stats.created + stats.duplicate)}
            </span>
            <div className="proof-upload-recent__strip">
              {recentThumbs.map((thumb) => (
                // eslint-disable-next-line @next/next/no-img-element -- ephemeral local blob preview from File API
                <img
                  key={thumb.id}
                  src={thumb.url}
                  alt={thumb.name}
                  title={thumb.name}
                  className="proof-upload-recent__thumb"
                />
              ))}
            </div>
          </div>
        )}

        {hasQueue && (
          <div className="proof-upload-progress">
            {isFinished && (
              <div
                className={`proof-upload-banner${
                  allSucceeded
                    ? ' proof-upload-banner--success'
                    : partialSuccess
                      ? ' proof-upload-banner--partial'
                      : ' proof-upload-banner--error'
                }`}
                role="status"
                aria-live="polite"
              >
                <span className="proof-upload-banner__icon" aria-hidden="true">
                  {allFailed ? <IconX size={16} /> : <IconCheck size={16} />}
                </span>
                <div className="proof-upload-banner__body">
                  <strong className="proof-upload-banner__title">
                    {allSucceeded
                      ? stats.created > 0
                        ? p.uploadSuccessTitle(stats.created)
                        : p.uploadAllDuplicateTitle(stats.duplicate)
                      : partialSuccess
                        ? p.uploadPartialTitle(stats.created + stats.duplicate, stats.failed)
                        : p.uploadFailedTitle(stats.failed)}
                  </strong>
                  {showSuccessDetailsInBanner && (
                    <span className="proof-upload-banner__text">
                      {p.uploadStats(stats.created, stats.duplicate, stats.failed)}
                    </span>
                  )}
                  {allSucceeded && (
                    <span className="proof-upload-banner__text">{p.uploadSuccessHint}</span>
                  )}
                  {partialSuccess && (
                    <span className="proof-upload-banner__text">
                      {p.uploadStats(stats.created, stats.duplicate, stats.failed)}
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="proof-upload-progress__row">
              {running ? (
                <span className="proof-upload-status-active">
                  <span className="proof-upload-spinner" aria-hidden="true" />
                  <span>{p.uploadUploading(stats.processed, stats.total)}</span>
                </span>
              ) : (
                <span>{p.uploadProgress(stats.processed, stats.total)}</span>
              )}
              <span>{pct}%</span>
            </div>
            <div className="proof-progress__track" aria-hidden="true">
              <div
                className={`proof-progress__fill${
                  running
                    ? ' proof-progress__fill--active'
                    : stats.failed > 0
                      ? ' proof-progress__fill--error'
                      : ' proof-progress__fill--success'
                }`}
                style={{ width: `${running ? Math.max(pct, 8) : pct}%` }}
              />
            </div>
            {(running || (!partialSuccess && !showSuccessDetailsInBanner)) && (
              <p className="proof-upload-stats">
                {p.uploadStats(stats.created, stats.duplicate, stats.failed)}
              </p>
            )}

            <ul className="proof-upload-list">
              {queue.map((item) => {
                const badgeText =
                  item.status === 'pending'
                    ? p.uploadStatusPending
                    : item.status === 'uploading'
                      ? p.uploadStatusUploading
                      : item.status === 'created'
                        ? p.uploadStatusCreated
                        : item.status === 'duplicate'
                          ? p.uploadStatusDuplicate
                          : p.uploadStatusFailed;
                return (
                  <li
                    key={item.id}
                    className={`proof-upload-item proof-upload-item--${item.status}`}
                  >
                    <span className="proof-upload-item__icon" aria-hidden="true">
                      {item.status === 'pending' ? (
                        <IconClock size={14} />
                      ) : item.status === 'uploading' ? (
                        <span className="proof-upload-spinner proof-upload-spinner--sm" />
                      ) : item.status === 'error' ? (
                        <IconX size={14} />
                      ) : (
                        <IconCheck size={14} />
                      )}
                    </span>
                    <div className="proof-upload-item__main">
                      <span className="proof-upload-item__name" title={item.file.name}>
                        {item.file.name}
                      </span>
                      {item.status === 'error' && item.error && (
                        <span className="proof-upload-item__error">{item.error}</span>
                      )}
                    </div>
                    <span className="proof-upload-item__badge">{badgeText}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="proof-upload-footer">
          {running && (
            <button type="button" className="proof-back-btn" onClick={stopQueue}>
              {p.uploadCancel}
            </button>
          )}
          {!running && stats.failed > 0 && (
            <button type="button" className="proof-back-btn" onClick={retryFailed}>
              {p.uploadRetryFailed}
            </button>
          )}
          <button
            type="button"
            className={`proof-upload-done-btn${
              isFinished && hasSucceeded ? ' proof-upload-done-btn--primary' : ''
            }`}
            disabled={running}
            onClick={requestClose}
          >
            {isFinished && hasSucceeded && <IconCheck size={16} aria-hidden="true" />}
            {hasSucceeded ? p.uploadDoneRefresh : p.uploadClose}
          </button>
        </div>
      </div>
    </div>
  );
}
