/**
 * Client-side helpers for saving photos straight into the device's photo
 * library via the Web Share API (Level 2 file sharing).
 *
 * Works natively on iOS Safari / Brave iOS and Android Chrome without an app or
 * ZIP extraction. Because browsers hold shared files in memory, callers cap
 * batches at `MAX_WEB_SHARE_FILES` and offer a streaming selection ZIP beyond
 * that threshold.
 */

export const MAX_WEB_SHARE_FILES = 15;

const DOWNLOAD_CONCURRENCY = 2;

export type ShareFilesResult = 'shared' | 'cancelled' | 'gesture-required' | 'unsupported';

/** Whether the current browser can share files via the native share sheet. */
export function supportsNativeFileShare(): boolean {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  ) {
    return false;
  }
  try {
    const probe = new File([''], 'photo.jpg', { type: 'image/jpeg' });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

/** Extract a safe filename from a `Content-Disposition` header. */
export function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const starMatch = header.match(/filename\*\s*=\s*UTF-8''([^;\s]+)/i);
  if (starMatch?.[1]) {
    try {
      const decoded = decodeURIComponent(starMatch[1]).replace(/[/\\]/g, '_').trim();
      if (decoded) return decoded;
    } catch {
      // Fall through to plain filename parameter
    }
  }
  const plainMatch = header.match(/filename\s*=\s*"?([^";]+)"?/i);
  if (plainMatch?.[1]) {
    const cleaned = plainMatch[1].replace(/[/\\]/g, '_').trim();
    if (cleaned) return cleaned;
  }
  return fallback;
}

/** Fetch a single original download URL and wrap it as a `File` for sharing. */
export async function fetchDownloadFile(
  url: string,
  fallbackName: string,
  signal?: AbortSignal,
): Promise<File> {
  const res = await fetch(url, { credentials: 'same-origin', signal });
  if (!res.ok) {
    throw new Error(`Download failed (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const filename = filenameFromDisposition(res.headers.get('content-disposition'), fallbackName);
  const contentType =
    blob.type ||
    res.headers.get('content-type')?.split(';')[0].trim() ||
    'application/octet-stream';
  return new File([blob], filename, { type: contentType });
}

/** Fetch a batch of downloads with bounded concurrency, preserving order. */
export async function fetchDownloadBatch(
  items: { url: string; fallbackName: string }[],
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<File[]> {
  const results = new Array<File>(items.length);
  let nextIndex = 0;
  let completed = 0;
  const total = items.length;
  onProgress?.(0, total);

  const worker = async () => {
    while (nextIndex < total) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const idx = nextIndex++;
      const item = items[idx];
      results[idx] = await fetchDownloadFile(item.url, item.fallbackName, signal);
      completed += 1;
      onProgress?.(completed, total);
    }
  };

  const workers = Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, total) }, () => worker());
  await Promise.all(workers);
  return results;
}

/**
 * Hand `files` to the native OS share sheet so mobile visitors can tap
 * "Save N Images" straight into Apple Photos / Google Photos.
 */
export async function shareFilesToPhotos(files: File[]): Promise<ShareFilesResult> {
  if (
    files.length === 0 ||
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  ) {
    return 'unsupported';
  }
  try {
    if (!navigator.canShare({ files })) return 'unsupported';
    await navigator.share({ files });
    return 'shared';
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    if (name === 'AbortError') return 'cancelled';
    if (name === 'NotAllowedError') return 'gesture-required';
    return 'unsupported';
  }
}
