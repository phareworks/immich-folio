'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  parseJournalMarkdown,
  sanitizeSlug,
  serializeJournalMarkdown,
  slugFieldValue,
  type ParsedJournal,
} from '@/lib/journal';
import {
  describeCollision,
  pageSlugCollision,
  type PageSummary,
  type SlugTakenBy,
} from '@/lib/pages';
import PasswordField from '../fields/PasswordField';
import { IconFileText, IconTrash } from '../Icons';
import { useConfirm } from '../ConfirmDialog';
import { useNotify } from '../Notifications';
import { reportIfSessionExpired } from '../sessionExpiry';
import { useVersionedSave } from '../useVersionedSave';
import { useDraft } from '../useDraft';
import { useUnsavedGuard } from '../useUnsavedGuard';
import DraftNotice from '../DraftNotice';
import { useLatest } from '../useLatest';
import type { GalleryVersionChange } from '@/lib/admin/pageRefs';
import { useAdminDictionary } from '../AdminI18n';
import { adminGet } from '../useAdminFetch';
import { withBasePath } from '@/lib/basePath';

/** Metadata draft persisted in sessionStorage — deliberately omits `password`. */
interface PageMetaDraft {
  title: string;
  slugInput: string;
  draft: boolean;
  description: string;
}

function pageMetaFingerprint(slug: string, fm: ParsedJournal['frontmatter']): string {
  return JSON.stringify({
    title: fm.title || '',
    slugInput: slug,
    draft: !!fm.draft,
    description: fm.description || '',
  });
}

export interface PagePanelSaveHandle {
  dirty: boolean;
  saving: boolean;
  canSave: boolean;
  save: () => Promise<boolean>;
  discard: () => void;
}

interface PagePanelProps {
  slug: string;
  /** Whether gallery.yaml (as edited in the builder) lists the page. */
  inMenu: boolean;
  onToggleMenu: () => void;
  /** Slugs a page may not take. */
  taken: SlugTakenBy;
  /** The other pages' slugs, which a rename must not take either. */
  otherPageSlugs: string[];
  /**
   * `galleryVersion` is set when the server rewrote gallery.yaml's menu, so
   * the builder can follow that change without mistaking it for a foreign
   * edit (#601).
   */
  onSaved: (
    oldSlug: string,
    page: PageSummary,
    menuRenamed: boolean,
    galleryVersion?: GalleryVersionChange | null,
  ) => void;
  onDeleted: (
    slug: string,
    removedFromMenu: boolean,
    galleryVersion?: GalleryVersionChange | null,
  ) => void;
  /** Optional hook allowing PageBuilder's SaveBar and ⌘S to coordinate with this panel. */
  onDirtyStateChange?: (handle: PagePanelSaveHandle | null) => void;
}

/**
 * A content page selected in the structure list (#722): its settings, saved
 * to content/pages/<slug>.md with the panel's own button. "Show in menu" is
 * the one exception — it edits gallery.yaml, so it goes with the builder's
 * Save like every other change to the menu.
 */
