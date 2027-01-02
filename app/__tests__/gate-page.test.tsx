import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * A locked site still serves /impressum and /privacy (proxy.ts, UNGATED_PAGES),
 * and the gate is where a visitor who cannot get in finds them. A link to a
 * page that is switched off would lead to a 404, so each appears only when its
 * page exists.
 */

const config = {
  siteTitle: 'Test Folio',
  siteSubtitle: 'Travel and people' as string | undefined,
  lang: 'en',
  legal: { enabled: true },
  privacy: { enabled: true },
  gate: { layout: 'card', image: 'stock' } as GateConfig,
  theme: { heroStyle: 'split' as ThemeConfig['heroStyle'] },
};
let privacy = true;
let images: { src: string }[] = [];

vi.mock('@/lib/config', () => ({
  getConfig: () => config,
  getConfigOrNull: () => config,
}));
vi.mock('@/lib/auth', () => ({
  isSiteLocked: () => true,
  SITE_AUTH_KEY: '__site__',
}));
vi.mock('@/lib/privacy', () => ({
  privacyAvailable: () => privacy,
}));
vi.mock('@/lib/gate', () => ({
  loadGateImages: async () => images,
}));

import type { GateConfig, ThemeConfig } from '@/lib/config/schema';
import GatePage from '../gate/page';

const html = async () => renderToStaticMarkup(await GatePage());

describe('site gate page', () => {
  beforeEach(() => {
    config.lang = 'en';
    config.legal.enabled = true;
    privacy = true;
    images = [];
    config.gate = { layout: 'card', image: 'stock' };
  });

  it('links the legal notice and the privacy policy', async () => {
    const out = await html();
    expect(out).toContain('href="/impressum"');
    expect(out).toContain('href="/privacy"');
    expect(out).toContain('aria-label="Legal information"');
  });

  it('leaves out a page that is switched off', async () => {
    config.legal.enabled = false;
    expect(await html()).not.toContain('href="/impressum"');
    expect(await html()).toContain('href="/privacy"');

    config.legal.enabled = true;
    privacy = false;
    expect(await html()).toContain('href="/impressum"');
    expect(await html()).not.toContain('href="/privacy"');
  });

  it('renders no empty link list when neither page exists', async () => {
    config.legal.enabled = false;
    privacy = false;
    expect(await html()).not.toContain('<nav');
  });

  it('labels the links in the site language', async () => {
    config.lang = 'de';
    const out = await html();
    expect(out).toContain('>Impressum</a>');
    expect(out).toContain('>Datenschutz</a>');
  });

  it('shows the photos when there are any, and no photo otherwise', async () => {
    expect(await html()).not.toContain('<img');

    images = [{ src: '/api/image/one' }, { src: '/api/image/two' }];
    const out = await html();
    expect(out).toContain(encodeURIComponent('/api/image/one'));
    expect(out).toContain(encodeURIComponent('/api/image/two'));
  });

  it('uses the site wording where it is set and the built-in one elsewhere', async () => {
    config.gate = {
      layout: 'home',
      image: 'stock',
      kicker: 'Resor',
      title: 'Album',
      text: 'Skriv <lösenordet>',
      button: 'Visa',
    };
    const out = await html();
    expect(out).toContain('>Resor</p>');
    expect(out).toContain('>Album</h1>');
    expect(out).toContain('Skriv &lt;lösenordet&gt;');
    expect(out).toContain('>Visa</button>');
    expect(out).toContain('placeholder="Enter password"');
    expect(out).not.toContain('This site is password-protected.');
  });

  it('shows the site subtitle above the heading until it has its own line', async () => {
    expect(await html()).toContain('>Travel and people</p>');

    config.gate = { layout: 'card', image: 'stock', kicker: 'Resor' };
    expect(await html()).not.toContain('Travel and people');

    config.gate = { layout: 'card', image: 'stock' };
    config.siteSubtitle = undefined;
    expect(await html()).not.toContain('hero__subtitle');
    config.siteSubtitle = 'Travel and people';
  });

  it.each(['split', 'fullbleed', 'minimal', 'stacked', 'typographic', 'mosaic', 'cover'] as const)(
    'takes the shape of a %s home page, with the form and without its links',
    async (heroStyle) => {
      config.theme.heroStyle = heroStyle;
      expect(await html()).not.toContain('hero--');

      config.gate = { layout: 'home', image: 'stock' };
      const out = await html();
      expect(out).toContain(`hero--${heroStyle}`);
      expect(out).toContain('id="password-input"');
      expect(out).not.toContain('hero__nav');
    },
  );

  it('hands the browser no Immich asset ID', async () => {
    config.gate = { layout: 'home', image: 'photo', photo: 'raw-asset-id' };
    expect(JSON.stringify(await GatePage())).not.toContain('raw-asset-id');
  });
});
