'use client';

/**
 * Admin → Proofing: client links, their selections and the export.
 *
 * One card per link. Creating a link picks a client name and an album — any
 * Immich album, published or not — plus optional expiry and download rights.
 * A card expands into the selected photos and the export buttons.
 */

import { useEffect, useMemo, useState } from 'react';
import PageHeader from './PageHeader';
import * as Icons from './Icons';
import { reportIfSessionExpired } from './sessionExpiry';
import { useAdminFetch } from './useAdminFetch';
import AdminLoadState from './AdminLoadState';
import { useConfirm } from './ConfirmDialog';
import type { AdminProofPick, AdminProofSession } from '@/lib/admin/proofing-view';
import { rich, useAdminDictionary } from './AdminI18n';
import AlbumPicker from './AlbumPicker';
import { buildPublicLink } from '@/lib/admin/publicLink';

type AlbumOption = Parameters<typeof AlbumPicker>[0]['albums'][number];

type Download = AdminProofSession['download'];

/** In the order the download select offers them. */
const DOWNLOADS: Download[] = ['none', 'selection', 'album'];

function formatDate(iso: string | null, dateLocale: string): string {
  if (!iso) return '—';
  const date = iso.length === 10 ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return date.toLocaleDateString(dateLocale, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Changes; the loads go through useAdminFetch. */
async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (reportIfSessionExpired(res)) throw new Error('Session expired');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  return data as T;
}

function CreateForm({ onCreated }: { onCreated: () => void }) {
  const dict = useAdminDictionary();
  const p = dict.visitors.proofing;
  const t = p.create;
  const albumsLoad = useAdminFetch<{ albums: AlbumOption[] }>('/api/admin/albums');
  const albums = useMemo(
    () =>
      albumsLoad.data &&
      [...albumsLoad.data.albums].sort((a, b) => a.albumName.localeCompare(b.albumName)),
    [albumsLoad.data],
  );
  const [clientName, setClientName] = useState('');
  const [albumId, setAlbumId] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [expiresOn, setExpiresOn] = useState('');
  const [download, setDownload] = useState<Download>('none');
  const [limit, setLimit] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectedAlbum = useMemo(() => albums?.find((a) => a.id === albumId), [albums, albumId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/api/admin/proofing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientName,
          albumId,
          expiresOn: expiresOn || null,
          download,
          downloadLimit: download !== 'none' && limit ? Number(limit) : null,
        }),
      });
      setClientName('');
      setAlbumId('');
      setExpiresOn('');
      setDownload('none');
      setLimit('');
      onCreated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="analytics-panel proofing-create" onSubmit={submit}>
      <div className="analytics-section-title">
        <h3>
          <Icons.IconPlus size={16} /> {t.title}
        </h3>
      </div>
      <div className="proofing-create-grid">
        <div className="admin-field">
          <label htmlFor="proof-client">{t.client}</label>
          <input
            id="proof-client"
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            placeholder={t.clientPlaceholder}
            maxLength={120}
            required
          />
        </div>
        <div className="admin-field">
          <span id="proof-album-label" className="admin-field-label">
            {t.album}
          </span>
          <button
            id="proof-album"
            type="button"
            className="proofing-album-trigger"
            aria-labelledby="proof-album-label proof-album"
            disabled={!albums}
            onClick={() => setPickerOpen(true)}
          >
            {selectedAlbum
              ? `${selectedAlbum.albumName} (${selectedAlbum.assetCount})`
              : albums
                ? t.chooseAlbum
                : t.loadingAlbums}
          </button>
          {pickerOpen && albums && (
            <AlbumPicker
              albums={albums}
              usedAlbumIds={new Set()}
              onSelect={(id) => {
                setAlbumId(id);
                setPickerOpen(false);
              }}
              onClose={() => setPickerOpen(false)}
            />
          )}
        </div>
        <div className="admin-field">
          <label htmlFor="proof-expires">{t.validUntil}</label>
          <input
            id="proof-expires"
            type="date"
            value={expiresOn}
            onChange={(e) => setExpiresOn(e.target.value)}
          />
        </div>
        <div className="admin-field">
          <label htmlFor="proof-download">{t.downloads}</label>
          <select
            id="proof-download"
            value={download}
            onChange={(e) => setDownload(e.target.value as Download)}
          >
            {DOWNLOADS.map((key) => (
              <option key={key} value={key}>
                {p.downloads[key]}
              </option>
            ))}
          </select>
        </div>
        {download !== 'none' && (
          <div className="admin-field">
            <label htmlFor="proof-limit">{t.limit}</label>
            <input
              id="proof-limit"
              type="number"
              min={1}
              max={1000}
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              placeholder={t.unlimited}
            />
          </div>
        )}
      </div>
      <AdminLoadState loading={false} error={albumsLoad.error} onRetry={albumsLoad.reload} />
      {error && (
        <p id="proof-create-error" className="admin-error" role="alert">
          {error}
        </p>
      )}
      <div>
        <button
          type="submit"
          className="admin-btn admin-btn-primary"
          disabled={busy || !clientName.trim() || !albumId}
        >
          <Icons.IconLink size={14} /> {busy ? t.creating : t.submit}
        </button>
      </div>
    </form>
  );
}

