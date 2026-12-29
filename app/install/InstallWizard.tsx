'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
// Direct import from the theme module, not from '@/lib/config': the config
// index pulls in `fs` and cannot be bundled into a client component.
import { DEFAULT_PRESET } from '@/lib/config/theme';
import { PRESET_REGISTRY } from '@/lib/config/presets';
import '../admin/admin.css';
import './install.css';

interface Album {
  id: string;
  albumName: string;
  assetCount: number;
  description: string;
  thumbnailAssetId?: string | null;
}

interface Props {
  initialApiUrl: string;
  hasConfiguredCredentials: boolean;
  hasExistingGallery?: boolean;
  hasExistingSettings?: boolean;
  hasEnvAdminPassword?: boolean;
  hasProxyAdminAuth?: boolean;
  setupToken: string;
}

const STEPS = ['Connect', 'Albums', 'Site', 'Finish'] as const;

const THEME_OPTIONS = PRESET_REGISTRY.map((p) => ({
  value: p.id,
  label: p.label,
  description: p.tagline,
}));

function normalizedServerUrl(value: string): string {
  try {
    const url = new URL(value.trim());
    const normalized = url.toString().replace(/\/+$/, '');
    return normalized.endsWith('/api') ? normalized.slice(0, -4) : normalized;
  } catch {
    return value.trim().replace(/\/+$/, '');
  }
}

