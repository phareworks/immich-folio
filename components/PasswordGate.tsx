'use client';

/**
 * Password gate — shown when accessing a protected album/subpage.
 * Submits to /api/auth and refreshes on success.
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import styles from './PasswordGate.module.css';
import { GateHero } from './GateHero';
import { HeroCarousel } from './HeroCarousel';
import { useDictionary } from './I18nProvider';
import type { GateConfig, ThemeConfig } from '@/lib/config/schema';
import type { GateImage } from '@/lib/gate';

interface PasswordGateProps {
  slug: string;
  title: string;
  type?: 'subpage' | 'album' | 'journal' | 'page' | 'site';
  /**
   * Links shown under the card. The site gate passes its legal pages here,
   * which a locked site still serves (proxy.ts, UNGATED_PAGES).
   */
  legalLinks?: { href: string; label: string }[];
  /** Photos for the picture panel; without any it shows the stock picture. */
  images?: GateImage[];
  /** The home page's hero style, for a page in the same shape; unset is the card. */
  homeStyle?: ThemeConfig['heroStyle'];
  /** The site's own wording; anything unset keeps the built-in text. */
  texts?: Pick<GateConfig, 'kicker' | 'text' | 'button'>;
}

/** Whole seconds from a `Retry-After` header, or null when there is none. */
function retryAfterSeconds(res: Response): number | null {
  const seconds = Number.parseInt(res.headers.get('retry-after') ?? '', 10);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

export default function PasswordGate({
  slug,
  title,
  type = 'subpage',
  legalLinks = [],
  images = [],
  homeStyle,
  texts = {},
}: PasswordGateProps) {
  const t = useDictionary();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const shouldRefocusRef = useRef(false);

  useEffect(() => {
    if (!loading && shouldRefocusRef.current) {
      shouldRefocusRef.current = false;
      inputRef.current?.focus();
    }
  }, [loading]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, password, type }),
      });

      if (res.ok) {
        window.location.reload();
      } else if (res.status === 401) {
        shouldRefocusRef.current = true;
        setError(t.password.incorrect);
        setPassword('');
      } else if (res.status === 429) {
        // The limit says nothing about the password, which may well be right:
        // keep it in the field and say when the next attempt will be heard.
        setError(t.password.tooManyAttempts(retryAfterSeconds(res)));
      } else {
        setError(t.password.failed);
      }
    } catch {
      setError(t.password.failed);
    } finally {
      setLoading(false);
    }
  }

  // The site gate is a page of its own; the others sit inside a page's layout.
  const Title = type === 'site' ? 'h1' : 'h2';

  const form = (
    <>
      <p className={styles.subtitle}>
        {type === 'site'
          ? (texts.text ?? t.password.siteSubtitle)
          : type === 'page'
            ? t.password.pageSubtitle
            : type === 'journal'
              ? t.password.journalSubtitle
              : t.password.subtitle}
      </p>

      <form onSubmit={handleSubmit} className={styles.form}>
        <div className={styles.inputWrap}>
          <input
            ref={inputRef}
            id="password-input"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t.password.placeholder}
            aria-label={t.password.placeholder}
            className={styles.input}
            autoFocus
            required
            disabled={loading}
            aria-invalid={!!error}
            aria-describedby={error ? 'password-error' : undefined}
          />
          <button
            type="button"
            className={styles.toggle}
            onClick={() => setShowPassword((v) => !v)}
            aria-pressed={showPassword}
            aria-label={showPassword ? t.password.hidePassword : t.password.showPassword}
            disabled={loading}
          >
            {showPassword ? (
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                <line x1="1" y1="1" x2="23" y2="23" />
              </svg>
            ) : (
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            )}
          </button>
        </div>
        <button type="submit" className={styles.button} disabled={loading}>
          {loading ? (
            <>
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={styles.spinner}
              >
                <circle cx="12" cy="12" r="10" strokeOpacity="0.25"></circle>
                <path d="M12 2a10 10 0 0 1 10 10"></path>
              </svg>
              {t.password.verifying}
            </>
          ) : (
            (texts.button ?? t.password.submit)
          )}
        </button>
      </form>

      {error && (
        <p id="password-error" className={styles.error} role="alert" aria-live="polite">
          {error}
        </p>
      )}
    </>
  );

  return (
    <div className={homeStyle ? `${styles.gate} ${styles.home}` : styles.gate}>
      {homeStyle ? (
        <GateHero heroStyle={homeStyle} title={title} kicker={texts.kicker} images={images}>
          {form}
        </GateHero>
      ) : (
        <div className={styles.card}>
          {images.length > 0 ? (
            // Not aria-hidden: with several photos it holds the pause button.
            <div className={`${styles.visual} ${styles.visualPhotos}`}>
              <HeroCarousel images={images} sizes="(max-width: 719px) 400px, 380px" />
            </div>
          ) : (
            <div className={styles.visual} aria-hidden="true" />
          )}
          <div className={styles.content}>
            {texts.kicker && <p className={`${styles.kicker} hero__subtitle`}>{texts.kicker}</p>}
            <Title className={styles.title}>{title}</Title>
            {form}
          </div>
        </div>
      )}
      {legalLinks.length > 0 && (
        <nav className={styles.legal} aria-label={t.password.legalNavAria}>
          {legalLinks.map(({ href, label }) => (
            <Link key={href} href={href} className="footer__legal-link">
              {label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