function SessionCard({
  session,
  siteUrl,
  expanded,
  onToggle,
  onChanged,
}: {
  session: AdminProofSession;
  siteUrl?: string | null;
  expanded: boolean;
  onToggle: () => void;
  onChanged: () => void;
}) {
  const dict = useAdminDictionary();
  const p = dict.visitors.proofing;
  const t = p.card;
  const confirm = useConfirm();
  // Fetched again when the client changes the selection or submits it.
  const picksLoad = useAdminFetch<{ picks: AdminProofPick[] }>(
    expanded ? `/api/admin/proofing/${session.id}` : null,
    `${session.selected}:${session.submittedAt}`,
  );
  const picks = picksLoad.data?.picks ?? null;
  const [copied, setCopied] = useState<'link' | 'lightroom' | null>(null);
  const [manualCopy, setManualCopy] = useState<{ kind: 'link' | 'lightroom'; text: string } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editExpires, setEditExpires] = useState(session.expiresOn ?? '');
  const [editDownload, setEditDownload] = useState<Download>(session.download);
  const [editLimit, setEditLimit] = useState(
    session.downloadLimit != null ? String(session.downloadLimit) : '',
  );
  const [savingEdit, setSavingEdit] = useState(false);
  const linkUrl = buildPublicLink(siteUrl, session.link);

  const copy = (kind: 'link' | 'lightroom', text: string) => {
    if (!navigator.clipboard) {
      setManualCopy({ kind, text });
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => {
        setManualCopy(null);
        setCopied(kind);
        setTimeout(() => setCopied(null), 2000);
      },
      () => setManualCopy({ kind, text }),
    );
  };

  const patch = async (body: Record<string, unknown>): Promise<boolean> => {
    setError(null);
    try {
      await api(`/api/admin/proofing/${session.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      onChanged();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
  };

  const openEdit = () => {
    setEditExpires(session.expiresOn ?? '');
    setEditDownload(session.download);
    setEditLimit(session.downloadLimit != null ? String(session.downloadLimit) : '');
    setEditing(true);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEdit(true);
    const ok = await patch({
      expiresOn: editExpires || null,
      download: editDownload,
      downloadLimit: editDownload !== 'none' && editLimit ? Number(editLimit) : null,
    });
    setSavingEdit(false);
    if (ok) setEditing(false);
  };

  const remove = async () => {
    const ok = await confirm({
      title: t.deleteLink,
      message: t.deleteConfirm(session.clientName),
      confirmLabel: t.deleteLink,
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/admin/proofing/${session.id}`, { method: 'DELETE' });
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const copyLightroom = async () => {
    try {
      const res = await fetch(`/api/admin/proofing/${session.id}/export?format=lightroom`);
      if (reportIfSessionExpired(res)) return;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      copy('lightroom', await res.text());
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const downloadsText =
    session.download === 'none'
      ? p.downloads.none
      : `${p.downloads[session.download]} · ${t.downloadsUsed(session.downloadsUsed, session.downloadLimit)}`;
  const summary = [
    session.albumName ?? t.albumMissing,
    t.selected(session.selected, session.albumAssetCount),
    t.created(formatDate(session.createdAt, dict.dateLocale)),
    ...(session.expiresOn ? [t.validUntil(formatDate(session.expiresOn, dict.dateLocale))] : []),
  ].join(' · ');

  return (
    <div className={`analytics-panel proofing-card proofing-card--${session.state}`}>
      <div className="proofing-card-head">
        <div>
          <h3 className="proofing-card-title">
            {session.clientName}
            <span className={`proofing-badge proofing-badge--${session.state}`}>
              {p.states[session.state]}
            </span>
          </h3>
          <p className="analytics-subtitle">{summary}</p>
          <p className="analytics-subtitle">
            {downloadsText}
            {session.submittedAt
              ? ` · ${t.submitted(formatDate(session.submittedAt, dict.dateLocale))}`
              : ''}
          </p>
        </div>
        <div className="proofing-card-actions">
          <button
            type="button"
            className="admin-btn admin-btn-ghost admin-btn-sm"
            onClick={() => copy('link', linkUrl)}
          >
            {copied === 'link' ? <Icons.IconCheck size={14} /> : <Icons.IconCopy size={14} />}{' '}
            {copied === 'link' ? t.copied : t.copyLink}
          </button>
          <a
            className="admin-btn admin-btn-ghost admin-btn-sm"
            href={session.link}
            target="_blank"
            rel="noreferrer"
          >
            <Icons.IconEye size={14} /> {t.open}
          </a>
          <button
            type="button"
            className="admin-btn admin-btn-ghost admin-btn-sm"
            onClick={onToggle}
            aria-expanded={expanded}
          >
            {expanded ? <Icons.IconChevronUp size={14} /> : <Icons.IconChevronDown size={14} />}{' '}
            {t.selection}
          </button>
        </div>
      </div>

      {manualCopy && (
        <div className="admin-field" role="status" style={{ marginTop: '0.5rem' }}>
          <label htmlFor={`proof-copy-${session.id}`}>{t.copyPrompt}</label>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <input
              id={`proof-copy-${session.id}`}
              type="text"
              readOnly
              value={manualCopy.text}
              onFocus={(e) => e.currentTarget.select()}
              autoFocus
            />
            <button
              type="button"
              className="admin-btn admin-btn-ghost admin-btn-sm"
              onClick={() => setManualCopy(null)}
            >
              {dict.common.close}
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="admin-error" role="alert">
          {error}
        </p>
      )}

      {expanded && (
        <div className="proofing-card-body">
          <div className="proofing-card-actions">
            <button
              type="button"
              className="admin-btn admin-btn-primary admin-btn-sm"
              onClick={copyLightroom}
              disabled={session.selected === 0}
              title={t.lightroomTitle}
            >
              {copied === 'lightroom' ? (
                <Icons.IconCheck size={14} />
              ) : (
                <Icons.IconCopy size={14} />
              )}{' '}
              {copied === 'lightroom' ? t.copied : t.copyLightroom}
            </button>
            <a
              className="admin-btn admin-btn-ghost admin-btn-sm"
              href={`/api/admin/proofing/${session.id}/export?format=csv`}
            >
              <Icons.IconFileText size={14} /> CSV
            </a>
            <a
              className="admin-btn admin-btn-ghost admin-btn-sm"
              href={`/api/admin/proofing/${session.id}/export?format=txt`}
            >
              <Icons.IconFileText size={14} /> TXT
            </a>
            {session.submittedAt && (
              <button
                type="button"
                className="admin-btn admin-btn-ghost admin-btn-sm"
                onClick={() => patch({ reopen: true })}
              >
                <Icons.IconRefresh size={14} /> {t.reopen}
              </button>
            )}
            {session.download !== 'none' && session.downloadsUsed > 0 && (
              <button
                type="button"
                className="admin-btn admin-btn-ghost admin-btn-sm"
                onClick={() => patch({ resetDownloads: true })}
              >
                <Icons.IconRefresh size={14} /> {t.resetDownloads}
              </button>
            )}
            <button
              type="button"
              className="admin-btn admin-btn-ghost admin-btn-sm"
              aria-expanded={editing}
              onClick={() => (editing ? setEditing(false) : openEdit())}
            >
              <Icons.IconGear size={14} /> {t.editSettings}
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-ghost admin-btn-sm admin-btn-icon-danger"
              onClick={remove}
            >
              <Icons.IconTrash size={14} /> {t.deleteLink}
            </button>
          </div>

          {editing && (
            <form className="proofing-edit-form" onSubmit={saveEdit}>
              <div className="proofing-create-grid">
                <div className="admin-field">
                  <label htmlFor={`proof-edit-expires-${session.id}`}>{p.create.validUntil}</label>
                  <input
                    id={`proof-edit-expires-${session.id}`}
                    type="date"
                    value={editExpires}
                    onChange={(e) => setEditExpires(e.target.value)}
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor={`proof-edit-download-${session.id}`}>{p.create.downloads}</label>
                  <select
                    id={`proof-edit-download-${session.id}`}
                    value={editDownload}
                    onChange={(e) => setEditDownload(e.target.value as Download)}
                  >
                    {DOWNLOADS.map((key) => (
                      <option key={key} value={key}>
                        {p.downloads[key]}
                      </option>
                    ))}
                  </select>
                </div>
                {editDownload !== 'none' && (
                  <div className="admin-field">
                    <label htmlFor={`proof-edit-limit-${session.id}`}>{p.create.limit}</label>
                    <input
                      id={`proof-edit-limit-${session.id}`}
                      type="number"
                      min={1}
                      max={1000}
                      value={editLimit}
                      onChange={(e) => setEditLimit(e.target.value)}
                      placeholder={p.create.unlimited}
                    />
                  </div>
                )}
              </div>
              <div className="proofing-card-actions">
                <button
                  type="submit"
                  className="admin-btn admin-btn-primary admin-btn-sm"
                  disabled={savingEdit}
                >
                  {savingEdit ? t.savingSettings : t.saveSettings}
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-ghost admin-btn-sm"
                  disabled={savingEdit}
                  onClick={() => setEditing(false)}
                >
                  {t.cancelEdit}
                </button>
              </div>
            </form>
          )}

          {picksLoad.error ? (
            <AdminLoadState loading={false} error={picksLoad.error} onRetry={picksLoad.reload} />
          ) : picks === null ? (
            <div className="admin-spinner" />
          ) : picks.length === 0 ? (
            <p className="analytics-empty">{t.noPicks}</p>
          ) : (
            <ul className="proofing-picks">
              {picks.map((pick) => (
                <li key={pick.assetId} className="proofing-pick">
                  {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnails, served by our own proxy */}
                  <img src={pick.thumbUrl} alt="" loading="lazy" />
                  <span className="proofing-pick-name" title={pick.fileName}>
                    #{pick.position} · {pick.fileName}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export default function ProofingView() {
  const v = useAdminDictionary().visitors;
  const t = v.proofing;
  const list = useAdminFetch<{
    sessions: AdminProofSession[];
    webhookConfigured: boolean;
    siteUrl?: string | null;
  }>('/api/admin/proofing');
  const sessions = list.data?.sessions ?? null;
  const webhookConfigured = list.data?.webhookConfigured ?? true;
  const siteUrl = list.data?.siteUrl ?? null;
  const load = list.reload;
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    // The webhook's admin link lands here with ?session=<id>: open that card.
    const wanted = new URLSearchParams(window.location.search).get('session');
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the URL on mount
    if (wanted) setExpanded(wanted);
  }, []);

  return (
    <div className="analytics-view proofing-view">
      <PageHeader
        kicker={v.kicker}
        title={t.title}
        description={t.description}
        actions={
          <button className="admin-btn admin-btn-ghost admin-btn-sm" onClick={load}>
            <Icons.IconRefresh size={14} /> {v.refresh}
          </button>
        }
      />

      {!webhookConfigured && (
        <p className="analytics-subtitle">
          {rich(t.webhookTip, { env: <code>PROOFING_WEBHOOK_URL</code> })}
        </p>
      )}

      <CreateForm onCreated={load} />

      <AdminLoadState
        loading={list.loading}
        error={list.error}
        onRetry={load}
        hasData={sessions !== null}
      />

      {sessions === null ? null : sessions.length === 0 ? (
        <div className="analytics-panel admin-empty-state">
          <div
            className="admin-empty-state__visual admin-empty-state__visual--proofing"
            aria-hidden="true"
          />
          <p className="analytics-empty">{t.empty}</p>
        </div>
      ) : (
        sessions.map((session) => (
          <SessionCard
            key={session.id}
            session={session}
            siteUrl={siteUrl}
            expanded={expanded === session.id}
            onToggle={() => setExpanded((cur) => (cur === session.id ? null : session.id))}
            onChanged={load}
          />
        ))
      )}
    </div>
  );
}
