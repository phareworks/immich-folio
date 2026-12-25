'use client';

import { useEffect, useMemo, useState } from 'react';
import { useModalDialog } from '@/hooks/useModalDialog';
import type { AdminAssetMeta } from '@/lib/journalAutoCompose';
import type { PhotoBurst } from '@/lib/travelJournal';
import { IconCheck, IconFilm, IconStar, IconX } from '../../Icons';
import { useAdminDictionary } from '../../AdminI18n';
import { withBasePath } from '@/lib/basePath';

interface TravelLoupeModalProps {
  assetIds: string[];
  currentAssetId: string;
  metaById: Record<string, AdminAssetMeta>;
  selectedIds: ReadonlySet<string>;
  heroAssetId?: string;
  coverAssetId?: string;
  bursts: readonly PhotoBurst[];
  onNavigate: (assetId: string) => void;
  onTogglePick: (assetId: string) => void;
  onToggleHero: (assetId: string) => void;
  onSetCover: (assetId: string) => void;
  onClose: () => void;
}

export function TravelLoupeModal({
  assetIds,
  currentAssetId,
  metaById,
  selectedIds,
  heroAssetId,
  coverAssetId,
  bursts,
  onNavigate,
  onTogglePick,
  onToggleHero,
  onSetCover,
  onClose,
}: TravelLoupeModalProps) {
  const dict = useAdminDictionary();
  const t = dict.journal.travelAssistant.loupe;
  const dialogRef = useModalDialog(onClose);
  const [showBurst, setShowBurst] = useState(true);

  const currentId = currentAssetId;
  const asset = metaById[currentId];
  const isPicked = selectedIds.has(currentId);
  const isHero = heroAssetId === currentId;
  const isCover = coverAssetId === currentId;

  const activeBurst = useMemo(
    () => bursts.find((b) => b.assetIds.length > 1 && b.assetIds.includes(currentId)) ?? null,
    [bursts, currentId],
  );

  // In Moments mode `assetIds` only contains one representative per burst; fall
  // back to the burst's slot so stepping into a sibling never snaps to index 0.
  const rawIndex = useMemo(() => {
    const direct = assetIds.indexOf(currentId);
    if (direct !== -1) return direct;
    if (activeBurst) {
      return assetIds.findIndex((id) => activeBurst.assetIds.includes(id));
    }
    return -1;
  }, [assetIds, currentId, activeBurst]);
  const index = Math.max(0, rawIndex);

  // Preload adjacent moments and sibling burst frames for instant stepping.
  useEffect(() => {
    const preload = (id: string | undefined) => {
      if (!id || metaById[id]?.type === 'VIDEO') return;
      const img = new window.Image();
      img.src = withBasePath(`/api/admin/thumbnail/${encodeURIComponent(id)}?size=preview`);
    };
    preload(assetIds[index + 1]);
    preload(assetIds[index - 1]);
    if (activeBurst) {
      for (const id of activeBurst.assetIds.slice(0, 8)) {
        if (id !== currentId) preload(id);
      }
    }
  }, [index, assetIds, activeBurst, currentId, metaById]);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'ArrowRight' && index < assetIds.length - 1) {
        e.preventDefault();
        onNavigate(assetIds[index + 1]);
      } else if (e.key === 'ArrowLeft' && index > 0) {
        e.preventDefault();
        onNavigate(assetIds[index - 1]);
      } else if (e.key === 'p' || e.key === 'P' || e.key === ' ') {
        e.preventDefault();
        onTogglePick(currentId);
      } else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        onToggleHero(currentId);
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        onSetCover(currentId);
      } else if (e.key === 'b' || e.key === 'B') {
        if (activeBurst) {
          e.preventDefault();
          setShowBurst((v) => !v);
        }
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [index, assetIds, currentId, activeBurst, onNavigate, onTogglePick, onToggleHero, onSetCover]);

  const metaParts = asset
    ? [
        asset.captureTime?.replace('T', ' ').slice(0, 16),
        [asset.city, asset.country].filter(Boolean).join(', '),
        [asset.camera, asset.lens].filter(Boolean).join(' · '),
        asset.originalFileName,
      ].filter(Boolean)
    : [];

  return (
    <div className="travel-loupe-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="travel-loupe-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t.dialogLabel}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="travel-loupe-head">
          <span>
            {index + 1} / {assetIds.length}
            {asset?.type === 'VIDEO' && (
              <>
                {' '}
                · <IconFilm size={12} /> {t.video}
              </>
            )}
          </span>
          <span className="travel-loupe-meta">{t.hints}</span>
          <button
            type="button"
            className="admin-btn admin-btn-ghost admin-btn-sm"
            onClick={onClose}
            aria-label={dict.common.close}
          >
            <IconX size={16} />
          </button>
        </div>

        <div className="travel-loupe-stage">
          {index > 0 && (
            <button
              type="button"
              className="travel-loupe-nav travel-loupe-nav--prev"
              aria-label={t.prev}
              onClick={() => onNavigate(assetIds[index - 1])}
            >
              ‹
            </button>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={withBasePath(`/api/admin/thumbnail/${encodeURIComponent(currentId)}?size=preview`)}
            alt={asset?.description || asset?.originalFileName || ''}
          />
          {index < assetIds.length - 1 && (
            <button
              type="button"
              className="travel-loupe-nav travel-loupe-nav--next"
              aria-label={t.next}
              onClick={() => onNavigate(assetIds[index + 1])}
            >
              ›
            </button>
          )}
        </div>

        <div className="travel-loupe-controls">
          <div className="travel-loupe-actions">
            <button
              type="button"
              className={`admin-btn admin-btn-sm ${isPicked ? 'admin-btn-primary' : 'admin-btn-secondary'}`}
              aria-pressed={isPicked}
              onClick={() => onTogglePick(currentId)}
            >
              <IconCheck size={14} /> {isPicked ? t.picked : t.pick}
            </button>
            <button
              type="button"
              className={`admin-btn admin-btn-sm ${isHero ? 'admin-btn-primary' : 'admin-btn-secondary'}`}
              aria-pressed={isHero}
              onClick={() => onToggleHero(currentId)}
            >
              {isHero ? t.heroActive : t.setHero}
            </button>
            <button
              type="button"
              className={`admin-btn admin-btn-sm ${isCover ? 'admin-btn-primary' : 'admin-btn-secondary'}`}
              aria-pressed={isCover}
              onClick={() => onSetCover(currentId)}
            >
              <IconStar size={14} /> {isCover ? t.coverActive : t.setCover}
            </button>
            {activeBurst && (
              <button
                type="button"
                className="admin-btn admin-btn-sm admin-btn-ghost"
                aria-pressed={showBurst}
                onClick={() => setShowBurst((v) => !v)}
              >
                {t.burstToggle(activeBurst.assetIds.length)}
              </button>
            )}
          </div>
          <div className="travel-loupe-meta">
            {metaParts.join(' · ')}
            {asset?.description ? ` — ${asset.description}` : ''}
          </div>
        </div>

        {activeBurst && showBurst && (
          <div className="travel-loupe-burst" aria-label={t.burstStrip}>
            {activeBurst.assetIds.map((id) => (
              <button
                key={id}
                type="button"
                className={`${id === currentId ? 'is-current' : ''}${selectedIds.has(id) ? ' is-picked' : ''}`}
                aria-label={metaById[id]?.originalFileName ?? id}
                onClick={() => onNavigate(id)}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={withBasePath(`/api/admin/thumbnail/${encodeURIComponent(id)}`)}
                  alt=""
                  width={84}
                  height={60}
                  decoding="async"
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