export default function PagePanel({
  slug,
  inMenu,
  onToggleMenu,
  taken,
  otherPageSlugs,
  onSaved,
  onDeleted,
  onDirtyStateChange,
}: PagePanelProps) {
  const dict = useAdminDictionary();
  const t = dict.pages.pagePanel;
  const confirm = useConfirm();
  const notify = useNotify();
  const router = useRouter();
  const [parsedState, setParsed] = useState<ParsedJournal | null>(null);
  const [loadErrorState, setLoadError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [slugInput, setSlugInput] = useState(slug);
  const [draft, setDraft] = useState(false);
  const [password, setPassword] = useState<string | undefined>(undefined);
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  /** The page file as loaded, sent back on save (#601). */
  const versionRef = useRef<string | null>(null);
  const versionedSave = useVersionedSave();
  /** Bumped to load the file again — "Reload" in the conflict prompt. */
  const [reloadKey, setReloadKey] = useState(0);

  // What was loaded belongs to one slug and reload: until that one answers,
  // the panel shows neither the previous page nor its error.
  const loadKey = `${reloadKey}:${slug}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const current = loadedKey === loadKey;
  const parsed = current ? parsedState : null;
  const loadError = current ? loadErrorState : null;

  // The field keeps what is typed, a trailing "-" included; the page moves to
  // the finished slug.
  const targetSlug = slugInput ? sanitizeSlug(slugInput) : '';

  const fm = parsed?.frontmatter;
  const metaDirty =
    !!fm &&
    (title !== (fm.title || '') ||
      targetSlug !== slug ||
      draft !== !!fm.draft ||
      description !== (fm.description || ''));
  const dirty = !!fm && (metaDirty || (password || '') !== (fm.password || ''));

  useUnsavedGuard(dirty);

  const metaDraft = useDraft<PageMetaDraft>(
    `page-meta-${slug}`,
    { title, slugInput, draft, description },
    metaDirty,
  );
  const loadMetaDraft = metaDraft.load;
  const latestMeta = useLatest({ title, slugInput, draft, description });

  useEffect(() => {
    let cancelled = false;
    adminGet<{ page: { rawMarkdown: string }; version?: string }>(
      `/api/admin/pages/${encodeURIComponent(slug)}`,
      dict.shell,
    ).then((r) => {
      if (cancelled) return;
      setLoadedKey(loadKey);
      if (r.error !== null) {
        setParsed(null);
        setLoadError(r.status === 404 ? t.noFile : r.error);
        return;
      }
      setLoadError(null);
      const data = r.data;
      versionRef.current = data.version ?? null;
      const p = parseJournalMarkdown(data.page.rawMarkdown);
      setParsed(p);
      const restored = loadMetaDraft(pageMetaFingerprint(slug, p.frontmatter));
      setTitle(restored ? restored.title : p.frontmatter.title || '');
      setSlugInput(restored ? restored.slugInput : slug);
      setDraft(restored ? restored.draft : !!p.frontmatter.draft);
      setPassword(p.frontmatter.password || undefined);
      setDescription(restored ? restored.description : p.frontmatter.description || '');
    });
    return () => {
      cancelled = true;
    };
    // `t` only words the error; a language switch need not reload the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadKey]);

  const renaming = targetSlug !== slug;
  const collision = renaming
    ? otherPageSlugs.includes(targetSlug)
      ? t.exists(targetSlug)
      : (() => {
          const c = pageSlugCollision(targetSlug, taken);
          return c ? describeCollision(targetSlug, c, dict.pages.collision) : null;
        })()
    : null;
  const canSave = !!parsed && dirty && !collision && !!title.trim();

  const discardDraft = useCallback(() => {
    metaDraft.discard();
    if (!parsed) return;
    setTitle(parsed.frontmatter.title || '');
    setSlugInput(slug);
    setDraft(!!parsed.frontmatter.draft);
    setPassword(parsed.frontmatter.password || undefined);
    setDescription(parsed.frontmatter.description || '');
  }, [metaDraft, parsed, slug]);

  const restoreConflictingDraft = useCallback(() => {
    const value = metaDraft.takeConflicting();
    if (!value) return;
    setTitle(value.title);
    setSlugInput(value.slugInput);
    setDraft(value.draft);
    setDescription(value.description);
  }, [metaDraft]);

  const save = useCallback(async (): Promise<boolean> => {
    if (!parsed || !dirty || collision || !title.trim()) return false;
    if (renaming) {
      const ok = await confirm({
        title: t.moveTitle(targetSlug),
        message: t.linksBreak(slug),
        confirmLabel: t.movePage,
      });
      if (!ok) return false;
    }
    const sentMeta: PageMetaDraft = { title, slugInput, draft, description };
    setSaving(true);
    try {
      const markdown = serializeJournalMarkdown({
        ...parsed,
        frontmatter: {
          ...parsed.frontmatter,
          title: title.trim(),
          draft: draft || undefined,
          password: password || undefined,
          description: description.trim() || undefined,
        },
      });
      const result = await versionedSave(
        `/api/admin/pages/${encodeURIComponent(slug)}`,
        { rawMarkdown: markdown, ...(renaming ? { newSlug: targetSlug } : {}) },
        versionRef,
        'page',
      );
      if (result.kind === 'reload') {
        metaDraft.discard();
        setReloadKey((k) => k + 1);
        return false;
      }
      if (result.kind === 'keep') {
        notify('error', t.notSavedConflict);
        return false;
      }
      if (result.kind === 'failed') {
        if (!reportIfSessionExpired(result.res)) {
          notify('error', result.data?.error || t.saveFailed);
        }
        return false;
      }
      const data = result.data as {
        page: { slug: string; rawMarkdown: string };
        menuRenamed?: boolean;
        galleryVersion?: GalleryVersionChange | null;
        /** The page was saved, but its menu entry in gallery.yaml was not updated. */
        warning?: string;
      };
      const written = parseJournalMarkdown(data.page.rawMarkdown);
      const editedMeanwhile =
        latestMeta.current.title !== sentMeta.title ||
        latestMeta.current.slugInput !== sentMeta.slugInput ||
        latestMeta.current.draft !== sentMeta.draft ||
        latestMeta.current.description !== sentMeta.description;
      metaDraft.saved(pageMetaFingerprint(data.page.slug, written.frontmatter), editedMeanwhile);
      setParsed(written);
      setPassword(written.frontmatter.password || undefined);
      const { title: ti, description: d, password: pw, draft: dr } = written.frontmatter;
      onSaved(
        slug,
        {
          slug: data.page.slug,
          frontmatter: { title: ti, description: d, password: pw, draft: dr },
        },
        data.menuRenamed === true,
        data.galleryVersion,
      );
      if (data.warning) notify('error', data.warning);
      else notify('success', t.saved);
      return true;
    } catch {
      notify('error', t.saveOffline);
      return false;
    } finally {
      setSaving(false);
    }
  }, [
    collision,
    confirm,
    description,
    dirty,
    draft,
    latestMeta,
    metaDraft,
    notify,
    onSaved,
    parsed,
    password,
    renaming,
    slug,
    slugInput,
    t,
    targetSlug,
    title,
    versionedSave,
  ]);

  const latestSave = useLatest(save);
  const latestDiscard = useLatest(discardDraft);

  useEffect(() => {
    if (!onDirtyStateChange) return;
    onDirtyStateChange({
      dirty,
      saving,
      canSave,
      save: () => latestSave.current(),
      discard: () => latestDiscard.current(),
    });
  }, [onDirtyStateChange, dirty, saving, canSave, latestSave, latestDiscard]);

  useEffect(() => {
    if (!onDirtyStateChange) return;
    return () => onDirtyStateChange(null);
  }, [onDirtyStateChange]);

  async function handleEditContentClick(e: React.MouseEvent<HTMLAnchorElement>) {
    if (!dirty) return;
    e.preventDefault();
    const ok = await confirm({
      title: dict.shell.draft.discardChanges,
      message: dict.shell.saveBar.unsaved,
      confirmLabel: dict.shell.draft.discardChanges,
      danger: true,
    });
    if (!ok) return;
    metaDraft.discard();
    router.push(`/admin/pages/edit/${encodeURIComponent(slug)}`);
  }

  async function remove() {
    const ok = await confirm({
      title: t.deleteTitle(title || slug),
      message: inMenu ? t.deleteMessageInMenu : t.deleteMessage,
      confirmLabel: t.deletePage,
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await fetch(withBasePath(`/api/admin/pages/${encodeURIComponent(slug)}`), {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (!reportIfSessionExpired(res)) notify('error', data?.error || t.deleteFailed);
        return;
      }
      onDeleted(slug, data?.removedFromMenu === true, data?.galleryVersion);
      metaDraft.discard();
      if (typeof data?.warning === 'string') notify('error', data.warning);
      else notify('success', t.deleted);
    } catch {
      notify('error', t.deleteOffline);
    }
  }

  if (loadError) {
    return (
      <section className="builder-section">
        <div className="builder-section-header">
          <h2>
            <IconFileText /> /{slug}
          </h2>
        </div>
        <div className="admin-error" role="alert">
          <strong>{t.loadFailed}</strong> {loadError}
          {inMenu && <p>{t.menuStillLists}</p>}
        </div>
        {inMenu && (
          <button type="button" className="admin-btn admin-btn-secondary" onClick={onToggleMenu}>
            {t.removeFromMenu}
          </button>
        )}
      </section>
    );
  }

  if (!parsed) {
    return (
      <div className="admin-loading">
        <div className="admin-spinner" />
      </div>
    );
  }

  return (
    <section className="builder-section page-panel">
      <div className="builder-section-header">
        <h2>
          <IconFileText /> {fm?.title || slug}
        </h2>
        <a
          href={withBasePath(`/${encodeURIComponent(slug)}`)}
          target="_blank"
          rel="noopener noreferrer"
          className="admin-btn admin-btn-xs admin-btn-ghost"
          title={t.openLive}
        >
          /{slug} ↗
        </a>
      </div>

      <DraftNotice
        status={metaDraft.status}
        subject="page"
        onDiscard={discardDraft}
        onRestore={restoreConflictingDraft}
        onDismiss={metaDraft.dismiss}
      />

      <div className="admin-field">
        <label htmlFor="page-title">{t.title}</label>
        <input id="page-title" value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>

      <div className="admin-field">
        <label htmlFor="page-slug">{t.url}</label>
        <div className="input-slug-wrapper">
          <input
            id="page-slug"
            className="subpage-name-input"
            value={slugInput}
            onChange={(e) => setSlugInput(slugFieldValue(e.target.value))}
            aria-describedby="page-slug-hint"
          />
          <span className="input-slug-preview">/{targetSlug}</span>
        </div>
        <span
          id="page-slug-hint"
          className={`admin-field-hint${collision ? ' admin-field-hint--error' : renaming ? ' admin-field-hint--warn' : ''}`}
        >
          {collision ? collision : renaming ? t.linksBreak(slug) : t.slugHint}
        </span>
      </div>

      <div className="page-panel-switches">
        <button type="button" className="setting-row" onClick={onToggleMenu} aria-pressed={inMenu}>
          <span className="setting-row-info">
            <span className="setting-row-title">{t.showInMenu}</span>
            <span className="setting-row-desc">
              {inMenu ? t.inMenuDesc : t.offMenuDesc} {t.savedWithStructure}
            </span>
          </span>
          <span className={`switch-toggle switch-toggle--sm ${inMenu ? 'on' : ''}`}>
            <span className="switch-slider" />
          </span>
        </button>

        <button
          type="button"
          className="setting-row"
          onClick={() => setDraft(!draft)}
          aria-pressed={draft}
        >
          <span className="setting-row-info">
            <span className="setting-row-title">{t.draft}</span>
            <span className="setting-row-desc">{t.draftDesc}</span>
          </span>
          <span className={`switch-toggle switch-toggle--sm ${draft ? 'on' : ''}`}>
            <span className="switch-slider" />
          </span>
        </button>
      </div>

      <div className="admin-field">
        <span className="admin-field-label">{t.password}</span>
        <PasswordField value={password} onChange={setPassword} label={t.pagePassword} />
      </div>

      <div className="admin-field">
        <label htmlFor="page-description">{t.seoDescription}</label>
        <textarea
          id="page-description"
          rows={2}
          value={description}
          placeholder={t.seoPlaceholder}
          onChange={(e) => setDescription(e.target.value.replace(/\s*\n\s*/g, ' '))}
        />
      </div>

      <div className="page-panel-actions">
        <Link
          href={`/admin/pages/edit/${encodeURIComponent(slug)}`}
          className="admin-btn admin-btn-secondary"
          onClick={handleEditContentClick}
        >
          {t.editContent}
        </Link>
        <button
          type="button"
          className="admin-btn admin-btn-primary"
          onClick={() => void save()}
          disabled={!canSave || saving}
        >
          {saving ? dict.common.saving : t.savePage}
        </button>
        <button
          type="button"
          className="admin-btn admin-btn-danger"
          onClick={remove}
          style={{ marginLeft: 'auto' }}
        >
          <IconTrash size={14} /> {dict.common.delete}
        </button>
      </div>
    </section>
  );
}
