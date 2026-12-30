import { useState, useCallback, useRef, useEffect } from 'react';

export interface ExifData {
  make?: string | null;
  model?: string | null;
  lensModel?: string | null;
  focalLength?: number | null;
  fNumber?: number | null;
  exposureTime?: string | null;
  iso?: number | null;
  city?: string | null;
  country?: string | null;
  /** EXPERIMENTAL: editorial caption from the Immich asset description */
  description?: string | null;
}

export function useExif() {
  const [exifData, setExifData] = useState<ExifData | null>(null);
  const [exifLoading, setExifLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  const abortInFlight = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  useEffect(() => abortInFlight, [abortInFlight]);

  const fetchExif = useCallback(
    (url: string) => {
      abortInFlight();
      const controller = new AbortController();
      abortRef.current = controller;
      const requestId = ++requestIdRef.current;

      setExifLoading(true);
      setExifData(null);
      fetch(url, { signal: controller.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (requestIdRef.current === requestId) {
            setExifData(data);
          }
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === 'AbortError') return;
          if (requestIdRef.current === requestId) {
            setExifData(null);
          }
        })
        .finally(() => {
          if (requestIdRef.current === requestId) {
            setExifLoading(false);
          }
        });
    },
    [abortInFlight],
  );

  const clearExif = useCallback(() => {
    requestIdRef.current += 1;
    abortInFlight();
    setExifData(null);
    setExifLoading(false);
  }, [abortInFlight]);

  return { exifData, exifLoading, fetchExif, clearExif };
}
