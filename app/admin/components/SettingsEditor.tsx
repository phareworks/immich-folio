'use client';

/**
 * The settings form: loading, the section nav, dirty tracking and saving.
 * Each section is its own component in ./settings/ (#554) and edits the one
 * `settings` object through `update()`; About brings its own file and save
 * path through useAboutEditor().
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import * as Icons from './Icons';
import SaveBar, { type SaveStatus } from './SaveBar';
import { useUnsavedGuard } from './useUnsavedGuard';
import { useDraft } from './useDraft';
import { useLatest } from './useLatest';
import DraftNotice from './DraftNotice';
import { useContentRestored } from './contentRestored';
import { reportIfSessionExpired } from './sessionExpiry';
import { useVersionedSave } from './useVersionedSave';
import type { Settings, SectionProps } from './settings/types';
import type { EnvLocks } from '@/lib/admin/envLocks';
import { validateSettingValues } from '@/lib/config/settingValues';
import {
  CONTACT_RETENTION_MAX,
  PHOTO_GRID_COLUMNS_MAX,
  PHOTO_GRID_COLUMNS_MIN,
  PHOTO_GRID_GAP_MAX,
} from '@/lib/config/schema';
import { THEME_RADIUS_MAX } from '@/lib/config/theme';
import { CUSTOM_TILE_MAX_ZOOM_MAX, CUSTOM_TILE_MAX_ZOOM_MIN } from '@/lib/mapTiles';
import type { SettingsFieldError } from '@/lib/config/settingsSchema';
import GeneralSection from './settings/GeneralSection';
import ThemeSection from './settings/ThemeSection';
import GridSection from './settings/GridSection';
import FooterSection from './settings/FooterSection';
import LegalSection from './settings/LegalSection';
import SeoSection from './settings/SeoSection';
import SecuritySection from './settings/SecuritySection';
import AboutSection, { useAboutEditor } from './settings/AboutSection';
import { usePrivacyEditor } from './PrivacyEditor';
import { SettingsFilterContext } from './settings/fields';
import { sameDraft } from './sameDraft';
import { useAdminDictionary } from './AdminI18n';
import { adminGet } from './useAdminFetch';

/** Nav order; the labels come from the dictionary (`settings.editor.sections`). */
const SETTINGS_SECTIONS = [
  'general',
  'theme',
  'grid',
  'footer',
  'legal',
  'seo',
  'security',
  'about',
] as const;

function withoutSitePassword(settings: Settings): Settings {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { sitePassword, ...rest } = settings;
  return rest;
}

function withSitePasswordOf(draft: Settings, source: Settings): Settings {
  return source.sitePassword === undefined
    ? draft
    : { ...draft, sitePassword: source.sitePassword };
}

