/**
 * i18n — locale resolution and dictionary parity.
 *
 * The parity walk is the point: `de.ts` is typed as `Dictionary`, so a *missing*
 * key is already a compile error. What the type cannot catch is a key that was
 * copied over but never translated, or a plural function that ignores its
 * argument — both of which ship an English string on a German site.
 */

import { describe, it, expect } from 'vitest';
import { resolveLocale, getDictionary, dictionaryFor, SUPPORTED_LOCALES } from '../i18n';
import { en } from '../i18n/locales/en';
import { de } from '../i18n/locales/de';
import { fr } from '../i18n/locales/fr';
import { es } from '../i18n/locales/es';
import { it as itIT } from '../i18n/locales/it';
import { nl } from '../i18n/locales/nl';
import { ja } from '../i18n/locales/ja';
import { zhCN } from '../i18n/locales/zh-CN';
import { ru } from '../i18n/locales/ru';
import type { Dictionary } from '../i18n';

describe('resolveLocale', () => {
  it('accepts the supported locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(resolveLocale(locale)).toBe(locale);
    }
  });

  it('drops the region subtag and maps Chinese script/region tags', () => {
    expect(resolveLocale('de-DE')).toBe('de');
    expect(resolveLocale('de-AT')).toBe('de');
    expect(resolveLocale('en_GB')).toBe('en');
    expect(resolveLocale('fr-CA')).toBe('fr');
    expect(resolveLocale('es-MX')).toBe('es');
    expect(resolveLocale('it-CH')).toBe('it');
    expect(resolveLocale('nl-BE')).toBe('nl');
    expect(resolveLocale('ja-JP')).toBe('ja');
    expect(resolveLocale('ja_JP')).toBe('ja');
    expect(resolveLocale('ru-RU')).toBe('ru');
    expect(resolveLocale('ru_RU')).toBe('ru');
    expect(resolveLocale('zh')).toBe('zh-CN');
    expect(resolveLocale('zh-CN')).toBe('zh-CN');
    expect(resolveLocale('zh-cn')).toBe('zh-CN');
    expect(resolveLocale('zh_CN')).toBe('zh-CN');
    expect(resolveLocale('zh-Hans')).toBe('zh-CN');
    expect(resolveLocale('zh-Hans-CN')).toBe('zh-CN');
    expect(resolveLocale('zh-SG')).toBe('zh-CN');
    expect(resolveLocale('zh-Hans-SG')).toBe('zh-CN');
  });

  it('is case- and whitespace-insensitive', () => {
    expect(resolveLocale('  DE  ')).toBe('de');
    expect(resolveLocale('De-Ch')).toBe('de');
    expect(resolveLocale('  JA-jp  ')).toBe('ja');
    expect(resolveLocale('  ZH-hans  ')).toBe('zh-CN');
  });

  it('falls back to English for languages without a dictionary', () => {
    expect(resolveLocale('zh-TW')).toBe('en');
    expect(resolveLocale('zh-Hant')).toBe('en');
    expect(resolveLocale('zh-Hant-TW')).toBe('en');
    expect(resolveLocale('zh-HK')).toBe('en');
    expect(resolveLocale('zh-MO')).toBe('en');
    expect(resolveLocale('pt')).toBe('en');
    expect(resolveLocale('ko')).toBe('en');
    expect(resolveLocale('')).toBe('en');
    expect(resolveLocale(undefined)).toBe('en');
    expect(resolveLocale(null)).toBe('en');
  });
});

describe('getDictionary', () => {
  it('returns a dictionary for every supported locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(getDictionary(locale)).toBeDefined();
    }
  });

  it('dictionaryFor resolves and looks up in one step', () => {
    expect(dictionaryFor('de-DE')).toBe(de);
    expect(dictionaryFor('fr-FR')).toBe(fr);
    expect(dictionaryFor('ja')).toBe(ja);
    expect(dictionaryFor('ru-RU')).toBe(ru);
    expect(dictionaryFor('zh-CN')).toBe(zhCN);
    expect(dictionaryFor('zh')).toBe(zhCN);
    expect(dictionaryFor('ko')).toBe(en);
  });
});

/** Every leaf of a dictionary, as `['nav.home', 'Home']` pairs. */
function leaves(obj: object, prefix = ''): [string, unknown][] {
  return Object.entries(obj).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return value !== null && typeof value === 'object'
      ? leaves(value, path)
      : ([[path, value]] as [string, unknown][]);
  });
}

