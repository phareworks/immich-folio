/**
 * Client-safe locale metadata and dynamic dictionary loader.
 *
 * Keeping this module free of static locale imports prevents client components
 * that only need `Locale`, `resolveLocale`, or `loadDictionary()` from pulling
 * all six visitor dictionaries into the root client bundle.
 */

import type { en } from './locales/en';

/** Locales with a dictionary. Anything else falls back to English. */
export const SUPPORTED_LOCALES = ['en', 'de', 'fr', 'es', 'it', 'nl', 'ja', 'zh-CN', 'ru'] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

/** The shape every dictionary must implement — English is the reference. */
export type Dictionary = typeof en;

/** Localized fallback word for "Gallery" (`common.gallery`), without importing full dictionaries. */
export const GALLERY_FALLBACK_TITLES: Record<Locale, string> = {
  en: 'Gallery',
  de: 'Galerie',
  fr: 'Galerie',
  es: 'Galería',
  it: 'Galleria',
  nl: 'Galerie',
  ja: 'ギャラリー',
  'zh-CN': '画廊',
  ru: 'Галерея',
};

/**
 * Map a `settings.yaml: lang` value onto a locale we have strings for.
 *
 * Region subtags are accepted (`de-AT` → `de`, `ja-JP` → `ja`), and Chinese
 * tags distinguish Simplified (`zh`, `zh-CN`, `zh-Hans`, `zh-SG` → `zh-CN`)
 * from Traditional (`zh-TW`, `zh-Hant`, `zh-HK`, `zh-MO` → English fallback
 * until a `zh-TW` dictionary is added). Unknown languages fall back to English,
 * while the raw value still reaches `<html lang>` — a Korean deployment gets
 * `lang="ko"` for screen readers and an English UI, which beats claiming to be
 * English.
 */
export function resolveLocale(lang?: string | null): Locale {
  if (!lang) return DEFAULT_LOCALE;
  const parts = lang.trim().toLowerCase().replace(/_/g, '-').split('-').filter(Boolean);
  if (parts.length === 0) return DEFAULT_LOCALE;

  const [base, ...subtags] = parts;
  if (base === 'zh') {
    if (subtags.includes('hant')) return DEFAULT_LOCALE;
    if (subtags.includes('hans')) return 'zh-CN';
    if (subtags.includes('tw') || subtags.includes('hk') || subtags.includes('mo')) {
      return DEFAULT_LOCALE;
    }
    if (subtags.length === 0 || subtags.includes('cn') || subtags.includes('sg')) {
      return 'zh-CN';
    }
    return DEFAULT_LOCALE;
  }

  return (SUPPORTED_LOCALES as readonly string[]).includes(base)
    ? (base as Locale)
    : DEFAULT_LOCALE;
}

/** Dynamically load a single locale dictionary on demand. */
export async function loadDictionary(locale: Locale): Promise<Dictionary> {
  switch (locale) {
    case 'de':
      return (await import('./locales/de')).de;
    case 'fr':
      return (await import('./locales/fr')).fr;
    case 'es':
      return (await import('./locales/es')).es;
    case 'it':
      return (await import('./locales/it')).it;
    case 'nl':
      return (await import('./locales/nl')).nl;
    case 'ja':
      return (await import('./locales/ja')).ja;
    case 'zh-CN':
      return (await import('./locales/zh-CN')).zhCN;
    case 'ru':
      return (await import('./locales/ru')).ru;
    default:
      return (await import('./locales/en')).en;
  }
}
