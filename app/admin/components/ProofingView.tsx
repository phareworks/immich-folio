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
import type { ImmichUploadableSharedAlbum } from '@/lib/proofUpload';
import { rich, useAdminDictionary } from './AdminI18n';
import AlbumPicker from './AlbumPicker';
import { buildPublicLink } from '@/lib/admin/publicLink';

type AlbumOption = Parameters<typeof AlbumPicker>[0]['albums'][number];

type Download = AdminProofSession['download'];
type Clustering = AdminProofSession['clustering'];
type SessionMode = AdminProofSession['mode'];

interface DraftContributorAlbum {
  albumId: string;
  albumName: string | null;
  label: string;
  canUpload: boolean;
  shareKey?: string;
  shareSlug?: string;
}

/** In the order the download select offers them. */
const DOWNLOADS: Download[] = ['none', 'selection', 'album'];
const CLUSTERING_MODES: Clustering[] = ['auto', 'always', 'off'];

function toContributorPayload(items: DraftContributorAlbum[]) {
  return items.map((c) => ({
    albumId: c.albumId,
    label: c.label,
    ...(c.shareKey ? { shareKey: c.shareKey } : {}),
    ...(c.shareSlug ? { shareSlug: c.shareSlug } : {}),
  }));
}

function ContributorAlbumsEditor({
  idPrefix,
  primaryAlbumId,
  albums,
  uploadSharedAlbums,
  guestUploadsEnabled,
  allowSamePrimary = false,
  forceOpen = false,
  value,
  onChange,
}: {
  idPrefix: string;
  primaryAlbumId: string;
  albums: AlbumOption[] | undefined;
  uploadSharedAlbums: ImmichUploadableSharedAlbum[];
  guestUploadsEnabled: boolean;
  allowSamePrimary?: boolean;
  forceOpen?: boolean;
  value: DraftContributorAlbum[];
  onChange: (next: DraftContributorAlbum[]) => void;
}) {
  const dict = useAdminDictionary();
  const c = dict.visitors.proofing.card;
  const createText = dict.visitors.proofing.create;
  const [labelInput, setLabelInput] = useState('');
  const [shareInput, setShareInput] = useState('');
  const [checking, setChecking] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [extraPickerOpen, setExtraPickerOpen] = useState(false);

  const attachedIds = useMemo(
    () =>
      new Set(
        [...(allowSamePrimary ? [] : [primaryAlbumId]), ...value.map((v) => v.albumId)].filter(
          Boolean,
        ),
      ),
    [allowSamePrimary, primaryAlbumId, value],
  );
  const availableAlbums = useMemo(
    () => (albums ?? []).filter((a) => !attachedIds.has(a.id)),
    [albums, attachedIds],
  );
  const availableUploadShares = useMemo(
    () => uploadSharedAlbums.filter((item) => !attachedIds.has(item.albumId)),
    [uploadSharedAlbums, attachedIds],
  );

  const resolveAndAppendShare = async (payload: { shareId: string } | { shareInput: string }) => {
    setChecking(true);
    setErrMsg(null);
    try {
      const resolved = await api<{
        albumId: string;
        albumName: string;
        shareKey?: string;
        shareSlug?: string;
      }>('/api/admin/proofing/resolve-share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!allowSamePrimary && resolved.albumId === primaryAlbumId) {
        setErrMsg(c.contributorSameAlbumError);
        return;
      }

      const label = (labelInput.trim() || resolved.albumName).slice(0, 60);
      const nextEntry: DraftContributorAlbum = {
        albumId: resolved.albumId,
        albumName: resolved.albumName,
        label,
        canUpload: true,
        ...(resolved.shareKey ? { shareKey: resolved.shareKey } : {}),
        ...(resolved.shareSlug ? { shareSlug: resolved.shareSlug } : {}),
      };
      const filtered = value.filter((item) => item.albumId !== resolved.albumId);
      onChange([...filtered, nextEntry]);
      if ('shareInput' in payload) setShareInput('');
      setLabelInput('');
    } catch (err) {
      setErrMsg((err as Error).message);
    } finally {
      setChecking(false);
    }
  };

  const verifyAndAddShare = async () => {
    if (!shareInput.trim()) return;
    await resolveAndAppendShare({ shareInput: shareInput.trim() });
  };

  const addSelectedReadOnlyAlbums = (chosenIds: string[]) => {
    const customLabel = labelInput.trim();
    const added: DraftContributorAlbum[] = [];
    for (const chosenId of chosenIds) {
      const chosen = availableAlbums.find((a) => a.id === chosenId);
      if (!chosen) continue;
      const label = (chosenIds.length === 1 && customLabel ? customLabel : chosen.albumName).slice(
        0,
        60,
      );
      added.push({
        albumId: chosen.id,
        albumName: chosen.albumName,
        label,
        canUpload: false,
      });
    }
    if (added.length > 0) {
      onChange([...value, ...added]);
      setLabelInput('');
    }
    setExtraPickerOpen(false);
  };

  return (
    <div className="proofing-contributors">
      <details
        className="proofing-contributors-details"
        open={value.length > 0 || forceOpen || undefined}
      >
        <summary className="proofing-contributors-summary">
          <span className="admin-field-label">
            {guestUploadsEnabled ? c.contributorsTitle : c.contributorsReadOnlyTitle}
          </span>
          {value.length > 0 && <span className="proofing-badge">{value.length}</span>}
        </summary>
        <div className="proofing-contributors-body">
          <p className="analytics-subtitle" style={{ margin: 0 }}>
            {guestUploadsEnabled ? c.contributorsHint : c.contributorsReadOnlyHint}
          </p>

          {value.length > 0 && (
            <ul className="proofing-contributors-list">
              {value.map((entry) => (
                <li key={entry.albumId} className="proofing-contributor-item">
                  <span className="proofing-contributor-label">{entry.label}</span>
                  <span className="proofing-contributor-album">
                    {entry.albumName ?? entry.albumId}
                  </span>
                  <span
                    className={`proofing-badge${entry.canUpload ? ' proofing-badge--submitted' : ''}`}
                  >
                    {entry.canUpload ? c.contributorUploadBadge : c.contributorReadOnlyBadge}
                  </span>
                  <button
                    type="button"
                    className="admin-btn admin-btn-ghost admin-btn-sm"
                    onClick={() => onChange(value.filter((item) => item.albumId !== entry.albumId))}
                    aria-label={`${c.contributorRemove}: ${entry.label}`}
                  >
                    &times;
                  </button>
                </li>
              ))}
            </ul>
          )}

          {guestUploadsEnabled && availableUploadShares.length > 0 && (
            <div className="proofing-detected-shares">
              <span className="proofing-detected-shares__label">
                {createText.collectDetectedLabel}
              </span>
              <div className="proofing-detected-shares__list">
                {availableUploadShares.map((item) => (
                  <button
                    key={item.shareId}
                    type="button"
                    className="admin-btn admin-btn-ghost admin-btn-sm"
                    disabled={checking}
                    onClick={() => void resolveAndAppendShare({ shareId: item.shareId })}
                  >
                    <Icons.IconUpload size={13} /> {item.albumName}
                  </button>
                ))}
              </div>
            </div>
          )}

          {guestUploadsEnabled && (
            <div className="proofing-contributor-add">
              <input
                id={`${idPrefix}-contrib-label`}
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
                placeholder={c.contributorLabelPlaceholder}
                maxLength={60}
                aria-label={c.contributorLabelPlaceholder}
              />
              <input
                id={`${idPrefix}-contrib-share`}
                value={shareInput}
                onChange={(e) => {
                  setShareInput(e.target.value);
                  if (errMsg) setErrMsg(null);
                }}
                placeholder={c.contributorSharePlaceholder}
                aria-label={c.contributorSharePlaceholder}
              />
              <button
                type="button"
                className="admin-btn admin-btn-ghost admin-btn-sm"
                disabled={checking || !shareInput.trim()}
                onClick={() => void verifyAndAddShare()}
              >
                {checking ? c.contributorVerifying : c.contributorVerifyAdd}
              </button>
            </div>
          )}

          {availableAlbums.length > 0 && (
            <div className="proofing-contributor-picker-row">
              {!guestUploadsEnabled && (
                <input
                  id={`${idPrefix}-contrib-label`}
                  value={labelInput}
                  onChange={(e) => setLabelInput(e.target.value)}
                  placeholder={c.contributorLabelPlaceholder}
                  maxLength={60}
                  aria-label={c.contributorLabelPlaceholder}
                />
              )}
              <button
                id={`${idPrefix}-contrib-select`}
                type="button"
                className="proofing-album-trigger"
                onClick={() => setExtraPickerOpen(true)}
              >
                {c.contributorExtraAlbumSelect}
              </button>
              {extraPickerOpen && albums && (
                <AlbumPicker
                  albums={albums}
                  usedAlbumIds={attachedIds}
                  onSelectMany={addSelectedReadOnlyAlbums}
                  onClose={() => setExtraPickerOpen(false)}
                />
              )}
            </div>
          )}

          {errMsg && (
            <p className="admin-error" role="alert" style={{ margin: '0.25rem 0 0' }}>
              {errMsg}
            </p>
          )}
        </div>
      </details>
    </div>
  );
}