/** Call a dictionary function with plausible arguments for its arity. */
function invoke(fn: (...args: never[]) => string): string {
  const args = Array.from({ length: fn.length }, (_, i) => (i === 0 ? 2 : `arg${i}`));
  return (fn as (...a: unknown[]) => string)(...args);
}

/**
 * Keys a locale legitimately shares with English — proper nouns, loanwords,
 * units and cognates that read the same in both languages. Anything not listed
 * here and still identical to English is an untranslated string.
 */
const SHARED_EVERYWHERE = [
  'lightbox.iso',
  // Pure interpolation with no words of its own.
  'subpage.coverAria',
];

const TRANSLATIONS: [string, Dictionary, string[]][] = [
  [
    'de',
    de,
    [
      'nav.journal',
      'journal.title',
      'lightbox.copyLinkShort',
      'lightbox.downloadShort',
      'common.website',
      'contact.name',
    ],
  ],
  [
    'fr',
    fr,
    [
      'nav.journal',
      'journal.title',
      'about.portraitAlt',
      'legal.contact',
      'lightbox.downloadShort',
      'subpage.sectionsNav',
      'subpage.collectionKicker',
      // French shares the words "photo(s)", "album(s)" and "collection(s)".
      'common.photos',
      'common.albums',
      'common.collections',
      'contact.navLabel',
      'contact.title',
      'contact.message',
    ],
  ],
  ['es', es, ['lightbox.downloadShort', 'lightbox.info']],
  [
    'it',
    itIT,
    ['nav.home', 'common.home', 'lightbox.info', 'lightbox.copyLinkShort', 'privacy.navLabel'],
  ],
  [
    'nl',
    nl,
    [
      'nav.journal',
      'journal.title',
      'common.website',
      'common.albums',
      'lightbox.camera',
      'lightbox.info',
      'lightbox.copyLinkShort',
      'legal.contact',
      'contact.navLabel',
      'contact.title',
      'privacy.navLabel',
    ],
  ],
  ['ja', ja, []],
  ['zh-CN', zhCN, []],
  ['ru', ru, []],
];

describe('supported locales', () => {
  it('have a parity check below for every non-English dictionary', () => {
    expect(TRANSLATIONS.map(([code]) => code).sort()).toEqual(
      SUPPORTED_LOCALES.filter((l) => l !== 'en').sort(),
    );
  });

  it('each dictionary is the one getDictionary serves', () => {
    for (const [code, dict] of TRANSLATIONS) {
      expect(getDictionary(code as (typeof SUPPORTED_LOCALES)[number])).toBe(dict);
    }
  });
});

describe.each(TRANSLATIONS)('dictionary parity: %s', (code, dict, sharedKeys) => {
  const enLeaves = leaves(en);
  const otherLeaves = new Map(leaves(dict));

  it('covers every English key', () => {
    expect([...otherLeaves.keys()].sort()).toEqual(enLeaves.map(([k]) => k).sort());
  });

  it('matches value kinds — a string never stands in for an interpolator', () => {
    for (const [path, value] of enLeaves) {
      expect(typeof otherLeaves.get(path), path).toBe(typeof value);
    }
  });

  it('leaves no English string untranslated', () => {
    const shared = new Set([...SHARED_EVERYWHERE, ...sharedKeys]);

    const identical = enLeaves
      .filter(([path]) => !shared.has(path))
      .filter(([path, value]) => {
        const other = otherLeaves.get(path);
        if (typeof value === 'function') {
          return invoke(other as (...a: never[]) => string) === invoke(value as never);
        }
        return other === value;
      })
      .map(([path]) => path);

    expect(identical).toEqual([]);
  });

  it('lists only keys that really are identical, so the allowance cannot go stale', () => {
    const english = new Map(enLeaves);
    const stale = sharedKeys.filter((path) => {
      const value = english.get(path);
      const other = otherLeaves.get(path);
      return typeof value === 'function'
        ? invoke(other as (...a: never[]) => string) !== invoke(value as never)
        : other !== value;
    });
    expect(stale).toEqual([]);
  });

  it('formats dates for its own language', () => {
    expect(dict.dateLocale.split('-')[0]).toBe(code.split('-')[0]);
    if (code === 'ja') expect(dict.dateLocale).toBe('ja-JP');
    if (code === 'zh-CN') expect(dict.dateLocale).toBe('zh-CN');
    if (code === 'ru') expect(dict.dateLocale).toBe('ru-RU');
  });
});

