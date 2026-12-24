// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { EssayView } from '@/app/[...path]/EssayView';
import type { PhotoItem } from '@/app/[...path]/PhotoGrid';
import { Lightbox } from '@/components/Lightbox';
import { SubpageFootNav } from '@/components/SubpageFootNav';
import PasswordGate from '@/components/PasswordGate';
import { MapView } from '@/components/MapView';

vi.mock('next/image', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));

vi.mock('@/components/ProofingLazy', async () => {
  const { ProofingProvider } = await import('@/components/ProofingContext');
  return {
    ProofingProvider,
    ProofingModal: () => null,
    ProofSessionControls: () => null,
  };
});

vi.mock('next/dynamic', () => ({
  default: () =>
    function MockDynamic({
      currentIndex,
      onNext,
      onClose,
    }: {
      currentIndex?: number;
      onNext?: () => void;
      onClose?: () => void;
    }) {
      if (typeof currentIndex === 'number') {
        return (
          <div role="dialog" data-testid="essay-lightbox">
            Index {currentIndex}
            {onNext && (
              <button type="button" onClick={onNext}>
                Next photo
              </button>
            )}
            {onClose && (
              <button type="button" onClick={onClose}>
                Close lightbox
              </button>
            )}
          </div>
        );
      }
      return null;
    },
}));

vi.mock('@/lib/i18n/server', async () => {
  const { en } = await import('@/lib/i18n/locales/en');
  return { getServerDictionary: () => en };
});