function parseReviewersInput(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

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

function CreateForm({
  albums,
  uploadSharedAlbums,
  guestUploadsEnabled,
  albumsError,
  onRetryAlbums,
  onCreated,
}: {
  albums: AlbumOption[] | undefined;
  uploadSharedAlbums: ImmichUploadableSharedAlbum[];
  guestUploadsEnabled: boolean;
  albumsError: string | null;
  onRetryAlbums: () => void;
  onCreated: () => void;
}) {
  const dict = useAdminDictionary();
  const p = dict.visitors.proofing;
  const t = p.create;
  const [mode, setMode] = useState<SessionMode>('proofing');
  const [clientName, setClientName] = useState('');
  const [albumId, setAlbumId] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [collectShareInput, setCollectShareInput] = useState('');
  const [collectShareChecking, setCollectShareChecking] = useState(false);
  const [collectShareError, setCollectShareError] = useState<string | null>(null);
  const [collectTarget, setCollectTarget] = useState<DraftContributorAlbum | null>(null);
  const [expiresOn, setExpiresOn] = useState('');
  const [download, setDownload] = useState<Download>('none');
  const [limit, setLimit] = useState('');
  const [reviewersText, setReviewersText] = useState('');
  const [allowOpenGuests, setAllowOpenGuests] = useState(false);
  const [allowSubmit, setAllowSubmit] = useState(true);
  const [contributorsOpenHint, setContributorsOpenHint] = useState(false);
  const [password, setPassword] = useState('');
  const [clustering, setClustering] = useState<Clustering>('auto');
  const [contributors, setContributors] = useState<DraftContributorAlbum[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isCollect = mode === 'collect';
  const selectedAlbum = useMemo(() => albums?.find((a) => a.id === albumId), [albums, albumId]);

  const resolveCollectShare = async (payload: { shareId: string } | { shareInput: string }) => {
    setCollectShareChecking(true);
    setCollectShareError(null);
    try {
      const resolved = await api<{
        albumId: string;
        albumName: string;
        shareKey?: string;
        shareSlug?: string;
      }>('/api/admin/proofing/resolve-share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const target: DraftContributorAlbum = {
        albumId: resolved.albumId,
        albumName: resolved.albumName,
        label: (clientName.trim() || resolved.albumName).slice(0, 60),
        canUpload: true,
        ...(resolved.shareKey ? { shareKey: resolved.shareKey } : {}),
        ...(resolved.shareSlug ? { shareSlug: resolved.shareSlug } : {}),
      };
      setCollectTarget(target);
      setAlbumId(resolved.albumId);
      if (!clientName.trim()) setClientName(resolved.albumName.slice(0, 120));
      if ('shareInput' in payload) setCollectShareInput('');
    } catch (err) {
      setCollectShareError((err as Error).message);
    } finally {
      setCollectShareChecking(false);
    }
  };

  const verifyCollectShare = async () => {
    if (!collectShareInput.trim()) return;
    await resolveCollectShare({ shareInput: collectShareInput.trim() });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const reviewers = isCollect ? [] : parseReviewersInput(reviewersText);
    const allContributors =
      isCollect && collectTarget
        ? [
            { ...collectTarget, label: (clientName.trim() || collectTarget.label).slice(0, 60) },
            ...contributors.filter((c) => c.albumId !== collectTarget.albumId),
          ]
        : contributors;
    try {
      await api('/api/admin/proofing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientName,
          mode,
          albumId: isCollect ? (collectTarget?.albumId ?? albumId) : albumId,
          expiresOn: expiresOn || null,
          download: isCollect && download === 'selection' ? 'album' : download,
          downloadLimit: download !== 'none' && limit ? Number(limit) : null,
          ...(reviewers.length > 0 ? { reviewers } : {}),
          ...(allowOpenGuests ? { allowOpenGuests: true } : {}),
          ...(isCollect || allowSubmit === false ? { allowSubmit: false } : {}),
          ...(password.trim() ? { password: password.trim() } : {}),
          ...(clustering !== 'auto' ? { clustering } : {}),
          ...(allContributors.length > 0
            ? { contributorAlbums: toContributorPayload(allContributors) }
            : {}),
        }),
      });
      setMode('proofing');
      setClientName('');
      setAlbumId('');
      setCollectTarget(null);
      setCollectShareInput('');
      setCollectShareError(null);
      setExpiresOn('');
      setDownload('none');
      setLimit('');
      setReviewersText('');
      setAllowOpenGuests(false);
      setAllowSubmit(true);
      setContributorsOpenHint(false);
      setPassword('');
      setClustering('auto');
      setContributors([]);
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
      <div className="proofing-presets" role="group" aria-label={t.presetLabel}>
        <button
          type="button"
          className={`admin-btn admin-btn-sm ${!isCollect ? 'admin-btn-primary' : 'admin-btn-ghost'}`}
          aria-pressed={!isCollect}
          onClick={() => {
            setMode('proofing');
            setAllowOpenGuests(false);
            setAllowSubmit(true);
            setDownload('none');
            setCollectTarget(null);
            setCollectShareError(null);
            setContributorsOpenHint(false);
          }}
        >
          {t.presetSelection}
        </button>
        <button
          type="button"
          className={`admin-btn admin-btn-sm ${isCollect ? 'admin-btn-primary' : 'admin-btn-ghost'}`}
          aria-pressed={isCollect}
          onClick={() => {
            setMode('collect');
            setAllowOpenGuests(true);
            setAllowSubmit(false);
            setDownload('album');
            setAlbumId(collectTarget?.albumId ?? '');
            setContributorsOpenHint(false);
          }}
        >
          {t.presetEvent}
        </button>
      </div>
      <p className="proofing-preset-desc">
        {isCollect ? t.presetEventDesc : t.presetSelectionDesc}
      </p>
      {isCollect ? (
        <div className="proofing-collect-primary">
          {!guestUploadsEnabled && (
            <p className="admin-error" role="alert" style={{ margin: 0 }}>
              {t.collectGuestUploadsDisabled}
            </p>
          )}
          <div className="admin-field">
            <label htmlFor="proof-collect-share">{t.collectShareLabel}</label>
            {collectTarget ? (
              <div className="proofing-contributor-item">
                <span className="proofing-contributor-label">
                  {collectTarget.albumName ?? collectTarget.albumId}
                </span>
                <span className="proofing-badge proofing-badge--submitted">
                  {p.card.contributorUploadBadge}
                </span>
                <button
                  type="button"
                  className="admin-btn admin-btn-ghost admin-btn-sm"
                  onClick={() => {
                    setCollectTarget(null);
                    setAlbumId('');
                  }}
                >
                  {t.collectChangeAlbum}
                </button>
              </div>
            ) : (
              <>
                {guestUploadsEnabled && uploadSharedAlbums.length > 0 && (
                  <div className="proofing-detected-shares">
                    <span className="proofing-detected-shares__label">
                      {t.collectDetectedLabel}
                    </span>
                    <div className="proofing-detected-shares__list">
                      {uploadSharedAlbums.map((item) => (
                        <button
                          key={item.shareId}
                          type="button"
                          className="admin-btn admin-btn-ghost admin-btn-sm"
                          disabled={collectShareChecking}
                          onClick={() => void resolveCollectShare({ shareId: item.shareId })}
                        >
                          <Icons.IconUpload size={13} /> {item.albumName}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="proofing-collect-share-row">
                  <input
                    id="proof-collect-share"
                    value={collectShareInput}
                    disabled={!guestUploadsEnabled || collectShareChecking}
                    onChange={(e) => {
                      setCollectShareInput(e.target.value);
                      if (collectShareError) setCollectShareError(null);
                    }}
                    placeholder={p.card.contributorSharePlaceholder}
                  />
                  <button
                    type="button"
                    className="admin-btn admin-btn-ghost admin-btn-sm"
                    disabled={
                      !guestUploadsEnabled || collectShareChecking || !collectShareInput.trim()
                    }
                    onClick={() => void verifyCollectShare()}
                  >
                    {collectShareChecking
                      ? p.card.contributorVerifying
                      : p.card.contributorVerifyAdd}
                  </button>
                </div>
              </>
            )}
            <p className="analytics-subtitle" style={{ margin: 0 }}>
              {t.collectShareHint}
            </p>
            {collectShareError && (
              <p className="admin-error" role="alert" style={{ margin: 0 }}>
                {collectShareError}
              </p>
            )}
          </div>
          <div className="admin-field">
            <label htmlFor="proof-client">{t.collectTitleLabel}</label>
            <input
              id="proof-client"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder={t.collectTitlePlaceholder}
              maxLength={120}
              required
            />
          </div>
        </div>
      ) : (
        <div className="proofing-create-primary">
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
        </div>
      )}
      <div className="proofing-create-grid">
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
            value={isCollect && download === 'selection' ? 'album' : download}
            onChange={(e) => setDownload(e.target.value as Download)}
          >
            {(isCollect ? (['none', 'album'] as Download[]) : DOWNLOADS).map((key) => (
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
        {!isCollect && (
          <div className="admin-field">
            <label htmlFor="proof-reviewers">{t.reviewers}</label>
            <input
              id="proof-reviewers"
              value={reviewersText}
              onChange={(e) => setReviewersText(e.target.value)}
              placeholder={t.reviewersPlaceholder}
            />
          </div>
        )}
        <div className="admin-field">
          <label htmlFor="proof-password">{t.pin}</label>
          <input
            id="proof-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t.pinPlaceholder}
            minLength={4}
            maxLength={120}
          />
        </div>
        <div className="admin-field">
          <label htmlFor="proof-clustering">{t.clustering}</label>
          <select
            id="proof-clustering"
            value={clustering}
            onChange={(e) => setClustering(e.target.value as Clustering)}
          >
            {CLUSTERING_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {p.clusteringModes[mode]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="proofing-create-flags">
        <label className="proofing-checkbox-label">
          <input
            type="checkbox"
            checked={allowOpenGuests}
            onChange={(e) => setAllowOpenGuests(e.target.checked)}
          />
          {t.allowOpenGuests}
        </label>
        {!isCollect && (
          <label className="proofing-checkbox-label">
            <input
              type="checkbox"
              checked={allowSubmit}
              onChange={(e) => setAllowSubmit(e.target.checked)}
            />
            {t.allowSubmit}
          </label>
        )}
      </div>
      {!isCollect && (
        <ContributorAlbumsEditor
          idPrefix="proof-create"
          primaryAlbumId={albumId}
          albums={albums}
          uploadSharedAlbums={uploadSharedAlbums}
          guestUploadsEnabled={guestUploadsEnabled}
          forceOpen={contributorsOpenHint}
          value={contributors}
          onChange={setContributors}
        />
      )}
      <AdminLoadState loading={false} error={albumsError} onRetry={onRetryAlbums} />
      {error && (
        <p id="proof-create-error" className="admin-error" role="alert">
          {error}
        </p>
      )}
      <div className="proofing-form-footer">
        <button
          type="submit"
          className="admin-btn admin-btn-primary"
          disabled={busy || !clientName.trim() || !(isCollect ? collectTarget?.albumId : albumId)}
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
  albums,
  uploadSharedAlbums,
  guestUploadsEnabled,
  expanded,
  onToggle,
  onChanged,
}: {
  session: AdminProofSession;
  siteUrl?: string | null;
  albums: AlbumOption[] | undefined;
  uploadSharedAlbums: ImmichUploadableSharedAlbum[];
  guestUploadsEnabled: boolean;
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
    `${session.selected}:${session.needsEditCount ?? 0}:${session.commentCount ?? 0}:${session.submittedAt}`,
  );
  const picks = picksLoad.data?.picks ?? null;
  const [copied, setCopied] = useState<'link' | 'invite' | 'lightroom' | 'needs-edit' | null>(null);
  const [manualCopy, setManualCopy] = useState<{
    kind: 'link' | 'invite' | 'lightroom' | 'needs-edit';
    text: string;
  } | null>(null);
  const [pickFilter, setPickFilter] = useState<
    'all' | 'selected' | 'agreed' | 'needs-edit' | 'commented'
  >('all');
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editMode, setEditMode] = useState<SessionMode>(session.mode ?? 'proofing');
  const [editExpires, setEditExpires] = useState(session.expiresOn ?? '');
  const [editDownload, setEditDownload] = useState<Download>(session.download);
  const [editLimit, setEditLimit] = useState(
    session.downloadLimit != null ? String(session.downloadLimit) : '',
  );
  const [editReviewers, setEditReviewers] = useState((session.reviewers ?? []).join(', '));
  const [editAllowOpenGuests, setEditAllowOpenGuests] = useState(Boolean(session.allowOpenGuests));
  const [editAllowSubmit, setEditAllowSubmit] = useState(session.allowSubmit !== false);
  const [editPassword, setEditPassword] = useState('');
  const [clearPassword, setClearPassword] = useState(false);
  const [editClustering, setEditClustering] = useState<Clustering>(session.clustering ?? 'auto');
  const [editContributors, setEditContributors] = useState<DraftContributorAlbum[]>(() =>
    (session.contributorAlbums ?? []).map((c) => ({ ...c })),
  );
  const [contributorsDirty, setContributorsDirty] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const linkUrl = buildPublicLink(siteUrl, session.link);

  const copy = (kind: 'link' | 'invite' | 'lightroom' | 'needs-edit', text: string) => {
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
    setEditMode(session.mode ?? 'proofing');
    setEditExpires(session.expiresOn ?? '');
    setEditDownload(session.download);
    setEditLimit(session.downloadLimit != null ? String(session.downloadLimit) : '');
    setEditReviewers((session.reviewers ?? []).join(', '));
    setEditAllowOpenGuests(Boolean(session.allowOpenGuests));
    setEditAllowSubmit(session.allowSubmit !== false);
    setEditPassword('');
    setClearPassword(false);
    setEditClustering(session.clustering ?? 'auto');
    setEditContributors((session.contributorAlbums ?? []).map((c) => ({ ...c })));
    setContributorsDirty(false);
    setEditing(true);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEdit(true);
    const initialReviewers = (session.reviewers ?? []).join(', ');
    const parsedReviewers = parseReviewersInput(editReviewers);
    const reviewersChanged = editReviewers !== initialReviewers;
    const openGuestsChanged = editAllowOpenGuests !== Boolean(session.allowOpenGuests);
    const allowSubmitChanged = editAllowSubmit !== (session.allowSubmit !== false);
    const clusteringChanged = editClustering !== (session.clustering ?? 'auto');
    const modeChanged = editMode !== (session.mode ?? 'proofing');
    const ok = await patch({
      ...(modeChanged ? { mode: editMode } : {}),
      expiresOn: editExpires || null,
      download: editMode === 'collect' && editDownload === 'selection' ? 'album' : editDownload,
      downloadLimit: editDownload !== 'none' && editLimit ? Number(editLimit) : null,
      ...(reviewersChanged
        ? { reviewers: parsedReviewers.length > 0 ? parsedReviewers : null }
        : {}),
      ...(openGuestsChanged ? { allowOpenGuests: editAllowOpenGuests } : {}),
      ...(allowSubmitChanged ? { allowSubmit: editAllowSubmit } : {}),
      ...(clearPassword
        ? { password: null }
        : editPassword.trim()
          ? { password: editPassword.trim() }
          : {}),
      ...(clusteringChanged ? { clustering: editClustering } : {}),
      ...(contributorsDirty
        ? {
            contributorAlbums:
              editContributors.length > 0 ? toContributorPayload(editContributors) : null,
          }
        : {}),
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

  const copyLightroom = async (scope: 'selection' | 'needs-edit' = 'selection') => {
    try {
      const res = await fetch(
        `/api/admin/proofing/${session.id}/export?format=lightroom&scope=${scope}`,
      );
      if (reportIfSessionExpired(res)) return;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      copy(scope === 'needs-edit' ? 'needs-edit' : 'lightroom', await res.text());
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const reviewersList = session.reviewers ?? [];
  const agreedCount = session.agreedCount ?? 0;
  const needsEditCount = session.needsEditCount ?? 0;
  const commentCount = session.commentCount ?? 0;

  const downloadsText =
    session.download === 'none'
      ? p.downloads.none
      : `${p.downloads[session.download]} · ${t.downloadsUsed(session.downloadsUsed, session.downloadLimit)}`;
  const isCollect = session.mode === 'collect';
  const contributorsCount = (session.contributorAlbums ?? []).length;
  const summary = [
    session.albumName ?? t.albumMissing,
    ...(contributorsCount > 0 && !isCollect ? [t.contributorsSummary(contributorsCount)] : []),
    isCollect
      ? t.collectPhotoCount(session.albumAssetCount)
      : t.selected(session.selected, session.albumAssetCount),
    ...(!isCollect && reviewersList.length >= 2 && agreedCount > 0
      ? [t.agreedSummary(agreedCount)]
      : []),
    ...(!isCollect && needsEditCount > 0 ? [t.needsEditSummary(needsEditCount)] : []),
    ...(!isCollect && commentCount > 0 ? [t.commentsSummary(commentCount)] : []),
    t.created(formatDate(session.createdAt, dict.dateLocale)),
    ...(session.expiresOn ? [t.validUntil(formatDate(session.expiresOn, dict.dateLocale))] : []),
  ].join(' · ');

  const visiblePicks = useMemo(() => {
    if (!picks) return null;
    switch (pickFilter) {
      case 'selected':
        return picks.filter((item) => item.inSelection !== false);
      case 'agreed':
        return picks.filter((item) => item.agreed);
      case 'needs-edit':
        return picks.filter((item) => item.needsEdit);
      case 'commented':
        return picks.filter((item) => (item.comments?.length ?? 0) > 0);
      default:
        return picks;
    }
  }, [picks, pickFilter]);

  return (
    <div className={`analytics-panel proofing-card proofing-card--${session.state}`}>
      <div className="proofing-card-head">
        <div>
          <h3 className="proofing-card-title">
            {session.clientName}
            <span className={`proofing-badge proofing-badge--${session.state}`}>
              {p.states[session.state]}
            </span>
            {isCollect && (
              <span className="proofing-badge proofing-badge--submitted">{t.collectModeBadge}</span>
            )}
            {session.allowOpenGuests && <span className="proofing-badge">{t.openGuestsBadge}</span>}
            {!isCollect && session.allowSubmit === false && (
              <span className="proofing-badge">{t.noSubmitBadge}</span>
            )}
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
          <button
            type="button"
            className="admin-btn admin-btn-ghost admin-btn-sm"
            onClick={() => {
              const hasUploads = (session.contributorAlbums ?? []).some((c) => c.canUpload);
              const inviteText = hasUploads
                ? t.inviteEventText(linkUrl, `${linkUrl}?upload=1`)
                : t.inviteSelectionText(linkUrl);
              copy('invite', inviteText);
            }}
          >
            {copied === 'invite' ? <Icons.IconCheck size={14} /> : <Icons.IconFileText size={14} />}{' '}
            {copied === 'invite' ? t.copied : t.copyInvite}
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
            {isCollect ? t.manage : t.selection}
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
            {!isCollect && (
              <>
                <button
                  type="button"
                  className="admin-btn admin-btn-primary admin-btn-sm"
                  onClick={() => copyLightroom('selection')}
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
                  href={`/api/admin/proofing/${session.id}/export?format=json&scope=selection`}
                >
                  <Icons.IconFileText size={14} /> {t.exportPhotobookJson}
                </a>
                {needsEditCount > 0 && (
                  <>
                    <button
                      type="button"
                      className="admin-btn admin-btn-ghost admin-btn-sm"
                      onClick={() => copyLightroom('needs-edit')}
                    >
                      {copied === 'needs-edit' ? (
                        <Icons.IconCheck size={14} />
                      ) : (
                        <Icons.IconPencil size={14} />
                      )}{' '}
                      {copied === 'needs-edit' ? t.copied : t.copyNeedsEditLightroom}
                    </button>
                    <a
                      className="admin-btn admin-btn-ghost admin-btn-sm"
                      href={`/api/admin/proofing/${session.id}/export?format=json&scope=needs-edit`}
                    >
                      <Icons.IconFileText size={14} /> {t.exportNeedsEditJson}
                    </a>
                  </>
                )}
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
              </>
            )}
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
              <div className="proofing-presets" role="group" aria-label={p.create.presetLabel}>
                <button
                  type="button"
                  className={`admin-btn admin-btn-sm ${editMode === 'proofing' ? 'admin-btn-primary' : 'admin-btn-ghost'}`}
                  aria-pressed={editMode === 'proofing'}
                  onClick={() => setEditMode('proofing')}
                >
                  {p.create.presetSelection}
                </button>
                <button
                  type="button"
                  className={`admin-btn admin-btn-sm ${editMode === 'collect' ? 'admin-btn-primary' : 'admin-btn-ghost'}`}
                  aria-pressed={editMode === 'collect'}
                  onClick={() => {
                    setEditMode('collect');
                    if (editDownload === 'selection') setEditDownload('album');
                    setEditAllowSubmit(false);
                  }}
                >
                  {p.create.presetEvent}
                </button>
              </div>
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
                <div className="admin-field">
                  <label htmlFor={`proof-edit-reviewers-${session.id}`}>{p.create.reviewers}</label>
                  <input
                    id={`proof-edit-reviewers-${session.id}`}
                    value={editReviewers}
                    onChange={(e) => setEditReviewers(e.target.value)}
                    placeholder={p.create.reviewersPlaceholder}
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor={`proof-edit-password-${session.id}`}>{p.create.pin}</label>
                  <input
                    id={`proof-edit-password-${session.id}`}
                    type="password"
                    value={editPassword}
                    onChange={(e) => {
                      setEditPassword(e.target.value);
                      if (e.target.value) setClearPassword(false);
                    }}
                    placeholder={
                      session.hasPassword ? t.pinSetPlaceholder : p.create.pinPlaceholder
                    }
                    minLength={4}
                    maxLength={120}
                  />
                  {session.hasPassword && (
                    <label className="proofing-checkbox-label">
                      <input
                        type="checkbox"
                        checked={clearPassword}
                        onChange={(e) => setClearPassword(e.target.checked)}
                      />
                      {t.clearPin}
                    </label>
                  )}
                </div>
                <div className="admin-field">
                  <label htmlFor={`proof-edit-clustering-${session.id}`}>
                    {p.create.clustering}
                  </label>
                  <select
                    id={`proof-edit-clustering-${session.id}`}
                    value={editClustering}
                    onChange={(e) => setEditClustering(e.target.value as Clustering)}
                  >
                    {CLUSTERING_MODES.map((mode) => (
                      <option key={mode} value={mode}>
                        {p.clusteringModes[mode]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="proofing-create-flags">
                <label className="proofing-checkbox-label">
                  <input
                    type="checkbox"
                    checked={editAllowOpenGuests}
                    onChange={(e) => setEditAllowOpenGuests(e.target.checked)}
                  />
                  {p.create.allowOpenGuests}
                </label>
                <label className="proofing-checkbox-label">
                  <input
                    type="checkbox"
                    checked={editAllowSubmit}
                    onChange={(e) => setEditAllowSubmit(e.target.checked)}
                  />
                  {p.create.allowSubmit}
                </label>
              </div>
              <ContributorAlbumsEditor
                idPrefix={`proof-edit-${session.id}`}
                primaryAlbumId={session.albumId}
                albums={albums}
                uploadSharedAlbums={uploadSharedAlbums}
                guestUploadsEnabled={guestUploadsEnabled}
                allowSamePrimary={editMode === 'collect'}
                value={editContributors}
                onChange={(next) => {
                  setEditContributors(next);
                  setContributorsDirty(true);
                }}
              />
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

          {!isCollect &&
            (picksLoad.error ? (
              <AdminLoadState loading={false} error={picksLoad.error} onRetry={picksLoad.reload} />
            ) : visiblePicks === null || picks === null ? (
              <div className="admin-spinner" />
            ) : picks.length === 0 ? (
              <p className="analytics-empty">{t.noPicks}</p>
            ) : (
              <>
                {(needsEditCount > 0 || commentCount > 0 || reviewersList.length >= 2) && (
                  <div className="proofing-pick-filter" role="group" aria-label={t.filterLabel}>
                    {(
                      [
                        ['all', t.filterAll],
                        ['selected', t.filterSelected],
                        ...(reviewersList.length >= 2 ? [['agreed', t.filterAgreed] as const] : []),
                        ['needs-edit', t.filterNeedsEdit],
                        ['commented', t.filterCommented],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={pickFilter === key}
                        className={`admin-btn admin-btn-sm ${
                          pickFilter === key ? 'admin-btn-primary' : 'admin-btn-ghost'
                        }`}
                        onClick={() => setPickFilter(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                {visiblePicks.length === 0 ? (
                  <p className="analytics-empty" role="status">
                    {t.filterEmpty}
                  </p>
                ) : (
                  <ul className="proofing-picks">
                    {visiblePicks.map((pick) => (
                      <li key={pick.assetId} className="proofing-pick">
                        {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnails, served by our own proxy */}
                        <img src={pick.thumbUrl} alt="" loading="lazy" />
                        <span className="proofing-pick-name" title={pick.fileName}>
                          #{pick.position} · {pick.fileName}
                        </span>
                        {(pick.agreed || pick.needsEdit || (pick.comments?.length ?? 0) > 0) && (
                          <div className="proofing-pick-meta">
                            {pick.agreed && (
                              <span className="proofing-pick-tag proofing-pick-tag--agreed">
                                {pick.bookVotes.length}/{reviewersList.length}
                              </span>
                            )}
                            {pick.needsEdit && (
                              <span className="proofing-pick-tag proofing-pick-tag--edit">
                                {t.filterNeedsEdit}
                              </span>
                            )}
                            {(pick.comments?.length ?? 0) > 0 && (
                              <details className="proofing-pick-notes">
                                <summary className="proofing-pick-tag proofing-pick-notes__summary">
                                  {pick.comments.length} {t.noteBadge}
                                </summary>
                                <ul className="proofing-pick-notes__list">
                                  {pick.comments.map((c, idx) => (
                                    <li key={idx}>
                                      <strong>{c.author}:</strong> {c.text}
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ))}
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
    guestUploadsEnabled?: boolean;
    uploadSharedAlbums?: ImmichUploadableSharedAlbum[];
    siteUrl?: string | null;
  }>('/api/admin/proofing');
  const albumsLoad = useAdminFetch<{ albums: AlbumOption[] }>('/api/admin/albums');
  const albums = useMemo(
    () =>
      albumsLoad.data
        ? [...albumsLoad.data.albums].sort((a, b) => a.albumName.localeCompare(b.albumName))
        : undefined,
    [albumsLoad.data],
  );
  const sessions = list.data?.sessions ?? null;
  const webhookConfigured = list.data?.webhookConfigured ?? true;
  const guestUploadsEnabled = list.data?.guestUploadsEnabled === true;
  const uploadSharedAlbums = list.data?.uploadSharedAlbums ?? [];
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

      <CreateForm
        albums={albums}
        uploadSharedAlbums={uploadSharedAlbums}
        guestUploadsEnabled={guestUploadsEnabled}
        albumsError={albumsLoad.error}
        onRetryAlbums={albumsLoad.reload}
        onCreated={load}
      />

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
            albums={albums}
            uploadSharedAlbums={uploadSharedAlbums}
            guestUploadsEnabled={guestUploadsEnabled}
            expanded={expanded === session.id}
            onToggle={() => setExpanded((cur) => (cur === session.id ? null : session.id))}
            onChanged={load}
          />
        ))
      )}
    </div>
  );
}