describe('plural helpers', () => {
  it.each([['en', en] as const, ...TRANSLATIONS.map(([c, d]) => [c, d] as const)])(
    'vary on their count in %s',
    (_code, dict) => {
      expect(dict.common.photos(1)).not.toBe(dict.common.photos(2));
      expect(dict.common.albums(1)).not.toBe(dict.common.albums(2));
      expect(dict.common.collections(1)).not.toBe(dict.common.collections(2));
    },
  );
});

/**
 * Count strings at the CLDR boundaries. French puts 0 in the singular ("0 photo"),
 * the other five use the singular for exactly 1 — so a shared `n === 1` helper
 * was wrong for French, and a hard-coded plural noun ("(1 items)") was wrong for
 * everyone at 1. Italian "foto"/"album" and the Dutch/German participles are
 * invariable, which the table spells out rather than skips.
 */
type Counted = (d: Dictionary, n: number) => string;
const COUNTED = {
  photos: (d, n) => d.common.photos(n),
  albums: (d, n) => d.common.albums(n),
  collections: (d, n) => d.common.collections(n),
  selected: (d, n) => d.proofing.selected(n),
  mailSubject: (d, n) => d.proofing.mailSubject(n),
  downloadsLeft: (d, n) => d.proofSession.downloadsLeft(n),
} satisfies Record<string, Counted>;
type CountedKey = keyof typeof COUNTED;

const PLURAL_TABLE: [string, Dictionary, Record<CountedKey, [string, string, string]>][] = [
  [
    'en',
    en,
    {
      photos: ['0 photos', '1 photo', '2 photos'],
      albums: ['0 albums', '1 album', '2 albums'],
      collections: ['0 collections', '1 collection', '2 collections'],
      selected: ['0 selected', '1 selected', '2 selected'],
      mailSubject: [
        'Photo selection (0 items)',
        'Photo selection (1 item)',
        'Photo selection (2 items)',
      ],
      downloadsLeft: ['0 downloads left', '1 download left', '2 downloads left'],
    },
  ],
  [
    'de',
    de,
    {
      photos: ['0 Fotos', '1 Foto', '2 Fotos'],
      albums: ['0 Alben', '1 Album', '2 Alben'],
      collections: ['0 Sammlungen', '1 Sammlung', '2 Sammlungen'],
      selected: ['0 ausgewählt', '1 ausgewählt', '2 ausgewählt'],
      mailSubject: ['Fotoauswahl (0 Fotos)', 'Fotoauswahl (1 Foto)', 'Fotoauswahl (2 Fotos)'],
      downloadsLeft: ['Noch 0 Downloads', 'Noch 1 Download', 'Noch 2 Downloads'],
    },
  ],
  [
    'fr',
    fr,
    {
      photos: ['0 photo', '1 photo', '2 photos'],
      albums: ['0 album', '1 album', '2 albums'],
      collections: ['0 collection', '1 collection', '2 collections'],
      selected: ['0 sélectionnée', '1 sélectionnée', '2 sélectionnées'],
      mailSubject: [
        'Sélection de photos (0)',
        'Sélection de photos (1)',
        'Sélection de photos (2)',
      ],
      downloadsLeft: [
        '0 téléchargement restant',
        '1 téléchargement restant',
        '2 téléchargements restants',
      ],
    },
  ],
  [
    'es',
    es,
    {
      photos: ['0 fotos', '1 foto', '2 fotos'],
      albums: ['0 álbumes', '1 álbum', '2 álbumes'],
      collections: ['0 colecciones', '1 colección', '2 colecciones'],
      selected: ['0 seleccionadas', '1 seleccionada', '2 seleccionadas'],
      mailSubject: ['Selección de fotos (0)', 'Selección de fotos (1)', 'Selección de fotos (2)'],
      downloadsLeft: ['0 descargas restantes', '1 descarga restante', '2 descargas restantes'],
    },
  ],
  [
    'it',
    itIT,
    {
      photos: ['0 foto', '1 foto', '2 foto'],
      albums: ['0 album', '1 album', '2 album'],
      collections: ['0 collezioni', '1 collezione', '2 collezioni'],
      selected: ['0 selezionate', '1 selezionata', '2 selezionate'],
      mailSubject: ['Selezione di foto (0)', 'Selezione di foto (1)', 'Selezione di foto (2)'],
      downloadsLeft: ['0 download rimasti', '1 download rimasto', '2 download rimasti'],
    },
  ],
  [
    'nl',
    nl,
    {
      photos: ['0 foto’s', '1 foto', '2 foto’s'],
      albums: ['0 albums', '1 album', '2 albums'],
      collections: ['0 collecties', '1 collectie', '2 collecties'],
      selected: ['0 geselecteerd', '1 geselecteerd', '2 geselecteerd'],
      mailSubject: ['Fotoselectie (0)', 'Fotoselectie (1)', 'Fotoselectie (2)'],
      downloadsLeft: ['Nog 0 downloads', 'Nog 1 download', 'Nog 2 downloads'],
    },
  ],
  [
    'ja',
    ja,
    {
      photos: ['0枚の写真', '1枚の写真', '2枚の写真'],
      albums: ['0件のアルバム', '1件のアルバム', '2件のアルバム'],
      collections: ['0件のコレクション', '1件のコレクション', '2件のコレクション'],
      selected: ['0枚選択中', '1枚選択中', '2枚選択中'],
      mailSubject: ['写真の選択 (0枚)', '写真の選択 (1枚)', '写真の選択 (2枚)'],
      downloadsLeft: [
        '残りダウンロード回数: 0回',
        '残りダウンロード回数: 1回',
        '残りダウンロード回数: 2回',
      ],
    },
  ],
  [
    'zh-CN',
    zhCN,
    {
      photos: ['0 张照片', '1 张照片', '2 张照片'],
      albums: ['0 个相册', '1 个相册', '2 个相册'],
      collections: ['0 个合集', '1 个合集', '2 个合集'],
      selected: ['已选 0 张', '已选 1 张', '已选 2 张'],
      mailSubject: ['选片结果 (0 张)', '选片结果 (1 张)', '选片结果 (2 张)'],
      downloadsLeft: ['剩余下载次数：0', '剩余下载次数：1', '剩余下载次数：2'],
    },
  ],
  [
    'ru',
    ru,
    {
      photos: ['0 фото', '1 фото', '2 фото'],
      albums: ['0 альбомов', '1 альбом', '2 альбома'],
      collections: ['0 коллекций', '1 коллекция', '2 коллекции'],
      selected: ['Выбрано: 0', 'Выбрано: 1', 'Выбрано: 2'],
      mailSubject: [
        'Отбор фотографий (0 шт.)',
        'Отбор фотографий (1 шт.)',
        'Отбор фотографий (2 шт.)',
      ],
      downloadsLeft: ['Осталось скачиваний: 0', 'Осталось скачиваний: 1', 'Осталось скачиваний: 2'],
    },
  ],
];

