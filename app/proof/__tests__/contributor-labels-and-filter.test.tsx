// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, act } from '@testing-library/react';
import type { PhotoItem } from '@/app/[...path]/PhotoGrid';
import type { ClientProofCluster } from '@/lib/proofClustering';
import { ProofClusterWorkspace } from '../[token]/ProofClusterWorkspace';
import { Lightbox } from '@/components/Lightbox';
import { ProofingProvider } from '@/components/ProofingContext';

const { refreshMock } = vi.hoisted(() => ({ refreshMock: vi.fn() }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} />
  ),
}));

const photo = (id: string, contributor?: string, type: 'image' | 'video' = 'image'): PhotoItem => ({
  id,
  type,
  thumbUrl: `/t/${id}`,
  previewUrl: `/p/${id}`,
  ...(type === 'video' ? { videoUrl: `/v/${id}` } : {}),
  exifUrl: `/e/${id}`,
  aspectRatio: 1.5,
  ...(contributor ? { contributor } : {}),
});

const MIXED_IMAGES: PhotoItem[] = [photo('a1'), photo('a2', 'Julia'), photo('a3', 'Julia')];

const CLUSTERS: ClientProofCluster[] = [
  {
    id: 'doha',
    kind: 'stage',
    label: 'Doha',
    country: 'Qatar',
    startDate: '2025-06-08',
    endDate: '2025-06-08',
    lat: 25.28,
    lng: 51.53,
    coverThumbUrl: '/p/a1',
    assetCount: 2,
    assetTokens: ['a1', 'a2'],
    subGroups: [
      {
        id: 'doha-1',
        date: '2025-06-08',
        dayPart: 'all-day',
        assetTokens: ['a1', 'a2'],
      },
    ],
  },
  {
    id: 'desert',
    kind: 'stage',
    label: 'Musayid',
    country: 'Qatar',
    startDate: '2025-06-10',
    endDate: '2025-06-10',
    lat: 24.99,
    lng: 51.55,
    coverThumbUrl: '/p/a3',
    assetCount: 1,
    assetTokens: ['a3'],
    subGroups: [
      {
        id: 'desert-1',
        date: '2025-06-10',
        dayPart: 'all-day',
        assetTokens: ['a3'],
      },
    ],
  },
];

beforeEach(() => {
  window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia;
  window.history.replaceState(null, '', '/proof/test-token');
});

afterEach(() => {
  cleanup();
});