export default function SettingsEditor() {
  const router = useRouter();
  const dict = useAdminDictionary();
  const t = dict.settings.editor;
  // Read here rather than passed in: the editor is mounted by the settings
  // layout, which does not receive the child route's params.
  const section = useParams<{ section?: string }>()?.section;
  // An unknown section in the URL falls back to General instead of an empty panel.
  const activeSection = SETTINGS_SECTIONS.some((id) => id === section)
    ? (section as string)
    : 'general';
  const [settings, setSettings] = useState<Settings>({});
  /** Resolved site URL and its origin, so the panel can name SITE_URL (#472). */
  const [siteUrlInfo, setSiteUrlInfo] = useState<{
    effective: string | null;
    source: 'env' | 'settings' | 'none';
  } | null>(null);
  /** Fields an environment variable overrides, path to variable name (#605). */
  const [envLocks, setEnvLocks] = useState<EnvLocks>({});
  /** SITE_TITLE, the first fallback for an empty title (QA A-15). */
  const [siteTitleEnv, setSiteTitleEnv] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  /**
   * Set when the settings could not be fetched. It blocks saving, because an
   * empty form saved over a live settings.yaml replaces it with whatever one
   * field the user happened to touch.
   */
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Set by any edit; `dirty` below also asks whether the edits changed anything. */
  const [edited, setDirty] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const filterInputRef = useRef<HTMLInputElement>(null);
  const skipNextSlashRef = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const matchBadgeRef = useRef<HTMLSpanElement>(null);

  const about = useAboutEditor(activeSection === 'about');
  const privacy = usePrivacyEditor(activeSection === 'legal');

  // Unsaved edits survive a tab switch, Reload or Logout the way the page
  // builder's and the journal's do (#592) — useUnsavedGuard only covers
  // leaving the browser.
  const [serverSettings, setServerSettings] = useState<Settings>({});
  const initialPresetRef = useRef<string | null>(null);
  const initialAccentRef = useRef<{ accent: string; adminAccent: string } | null>(null);
  const latestServerTheme = useLatest(serverSettings.theme);
  // Typing a value back to what was saved is not an unsaved change (QA A-19).
  const dirty = edited && !sameDraft(settings, serverSettings);
  // The draft never sees `sitePassword`: sessionStorage is readable by any
  // script on the admin origin, and until it is saved (and hashed) the field
  // holds the password as typed. A restored draft takes the password from the
  // server instead; a new one is typed again after a reload.
  const settingsDraft = useDraft<Settings>('settings', withoutSitePassword(settings), dirty);
  /** The form as last rendered: tells a finished save whether editing went on meanwhile. */
  const latestSettings = useLatest(settings);
  /** settings.yaml as loaded, sent back on save so a change elsewhere is caught (#601). */
  const versionRef = useRef<string | null>(null);
  const versionedSave = useVersionedSave();
  const saveStatusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSaveStatusTimer = useCallback(() => {
    if (saveStatusTimerRef.current !== null) {
      clearTimeout(saveStatusTimerRef.current);
      saveStatusTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearSaveStatusTimer(), [clearSaveStatusTimer]);

  useEffect(() => {
    loadSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A restored settings.yaml replaces what this editor loaded. (About handles
  // its own file in useAboutEditor.)
  useContentRestored(({ target }) => {
    if (target === 'settings') loadSettings();
  });

  // Sync picked preset & accent color to document element immediately for live feedback
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (initialPresetRef.current === null && initialAccentRef.current === null) {
      initialPresetRef.current = root.getAttribute('data-preset');
      initialAccentRef.current = {
        accent: root.style.getPropertyValue('--accent'),
        adminAccent: root.style.getPropertyValue('--admin-accent'),
      };
    }

    if (settings.theme?.preset) {
      root.setAttribute('data-preset', settings.theme.preset);
    } else if (initialPresetRef.current) {
      root.setAttribute('data-preset', initialPresetRef.current);
    } else {
      root.removeAttribute('data-preset');
    }

    if (settings.theme?.accent) {
      root.style.setProperty('--accent', settings.theme.accent);
      root.style.setProperty('--admin-accent', settings.theme.accent);
    } else {
      if (initialAccentRef.current?.accent) {
        root.style.setProperty('--accent', initialAccentRef.current.accent);
      } else {
        root.style.removeProperty('--accent');
      }
      if (initialAccentRef.current?.adminAccent) {
        root.style.setProperty('--admin-accent', initialAccentRef.current.adminAccent);
      } else {
        root.style.removeProperty('--admin-accent');
      }
    }
  }, [settings.theme?.preset, settings.theme?.accent]);

  // Restore saved theme attributes/styles when leaving the editor with unsaved edits.
  useEffect(() => {
    return () => {
      if (typeof document === 'undefined') return;
      const root = document.documentElement;
      const saved = latestServerTheme.current;
      if (saved?.preset) {
        root.setAttribute('data-preset', saved.preset);
      } else if (initialPresetRef.current) {
        root.setAttribute('data-preset', initialPresetRef.current);
      } else {
        root.removeAttribute('data-preset');
      }
      if (saved?.accent) {
        root.style.setProperty('--accent', saved.accent);
        root.style.setProperty('--admin-accent', saved.accent);
      } else {
        if (initialAccentRef.current?.accent) {
          root.style.setProperty('--accent', initialAccentRef.current.accent);
        } else {
          root.style.removeProperty('--accent');
        }
        if (initialAccentRef.current?.adminAccent) {
          root.style.setProperty('--admin-accent', initialAccentRef.current.adminAccent);
        } else {
          root.style.removeProperty('--admin-accent');
        }
      }
    };
  }, [latestServerTheme]);

  // ── Keyboard shortcut: ⌘+S / Ctrl+S ─────────────────────────
  const handleSaveRef = useCallback(() => {
    saveAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, saving, settings, about, privacy]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        handleSaveRef();
        return;
      }
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      if (
        e.key === '/' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        tag !== 'INPUT' &&
        tag !== 'TEXTAREA' &&
        tag !== 'SELECT' &&
        !active?.isContentEditable
      ) {
        e.preventDefault();
        skipNextSlashRef.current = true;
        filterInputRef.current?.focus();
        filterInputRef.current?.select();
        setTimeout(() => {
          skipNextSlashRef.current = false;
        }, 100);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSaveRef]);

  useEffect(() => {
    if (!filterQuery.trim() || !matchBadgeRef.current) return;
    const count = stageRef.current?.querySelectorAll('.settings-split-row').length ?? 0;
    matchBadgeRef.current.textContent = t.v3.filterCount(count);
  }, [filterQuery, activeSection, loading, t.v3]);

  useUnsavedGuard(dirty || about.dirty || privacy.dirty);

  async function loadSettings() {
    setLoading(true);
    setLoadError(null);
    // A 401 also drops the whole panel back to the login screen (#596);
    // adminGet raises that and words the error for the moment before.
    const r = await adminGet<{
      settings?: Settings;
      siteUrl?: NonNullable<typeof siteUrlInfo>;
      envLocks?: EnvLocks;
      version?: unknown;
      siteTitleEnv?: unknown;
    }>('/api/admin/settings', dict.shell);
    if (r.error !== null) {
      setLoadError(r.error);
      setLoading(false);
      return;
    }
    const { settings: data, siteUrl, envLocks: locks, version, siteTitleEnv: titleEnv } = r.data;
    const loaded: Settings = data || {};
    versionRef.current = typeof version === 'string' ? version : null;
    setServerSettings(loaded);
    const restoredDraft = settingsDraft.load(JSON.stringify(withoutSitePassword(loaded)));
    const restored = restoredDraft && withSitePasswordOf(restoredDraft, loaded);
    setSettings(restored ?? loaded);
    setDirty(restored !== null);
    setSiteUrlInfo(siteUrl ?? null);
    setEnvLocks(locks ?? {});
    setSiteTitleEnv(typeof titleEnv === 'string' ? titleEnv : null);
    setLoading(false);
  }

  /** Write several paths in one state update — used by the metadata master switch. */
  function updateMany(entries: Record<string, unknown>) {
    setSettings((s) => {
      const copy = JSON.parse(JSON.stringify(s));
      for (const [path, value] of Object.entries(entries)) {
        const parts = path.split('.');
        let obj = copy;
        for (let i = 0; i < parts.length - 1; i++) {
          if (!obj[parts[i]]) obj[parts[i]] = {};
          obj = obj[parts[i]];
        }
        obj[parts[parts.length - 1]] = value;
      }
      return copy;
    });
    clearSaveStatusTimer();
    setDirty(true);
    setSaveStatus(null);
  }

  function update(path: string, value: unknown) {
    setSettings((s) => {
      const copy = JSON.parse(JSON.stringify(s));
      const parts = path.split('.');
      // Paths are literals in the section components, but a key like
      // `__proto__` would write through to Object.prototype (CodeQL
      // js/prototype-pollution-utility).
      if (parts.some((p) => p === '__proto__' || p === 'constructor' || p === 'prototype')) {
        return s;
      }
      let obj = copy;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!obj[parts[i]]) obj[parts[i]] = {};
        obj = obj[parts[i]];
      }
      const key = parts[parts.length - 1];
      if (value === '' || value === undefined) {
        delete obj[key];
      } else {
        obj[key] = value;
      }
      return copy;
    });
    clearSaveStatusTimer();
    setDirty(true);
    setSaveStatus(null);
  }

  async function handleSave() {
    // The form is not rendered in this state, but Cmd+S still reaches here.
    if (loadError) return;

    clearSaveStatusTimer();
    setSaving(true);
    setSaveStatus(null);

    const sent = settings;
    // Clean up empty objects
    const cleaned = JSON.parse(JSON.stringify(sent));
    for (const key of Object.keys(cleaned)) {
      if (typeof cleaned[key] === 'object' && Object.keys(cleaned[key]).length === 0) {
        delete cleaned[key];
      }
    }

    try {
      const result = await versionedSave(
        '/api/admin/settings',
        { settings: cleaned },
        versionRef,
        'settings',
      );

      if (result.kind === 'reload') {
        settingsDraft.discard();
        await loadSettings();
      } else if (result.kind === 'keep') {
        setSaveStatus({ kind: 'error', message: t.conflict });
      } else if (result.kind === 'saved') {
        const data = result.data;
        // The site password is stored hashed (#690); show that, not the typed text.
        const stored: Settings =
          typeof data.sitePassword === 'string'
            ? { ...cleaned, sitePassword: data.sitePassword }
            : cleaned;
        // Edited while the request was out: those edits are not saved yet, so
        // they stay dirty, and a password retyped meanwhile is not replaced.
        const editedMeanwhile = latestSettings.current !== sent;
        if (typeof data.sitePassword === 'string') {
          const hashed = data.sitePassword;
          setSettings((s) =>
            s.sitePassword === sent.sitePassword ? { ...s, sitePassword: hashed } : s,
          );
        }
        setServerSettings(stored);
        settingsDraft.saved(JSON.stringify(withoutSitePassword(stored)), editedMeanwhile);
        if (!editedMeanwhile) setDirty(false);
        setSaveStatus({
          kind: 'success',
          message: t.saved,
        });
        router.refresh();
        clearSaveStatusTimer();
        saveStatusTimerRef.current = setTimeout(() => setSaveStatus(null), 10000);
      } else if (!reportIfSessionExpired(result.res)) {
        const err = result.data ?? {};
        // A rejected save names the fields that caused it. Listing them beats
        // "could not be saved" over a form with forty inputs; the value
        // checks also stand next to their inputs (fieldErrors).
        const fields: string[] = Array.isArray(err.fields)
          ? err.fields.map((f: { field?: string; message?: string }) =>
              f.message ? `${f.field || 'settings'}: ${f.message}` : f.field || 'settings',
            )
          : [];
        setSaveStatus({
          kind: 'error',
          message: dict.common.errorWith(
            `${err.error ?? `HTTP ${result.res.status}`}${fields.length ? ` — ${fields.join(', ')}` : ''}`,
          ),
        });
      }
    } catch {
      setSaveStatus({ kind: 'error', message: dict.common.errorWith(t.saveFailed) });
    } finally {
      setSaving(false);
    }
  }

  /**
   * Save whatever is unsaved, in either file. The owner edits one set of
   * settings; that About lives in about.md and the rest in settings.yaml is
   * not theirs to keep track of.
   */
  function saveAll() {
    if (dirty && !saving) handleSave();
    if (about.dirty && !about.saving) about.save();
    if (privacy.dirty && !privacy.saving) void privacy.save();
  }

  function discardSettings() {
    clearSaveStatusTimer();
    settingsDraft.discard();
    setSettings(serverSettings);
    setDirty(false);
    setSaveStatus(null);
  }

  function discardAll() {
    if (dirty) discardSettings();
    if (about.dirty) about.discardDraft();
    if (privacy.dirty) privacy.discardDraft();
  }

  if (loading) {
    return (
      <div className="admin-loading">
        <div className="admin-spinner" />
      </div>
    );
  }

  /**
   * Deliberately replaces the form rather than sitting above it. An empty form
   * is indistinguishable from a site with no settings yet, and editing one
   * field in it used to publish that field as the entire settings.yaml.
   */
  if (loadError) {
    return (
      <div className="admin-error" role="alert">
        <strong>{t.loadErrorTitle}</strong> {loadError}
        <p>{t.loadErrorBody}</p>
        <button className="admin-btn admin-btn-secondary" onClick={loadSettings}>
          {dict.common.retry}
        </button>
      </div>
    );
  }

  // An error from any save wins over the others' success.
  const saveBarStatus: SaveStatus =
    [saveStatus, about.status, privacy.status].find((st) => st?.kind === 'error') ??
    saveStatus ??
    about.status ??
    privacy.status;

  const v = t.validation;
  const formatFieldError = (err: SettingsFieldError): string => {
    switch (err.code) {
      case 'url':
        return v.url;
      case 'accent':
        return v.accent;
      case 'radius':
        return v.radius(THEME_RADIUS_MAX);
      case 'gridColumns':
        return v.gridColumns(PHOTO_GRID_COLUMNS_MIN, PHOTO_GRID_COLUMNS_MAX);
      case 'gridGap':
        return v.gridGap(PHOTO_GRID_GAP_MAX);
      case 'retentionDays':
        return v.retentionDays(CONTACT_RETENTION_MAX);
      case 'navLinkLabel':
        return v.navLinkLabel;
      case 'navLinkUrl':
        return v.navLinkUrl;
      case 'mapTileUrl':
        return v.mapTileUrl;
      case 'mapTileAttribution':
        return v.mapTileAttribution;
      case 'mapTileAttributionUrl':
        return v.mapTileAttributionUrl;
      case 'mapTileMaxZoom':
        return v.mapTileMaxZoom(CUSTOM_TILE_MAX_ZOOM_MIN, CUSTOM_TILE_MAX_ZOOM_MAX);
      default:
        return err.message;
    }
  };
  const fieldErrors = Object.fromEntries(
    validateSettingValues(settings).map((e) => [e.field, formatFieldError(e)]),
  );
  const props: SectionProps = { settings, update, updateMany, envLocks, fieldErrors };

  return (
    <div className="settings-editor">
      {/* One bar for both files, on every section: an About edit stays visible
          from Theme, and a settings edit from About. */}
      <SaveBar
        dirty={dirty || about.dirty || privacy.dirty}
        saving={saving || about.saving || privacy.saving}
        status={saveBarStatus}
        onSave={saveAll}
        onDiscard={discardAll}
        showVisitOnSave
        label={t.saveChanges}
      />

      <DraftNotice
        status={settingsDraft.status}
        subject="settings"
        onDiscard={discardSettings}
        onRestore={() => {
          const value = settingsDraft.takeConflicting();
          if (!value) return;
          setSettings(withSitePasswordOf(value, serverSettings));
          setDirty(true);
        }}
        onDismiss={settingsDraft.dismiss}
      />
      <DraftNotice
        status={about.draftStatus}
        subject="about"
        onDiscard={about.discardDraft}
        onRestore={about.restoreDraft}
        onDismiss={about.dismissDraft}
      />
      <DraftNotice
        status={privacy.draftStatus}
        subject="privacy"
        onDiscard={privacy.discardDraft}
        onRestore={privacy.restoreDraft}
        onDismiss={privacy.dismissDraft}
      />

      <header className="settings-topbar">
        <nav className="settings-tabs" aria-label={t.title}>
          {SETTINGS_SECTIONS.map((id) => (
            <Link
              key={id}
              href={`/admin/settings/${id}`}
              className={`settings-tab ${activeSection === id ? 'active' : ''}`}
              aria-current={activeSection === id ? 'page' : undefined}
              onClick={() => setFilterQuery('')}
            >
              {t.sections[id]}
            </Link>
          ))}
        </nav>
        <div className="settings-topbar-right">
          <div className="settings-filter">
            <Icons.IconSearch size={13} />
            <input
              ref={filterInputRef}
              type="search"
              value={filterQuery}
              onChange={(e) => {
                const next = e.target.value;
                if (skipNextSlashRef.current) {
                  skipNextSlashRef.current = false;
                  if (next === '/' || next === `${filterQuery}/`) return;
                }
                setFilterQuery(next);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setFilterQuery('');
                  e.currentTarget.blur();
                }
              }}
              placeholder={t.v3.filterPlaceholder}
              aria-label={t.v3.filterPlaceholder}
            />
            {!filterQuery && <kbd className="settings-filter-kbd">/</kbd>}
          </div>
        </div>
      </header>

      <div className="settings-page-bar">
        <div className="settings-page-bar-title">
          <span className="settings-page-kicker">{t.kicker}</span>
          <h1>{t.sections[activeSection as (typeof SETTINGS_SECTIONS)[number]]}</h1>
        </div>
        <div className="settings-page-bar-meta">
          {filterQuery.trim() && (
            <span ref={matchBadgeRef} className="v3-mono-badge" aria-live="polite" />
          )}
          <span className="settings-live-sync" title={t.description}>
            <span className="settings-live-sync-dot" aria-hidden="true" />
            {t.v3.liveSync}
          </span>
        </div>
      </div>

      {/* Content */}
      <SettingsFilterContext.Provider value={filterQuery}>
        <div ref={stageRef} className="settings-content settings-sections-stage">
          {activeSection === 'general' && <GeneralSection {...props} siteTitleEnv={siteTitleEnv} />}
          {activeSection === 'theme' && <ThemeSection {...props} />}
          {activeSection === 'grid' && <GridSection {...props} />}
          {activeSection === 'footer' && <FooterSection {...props} />}
          {activeSection === 'legal' && <LegalSection {...props} privacy={privacy} />}
          {activeSection === 'seo' && <SeoSection {...props} siteUrlInfo={siteUrlInfo} />}
          {activeSection === 'security' && <SecuritySection {...props} />}
          {activeSection === 'about' && <AboutSection about={about} />}
          {filterQuery.trim() && <div className="settings-filter-empty">{t.v3.filterEmpty}</div>}
        </div>
      </SettingsFilterContext.Provider>
    </div>
  );
}