describe('plural forms at 0, 1 and 2', () => {
  it('cover every supported locale', () => {
    expect(PLURAL_TABLE.map(([code]) => code).sort()).toEqual([...SUPPORTED_LOCALES].sort());
  });

  describe.each(PLURAL_TABLE)('%s', (_code, dict, expected) => {
    it.each(Object.keys(COUNTED) as CountedKey[])('%s', (key) => {
      expect([0, 1, 2].map((n) => COUNTED[key](dict, n))).toEqual(expected[key]);
    });
  });

  it.each([
    ['en', en, [' 0 days.', ' 1 day.', ' 2 days.']],
    ['de', de, [' 0 Tagen gelöscht.', ' 1 Tag gelöscht.', ' 2 Tagen gelöscht.']],
    ['fr', fr, [' 0 jour.', ' 1 jour.', ' 2 jours.']],
    ['es', es, [' 0 días.', ' 1 día.', ' 2 días.']],
    ['it', itIT, [' 0 giorni.', ' 1 giorno.', ' 2 giorni.']],
    ['nl', nl, [' 0 dagen verwijderd.', ' 1 dag verwijderd.', ' 2 dagen verwijderd.']],
    ['ja', ja, ['0日後に削除されます。', '1日後に削除されます。', '2日後に削除されます。']],
    ['zh-CN', zhCN, ['0 天后删除。', '1 天后删除。', '2 天后删除。']],
    ['ru', ru, ['через 0 дней.', 'через 1 день.', 'через 2 дня.']],
  ] as const)('contact retention days in %s', (_code, dict, endings) => {
    const got = [0, 1, 2].map((n) => dict.contact.privacy(n));
    got.forEach((text, i) => expect(text.endsWith(endings[i]), text).toBe(true));
  });

  it('handles Russian 3-form plurals across teens and twenties', () => {
    expect([1, 2, 5, 11, 21, 22, 25].map((n) => ru.common.albums(n))).toEqual([
      '1 альбом',
      '2 альбома',
      '5 альбомов',
      '11 альбомов',
      '21 альбом',
      '22 альбома',
      '25 альбомов',
    ]);
    expect([1, 2, 5, 11, 21, 22, 25].map((n) => ru.common.collections(n))).toEqual([
      '1 коллекция',
      '2 коллекции',
      '5 коллекций',
      '11 коллекций',
      '21 коллекция',
      '22 коллекции',
      '25 коллекций',
    ]);
  });
});