describe('ProofClusterWorkspace contributor labels and source filter', () => {
  it('hides the source filter bar when there are no contributor photos', () => {
    render(
      <ProofClusterWorkspace
        albumName="Qatar 2025"
        images={[photo('a1')]}
        clusters={[]}
        defaultToClusters={false}
        showClusteringControls={false}
        clientName="Ralf & Julia"
        validUntil={null}
        showExifPanel={false}
        proofSession={{
          token: 'test-token',
          selected: [],
          submitted: false,
          download: 'none',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: true,
          reviewers: ['Ralf', 'Julia'],
          activeReviewer: 'Ralf',
          bookVotes: {},
          needsEdit: [],
          comments: {},
          revision: 1,
        }}
      />,
    );

    expect(screen.queryByRole('group', { name: 'Filter by source' })).toBeNull();
    expect(screen.queryByLabelText(/Hide videos/)).toBeNull();
  });

  it('shows contributor labels, places source filter before status filter, hides map button, and filters stages + photos', () => {
    render(
      <ProofClusterWorkspace
        albumName="Qatar 2025"
        images={MIXED_IMAGES}
        clusters={CLUSTERS}
        defaultToClusters
        showClusteringControls
        clientName="Ralf & Julia"
        validUntil={null}
        showExifPanel={false}
        proofSession={{
          token: 'test-token',
          selected: ['a3'],
          submitted: false,
          download: 'none',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: true,
          reviewers: ['Ralf', 'Julia'],
          activeReviewer: 'Ralf',
          bookVotes: { a3: ['Ralf'] },
          needsEdit: [],
          comments: {},
          revision: 1,
        }}
      />,
    );

    const sourceGroup = screen.getByRole('group', { name: 'Filter by source' });
    const statusGroup = screen.getByRole('group', { name: 'Filter photos' });

    // Source filter sits above status filter in DOM order; map button is removed.
    expect(
      sourceGroup.compareDocumentPosition(statusGroup) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Map' })).toBeNull();

    expect(within(sourceGroup).getByRole('button', { name: /All sources\s*3/ })).toBeTruthy();
    expect(within(sourceGroup).getByRole('button', { name: /Main album\s*1/ })).toBeTruthy();
    expect(within(sourceGroup).getByRole('button', { name: /Julia\s*2/ })).toBeTruthy();

    // Filtering by Main album hides Musayid (only has Julia's a3).
    fireEvent.click(within(sourceGroup).getByRole('button', { name: /Main album/ }));
    expect(screen.getByText('Doha')).toBeTruthy();
    expect(screen.queryByText('Musayid')).toBeNull();

    // Switch to All photos view and filter by Julia + In photo book.
    fireEvent.click(screen.getByRole('button', { name: 'All photos' }));
    fireEvent.click(within(sourceGroup).getByRole('button', { name: /Julia/ }));

    expect(screen.getAllByTitle('Uploaded by Julia')).toHaveLength(2);
    expect(document.querySelector('img[src="/t/a1"]')).toBeNull();

    fireEvent.click(within(statusGroup).getByRole('button', { name: /In photo book/ }));
    expect(screen.getAllByTitle('Uploaded by Julia')).toHaveLength(1);
    expect(document.querySelector('img[src="/t/a3"]')).toBeTruthy();
  });

  it('shows Hide videos checkbox when videos exist and excludes videos across views', () => {
    const mixedWithVideo: PhotoItem[] = [
      photo('a1'),
      photo('a2', 'Julia', 'video'),
      photo('a3', 'Julia'),
    ];
    render(
      <ProofClusterWorkspace
        albumName="Qatar 2025"
        images={mixedWithVideo}
        clusters={CLUSTERS}
        defaultToClusters={false}
        showClusteringControls
        clientName="Ralf & Julia"
        validUntil={null}
        showExifPanel={false}
        proofSession={{
          token: 'test-token',
          selected: [],
          submitted: false,
          download: 'none',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: false,
          reviewers: [],
          activeReviewer: 'Ralf',
          bookVotes: {},
          needsEdit: [],
          comments: {},
          revision: 1,
        }}
      />,
    );

    const checkbox = screen.getByRole('checkbox', { name: /Hide videos/ });
    expect(document.querySelector('img[src="/t/a2"]')).toBeTruthy();

    fireEvent.click(checkbox);
    expect(document.querySelector('img[src="/t/a2"]')).toBeNull();
    expect(document.querySelector('img[src="/t/a1"]')).toBeTruthy();
    expect(document.querySelector('img[src="/t/a3"]')).toBeTruthy();

    fireEvent.click(checkbox);
    expect(document.querySelector('img[src="/t/a2"]')).toBeTruthy();
  });

  it('uses semantic article/h2/button stage cards, keeps day accordions collapsible when filtered, and tags tiles with data-lightbox-index', () => {
    const multiDayClusters: ClientProofCluster[] = [
      {
        id: 'doha',
        kind: 'stage',
        label: 'Doha',
        country: 'Qatar',
        startDate: '2025-06-08',
        endDate: '2025-06-09',
        lat: 25.28,
        lng: 51.53,
        coverThumbUrl: '/p/a1',
        assetCount: 2,
        assetTokens: ['a1', 'a2'],
        subGroups: [
          {
            id: 'doha-1',
            date: '2025-06-08',
            dayPart: 'all-day',
            assetTokens: ['a1'],
          },
          {
            id: 'doha-2',
            date: '2025-06-09',
            dayPart: 'all-day',
            assetTokens: ['a2'],
          },
        ],
      },
    ];

    render(
      <ProofClusterWorkspace
        albumName="Qatar 2025"
        images={[photo('a1'), photo('a2', 'Julia')]}
        clusters={multiDayClusters}
        defaultToClusters
        showClusteringControls
        clientName="Ralf & Julia"
        validUntil={null}
        showExifPanel={false}
        proofSession={{
          token: 'test-token',
          selected: ['a1', 'a2'],
          submitted: false,
          download: 'none',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: true,
          reviewers: ['Ralf', 'Julia'],
          activeReviewer: 'Ralf',
          bookVotes: { a1: ['Ralf'], a2: ['Ralf'] },
          needsEdit: [],
          comments: {},
          revision: 1,
        }}
      />,
    );

    const heading = screen.getByRole('heading', { level: 2, name: 'Doha' });
    const stageBtn = within(heading).getByRole('button', { name: 'Doha' });
    expect(stageBtn.className).toContain('proof-stage-card__trigger');
    expect(heading.closest('article.proof-stage-card')).not.toBeNull();

    fireEvent.click(stageBtn);

    const statusGroup = screen.getByRole('group', { name: 'Filter photos' });
    fireEvent.click(within(statusGroup).getByRole('button', { name: /In photo book/ }));

    expect(screen.getByRole('button', { name: 'Collapse all' })).toBeTruthy();
    const tiles = document.querySelectorAll('button.proof-tile__trigger[data-lightbox-index]');
    expect(tiles).toHaveLength(2);
    expect(tiles[0].getAttribute('data-lightbox-index')).toBe('0');
    expect(tiles[1].getAttribute('data-lightbox-index')).toBe('1');

    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(document.querySelectorAll('button.proof-tile__trigger')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(document.querySelectorAll('button.proof-tile__trigger')).toHaveLength(2);
  });

  it('shows dismissible onboarding guide, partner filters, and scalable voter dots with All agreed / Popular (2+)', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    });

    const fiveReviewers = ['Anna', 'Ben', 'Clara', 'David', 'Eva'];
    render(
      <ProofClusterWorkspace
        albumName="Wedding 2026"
        images={[photo('p1'), photo('p2'), photo('p3')]}
        clusters={[]}
        defaultToClusters={false}
        showClusteringControls={false}
        clientName="Everyone"
        validUntil={null}
        showExifPanel={false}
        proofSession={{
          token: 'guide-token',
          selected: ['p1', 'p2'],
          submitted: false,
          download: 'none',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: true,
          reviewers: fiveReviewers,
          activeReviewer: 'Anna',
          bookVotes: {
            p1: fiveReviewers,
            p2: ['Ben', 'Clara'],
          },
          needsEdit: [],
          comments: {},
          revision: 1,
        }}
      />,
    );

    // Onboarding guide renders, dismisses, and reopens via How it works.
    expect(screen.getByRole('region', { name: 'How this gallery works' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('region', { name: 'How this gallery works' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'How it works' }));
    expect(screen.getByRole('region', { name: 'How this gallery works' })).toBeTruthy();

    // Tile with 5 voters shows 3 dots + '+2' overflow while sr-only keeps all names.
    expect(document.querySelector('.proof-tile__voter-dot--more')?.textContent).toBe('+2');
    expect(screen.getByText('Voted: Anna, Ben, Clara, David, Eva')).toBeTruthy();

    // Partner & group filters for 3+ reviewers.
    const statusGroup = screen.getByRole('group', { name: 'Filter photos' });
    expect(within(statusGroup).getByRole('button', { name: /All agreed/ })).toBeTruthy();
    expect(within(statusGroup).getByRole('button', { name: /Popular \(2\+\)/ })).toBeTruthy();

    fireEvent.click(within(statusGroup).getByRole('button', { name: /My picks/ }));
    expect(document.querySelector('img[src="/t/p1"]')).toBeTruthy();
    expect(document.querySelector('img[src="/t/p2"]')).toBeNull();

    fireEvent.click(within(statusGroup).getByRole('button', { name: /Suggested for you/ }));
    expect(document.querySelector('img[src="/t/p2"]')).toBeTruthy();
    expect(document.querySelector('img[src="/t/p1"]')).toBeNull();

    vi.unstubAllGlobals();
  });
});

describe('Lightbox contributor badge', () => {
  it('renders uploaded-by badge in desktop and mobile proofing bars only for contributor assets', () => {
    render(
      <ProofingProvider
        albumName="Qatar 2025"
        session={{
          token: 'test-token',
          selected: [],
          submitted: false,
          download: 'none',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: true,
          reviewers: ['Ralf', 'Julia'],
          activeReviewer: 'Ralf',
          bookVotes: {},
          needsEdit: [],
          comments: {},
          revision: 1,
        }}
      >
        <Lightbox
          assets={[photo('a1'), photo('a2', 'Julia')]}
          currentIndex={1}
          onClose={() => {}}
          onNext={() => {}}
          onPrev={() => {}}
        />
      </ProofingProvider>,
    );

    expect(screen.getAllByTitle('Uploaded by Julia')).toHaveLength(2);

    cleanup();

    render(
      <ProofingProvider
        albumName="Qatar 2025"
        session={{
          token: 'test-token',
          selected: [],
          submitted: false,
          download: 'none',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: true,
          reviewers: ['Ralf', 'Julia'],
          activeReviewer: 'Ralf',
          bookVotes: {},
          needsEdit: [],
          comments: {},
          revision: 1,
        }}
      >
        <Lightbox
          assets={[photo('a1'), photo('a2', 'Julia')]}
          currentIndex={0}
          onClose={() => {}}
          onNext={() => {}}
          onPrev={() => {}}
        />
      </ProofingProvider>,
    );

    expect(screen.queryByTitle('Uploaded by Julia')).toBeNull();
  });
});

describe('Collect (event / shared upload) mode', () => {
  it('hides photobook controls, shows upload empty state when empty, and renders direct ZIP download when populated', () => {
    const { rerender } = render(
      <ProofClusterWorkspace
        albumName="DK 2026 Silvester"
        images={[]}
        clusters={[]}
        defaultToClusters={false}
        showClusteringControls={false}
        clientName="DK 2026 Silvester"
        validUntil={null}
        showExifPanel={false}
        proofSession={{
          token: 'collect-token',
          mode: 'collect',
          selected: [],
          submitted: false,
          download: 'album',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: true,
          allowOpenGuests: true,
          allowSubmit: false,
          reviewers: [],
          activeReviewer: 'Ralf',
          bookVotes: {},
          needsEdit: [],
          comments: {},
          revision: 1,
          uploadTargets: [{ id: 't1', label: 'DK 2026 Silvester' }],
        }}
      />,
    );

    expect(screen.getByText('No photos yet')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Add your photos' })).toHaveLength(2);
    expect(screen.queryByRole('group', { name: 'Filter photos' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'How this gallery works' })).toBeNull();
    expect(document.querySelector('.proof-progress')).toBeNull();

    rerender(
      <ProofClusterWorkspace
        albumName="DK 2026 Silvester"
        images={[photo('c1', 'Ralf'), photo('c2', 'Julia')]}
        clusters={[]}
        defaultToClusters={false}
        showClusteringControls={false}
        clientName="DK 2026 Silvester"
        validUntil={null}
        showExifPanel={false}
        proofSession={{
          token: 'collect-token',
          mode: 'collect',
          selected: [],
          submitted: false,
          download: 'album',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: true,
          allowOpenGuests: true,
          allowSubmit: false,
          reviewers: [],
          activeReviewer: 'Ralf',
          bookVotes: {},
          needsEdit: [],
          comments: {},
          revision: 1,
          uploadTargets: [{ id: 't1', label: 'DK 2026 Silvester' }],
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const downloadLink = screen.getByRole('menuitem', { name: 'All as ZIP' });
    expect(downloadLink.getAttribute('href')).toBe('/api/proof/collect-token/archive?scope=album');
    expect(downloadLink.hasAttribute('download')).toBe(true);
    expect(screen.queryByRole('button', { name: /Toggle photo book vote/i })).toBeNull();
    const sourceGroup = screen.getByRole('group', { name: 'Filter by source' });
    expect(within(sourceGroup).getByRole('button', { name: /All sources/ })).toBeTruthy();
    expect(within(sourceGroup).queryByRole('button', { name: /Main album/ })).toBeNull();
    expect(within(sourceGroup).getByRole('button', { name: /Ralf/ })).toBeTruthy();
    expect(within(sourceGroup).getByRole('button', { name: /Julia/ })).toBeTruthy();
  });

  it('hides curation buttons in Lightbox while keeping contributor badge and download link', () => {
    render(
      <ProofingProvider
        albumName="DK 2026 Silvester"
        session={{
          token: 'collect-token',
          mode: 'collect',
          selected: [],
          submitted: false,
          download: 'album',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: true,
          allowOpenGuests: true,
          allowSubmit: false,
          reviewers: [],
          activeReviewer: 'Ralf',
          bookVotes: {},
          needsEdit: [],
          comments: {},
          revision: 1,
        }}
      >
        <Lightbox
          assets={[
            {
              ...photo('c1', 'Julia'),
              downloadUrl: '/api/proof/collect-token/download/c1',
            },
          ]}
          currentIndex={0}
          onClose={() => {}}
          onNext={() => {}}
          onPrev={() => {}}
        />
      </ProofingProvider>,
    );

    expect(screen.getByTitle('Uploaded by Julia')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Download/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Toggle photo book vote/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Toggle needs editing/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Notes/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /favorite/i })).toBeNull();
  });

  it('highlights new uploads since last visit, filters to them newest-first, and updates localStorage', () => {
    const store = new Map<string, string>([
      ['immich-folio:proof-seen:collect-token', JSON.stringify(['c1'])],
    ]);
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });

    const images: PhotoItem[] = [
      { ...photo('c1', 'Ralf'), uploadedAt: '2026-12-27T10:00:00.000Z' },
      { ...photo('c2', 'Julia'), uploadedAt: '2026-12-28T10:00:00.000Z' },
      { ...photo('c3', 'Tom'), uploadedAt: '2026-12-29T12:00:00.000Z' },
    ];

    render(
      <ProofClusterWorkspace
        albumName="DK 2026 Silvester"
        images={images}
        clusters={[]}
        defaultToClusters={false}
        showClusteringControls={false}
        clientName="DK 2026 Silvester"
        validUntil={null}
        showExifPanel={false}
        proofSession={{
          token: 'collect-token',
          mode: 'collect',
          selected: [],
          submitted: false,
          download: 'album',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: true,
          allowOpenGuests: true,
          allowSubmit: false,
          reviewers: [],
          activeReviewer: 'Ralf',
          bookVotes: {},
          needsEdit: [],
          comments: {},
          revision: 1,
          uploadTargets: [{ id: 't1', label: 'DK 2026 Silvester' }],
        }}
      />,
    );

    expect(screen.getByText('2 new uploads since your last visit (Julia, Tom)')).toBeTruthy();
    expect(screen.getAllByText('New')).toHaveLength(3); // 1 filter pill + 2 tile badges
    expect(JSON.parse(store.get('immich-folio:proof-seen:collect-token') ?? '[]')).toEqual([
      'c1',
      'c2',
      'c3',
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Show new only' }));
    const newTiles = document.querySelectorAll('.proof-tile__contributor-name');
    expect(Array.from(newTiles).map((el) => el.textContent)).toEqual(['Tom', 'Julia']);

    // Source pills reflect onlyNew counts: Ralf (0 new) disappears, All sources drops to 2.
    const sourceGroup = screen.getByRole('group', { name: 'Filter by source' });
    expect(within(sourceGroup).getByRole('button', { name: /All sources\s*2/ })).toBeTruthy();
    expect(within(sourceGroup).queryByRole('button', { name: /Ralf/ })).toBeNull();
    expect(within(sourceGroup).getByRole('button', { name: /Julia\s*1/ })).toBeTruthy();
    expect(within(sourceGroup).getByRole('button', { name: /Tom\s*1/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(document.querySelectorAll('.proof-tile')).toHaveLength(3);
    expect(within(sourceGroup).getByRole('button', { name: /All sources\s*3/ })).toBeTruthy();
    expect(within(sourceGroup).getByRole('button', { name: /Ralf\s*1/ })).toBeTruthy();

    vi.unstubAllGlobals();
  });

  it('supports multi-select Save to Photos with iOS gesture retry and ZIP fallback', async () => {
    const shareMock = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('gesture expired', 'NotAllowedError'))
      .mockResolvedValueOnce(undefined);
    const canShareMock = vi.fn(() => true);
    vi.stubGlobal('navigator', { share: shareMock, canShare: canShareMock });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(new Blob(['img'], { type: 'image/jpeg' }), {
          status: 200,
          headers: {
            'Content-Type': 'image/jpeg',
            'Content-Disposition': 'attachment; filename="pic.jpg"',
          },
        });
      }),
    );
    window.matchMedia = vi.fn(() => ({ matches: true })) as unknown as typeof window.matchMedia;

    const images: PhotoItem[] = [
      { ...photo('c1', 'Ralf'), downloadUrl: '/api/proof/collect-token/download/c1' },
      { ...photo('c2', 'Julia'), downloadUrl: '/api/proof/collect-token/download/c2' },
    ];

    render(
      <ProofClusterWorkspace
        albumName="DK 2026 Silvester"
        images={images}
        clusters={[]}
        defaultToClusters={false}
        showClusteringControls={false}
        clientName="DK 2026 Silvester"
        validUntil={null}
        showExifPanel={false}
        proofSession={{
          token: 'collect-token',
          mode: 'collect',
          selected: [],
          submitted: false,
          download: 'album',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: true,
          allowOpenGuests: true,
          allowSubmit: false,
          reviewers: [],
          activeReviewer: 'Ralf',
          bookVotes: {},
          needsEdit: [],
          comments: {},
          revision: 1,
          uploadTargets: [{ id: 't1', label: 'DK 2026 Silvester' }],
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Save photos' }));
    fireEvent.click(screen.getByRole('button', { name: 'View photo 1' }));
    expect(screen.getByText('1 selected')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save to photos (1)' }));
    const retryBtn = await screen.findByRole('button', { name: 'Tap to save 1 to photos' });
    fireEvent.click(retryBtn);

    expect(shareMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Download ZIP (1)' })).toBeTruthy();

    vi.unstubAllGlobals();
  });

  it('declutters collect mode header, hides zero-count stage filters, and hides download-all during select mode', () => {
    const images: PhotoItem[] = [photo('a1'), photo('a2', 'Julia'), photo('a3', 'Clood', 'video')];
    const clusters: ClientProofCluster[] = [
      {
        id: 'doha',
        kind: 'stage',
        label: 'Doha',
        country: 'Qatar',
        startDate: '2025-06-08',
        endDate: '2025-06-08',
        lat: 25.28,
        lng: 51.53,
        coverThumbUrl: '/p/a1',
        assetCount: 2,
        assetTokens: ['a1', 'a2'],
        subGroups: [
          {
            id: 'doha-1',
            date: '2025-06-08',
            dayPart: 'all-day',
            assetTokens: ['a1', 'a2'],
          },
        ],
      },
      {
        id: 'desert',
        kind: 'stage',
        label: 'Musayid',
        country: 'Qatar',
        startDate: '2025-06-10',
        endDate: '2025-06-10',
        lat: 24.99,
        lng: 51.55,
        coverThumbUrl: '/p/a3',
        assetCount: 1,
        assetTokens: ['a3'],
        subGroups: [
          {
            id: 'desert-1',
            date: '2025-06-10',
            dayPart: 'all-day',
            assetTokens: ['a3'],
          },
        ],
      },
    ];

    render(
      <ProofClusterWorkspace
        albumName="DK 2026 Silvester"
        images={images}
        clusters={clusters}
        defaultToClusters
        showClusteringControls
        clientName="dk 2026 silvester"
        validUntil={null}
        showExifPanel={false}
        proofSession={{
          token: 'collect-token',
          mode: 'collect',
          selected: [],
          submitted: false,
          download: 'album',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: true,
          allowOpenGuests: true,
          allowSubmit: false,
          reviewers: [],
          activeReviewer: 'Ralf',
          bookVotes: {},
          needsEdit: [],
          comments: {},
          revision: 1,
          uploadTargets: [{ id: 't1', label: 'DK 2026 Silvester' }],
        }}
      />,
    );

    // Duplicate greeting & verbose intro omitted when clientName matches albumName and photos exist.
    expect(screen.queryByText(/Shared album:/i)).toBeNull();
    expect(document.querySelector('.proof-session-intro')).toBeNull();

    // Overflow menu exposes All as ZIP initially, hides while select mode is open, and returns on Done.
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menuitem', { name: 'All as ZIP' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save photos' }));
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Done' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menuitem', { name: 'All as ZIP' })).toBeTruthy();

    // Before entering Doha, Clood and Hide videos are present.
    const sourceGroup = screen.getByRole('group', { name: 'Filter by source' });
    expect(within(sourceGroup).getByRole('button', { name: /Clood\s*1/ })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /Hide videos/ })).toBeTruthy();

    // Inside Doha (only primary a1 + Julia a2, no Clood, no videos):
    // outer .album-header is removed, stage drill-down bar takes over, zero-count filters & day nav (< 3 days) disappear.
    fireEvent.click(screen.getByRole('button', { name: 'Doha' }));
    expect(document.querySelector('.proof-workspace--in-stage')).not.toBeNull();
    expect(document.querySelector('.album-header')).toBeNull();
    expect(document.querySelector('.proof-day-nav')).toBeNull();
    expect(screen.getByRole('button', { name: 'All stages' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Upload' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menuitem', { name: 'All as ZIP' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'All photos' })).toBeTruthy();
    const stageSourceGroup = screen.getByRole('group', { name: 'Filter by source' });
    expect(within(stageSourceGroup).getByRole('button', { name: /All sources\s*2/ })).toBeTruthy();
    expect(within(stageSourceGroup).getByRole('button', { name: /Main album\s*1/ })).toBeTruthy();
    expect(within(stageSourceGroup).getByRole('button', { name: /Julia\s*1/ })).toBeTruthy();
    expect(within(stageSourceGroup).queryByRole('button', { name: /Clood/ })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /Hide videos/ })).toBeNull();
  });
});

