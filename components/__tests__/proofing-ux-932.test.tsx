// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react';
import { PhotoGrid, type PhotoItem } from '@/app/[...path]/PhotoGrid';
import { Lightbox } from '../Lightbox';
import { ProofingProvider, useProofing } from '../ProofingContext';
import { ArchiveDownloadButton } from '../ArchiveDownloadButton';
import { encodeProofBitmask } from '@/lib/proofing';

vi.mock('next/image', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt }: { alt?: string }) => <img alt={alt ?? ''} />,
}));
vi.mock('@/components/FadeIn', () => ({
  FadeIn: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const ASSETS: PhotoItem[] = [
  {
    id: 'tok-1',
    type: 'image',
    thumbUrl: '/t1.jpg',
    previewUrl: '/p1.jpg',
    exifUrl: '/e1',
  },
  {
    id: 'tok-2',
    type: 'image',
    thumbUrl: '/t2.jpg',
    previewUrl: '/p2.jpg',
    exifUrl: '/e2',
  },
];

let store: Map<string, string>;

beforeEach(() => {
  store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  });
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('Submitted proofing lock (#932)', () => {
  it('disables heart buttons in PhotoGrid when session.submitted is true', async () => {
    render(
      <PhotoGrid
        assets={ASSETS}
        albumName="Wedding"
        albumId="alb-1"
        proofSession={{
          token: 'k'.repeat(32),
          selected: ['tok-1'],
          submitted: true,
          download: 'none',
          downloadsRemaining: null,
        }}
      />,
    );
    await waitFor(() => {
      expect(document.querySelectorAll('.photo-grid__fav-btn')).toHaveLength(2);
    });
    const buttons = document.querySelectorAll<HTMLButtonElement>('.photo-grid__fav-btn');
    expect(buttons).toHaveLength(2);
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[0].getAttribute('aria-label')).toBe(
      'This selection has been submitted and can no longer be changed.',
    );
    expect(buttons[1].disabled).toBe(true);
    expect(buttons[1].getAttribute('aria-pressed')).toBe('false');
  });

  it('disables the favorite button in Lightbox when session.submitted is true', () => {
    render(
      <ProofingProvider
        albumTokens={['tok-1', 'tok-2']}
        albumName="Wedding"
        session={{
          token: 'k'.repeat(32),
          selected: ['tok-1'],
          submitted: true,
          download: 'none',
          downloadsRemaining: null,
        }}
      >
        <Lightbox
          assets={ASSETS}
          currentIndex={0}
          onClose={vi.fn()}
          onNext={vi.fn()}
          onPrev={vi.fn()}
        />
      </ProofingProvider>,
    );
    const favBtns = screen.getAllByRole('button', {
      name: 'This selection has been submitted and can no longer be changed.',
    }) as HTMLButtonElement[];
    expect(favBtns.length).toBeGreaterThanOrEqual(1);
    for (const btn of favBtns) {
      expect(btn.disabled).toBe(true);
      expect(btn.getAttribute('aria-pressed')).toBe('true');
    }
  });
});

describe('ArchiveDownloadButton (#932)', () => {
  it('shows preparing label and ignores rapid double-clicks during cooldown', () => {
    vi.useFakeTimers();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <ArchiveDownloadButton
        href="/api/download/alb/archive"
        label="Download album"
        preparingLabel="Preparing ZIP…"
      />,
    );

    const btn = screen.getByRole('button', { name: 'Download album' }) as HTMLButtonElement;
    fireEvent.click(btn);
    fireEvent.click(btn);

    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    expect(btn.textContent).toBe('Preparing ZIP…');

    act(() => {
      vi.advanceTimersByTime(4600);
    });
    expect(btn.disabled).toBe(false);
    expect(btn.textContent).toBe('Download album');
    clickSpy.mockRestore();
  });
});

describe('Anonymous proofing storageId & ?proof= merge notice (#932)', () => {
  function Probe() {
    const p = useProofing()!;
    return (
      <div>
        <span data-testid="selected">{p.getSelectedTokens().join(',')}</span>
        <span data-testid="merged">{p.mergedProofCount}</span>
        <button onClick={() => p.dismissMergedNotice()}>dismiss</button>
      </div>
    );
  }

  it('scopes localStorage by storageId so identically named albums stay isolated', () => {
    store.set('folio_fav_id_alb-1', JSON.stringify(['tok-1']));
    store.set('folio_fav_id_alb-2', JSON.stringify(['tok-2']));

    const first = render(
      <ProofingProvider albumTokens={['tok-1', 'tok-2']} albumName="Summer" storageId="alb-1">
        <Probe />
      </ProofingProvider>,
    );
    expect(first.getByTestId('selected').textContent).toBe('tok-1');
    first.unmount();

    const second = render(
      <ProofingProvider albumTokens={['tok-1', 'tok-2']} albumName="Summer" storageId="alb-2">
        <Probe />
      </ProofingProvider>,
    );
    expect(second.getByTestId('selected').textContent).toBe('tok-2');
  });

  it('migrates only in-album tokens from the legacy name-based key once', () => {
    store.set('folio_fav_summer', JSON.stringify(['tok-2', 'foreign-token']));

    render(
      <ProofingProvider albumTokens={['tok-1', 'tok-2']} albumName="Summer" storageId="alb-9">
        <Probe />
      </ProofingProvider>,
    );

    expect(screen.getByTestId('selected').textContent).toBe('tok-2');
    expect(JSON.parse(store.get('folio_fav_id_alb-9') ?? '[]')).toEqual(['tok-2']);
  });

  it('shows and dismisses the merge notice when ?proof= adds photos', async () => {
    const code = encodeProofBitmask([1]);
    window.history.replaceState(null, '', `/?proof=${code}`);

    render(<PhotoGrid assets={ASSETS} proofing albumName="Summer" albumId="alb-3" />);

    const notice = await screen.findByRole('status');
    expect(notice.textContent).toContain('Added 1 photo from shared link.');
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }));
    expect(screen.queryByText(/Added 1 photo from shared link/)).toBeNull();
  });
});
