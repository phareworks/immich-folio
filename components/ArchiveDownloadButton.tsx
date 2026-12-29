'use client';

import { useEffect, useRef, useState } from 'react';

export const DOWNLOAD_COOLDOWN_MS = 4500;

interface ArchiveDownloadButtonProps {
  href: string;
  label: string;
  preparingLabel: string;
  className?: string;
}

/**
 * Triggers a streaming ZIP archive download via a hidden anchor click while
 * showing a brief preparing state and disabling rapid double-clicks so visitors
 * do not accidentally burn through `ARCHIVE_RPM = 5` (#932).
 */
export function ArchiveDownloadButton({
  href,
  label,
  preparingLabel,
  className,
}: ArchiveDownloadButtonProps) {
  const [preparing, setPreparing] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = () => {
    if (preparing) return;
    setPreparing(true);
    const link = document.createElement('a');
    link.href = href;
    link.download = '';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    window.setTimeout(() => link.remove(), 1000);

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setPreparing(false);
    }, DOWNLOAD_COOLDOWN_MS);
  };

  return (
    <button
      type="button"
      className={className}
      disabled={preparing}
      aria-busy={preparing || undefined}
      onClick={handleClick}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
      </svg>
      {preparing ? preparingLabel : label}
    </button>
  );
}
