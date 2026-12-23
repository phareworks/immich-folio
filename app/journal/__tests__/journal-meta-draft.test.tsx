import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactElement, ReactNode } from 'react';

/**
 * P-17: /journal shared as the site's home page (no openGraph of its own), and
 * its meta description was a sentence the page never showed.
 * P-21: a draft entry, which only an admin can open, looked published — the
 * index marks drafts, the entry page did not.
 */

const readJournalEntry = vi.fn();
let admin = false;

vi.mock('@/lib/admin/journal-service', () => ({
  readJournalEntry: (slug: string) => readJournalEntry(slug),
  listJournalEntries: async () => [],
}));
vi.mock('@/lib/admin/auth', () => ({ isAdminAuthenticated: async () => admin }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('notFound');
  },
}));
vi.mock('@/lib/config', () => ({
  getConfig: () => ({ authSecret: 'test-secret', watermark: undefined }),
  getConfigOrNull: () => ({ lang: 'en' }),
}));
vi.mock('@/app/[...path]/essayPayload', () => ({
  buildEssayPayload: async () => ({
    essay: { frontmatter: {}, blocks: [] },
    images: [],
    coverToken: undefined,
  }),
}));
vi.mock('@/app/[...path]/EssayView', () => ({ EssayView: () => null }));
vi.mock('@/components/JournalNav', () => ({ JournalNav: () => null }));
vi.mock('@/components/BackLink', () => ({ BackLink: () => null }));
vi.mock('@/components/PasswordGate', () => ({ default: function PasswordGate() {} }));

const { default: JournalDetailPage, generateMetadata: detailMetadata } =
  await import('../[slug]/page');
const { generateMetadata: indexMetadata } = await import('../page');
const { getServerDictionary } = await import('@/lib/i18n/server');
const { encodeAssetId } = await import('@/lib/tokens');

/** Every string rendered anywhere in an element tree. */
function texts(node: ReactNode): string[] {
  if (node === null || node === undefined || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(texts);
  const el = node as ReactElement<{ children?: ReactNode }>;
  return texts(el.props?.children);
}

describe('/journal metadata', () => {
  it('shares as the journal, with the subtitle the page shows', () => {
    const t = getServerDictionary();
    const m = indexMetadata();
    expect(m.title).toBe(t.journal.title);
    expect(m.description).toBe(t.journal.subtitle);
    expect(m.openGraph?.title).toBe(t.journal.title);
    expect(m.openGraph?.description).toBe(t.journal.subtitle);
    const images = m.openGraph?.images as string[];
    expect(images).toHaveLength(1);
    expect(new URL(images[0], 'https://x.test').searchParams.get('title')).toBe(t.journal.title);
  });
});

describe('journal entry draft badge', () => {
  beforeEach(() => {
    admin = true;
    readJournalEntry.mockReset();
  });

  const render = async () =>
    texts((await JournalDetailPage({ params: Promise.resolve({ slug: 'trip' }) })) as ReactElement);

  it('marks a draft for the admin previewing it', async () => {
    readJournalEntry.mockResolvedValue({
      slug: 'trip',
      parsed: { frontmatter: { title: 'Trip', draft: true }, blocks: [] },
    });
    expect(await render()).toContain(getServerDictionary().journal.draft);
  });

  it('does not mark a published entry', async () => {
    readJournalEntry.mockResolvedValue({
      slug: 'trip',
      parsed: { frontmatter: { title: 'Trip' }, blocks: [] },
    });
    expect(await render()).not.toContain(getServerDictionary().journal.draft);
  });

  it('falls back to the first body photo for openGraph image when coverAssetId is unset (#903)', async () => {
    admin = false;
    readJournalEntry.mockResolvedValue({
      slug: 'trip',
      parsed: {
        frontmatter: { title: 'Trip' },
        blocks: [
          { type: 'paragraph', html: 'Hello' },
          { type: 'photo', assetId: 'body-photo-123', layout: 'contained' },
        ],
      },
    });

    const m = await detailMetadata({ params: Promise.resolve({ slug: 'trip' }) });
    const images = m.openGraph?.images as Array<{ url: string }>;
    expect(images).toHaveLength(1);
    expect(images[0].url).toMatch(/^\/api\/image\//);
    expect(images[0].url).toContain('size=preview');
  });

  it('sets noindex robots metadata on an unlisted (hidden) published entry', async () => {
    admin = false;
    readJournalEntry.mockResolvedValue({
      slug: 'unlisted-trip',
      parsed: {
        frontmatter: { title: 'Unlisted Trip', hidden: true },
        blocks: [],
      },
    });

    const m = await detailMetadata({ params: Promise.resolve({ slug: 'unlisted-trip' }) });
    expect(m.robots).toEqual({ index: false, follow: true });
    expect(m.title).toBe('Unlisted Trip');
  });

  it('shows the unlisted badge only to admins on a published unlisted entry', async () => {
    readJournalEntry.mockResolvedValue({
      slug: 'unlisted-trip',
      parsed: {
        frontmatter: { title: 'Unlisted Trip', hidden: true },
        blocks: [],
      },
    });

    admin = true;
    expect(await render()).toContain(getServerDictionary().journal.unlisted);

    admin = false;
    expect(await render()).not.toContain(getServerDictionary().journal.unlisted);
  });

  it('uses an /api/og photo share card for a valid referenced ?photo= token and ignores foreign tokens', async () => {
    admin = false;
    const bodyId = '11111111-1111-4111-8111-111111111111';
    const foreignId = '22222222-2222-4222-8222-222222222222';
    readJournalEntry.mockResolvedValue({
      slug: 'dubai',
      parsed: {
        frontmatter: { title: 'Dubai 2018', subtitle: 'Desert nights' },
        blocks: [{ type: 'photo', assetId: bodyId, layout: 'contained' }],
        referencedAssetIds: [bodyId],
      },
    });

    const validMeta = await detailMetadata({
      params: Promise.resolve({ slug: 'dubai' }),
      searchParams: Promise.resolve({ photo: encodeAssetId(bodyId) }),
    });
    const validImages = validMeta.openGraph?.images as Array<{ url: string }>;
    expect(validImages).toHaveLength(1);
    expect(validImages[0].url).toMatch(/^\/api\/og\?/);
    expect(validImages[0].url).toContain('photo=');

    const foreignMeta = await detailMetadata({
      params: Promise.resolve({ slug: 'dubai' }),
      searchParams: Promise.resolve({ photo: encodeAssetId(foreignId) }),
    });
    const foreignImages = foreignMeta.openGraph?.images as Array<{ url: string }>;
    expect(foreignImages).toHaveLength(1);
    expect(foreignImages[0].url).toMatch(/^\/api\/image\//);
  });
});
