'use client';

/**
 * The selection bar and review dialog of a client proofing link.
 *
 * Stands in for the anonymous mode's bar and share/export modal: there is
 * nothing to share (the link already is the share), the selection saves itself,
 * and the one action that matters is submitting it to the photographer.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useProofing } from './ProofingContext';
import { useDictionary } from './I18nProvider';
import { useModalDialog } from '@/hooks/useModalDialog';
import { IconBook, IconHeart } from './Icons';

const DOWNLOAD_COOLDOWN_MS = 4500;
const DOWNLOAD_STATUS_POLL_MS = 1500;
const primaryButton: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '0.5rem',
  padding: '0.75rem 1rem',
  borderRadius: 'var(--radius-sm, 6px)',
  background: 'var(--accent, #e60012)',
  // Black or white, whichever the layout found to carry on this accent.
  color: 'var(--on-accent, #fff)',
  border: 'none',
  fontWeight: 500,
  // The same for the <button>s and the download <a>s, which would otherwise
  // take the browser's differing defaults.
  fontFamily: 'inherit',
  fontSize: '0.9rem',
  lineHeight: 1.3,
  cursor: 'pointer',
  textDecoration: 'none',
};

const secondaryButton: React.CSSProperties = {
  ...primaryButton,
  background: 'var(--bg-card-hover)',
  color: 'inherit',
  border: '1px solid var(--border-subtle)',
};

export function ProofSessionControls({
  hideFilterButton = false,
}: {
  hideFilterButton?: boolean;
} = {}) {
  const t = useDictionary();
  const proofing = useProofing();
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [downloadingScope, setDownloadingScope] = useState<'selection' | 'album' | null>(null);
  const statusTimerRef = useRef<number | null>(null);
  const cooldownTimerRef = useRef<number | null>(null);
  const close = useCallback(() => setOpen(false), []);
  const cardRef = useModalDialog(close, open);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current !== null) window.clearTimeout(statusTimerRef.current);
      if (cooldownTimerRef.current !== null) window.clearTimeout(cooldownTimerRef.current);
    };
  }, []);

  if (!proofing?.session || proofing.session.mode === 'collect') return null;
  const { session, isFilterActive, setIsFilterActive, getSelectedTokens } = proofing;
  const selectedTokens = getSelectedTokens();
  const count = selectedTokens.length;
  const agreedCount = session.collaborative
    ? selectedTokens.filter((tok) => session.isAgreed(tok)).length
    : 0;
  const needsEditCount = session.needsEditSet.size;
  const p = t.proofSession;
  const reviewerVoteCounts = session.collaborative
    ? (() => {
        const counts = new Map<string, number>();
        for (const r of session.reviewers) counts.set(r, 0);
        for (const voters of Object.values(session.bookVotes)) {
          for (const v of voters) {
            counts.set(v, (counts.get(v) ?? 0) + 1);
          }
        }
        return counts;
      })()
    : null;
  const unvotedReviewers =
    session.collaborative && !session.allowOpenGuests && session.reviewers.length >= 2
      ? session.reviewers.filter((r) => (reviewerVoteCounts?.get(r) ?? 0) === 0)
      : [];
  const agreedLabel =
    session.reviewers.length >= 3
      ? `${agreedCount} ${p.statAllAgreedLabel}`
      : p.statAgreed(agreedCount);

  const status =
    session.saveState === 'saving'
      ? p.saving
      : session.saveState === 'error'
        ? p.saveFailed
        : session.saveState === 'saved'
          ? p.saved
          : '';

  const handleSubmit = async () => {
    setSubmitting(true);
    await session.submit();
    setSubmitting(false);
  };

  const downloadHref = (scope: 'selection' | 'album') => `${session.archiveUrl}?scope=${scope}`;
  const startDownload = (scope: 'selection' | 'album') => {
    if (downloadingScope !== null) return;
    setDownloadingScope(scope);

    // Trigger native streaming download without buffering the ZIP in memory.
    const link = document.createElement('a');
    link.href = downloadHref(scope);
    link.download = '';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    window.setTimeout(() => link.remove(), 1000);

    // Update `downloadsRemaining` from the server instead of decrementing optimistically.
    if (statusTimerRef.current !== null) window.clearTimeout(statusTimerRef.current);
    if (cooldownTimerRef.current !== null) window.clearTimeout(cooldownTimerRef.current);
    statusTimerRef.current = window.setTimeout(() => {
      statusTimerRef.current = null;
      void session.refreshSession();
    }, DOWNLOAD_STATUS_POLL_MS);
    cooldownTimerRef.current = window.setTimeout(() => {
      cooldownTimerRef.current = null;
      setDownloadingScope(null);
      void session.refreshSession();
    }, DOWNLOAD_COOLDOWN_MS);
  };

  const downloadsLeft = session.downloadsRemaining;
  const canDownload = session.download !== 'none' && (downloadsLeft === null || downloadsLeft > 0);
  // The selection ZIP is built from what the server has saved, so it is only
  // offered once there is nothing left to save — a heart still waiting out the
  // autosave debounce counts, or the ZIP would hold the previous selection.
  const selectionSaved =
    !session.unsaved && session.saveState !== 'saving' && session.saveState !== 'error';
  const isDownloading = downloadingScope !== null;
  const showReviewButton = session.allowSubmit || canDownload;

  if (
    !showReviewButton &&
    !status &&
    session.saveState !== 'error' &&
    (hideFilterButton || (!isFilterActive && count === 0))
  ) {
    return null;
  }

  return (
    <>
      <div className="proofing-sticky-bar proof-session-bar">
        {!hideFilterButton && (count > 0 || isFilterActive) && (
          <button
            type="button"
            className="proof-session-bar__filter"
            onClick={() => setIsFilterActive((prev) => !prev)}
            aria-pressed={isFilterActive}
            style={{
              background: isFilterActive ? 'var(--accent, #e60012)' : 'var(--bg-card-hover)',
              color: isFilterActive ? 'var(--on-accent, #fff)' : 'var(--text-primary)',
              border: 'none',
              borderRadius: 'var(--radius-md)',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            {isFilterActive ? (
              t.proofing.showAll
            ) : session.collaborative ? (
              <>
                <IconBook
                  size={14}
                  aria-hidden="true"
                  style={{ verticalAlign: '-2px', marginRight: '0.35em' }}
                />
                {p.statInBook(count)}
              </>
            ) : (
              <>
                <IconHeart
                  size={14}
                  fill="currentColor"
                  aria-hidden="true"
                  style={{ verticalAlign: '-2px', marginRight: '0.35em' }}
                />
                {t.proofing.onlySelected(count)}
              </>
            )}
          </button>
        )}
        <span
          className="proof-session-bar__status"
          role="status"
          aria-live="polite"
          style={{
            fontSize: '0.8rem',
            // A failed save is an error, not a brand mark: the accent can be
            // white (minimal) or pale, and the dimming would halve it again.
            ...(session.saveState === 'error' ? { color: 'var(--error)' } : { opacity: 0.75 }),
          }}
        >
          {session.submitted ? p.locked : status}
        </span>
        {!session.submitted && session.saveState === 'error' && (
          <button
            type="button"
            onClick={() => void session.retrySave()}
            style={{
              background: 'none',
              border: '1px solid var(--error)',
              color: 'var(--error)',
              borderRadius: 'var(--radius-sm, 6px)',
              padding: '4px 10px',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {p.retrySave}
          </button>
        )}
        {showReviewButton && (
          <button
            type="button"
            className="proof-session-bar__review"
            onClick={() => setOpen(true)}
            style={{
              background: 'none',
              border: 'none',
              color: 'inherit',
              fontWeight: 600,
              cursor: 'pointer',
              textDecoration: 'underline',
            }}
          >
            {session.submitted ? p.modalTitle(count) : p.review}
          </button>
        )}
      </div>

      {open && (
        <div
          className="proofing-modal-overlay"
          onClick={close}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.7)',
            backdropFilter: 'blur(4px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          <div
            className="proofing-modal-card"
            ref={cardRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="proof-session-title"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--bg-card, #1e1e1e)',
              color: 'var(--text-primary, #ffffff)',
              borderRadius: 'var(--radius-md, 12px)',
              border: '1px solid var(--border-subtle, rgba(255,255,255,0.1))',
              padding: '1.5rem',
              maxWidth: '480px',
              width: '100%',
              boxShadow: '0 20px 40px rgba(0,0,0,0.5)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '1rem',
              }}
            >
              <h3
                id="proof-session-title"
                style={{ margin: 0, fontSize: '1.2rem', fontWeight: 600 }}
              >
                {p.modalTitle(count)}
              </h3>
              <button
                type="button"
                onClick={close}
                aria-label={t.proofing.closeModal}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'currentColor',
                  fontSize: '1.5rem',
                  cursor: 'pointer',
                  opacity: 0.7,
                  lineHeight: 1,
                }}
              >
                &times;
              </button>
            </div>

            <p style={{ fontSize: '0.9rem', opacity: 0.85, marginBottom: '1rem' }}>
              {session.submitted ? p.submitted : count === 0 ? p.empty : p.confirmSubmit(count)}
            </p>

            {(session.collaborative || needsEditCount > 0) && (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '0.5rem 1rem',
                  fontSize: '0.8rem',
                  opacity: 0.85,
                  marginBottom: '1rem',
                  padding: '0.6rem 0.75rem',
                  borderRadius: 'var(--radius-sm, 6px)',
                  background: 'var(--bg-card-hover)',
                }}
              >
                <span>{p.statInBook(count)}</span>
                {session.collaborative &&
                  !session.allowOpenGuests &&
                  session.reviewers.length >= 2 && <span>{agreedLabel}</span>}
                {needsEditCount > 0 && <span>{p.statNeedsEdit(needsEditCount)}</span>}
              </div>
            )}

            {session.collaborative &&
              session.allowSubmit &&
              !session.submitted &&
              !session.allowOpenGuests &&
              session.reviewers.length >= 2 && (
                <div
                  style={{
                    marginBottom: '1rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.5rem',
                  }}
                >
                  <p style={{ margin: 0, fontSize: '0.8rem', opacity: 0.8 }}>
                    {session.reviewers
                      .map((r) => `${r}: ${reviewerVoteCounts?.get(r) ?? 0}`)
                      .join(' · ')}
                  </p>
                  {unvotedReviewers.length > 0 && (
                    <p
                      role="status"
                      style={{
                        margin: 0,
                        fontSize: '0.82rem',
                        padding: '0.55rem 0.75rem',
                        borderRadius: 'var(--radius-sm, 6px)',
                        border:
                          '1px solid color-mix(in srgb, var(--warning, #d97706) 55%, transparent)',
                        background: 'color-mix(in srgb, var(--warning, #d97706) 14%, transparent)',
                      }}
                    >
                      {p.submitUnvotedWarning(unvotedReviewers.join(', '))}
                    </p>
                  )}
                </div>
              )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {!session.submitted && session.allowSubmit && (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={count === 0 || submitting}
                  style={{
                    ...primaryButton,
                    cursor: count === 0 || submitting ? 'not-allowed' : 'pointer',
                    opacity: count === 0 || submitting ? 0.6 : 1,
                  }}
                >
                  {submitting ? p.submitting : p.submit}
                </button>
              )}

              {canDownload && count > 0 && selectionSaved && (
                <button
                  type="button"
                  onClick={() => startDownload('selection')}
                  disabled={isDownloading}
                  aria-busy={downloadingScope === 'selection' || undefined}
                  style={{
                    ...secondaryButton,
                    cursor: isDownloading ? 'wait' : 'pointer',
                    opacity: isDownloading ? 0.65 : 1,
                  }}
                >
                  {downloadingScope === 'selection' ? t.download.preparing : p.downloadSelection}
                </button>
              )}
              {canDownload && count > 0 && !selectionSaved && session.saveState !== 'error' && (
                <p
                  role="status"
                  style={{ fontSize: '0.8rem', opacity: 0.75, margin: 0, textAlign: 'center' }}
                >
                  {p.savingBeforeDownload}
                </p>
              )}
              {canDownload && session.download === 'album' && (
                <button
                  type="button"
                  onClick={() => startDownload('album')}
                  disabled={isDownloading}
                  aria-busy={downloadingScope === 'album' || undefined}
                  style={{
                    ...secondaryButton,
                    cursor: isDownloading ? 'wait' : 'pointer',
                    opacity: isDownloading ? 0.65 : 1,
                  }}
                >
                  {downloadingScope === 'album' ? t.download.preparing : p.downloadAll}
                </button>
              )}
              {session.download !== 'none' && downloadsLeft !== null && (
                <p style={{ fontSize: '0.8rem', opacity: 0.7, margin: 0, textAlign: 'center' }}>
                  {downloadsLeft > 0 ? p.downloadsLeft(downloadsLeft) : t.download.limitReached}
                </p>
              )}
              {session.saveState === 'error' && (
                <div
                  role="alert"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '0.5rem',
                  }}
                >
                  <p style={{ fontSize: '0.85rem', margin: 0, color: 'var(--error)' }}>
                    {p.saveFailed}
                  </p>
                  <button
                    type="button"
                    onClick={() => void session.retrySave()}
                    style={{
                      ...secondaryButton,
                      padding: '0.45rem 0.9rem',
                      fontSize: '0.85rem',
                    }}
                  >
                    {p.retrySave}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
