'use client';

import { useState } from 'react';
import * as Icons from '../Icons';
import AssetPicker from '../AssetPicker';
import { GATE_IMAGES, GATE_LAYOUTS, resolveGate } from '@/lib/config/schema';
import { getDictionary, resolveLocale } from '@/lib/i18n';
import { effectiveTheme, SplitSection } from './fields';
import type { SectionProps } from './types';
import { useAdminDictionary } from '../AdminI18n';

/** What visitors see on the site password page: picture, layout and wording. */
export default function GateSection({
  settings,
  update,
  updateMany,
}: Pick<SectionProps, 'settings' | 'update' | 'updateMany'>) {
  const dict = useAdminDictionary();
  const t = dict.settings.gate;
  const [showPicker, setShowPicker] = useState(false);
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  const { layout, image, photo } = resolveGate(settings.gate);

  // Two home page styles are text only, and the password page follows them.
  const { heroStyle } = effectiveTheme(settings.theme);
  const textOnly = layout === 'home' && (heroStyle === 'minimal' || heroStyle === 'typographic');
  const hint = textOnly ? t.imageNone : image === 'stock' ? null : t.imagePublic;

  // The built-in wording in the site's language, shown as the placeholder: it
  // is what an empty field gives the visitor.
  const visitor = getDictionary(resolveLocale(settings.lang)).password;
  const texts = [
    { key: 'kicker', label: t.kicker, placeholder: settings.subtitle ?? '' },
    { key: 'title', label: t.heading, placeholder: settings.title ?? '' },
    { key: 'text', label: t.text, placeholder: visitor.siteSubtitle },
    { key: 'button', label: t.button, placeholder: visitor.submit },
  ] as const;

  return (
    <SplitSection
      num={dict.settings.editor.v3.num.gate}
      title={t.title}
      description={t.sub}
      keywords={`${t.layout} ${t.image} ${texts.map((field) => field.label).join(' ')}`}
    >
      <div className="v3-fields-2col">
        <div className="admin-field">
          <label htmlFor="gate-layout">{t.layout}</label>
          <select
            id="gate-layout"
            value={layout}
            onChange={(e) => update('gate.layout', e.target.value)}
          >
            {GATE_LAYOUTS.map((value) => (
              <option key={value} value={value}>
                {t.layouts[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="admin-field">
          <label htmlFor="gate-image">{t.image}</label>
          <select
            id="gate-image"
            value={image}
            onChange={(e) => update('gate.image', e.target.value)}
            disabled={textOnly}
            aria-describedby={hint ? 'gate-image-hint' : undefined}
          >
            {GATE_IMAGES.map((value) => (
              <option key={value} value={value}>
                {t.images[value]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {image === 'photo' && !textOnly && (
        <div className="v3-surface-box v3-about-portrait">
          <div className="v3-about-avatar" aria-hidden="true">
            {photo && failedPhoto !== photo ? (
              <img
                src={`/api/admin/thumbnail/${encodeURIComponent(photo)}`}
                alt=""
                onError={() => setFailedPhoto(photo)}
              />
            ) : (
              <Icons.IconImage size={18} />
            )}
          </div>
          <button
            type="button"
            className="admin-btn admin-btn-xs admin-btn-secondary"
            onClick={() => setShowPicker(true)}
          >
            <Icons.IconImage size={12} /> {photo ? t.changePhoto : t.pickPhoto}
          </button>
        </div>
      )}
      {showPicker && (
        <AssetPicker
          enableAlbumSelection
          title={t.pickPhoto}
          currentAssetIds={photo ? [photo] : []}
          onSelect={(assetId) => {
            updateMany({ 'gate.image': 'photo', 'gate.photo': assetId });
            setFailedPhoto(null);
            setShowPicker(false);
          }}
          onClose={() => setShowPicker(false)}
        />
      )}
      {hint && (
        <p id="gate-image-hint" className="admin-field-hint">
          {hint}
        </p>
      )}

      <div className="v3-fields-2col">
        {texts.map(({ key, label, placeholder }) => (
          <div className="admin-field" key={key}>
            <label htmlFor={`gate-${key}`}>{label}</label>
            <input
              id={`gate-${key}`}
              value={settings.gate?.[key] ?? ''}
              onChange={(e) => update(`gate.${key}`, e.target.value)}
              placeholder={placeholder}
            />
          </div>
        ))}
      </div>
      <p className="admin-field-hint">{t.textsHint}</p>
    </SplitSection>
  );
}