export function InstallWizard({
  initialApiUrl,
  hasConfiguredCredentials,
  hasExistingGallery = false,
  hasExistingSettings = false,
  hasEnvAdminPassword = false,
  hasProxyAdminAuth = false,
  setupToken,
}: Props) {
  const [step, setStep] = useState(0);

  // Step 1 — connection
  const [apiUrl, setApiUrl] = useState(initialApiUrl);
  const [apiKey, setApiKey] = useState('');
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState('');

  // Step 2 — album selection (optional)
  const [albums, setAlbums] = useState<Album[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const fetchedThumbsRef = useRef<Set<string>>(new Set());
  const thumbUrlsRef = useRef<Record<string, string>>({});

  // Step 3 — site settings
  const [siteTitle, setSiteTitle] = useState('');
  const [siteSubtitle, setSiteSubtitle] = useState('');
  const [theme, setTheme] = useState(DEFAULT_PRESET);
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirm, setAdminConfirm] = useState('');
  const [passwordError, setPasswordError] = useState('');

  // Step 4 — finish
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState('');
  const [done, setDone] = useState(false);
  const [galleryKept, setGalleryKept] = useState(false);
  const [settingsKept, setSettingsKept] = useState(false);

  const selectedCount = Object.values(selected).filter(Boolean).length;
  const adminEnabled = Boolean(hasEnvAdminPassword || hasProxyAdminAuth || adminPassword);
  const canReuseConfiguredCredentials =
    hasConfiguredCredentials &&
    (!apiUrl.trim() || normalizedServerUrl(apiUrl) === normalizedServerUrl(initialApiUrl));

  const filteredAlbums = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return albums;
    return albums.filter((a) => a.albumName.toLowerCase().includes(q));
  }, [albums, search]);

  useEffect(() => {
    thumbUrlsRef.current = thumbUrls;
  }, [thumbUrls]);

  useEffect(() => {
    return () => {
      if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
      for (const url of Object.values(thumbUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  useEffect(() => {
    if (
      step !== 1 ||
      albums.length === 0 ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      return;
    }
    let active = true;
    const missing = albums
      .map((a) => a.thumbnailAssetId)
      .filter((id): id is string => Boolean(id && !fetchedThumbsRef.current.has(id)));
    if (missing.length === 0) return;

    for (const assetId of missing) {
      fetchedThumbsRef.current.add(assetId);
      fetch('/api/install/thumbnail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-setup-token': setupToken },
        body: JSON.stringify({ apiUrl: apiUrl.trim(), apiKey: apiKey.trim(), assetId }),
      })
        .then(async (res) => {
          if (!res.ok) return null;
          const blob = await res.blob();
          return blob ? URL.createObjectURL(blob) : null;
        })
        .then((objUrl) => {
          if (!objUrl) return;
          if (!active) {
            URL.revokeObjectURL(objUrl);
            return;
          }
          setThumbUrls((prev) => ({ ...prev, [assetId]: objUrl }));
        })
        .catch(() => {
          // Placeholder stays rendered when a thumbnail cannot load.
        });
    }

    return () => {
      active = false;
    };
  }, [step, albums, apiUrl, apiKey, setupToken]);

  async function testConnection() {
    setTesting(true);
    setTestError('');
    try {
      const res = await fetch('/api/install/albums', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-setup-token': setupToken },
        body: JSON.stringify({ apiUrl: apiUrl.trim(), apiKey: apiKey.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTestError(data.error || 'Could not connect to Immich');
        return;
      }
      setAlbums(data.albums || []);
      setLoaded(true);
      setStep(1);
    } catch {
      setTestError('Could not reach the install service');
    } finally {
      setTesting(false);
    }
  }

  function toggleAlbum(id: string) {
    setSelected((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function selectAllFiltered() {
    setSelected((prev) => {
      const next = { ...prev };
      for (const a of filteredAlbums) next[a.id] = true;
      return next;
    });
  }

  function clearSelection() {
    setSelected({});
  }

  function validateSiteStep(): boolean {
    if (adminPassword && adminPassword !== adminConfirm) {
      setPasswordError('Passwords do not match');
      return false;
    }
    setPasswordError('');
    return true;
  }

  async function runInstall() {
    setInstalling(true);
    setInstallError('');
    try {
      const res = await fetch('/api/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-setup-token': setupToken },
        body: JSON.stringify({
          apiUrl: apiUrl.trim(),
          apiKey: apiKey.trim(),
          siteTitle,
          siteSubtitle,
          theme,
          albums: Object.keys(selected).filter((id) => selected[id]),
          ...(adminPassword ? { adminPassword } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setInstallError(data.error || 'Install failed');
        return;
      }
      // The wizard never overwrites an existing gallery.yaml or settings.yaml
      // (#627) — surface both clearly.
      setGalleryKept(data.galleryWritten === false);
      setSettingsKept(data.settingsWritten === false);
      setDone(true);
    } catch {
      setInstallError('Could not reach the install service');
    } finally {
      setInstalling(false);
    }
  }

  if (done) {
    return (
      <div className="admin-layout">
        <a href="#install-main" className="skip-link">
          Skip to content
        </a>
        <main id="install-main" tabIndex={-1} className="install-page">
          <div className="install-card">
            <div className="install-card__visual" aria-hidden="true" />
            <div className="install-card__header">
              <span className="install-card__kicker">Immich Folio</span>
              <h1>Install complete</h1>
              <p>
                {adminEnabled
                  ? 'Your portfolio is ready. Add or rearrange albums any time from the admin panel.'
                  : 'Your portfolio is ready. The admin panel is disabled — edit content/gallery.yaml and content/settings.yaml directly, or set ADMIN_PASSWORD to enable it.'}
              </p>
              {galleryKept && (
                <p className="install-notice">
                  A gallery.yaml already existed in content/, so it was left untouched — the albums
                  picked above were not written.{' '}
                  {adminEnabled
                    ? 'Use the admin panel to change it.'
                    : 'Edit content/gallery.yaml directly to change it.'}
                </p>
              )}
              {settingsKept && (
                <p className="install-notice">
                  A settings.yaml already existed in content/, so it was left untouched — the site
                  settings above were not written.
                </p>
              )}
            </div>
            {/* install-body carries the card's padding — every other step
                renders inside it, and skipping it here left the buttons
                flush against the bottom edge. */}
            <div className="install-body">
              <div className="install-actions">
                <Link className="admin-btn admin-btn-primary" href="/">
                  Visit your gallery
                </Link>
                {adminEnabled && (
                  <Link className="admin-btn" href="/admin">
                    Open admin panel
                  </Link>
                )}
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="admin-layout">
      <a href="#install-main" className="skip-link">
        Skip to content
      </a>
      <main id="install-main" tabIndex={-1} className="install-page">
        <div className="install-card">
          <div className="install-card__visual" aria-hidden="true" />
          <div className="install-card__header">
            <span className="install-card__kicker">Immich Folio</span>
            <h1>Install wizard</h1>
            <p>Connect your Immich server, choose what to show, and publish your portfolio.</p>
          </div>

          <ol className="install-steps" aria-label="Install steps">
            {STEPS.map((label, i) => (
              <li key={label} className={i < step ? 'is-done' : i === step ? 'is-active' : ''}>
                <span className="install-steps__dot">{i < step ? '✓' : i + 1}</span>
                <span className="install-steps__label">{label}</span>
              </li>
            ))}
          </ol>

          <div className="install-body">
            {step === 0 && (
              <form
                className="install-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  testConnection();
                }}
              >
                <div className="admin-field">
                  <label htmlFor="install-url">Immich server URL</label>
                  <input
                    id="install-url"
                    type="url"
                    value={apiUrl}
                    onChange={(e) => setApiUrl(e.target.value)}
                    placeholder="https://photos.example.com"
                    required
                    autoFocus
                    disabled={testing}
                    aria-invalid={Boolean(testError)}
                    aria-describedby={testError ? 'install-test-error' : undefined}
                  />
                  <p className="admin-hint">
                    The base URL of your Immich instance (no /api). Example:{' '}
                    <code>https://photos.example.com</code>
                  </p>
                </div>

                <div className="admin-field">
                  <label htmlFor="install-key">Immich API key</label>
                  <input
                    id="install-key"
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={
                      canReuseConfiguredCredentials
                        ? 'Optional — using server-configured credentials'
                        : 'Your Immich API key'
                    }
                    required={!canReuseConfiguredCredentials}
                    disabled={testing}
                    aria-invalid={Boolean(testError)}
                    aria-describedby={testError ? 'install-test-error' : undefined}
                  />
                  <p className="admin-hint">
                    {canReuseConfiguredCredentials ? (
                      <>
                        The configured API key is reused only for the configured Immich server.
                        Enter a key if you use another URL.
                      </>
                    ) : (
                      <>
                        Create one in Immich under Account Settings → API Keys. It needs album.read,
                        asset.read and asset.view, plus asset.download if you want photo zoom or
                        original downloads.
                      </>
                    )}
                  </p>
                </div>

                <p className="admin-hint">
                  {canReuseConfiguredCredentials
                    ? 'Your server-configured Immich credentials will be used to continue.'
                    : 'Enter both the Immich server URL and API key to enable the continue button.'}
                </p>

                {testError && (
                  <div id="install-test-error" className="admin-error" role="alert">
                    {testError}
                  </div>
                )}

                <div className="install-actions">
                  <button
                    type="submit"
                    className="admin-btn admin-btn-primary"
                    disabled={
                      testing ||
                      !apiUrl.trim() ||
                      (!canReuseConfiguredCredentials && !apiKey.trim())
                    }
                  >
                    {testing ? 'Testing connection…' : 'Test connection & continue'}
                  </button>
                </div>
              </form>
            )}

            {step === 1 && (
              <div className="install-albums">
                <p className="admin-hint">
                  Pick albums to publish. This step is <strong>optional</strong> — you can add or
                  rearrange albums later.
                </p>
                {hasExistingGallery && (
                  <p className="install-notice">
                    An existing <code>content/gallery.yaml</code> was detected and will be kept as
                    is — album picks here will not overwrite it.
                  </p>
                )}

                {albums.length === 0 ? (
                  <div className="install-empty">
                    <p>
                      {loaded
                        ? 'No albums found on this Immich server.'
                        : 'Albums could not be loaded.'}
                    </p>
                    <p className="admin-hint">You can still continue and add albums later.</p>
                  </div>
                ) : (
                  <>
                    <div className="admin-field">
                      <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search albums…"
                        aria-label="Search albums"
                      />
                    </div>

                    <div className="install-albums__toolbar">
                      <span className="install-albums__count">
                        {selectedCount} of {albums.length} selected
                      </span>
                      <div className="install-albums__bulk">
                        <button
                          type="button"
                          className="admin-btn admin-btn-xs"
                          disabled={filteredAlbums.length === 0}
                          onClick={selectAllFiltered}
                        >
                          Select all
                        </button>
                        {selectedCount > 0 && (
                          <button
                            type="button"
                            className="admin-btn admin-btn-xs admin-btn-ghost"
                            onClick={clearSelection}
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>

                    <ul className="install-albums__list">
                      {filteredAlbums.map((album) => {
                        const thumbSrc = album.thumbnailAssetId
                          ? thumbUrls[album.thumbnailAssetId]
                          : undefined;
                        return (
                          <li key={album.id}>
                            <label className="install-albums__item">
                              <input
                                type="checkbox"
                                checked={!!selected[album.id]}
                                onChange={() => toggleAlbum(album.id)}
                              />
                              <span className="install-albums__thumb-wrap" aria-hidden="true">
                                {thumbSrc ? (
                                  // eslint-disable-next-line @next/next/no-img-element -- blob URL fetched with setup token
                                  <img className="install-albums__thumb" src={thumbSrc} alt="" />
                                ) : (
                                  <span className="install-albums__thumb-placeholder" />
                                )}
                              </span>
                              <span className="install-albums__name">{album.albumName}</span>
                              <span className="install-albums__meta">
                                {album.assetCount} photo{album.assetCount === 1 ? '' : 's'}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                      {filteredAlbums.length === 0 && (
                        <li className="install-empty">No albums match “{search}”.</li>
                      )}
                    </ul>
                  </>
                )}

                <div className="install-actions">
                  <button className="admin-btn" onClick={() => setStep(0)} disabled={installing}>
                    Back
                  </button>
                  <button
                    className="admin-btn admin-btn-primary"
                    onClick={() => setStep(2)}
                    disabled={installing}
                  >
                    {selectedCount > 0
                      ? `Continue with ${selectedCount} album${selectedCount === 1 ? '' : 's'}`
                      : 'Skip — continue with no albums'}
                  </button>
                </div>
              </div>
            )}

            {step === 2 && (
              <form
                className="install-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (validateSiteStep()) setStep(3);
                }}
              >
                {hasExistingSettings && (
                  <p className="install-notice">
                    An existing <code>content/settings.yaml</code> was detected and will be kept as
                    is — site title, subtitle, and theme below will not overwrite it.
                  </p>
                )}
                <div className="admin-field">
                  <label htmlFor="install-title">Site title</label>
                  <input
                    id="install-title"
                    type="text"
                    value={siteTitle}
                    onChange={(e) => setSiteTitle(e.target.value)}
                    placeholder="My Photography"
                    autoFocus
                  />
                </div>

                <div className="admin-field">
                  <label htmlFor="install-subtitle">Subtitle</label>
                  <input
                    id="install-subtitle"
                    type="text"
                    value={siteSubtitle}
                    onChange={(e) => setSiteSubtitle(e.target.value)}
                    placeholder="A visual journal"
                  />
                </div>

                <div className="admin-field">
                  <label htmlFor="install-theme">Theme</label>
                  <select
                    id="install-theme"
                    value={theme}
                    onChange={(e) => setTheme(e.target.value)}
                  >
                    {THEME_OPTIONS.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <p className="admin-hint">
                    {THEME_OPTIONS.find((t) => t.value === theme)?.description}
                  </p>
                </div>

                <div className="install-divider">
                  <span>Optional — admin panel</span>
                </div>

                {hasEnvAdminPassword && (
                  <p className="install-notice">
                    <code>ADMIN_PASSWORD</code> is already configured in the environment. The admin
                    panel will stay enabled even if you leave this field blank.
                  </p>
                )}

                {hasProxyAdminAuth && (
                  <p className="install-notice">
                    Reverse-proxy admin authentication is enabled via <code>ADMIN_AUTH_HEADER</code>
                    . You can leave the admin password blank.
                  </p>
                )}

                <div className="admin-field">
                  <label htmlFor="install-admin-password">Admin password</label>
                  <input
                    id="install-admin-password"
                    type="password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder={
                      hasEnvAdminPassword
                        ? 'Using ADMIN_PASSWORD from environment'
                        : hasProxyAdminAuth
                          ? 'Optional — reverse-proxy auth is enabled'
                          : 'Leave empty to disable the admin panel'
                    }
                    aria-invalid={Boolean(passwordError)}
                    aria-describedby={passwordError ? 'install-password-error' : undefined}
                  />
                </div>

                {adminPassword && (
                  <div className="admin-field">
                    <label htmlFor="install-admin-confirm">Repeat admin password</label>
                    <input
                      id="install-admin-confirm"
                      type="password"
                      value={adminConfirm}
                      onChange={(e) => setAdminConfirm(e.target.value)}
                      placeholder="Repeat the password"
                      aria-invalid={Boolean(passwordError)}
                      aria-describedby={passwordError ? 'install-password-error' : undefined}
                    />
                  </div>
                )}

                {passwordError && (
                  <div id="install-password-error" className="admin-error" role="alert">
                    {passwordError}
                  </div>
                )}

                <div className="install-actions">
                  <button
                    type="button"
                    className="admin-btn"
                    onClick={() => setStep(1)}
                    disabled={installing}
                  >
                    Back
                  </button>
                  <button type="submit" className="admin-btn admin-btn-primary">
                    Review install
                  </button>
                </div>
              </form>
            )}

            {step === 3 && (
              <div className="install-review">
                <dl className="install-review__list">
                  <div>
                    <dt>Immich server</dt>
                    <dd>{apiUrl}</dd>
                  </div>
                  <div>
                    <dt>Albums</dt>
                    <dd>
                      {selectedCount > 0
                        ? `${selectedCount} selected`
                        : 'None — you can add them later'}
                    </dd>
                  </div>
                  <div>
                    <dt>Site title</dt>
                    <dd>{siteTitle || 'Gallery'}</dd>
                  </div>
                  <div>
                    <dt>Theme</dt>
                    <dd>{THEME_OPTIONS.find((t) => t.value === theme)?.label}</dd>
                  </div>
                  <div>
                    <dt>Admin panel</dt>
                    <dd>
                      {adminEnabled
                        ? hasEnvAdminPassword && hasProxyAdminAuth
                          ? 'Enabled (via ADMIN_PASSWORD and ADMIN_AUTH_HEADER)'
                          : hasEnvAdminPassword
                            ? 'Enabled (via ADMIN_PASSWORD env)'
                            : hasProxyAdminAuth
                              ? 'Enabled (via ADMIN_AUTH_HEADER proxy auth)'
                              : 'Enabled'
                        : 'Disabled'}
                    </dd>
                  </div>
                </dl>

                {installError && (
                  <div id="install-error" className="admin-error" role="alert">
                    {installError}
                  </div>
                )}

                <div className="install-actions">
                  <button className="admin-btn" onClick={() => setStep(2)} disabled={installing}>
                    Back
                  </button>
                  <button
                    className="admin-btn admin-btn-primary"
                    onClick={runInstall}
                    disabled={installing}
                  >
                    {installing ? 'Installing…' : 'Install'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