describe('Collect mode ease-of-use (day groups, sort, others, long-press, saved, updates)', () => {
  const COLLECT_IMAGES: PhotoItem[] = [
    {
      ...photo('d1', 'Ralf'),
      takenAt: '2026-12-28T10:00:00.000Z',
      downloadUrl: '/api/proof/collect-token/download/d1',
    },
    {
      ...photo('d2', 'Julia'),
      takenAt: '2026-12-29T09:00:00.000Z',
      downloadUrl: '/api/proof/collect-token/download/d2',
    },
    {
      ...photo('d3', 'Tom'),
      takenAt: '2026-12-29T18:00:00.000Z',
      downloadUrl: '/api/proof/collect-token/download/d3',
    },
  ];

  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });
    refreshMock.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function renderCollect(
    overrides: { activeReviewer?: string; assetSignature?: string; images?: PhotoItem[] } = {},
  ) {
    return render(
      <ProofClusterWorkspace
        albumName="DK 2026 Silvester"
        images={overrides.images ?? COLLECT_IMAGES}
        clusters={[]}
        defaultToClusters={false}
        showClusteringControls={false}
        clientName="DK 2026 Silvester"
        validUntil={null}
        showExifPanel={false}
        assetSignature={overrides.assetSignature}
        proofSession={{
          token: 'collect-token',
          mode: 'collect',
          selected: [],
          submitted: false,
          download: 'album',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: true,
          allowOpenGuests: true,
          allowSubmit: false,
          reviewers: [],
          activeReviewer: overrides.activeReviewer ?? 'Ralf',
          bookVotes: {},
          needsEdit: [],
          comments: {},
          revision: 1,
          uploadTargets: [{ id: 't1', label: 'DK 2026 Silvester' }],
        }}
      />,
    );
  }

  const tileNames = () =>
    Array.from(document.querySelectorAll('.proof-tile__contributor-name')).map(
      (el) => el.textContent,
    );

  it('groups All photos by capture day, sorts newest first, toggles and persists the order, and selects whole days', () => {
    renderCollect();

    expect(document.querySelectorAll('.proof-flat-day')).toHaveLength(2);
    expect(tileNames()).toEqual(['Tom', 'Julia', 'Ralf']);

    fireEvent.click(screen.getByRole('button', { name: 'Sort: Newest' }));
    expect(tileNames()).toEqual(['Ralf', 'Julia', 'Tom']);
    expect(store.get('immich-folio:proof-sort:collect-token')).toBe('oldest');
    expect(screen.getByRole('button', { name: 'Sort: Oldest' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save photos' }));
    const dayButtons = screen.getAllByRole('button', { name: 'Select day' });
    expect(dayButtons).toHaveLength(2);
    fireEvent.click(dayButtons[0]);
    expect(screen.getByText('1 selected')).toBeTruthy();
    fireEvent.click(dayButtons[1]);
    expect(screen.getByText('3 selected')).toBeTruthy();
  });

  it('offers a "From others" source chip that hides my own uploads, only when I have uploads', () => {
    const { unmount } = renderCollect();
    const sourceGroup = screen.getByRole('group', { name: 'Filter by source' });
    const others = within(sourceGroup).getByRole('button', { name: /From others\s*2/ });
    fireEvent.click(others);
    expect(tileNames()).toEqual(['Tom', 'Julia']);
    unmount();

    renderCollect({ activeReviewer: 'Anna' });
    const group = screen.getByRole('group', { name: 'Filter by source' });
    expect(within(group).queryByRole('button', { name: /From others/ })).toBeNull();
  });

  it('starts multi-select with a long press without opening the lightbox', () => {
    vi.useFakeTimers();
    renderCollect();
    const tile = screen.getByRole('button', { name: 'View photo 3' });

    fireEvent.pointerDown(tile, {
      clientX: 10,
      clientY: 10,
      isPrimary: true,
      pointerType: 'touch',
    });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    fireEvent.pointerUp(tile);
    fireEvent.click(tile);

    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(tile.getAttribute('aria-pressed')).toBe('true');
  });

  it('cancels the long press when the finger moves (scrolling)', () => {
    vi.useFakeTimers();
    renderCollect();
    const tile = screen.getByRole('button', { name: 'View photo 3' });

    fireEvent.pointerDown(tile, {
      clientX: 10,
      clientY: 10,
      isPrimary: true,
      pointerType: 'touch',
    });
    fireEvent.pointerMove(tile, { clientX: 10, clientY: 40 });
    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it('marks photos saved after a successful share and selects only unsaved ones', async () => {
    const shareMock = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share: shareMock, canShare: vi.fn(() => true) });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(new Blob(['img'], { type: 'image/jpeg' }), {
            status: 200,
            headers: { 'Content-Type': 'image/jpeg' },
          }),
      ),
    );
    window.matchMedia = vi.fn(() => ({ matches: true })) as unknown as typeof window.matchMedia;

    renderCollect();
    fireEvent.click(screen.getByRole('button', { name: 'Save photos' }));
    fireEvent.click(screen.getByRole('button', { name: 'View photo 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save to photos (1)' }));

    // Selected tiles keep the check circle; the saved marker shows once deselected.
    fireEvent.click(await screen.findByRole('button', { name: 'Select unsaved' }));
    expect(JSON.parse(store.get('immich-folio:proof-saved:collect-token') ?? '[]')).toEqual(['d3']);
    expect(screen.getByText('2 selected')).toBeTruthy();
    expect(screen.getByTitle('Saved')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View photo 3' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('shows a "new photos" hint when the album fingerprint changed and reloads only on tap', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = vi.fn(async () =>
      Response.json({ count: 4, signature: 'sig-new' }, { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderCollect({ assetSignature: 'sig-old' });
    expect(screen.queryByText('1 new photo')).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/proof/collect-token/assets-version',
      expect.objectContaining({ cache: 'no-store' }),
    );
    expect(screen.getByText('1 new photo')).toBeTruthy();
    expect(refreshMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Load' }));
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('1 new photo')).toBeNull();
  });
});
