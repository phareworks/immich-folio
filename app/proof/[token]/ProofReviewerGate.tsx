'use client';

import { useRef, useState } from 'react';
import { useDictionary } from '@/components/I18nProvider';
import type { ProofSessionMode } from '@/lib/proofSessions';

interface ProofReviewerGateProps {
  token: string;
  clientName: string;
  mode?: ProofSessionMode;
  reviewers: string[];
  hasPassword: boolean;
  allowOpenGuests?: boolean;
  hasUploads?: boolean;
}

function retryAfterSeconds(res: Response): number | null {
  const seconds = Number.parseInt(res.headers.get('retry-after') ?? '', 10);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.trim().slice(0, 2).toUpperCase();
}

export function ProofReviewerGate({
  token,
  clientName,
  mode = 'proofing',
  reviewers,
  hasPassword,
  allowOpenGuests = false,
  hasUploads = false,
}: ProofReviewerGateProps) {
  const isCollect = mode === 'collect';
  const t = useDictionary();
  const p = t.proofSession;
  const [selectedReviewer, setSelectedReviewer] = useState(
    reviewers.length === 1 && !allowOpenGuests ? reviewers[0] : '',
  );
  const [customName, setCustomName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  const needsReviewer = reviewers.length > 0 || allowOpenGuests;
  const effectiveReviewer = selectedReviewer || customName.trim();
  const canSubmit =
    !loading &&
    (!needsReviewer || Boolean(effectiveReviewer)) &&
    (!hasPassword || Boolean(password));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setError('');
    setLoading(true);
    let focusPin = false;
    try {
      const res = await fetch(`/api/proof/${encodeURIComponent(token)}/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(needsReviewer ? { reviewer: effectiveReviewer } : {}),
          ...(hasPassword ? { password } : {}),
        }),
      });
      if (res.ok) {
        window.location.reload();
        return;
      }
      if (res.status === 401) {
        setError(p.gateInvalid);
        setPassword('');
        focusPin = true;
      } else if (res.status === 429) {
        setError(t.password.tooManyAttempts(retryAfterSeconds(res)));
      } else {
        setError(t.password.failed);
      }
    } catch {
      setError(t.password.failed);
    } finally {
      setLoading(false);
      if (focusPin) {
        window.requestAnimationFrame(() => pinInputRef.current?.focus());
      }
    }
  };

  return (
    <div className="proof-gate">
      <div className="proof-gate__card">
        <div className="proof-gate__visual" aria-hidden="true" />
        <div className="proof-gate__content">
          <h1 className="proof-gate__title">
            {isCollect ? p.collectGreeting(clientName) : p.greeting(clientName)}
          </h1>
          <p className="proof-gate__subtitle">
            {reviewers.length > 0
              ? p.gateReviewerSubtitle
              : allowOpenGuests
                ? isCollect
                  ? p.collectGateSubtitle
                  : p.gateOpenGuestSubtitle
                : p.gatePinSubtitle}
          </p>

          <ul className="proof-gate__hints">
            {isCollect ? (
              <>
                {hasUploads && <li>{p.collectGateHintUpload}</li>}
                <li>{p.collectGateHintBrowse}</li>
              </>
            ) : (
              <>
                <li>{p.gateHintOwnVotes}</li>
                <li>{p.gateHintAutoSave}</li>
                {hasUploads && <li>{p.gateHintUploads}</li>}
              </>
            )}
          </ul>

          <form className="proof-gate__form" onSubmit={handleSubmit}>
            {reviewers.length > 0 && (
              <div>
                <span className="proof-gate__label">{p.gateWhoAreYou}</span>
                <div className="proof-gate__reviewers" role="group" aria-label={p.gateWhoAreYou}>
                  {reviewers.map((name) => (
                    <button
                      key={name}
                      type="button"
                      className="proof-gate__reviewer-btn"
                      aria-pressed={selectedReviewer === name}
                      onClick={() => {
                        setSelectedReviewer(name);
                        setCustomName('');
                      }}
                      disabled={loading}
                    >
                      <span className="proof-gate__avatar" aria-hidden="true">
                        {initials(name)}
                      </span>
                      <span>{name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {allowOpenGuests && (
              <div>
                <label className="proof-gate__label" htmlFor="proof-gate-name">
                  {reviewers.length > 0 ? p.gateOrEnterName : p.gateNameLabel}
                </label>
                <input
                  id="proof-gate-name"
                  type="text"
                  className="proof-gate__input"
                  value={customName}
                  onChange={(e) => {
                    setCustomName(e.target.value);
                    if (e.target.value.trim()) setSelectedReviewer('');
                  }}
                  placeholder={p.gateNamePlaceholder}
                  maxLength={40}
                  autoFocus={reviewers.length === 0}
                  required={reviewers.length === 0}
                  disabled={loading}
                />
              </div>
            )}

            {hasPassword && (
              <div>
                <label className="proof-gate__label" htmlFor="proof-gate-pin">
                  {p.gatePinLabel}
                </label>
                <input
                  ref={pinInputRef}
                  id="proof-gate-pin"
                  type="password"
                  className="proof-gate__input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={p.gatePinPlaceholder}
                  autoFocus={!needsReviewer}
                  required
                  disabled={loading}
                />
              </div>
            )}

            <button type="submit" className="proof-gate__submit" disabled={!canSubmit}>
              {loading ? t.password.verifying : p.gateContinue}
            </button>

            {error && (
              <p className="proof-gate__error" role="alert">
                {error}
              </p>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
