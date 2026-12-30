/**
 * Process-wide concurrency and stall guards for long-lived binary media streams
 * (/api/video, /api/download, /api/zoom, /api/proof/.../zoom).
 *
 * Per-minute rate limits only bound how fast streams *start*, not how many
 * slow-reading connections stay open pinning Immich sockets and memory.
 * State lives on globalThis so separate Next.js route bundles enforce one
 * combined per-IP and global ceiling.
 */

export const MAX_MEDIA_STREAMS_PER_IP = 6;
export const MAX_GLOBAL_MEDIA_STREAMS = 24;
export const MEDIA_STREAM_STALL_MS = 60_000;
export const MEDIA_SLOT_RETRY_AFTER = 10;

const MEDIA_STREAMS_KEY = Symbol.for('immich-folio.media-streams.v1');

interface MediaStreamsState {
  byIp: Map<string, number>;
  total: number;
}

function state(): MediaStreamsState {
  const g = globalThis as Record<symbol, MediaStreamsState | undefined>;
  return (g[MEDIA_STREAMS_KEY] ??= { byIp: new Map<string, number>(), total: 0 });
}

/**
 * Reserve one media stream slot for `ip` (and one global slot). Returns an
 * idempotent release callback, or `null` when either ceiling is reached.
 */
export function acquireMediaStreamSlot(ip: string): (() => void) | null {
  const s = state();
  const current = s.byIp.get(ip) ?? 0;
  if (current >= MAX_MEDIA_STREAMS_PER_IP || s.total >= MAX_GLOBAL_MEDIA_STREAMS) {
    return null;
  }
  s.byIp.set(ip, current + 1);
  s.total += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = (s.byIp.get(ip) ?? 1) - 1;
    if (next > 0) s.byIp.set(ip, next);
    else s.byIp.delete(ip);
    s.total = Math.max(0, s.total - 1);
  };
}

/**
 * Wrap a binary `ReadableStream` with a pull-based stall timeout, client-abort
 * cancellation, and guaranteed once-only `onDone` cleanup so upstream Immich
 * sockets and concurrency slots are always returned.
 */
export function guardMediaStream(
  source: ReadableStream<Uint8Array>,
  onDone: () => void,
  options?: { signal?: AbortSignal; stallMs?: number },
): ReadableStream<Uint8Array> {
  const stallMs = options?.stallMs ?? MEDIA_STREAM_STALL_MS;
  const signal = options?.signal;
  const reader = source.getReader();

  let stallTimer: ReturnType<typeof setTimeout> | undefined;
  let finished = false;
  let activeController: ReadableStreamDefaultController<Uint8Array> | null = null;

  const cleanup = () => {
    clearTimeout(stallTimer);
    stallTimer = undefined;
    if (signal) signal.removeEventListener('abort', onAbort);
    if (finished) return;
    finished = true;
    onDone();
  };

  const abortSource = (reason?: unknown) => {
    cleanup();
    void reader
      .cancel(reason)
      .catch(() => {})
      .finally(() => {
        try {
          reader.releaseLock();
        } catch {
          // Already released.
        }
      });
  };

  const onAbort = () => {
    try {
      activeController?.error(new Error('Client disconnected'));
    } catch {
      // Stream already closed or errored.
    }
    abortSource('client-abort');
  };

  const armStallTimer = () => {
    clearTimeout(stallTimer);
    if (finished) return;
    stallTimer = setTimeout(() => {
      try {
        activeController?.error(new Error('Media stream stalled'));
      } catch {
        // Stream already closed or errored.
      }
      abortSource('stall-timeout');
    }, stallMs);
    stallTimer.unref?.();
  };

  if (signal) {
    if (signal.aborted) {
      abortSource('client-abort');
    } else {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  }

  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        activeController = controller;
        if (finished) {
          controller.error(new Error('Client disconnected'));
          return;
        }
        armStallTimer();
      },
      async pull(controller) {
        activeController = controller;
        clearTimeout(stallTimer);
        if (finished) {
          controller.close();
          return;
        }
        try {
          const { done, value } = await reader.read();
          if (done) {
            try {
              reader.releaseLock();
            } catch {
              // Ignore.
            }
            cleanup();
            controller.close();
            return;
          }
          controller.enqueue(value);
          armStallTimer();
        } catch (err) {
          abortSource(err);
          try {
            controller.error(err);
          } catch {
            // Stream already errored or cancelled.
          }
        }
      },
      cancel(reason) {
        abortSource(reason);
      },
    },
    { highWaterMark: 1 },
  );
}

/** Test seam: inspect open media stream count (per-IP or global total). */
export function __mediaStreamsInFlight(ip?: string): number {
  const s = state();
  return ip === undefined ? s.total : (s.byIp.get(ip) ?? 0);
}

/** Test seam: clear tracked media streams between unit tests. */
export function __resetMediaStreamsForTests(): void {
  const s = state();
  s.byIp.clear();
  s.total = 0;
}
