'use client';

import type { ParsedJournal } from '@/lib/journal';
import { sanitizeSlug, slugFieldValue } from '@/lib/journal';
import type { AdminAssetMeta, RhythmStyle } from '@/lib/journalAutoCompose';
import type { MapTilesConfig } from '@/lib/mapTiles';
import type { MapPlacement } from '@/lib/travelJournal';
import { JournalPreview } from '../JournalPreview';
import { useAdminDictionary } from '../../AdminI18n';
import { withBasePath } from '@/lib/basePath';

interface TravelPreviewStepProps {
  title: string;
  slug: string;
  subtitle: string;
  intro: string;
  coverAssetId?: string;
  selectedAssetIds: string[];
  rhythmStyle: RhythmStyle;
  mapPlacement: MapPlacement;
  mapEnabled: boolean;
  includeFacts: boolean;
  useDescriptionsAsCaptions: boolean;
  draft: boolean;
  hidden: boolean;
  creating: boolean;
  createError: string | null;
  composed: ParsedJournal;
  metaById: Record<string, AdminAssetMeta>;
  mapTiles?: MapTilesConfig;
  onChangeTitle: (value: string) => void;
  onChangeSlug: (value: string) => void;
  onChangeSubtitle: (value: string) => void;
  onChangeIntro: (value: string) => void;
  onChangeCover: (assetId: string) => void;
  onChangeRhythm: (style: RhythmStyle) => void;
  onChangeMapPlacement: (placement: MapPlacement) => void;
  onToggleFacts: (next: boolean) => void;
  onToggleCaptions: (next: boolean) => void;
  onToggleDraft: (next: boolean) => void;
  onToggleHidden: (next: boolean) => void;
  onSubmit: () => void;
}

export function TravelPreviewStep({
  title,
  slug,
  subtitle,
  intro,
  coverAssetId,
  selectedAssetIds,
  rhythmStyle,
  mapPlacement,
  mapEnabled,
  includeFacts,
  useDescriptionsAsCaptions,
  draft,
  hidden,
  creating,
  createError,
  composed,
  metaById,
  mapTiles,
  onChangeTitle,
  onChangeSlug,
  onChangeSubtitle,
  onChangeIntro,
  onChangeCover,
  onChangeRhythm,
  onChangeMapPlacement,
  onToggleFacts,
  onToggleCaptions,
  onToggleDraft,
  onToggleHidden,
  onSubmit,
}: TravelPreviewStepProps) {
  const t = useAdminDictionary().journal.travelAssistant.preview;
  const coverCandidates = selectedAssetIds;

  return (
    <div className="travel-preview-layout">
      <div className="travel-preview-sidebar">
        <div className="admin-field">
          <label htmlFor="travel-title">{t.titleLabel}</label>
          <input
            id="travel-title"
            type="text"
            value={title}
            onChange={(e) => onChangeTitle(e.target.value)}
            placeholder={t.titlePlaceholder}
          />
        </div>

        <div className="admin-field">
          <label htmlFor="travel-slug">{t.slugLabel}</label>
          <input
            id="travel-slug"
            type="text"
            value={slug}
            onChange={(e) => onChangeSlug(slugFieldValue(e.target.value))}
            placeholder={sanitizeSlug(title) || 'my-trip'}
          />
        </div>

        <div className="admin-field">
          <label htmlFor="travel-subtitle">{t.subtitleLabel}</label>
          <input
            id="travel-subtitle"
            type="text"
            value={subtitle}
            onChange={(e) => onChangeSubtitle(e.target.value)}
            placeholder={t.subtitlePlaceholder}
          />
        </div>

        <div className="admin-field">
          <label htmlFor="travel-intro">{t.introLabel}</label>
          <textarea
            id="travel-intro"
            rows={3}
            value={intro}
            onChange={(e) => onChangeIntro(e.target.value)}
            placeholder={t.introPlaceholder}
          />
        </div>

        {coverCandidates.length > 0 && (
          <div className="admin-field">
            <span className="admin-field-label">{t.coverLabel}</span>
            <div className="travel-cover-strip">
              {coverCandidates.map((id, idx) => (
                <button
                  key={id}
                  type="button"
                  className={`travel-cover-option${(coverAssetId ?? composed.frontmatter.coverAssetId) === id ? ' is-active' : ''}`}
                  aria-pressed={(coverAssetId ?? composed.frontmatter.coverAssetId) === id}
                  aria-label={metaById[id]?.originalFileName ?? id}
                  onClick={() => onChangeCover(id)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={withBasePath(`/api/admin/thumbnail/${encodeURIComponent(id)}`)}
                    alt=""
                    width={200}
                    height={150}
                    decoding="async"
                    loading={idx < 15 ? 'eager' : 'lazy'}
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="admin-field">
          <span className="admin-field-label">{t.rhythmLabel}</span>
          <div className="travel-rhythm-grid">
            {(['editorial', 'magazine', 'cinema'] as RhythmStyle[]).map((style) => (
              <button
                key={style}
                type="button"
                className={`admin-btn admin-btn-sm ${rhythmStyle === style ? 'admin-btn-primary' : 'admin-btn-secondary'}`}
                aria-pressed={rhythmStyle === style}
                onClick={() => onChangeRhythm(style)}
              >
                {t.rhythm[style]}
              </button>
            ))}
          </div>
        </div>

        {mapEnabled && (
          <div className="admin-field">
            <span className="admin-field-label">{t.mapLabel}</span>
            <div className="travel-rhythm-grid">
              {(['top', 'bottom', 'off'] as MapPlacement[]).map((placement) => (
                <button
                  key={placement}
                  type="button"
                  className={`admin-btn admin-btn-sm ${mapPlacement === placement ? 'admin-btn-primary' : 'admin-btn-secondary'}`}
                  aria-pressed={mapPlacement === placement}
                  onClick={() => onChangeMapPlacement(placement)}
                >
                  {t.map[placement]}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="journal-lighttable-toggle">
          <input
            type="checkbox"
            checked={includeFacts}
            onChange={(e) => onToggleFacts(e.target.checked)}
          />
          {t.includeFacts}
        </label>

        <label className="journal-lighttable-toggle">
          <input
            type="checkbox"
            checked={useDescriptionsAsCaptions}
            onChange={(e) => onToggleCaptions(e.target.checked)}
          />
          {t.useCaptions}
        </label>

        <label className="journal-lighttable-toggle">
          <input
            type="checkbox"
            checked={draft}
            onChange={(e) => onToggleDraft(e.target.checked)}
          />
          {t.keepDraft}
        </label>

        <label className="journal-lighttable-toggle">
          <input
            type="checkbox"
            checked={hidden}
            onChange={(e) => onToggleHidden(e.target.checked)}
          />
          {t.keepUnlisted}
        </label>

        {createError && (
          <p className="admin-error" role="alert">
            {createError}
          </p>
        )}

        <button
          type="button"
          className="admin-btn admin-btn-primary"
          disabled={creating || !title.trim() || selectedAssetIds.length === 0}
          onClick={onSubmit}
        >
          {creating ? t.creating : t.createCta}
        </button>
      </div>

      <JournalPreview parsed={composed} albumAssets={{}} assetMeta={metaById} mapTiles={mapTiles} />
    </div>
  );
}