const photo = (id: string, type: 'image' | 'video' = 'image'): PhotoItem => ({
  id,
  type,
  thumbUrl: `/t/${id}`,
  previewUrl: `/p/${id}`,
  videoUrl: type === 'video' ? `/v/${id}` : undefined,
  exifUrl: `/e/${id}`,
  aspectRatio: 1.5,
});

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  window.matchMedia = vi.fn(() => ({
    matches: false,
    media: '',
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('EssayView (#933)', () => {
  const essay = {
    frontmatter: { title: 'Coastal Walk' },
    blocks: [
      { type: 'photo' as const, assetId: 'p1', layout: 'contained' as const },
      { type: 'photo' as const, assetId: 'v1', layout: 'contained' as const },
    ],
    referencedAssetIds: ['p1', 'v1'],
  };

  it('opens the Lightbox at the matching ?photo=<token> index on mount', async () => {
    window.history.replaceState(null, '', '/story?photo=v1');
    render(<EssayView essay={essay} assets={[photo('p1'), photo('v1', 'video')]} />);
    const dlg = await screen.findByTestId('essay-lightbox');
    expect(dlg.textContent).toContain('Index 1');
  });

  it('supports Enter/Space keyboard activation on photo tiles and shows video badge', () => {
    const { container } = render(
      <EssayView essay={essay} assets={[photo('p1'), photo('v1', 'video')]} />,
    );
    expect(container.querySelector('.photo-grid__item-play')).toBeTruthy();

    const firstTile = screen.getByRole('button', { name: 'View photo 1' });
    fireEvent.keyDown(firstTile, { key: 'Enter' });
    expect(screen.getByTestId('essay-lightbox').textContent).toContain('Index 0');
  });

  it('does not open the Lightbox when Enter/Space originates from the proofing heart button', () => {
    render(<EssayView essay={essay} assets={[photo('p1'), photo('v1', 'video')]} proofing />);
    const favBtn = screen.getAllByRole('button', { name: /favorite/i })[0];
    fireEvent.keyDown(favBtn, { key: 'Enter' });
    expect(screen.queryByTestId('essay-lightbox')).toBeNull();
  });

  it('syncs ?photo=<token> when opening, stepping next, and closing the Lightbox', async () => {
    window.history.replaceState(null, '', '/journal/may-2018-dubai');
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {
      window.history.replaceState(null, '', '/journal/may-2018-dubai');
    });

    render(<EssayView essay={essay} assets={[photo('p1'), photo('v1', 'video')]} />);
    fireEvent.click(screen.getByRole('button', { name: 'View photo 1' }));

    await waitFor(() => {
      expect(window.location.search).toBe('?photo=p1');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Next photo' }));
    await waitFor(() => {
      expect(window.location.search).toBe('?photo=v1');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Close lightbox' }));
    expect(backSpy).toHaveBeenCalledTimes(1);
    backSpy.mockRestore();
  });

  it('does not mutate the URL when syncPhotoUrl is false (admin preview)', async () => {
    window.history.replaceState(null, '', '/admin/journal/travel');
    render(
      <EssayView essay={essay} assets={[photo('p1'), photo('v1', 'video')]} syncPhotoUrl={false} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'View photo 1' }));
    expect(await screen.findByTestId('essay-lightbox')).toBeTruthy();
    expect(window.location.pathname + window.location.search).toBe('/admin/journal/travel');
  });

  it('renders chapter jump chips only when >= 3 headings exist and updates hash when clicked', () => {
    const twoChapters = {
      frontmatter: { title: 'Short Trip' },
      blocks: [
        { type: 'heading' as const, level: 2, text: 'Day 1 · Berlin' },
        { type: 'heading' as const, level: 2, text: 'Day 2 · Hamburg' },
      ],
      referencedAssetIds: [],
    };
    const { unmount } = render(<EssayView essay={twoChapters} assets={[]} />);
    expect(screen.queryByRole('navigation', { name: 'Jump to chapter' })).toBeNull();
    unmount();

    const threeChapters = {
      frontmatter: { title: 'Qatar 2025' },
      blocks: [
        { type: 'heading' as const, level: 2, text: 'Day 1 · Schönefeld' },
        { type: 'heading' as const, level: 2, text: 'Day 1–3 · Lusail' },
        { type: 'heading' as const, level: 2, text: 'Day 3–9 · Doha' },
      ],
      referencedAssetIds: [],
    };
    window.history.replaceState(null, '', '/journal/qatar-2025');
    render(<EssayView essay={threeChapters} assets={[]} />);

    const nav = screen.getByRole('navigation', { name: 'Jump to chapter' });
    const chips = within(nav).getAllByRole('link');
    expect(chips).toHaveLength(3);
    expect(document.getElementById('day-1-3-lusail')).toBeTruthy();

    fireEvent.click(chips[1]);
    expect(window.location.hash).toBe('#day-1-3-lusail');
    expect(chips[1].className).toContain('is-active');
  });

  it('does not update URL hash on chapter chip click when syncPhotoUrl is false', () => {
    const threeChapters = {
      frontmatter: { title: 'Preview Trip' },
      blocks: [
        { type: 'heading' as const, level: 2, text: 'Stop One' },
        { type: 'heading' as const, level: 2, text: 'Stop Two' },
        { type: 'heading' as const, level: 2, text: 'Stop Three' },
      ],
      referencedAssetIds: [],
    };
    window.history.replaceState(null, '', '/admin/journal/travel');
    render(<EssayView essay={threeChapters} assets={[]} syncPhotoUrl={false} />);

    const chips = within(screen.getByRole('navigation', { name: 'Jump to chapter' })).getAllByRole(
      'link',
    );
    fireEvent.click(chips[2]);
    expect(window.location.hash).toBe('');
    expect(chips[2].className).toContain('is-active');
  });

  it('merges consecutive same-place days into a single chapter chip while keeping heading IDs', () => {
    const dubai = {
      frontmatter: { title: 'Dubai 2018' },
      blocks: [
        { type: 'heading' as const, level: 2, text: 'Day 1 · Bönningstedt' },
        { type: 'heading' as const, level: 2, text: 'Day 2 · The Palm Jumeirah' },
        { type: 'heading' as const, level: 2, text: 'Day 3 · The Palm Jumeirah' },
        { type: 'heading' as const, level: 2, text: 'Day 3 · Bur Dubai' },
      ],
      referencedAssetIds: [],
    };
    render(<EssayView essay={dubai} assets={[]} />);

    const chips = within(screen.getByRole('navigation', { name: 'Jump to chapter' })).getAllByRole(
      'link',
    );
    expect(chips.map((c) => c.textContent)).toEqual([
      'Day 1 · Bönningstedt',
      'Day 2–3 · The Palm Jumeirah',
      'Day 3 · Bur Dubai',
    ]);
    expect(document.getElementById('day-2-the-palm-jumeirah')).toBeTruthy();
    expect(document.getElementById('day-3-the-palm-jumeirah')).toBeTruthy();
  });
});

describe('Lightbox (#933)', () => {
  it('hides prev/next arrows when only one asset is present', () => {
    render(
      <Lightbox
        assets={[photo('solo')]}
        currentIndex={0}
        onClose={() => {}}
        onNext={() => {}}
        onPrev={() => {}}
      />,
    );
    expect(screen.queryByLabelText('Previous photo')).toBeNull();
    expect(screen.queryByLabelText('Next photo')).toBeNull();
  });

  it('shows a Retry alert on image error and retries on click', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <Lightbox
        assets={[photo('p1'), photo('p2')]}
        currentIndex={0}
        onClose={() => {}}
        onNext={() => {}}
        onPrev={() => {}}
      />,
    );
    const dlg = screen.getByRole('dialog');
    const imgBefore = dlg.querySelector('img[src^="/p/p1"]')!;
    expect(imgBefore).toBeTruthy();
    fireEvent.error(imgBefore);

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Could not load this photo.');
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(dlg.querySelector('img[src^="/p/p1"]')).not.toBe(imgBefore);
    errSpy.mockRestore();
  });

  it('shows a visual speed toast when pressing s', () => {
    render(
      <Lightbox
        assets={[photo('p1'), photo('p2')]}
        currentIndex={0}
        onClose={() => {}}
        onNext={() => {}}
        onPrev={() => {}}
      />,
    );
    fireEvent.keyDown(document, { key: 's' });
    expect(screen.getByText(/Advance every \d+ seconds/, { selector: 'div' })).toBeTruthy();
  });
});

describe('SubpageFootNav (#933)', () => {
  it('renders symmetric previous and next subpage links', () => {
    render(
      <SubpageFootNav
        prev={{ slug: 'portraits', name: 'Portraits' }}
        next={{ slug: 'landscapes', name: 'Landscapes' }}
      />,
    );
    const nav = screen.getByRole('navigation', { name: 'Collection navigation' });
    expect(
      within(nav).getByRole('link', { name: 'Previous: Portraits' }).getAttribute('href'),
    ).toBe('/portraits');
    expect(within(nav).getByRole('link', { name: 'Next: Landscapes' }).getAttribute('href')).toBe(
      '/landscapes',
    );
  });
});

describe('PasswordGate (#933)', () => {
  it('provides current-password autocomplete, show/hide toggle, and refocuses on 401', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    );
    render(<PasswordGate slug="secret" title="Secret" />);
    const input = screen.getByLabelText('Enter password') as HTMLInputElement;
    expect(input.getAttribute('autocomplete')).toBe('current-password');
    expect(input.type).toBe('password');

    const toggle = screen.getByRole('button', { name: 'Show password' });
    fireEvent.click(toggle);
    expect(input.type).toBe('text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toBeTruthy();

    fireEvent.change(input, { target: { value: 'wrong' } });
    fireEvent.submit(input.closest('form')!);
    await screen.findByRole('alert');
    await waitFor(() => expect(input.disabled).toBe(false));
    expect(document.activeElement).toBe(input);
  });
});

describe('MapView (#933)', () => {
  it('renders empty state when /api/map returns no locations', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify([]), { status: 200 })),
    );
    render(<MapView />);
    expect(await screen.findByText('No geotagged photos found yet.')).toBeTruthy();
  });

  it('offers Retry on API error and refetches /api/map', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('boom', { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<MapView />);
    const alert = await screen.findByRole('alert');
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('No geotagged photos found yet.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    errSpy.mockRestore();
  });
});