/**
 * English copy style (#691).
 *
 * The reference dictionary sets the tone every other locale follows, and it had
 * drifted: "Not found" beside "Not Found", "Back to Gallery" beside "Back to
 * the gallery", and emoji and arrows baked into the strings. Decoration
 * belongs to the markup — an `<IconHeart>` next to the text, an arrow in a
 * span — so a translation is free to place it where its grammar needs it, and
 * a screen reader does not read "red heart".
 */
describe('English copy style', () => {
  /** Words that are genuinely capitalised mid-sentence. */
  const PROPER_NOUNS = new Set(['JavaScript', 'Esc', 'WebP', 'Immich']);

  /** Arrows, emoji and pictographs, including the emoji variation selector. */
  const DECORATION = /[←-⇿⌀-⏿■-➿⬀-⯿️\u{1F000}-\u{1FAFF}]/u;

  const strings = leaves(en).flatMap(([path, value]) =>
    typeof value === 'string'
      ? [[path, value] as const]
      : typeof value === 'function'
        ? [[path, invoke(value as never)] as const]
        : [],
  );

  it('leaves emoji and arrows to the markup', () => {
    const decorated = strings.filter(([, text]) => DECORATION.test(text)).map(([path]) => path);
    expect(decorated).toEqual([]);
  });

  it('uses sentence case, not Title Case', () => {
    /** Words capitalised mid-sentence, ignoring sentence starts and labels. */
    const titleCaseWords = (text: string): string[] => {
      const offenders: string[] = [];
      // A new sentence, a label before a colon, an em dash and a new line all
      // start a fresh segment: "03 — Collection" and "From: Name" are fine.
      for (const segment of text.split(/(?<=[.!?…:—])\s+|\n+/)) {
        const words = segment.split(/\s+/).filter(Boolean);
        for (const word of words.slice(1)) {
          const core = word.replace(/^[«„“"'(\[]+/, '').replace(/[.,;:!?)»”"'\]]+$/, '');
          if (!core || core === 'I' || PROPER_NOUNS.has(core)) continue;
          // A leading capital followed by a lowercase letter; all-caps
          // acronyms (ISO, EXIF, DDG) are their own convention.
          if (/^[A-ZÄÖÜ][a-zäöüß]/.test(core)) offenders.push(core);
        }
      }
      return offenders;
    };

    const offenders = strings
      .map(([path, text]) => [path, titleCaseWords(text)] as const)
      .filter(([, words]) => words.length > 0)
      .map(([path, words]) => `${path}: ${words.join(', ')}`);
    expect(offenders).toEqual([]);
  });
});

describe('German terminology', () => {
  // The carousel said "Diashow", the lightbox's shortcut panel and live
  // region "Diaschau" for the same feature.
  it('calls the slideshow "Diashow" everywhere', () => {
    const strings = [
      de.home.pauseSlideshow,
      de.home.playSlideshow,
      de.lightbox.shortcutSlideshow,
      de.lightbox.shortcutSlideshowRunning(5),
      de.lightbox.slideshowStopped,
      de.lightbox.slideshowRunning(5),
    ];
    for (const s of strings) expect(s).toContain('Diashow');
  });

  it('leaves no "Diaschau" in any string', () => {
    const walk = (value: unknown): string[] =>
      typeof value === 'string'
        ? [value]
        : typeof value === 'function'
          ? [String((value as (n: number) => string)(2))]
          : value && typeof value === 'object'
            ? Object.values(value).flatMap(walk)
            : [];
    expect(walk(de).filter((s) => s.includes('Diaschau'))).toEqual([]);
  });
});
