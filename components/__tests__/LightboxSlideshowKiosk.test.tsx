// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, act, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { Lightbox } from '../Lightbox';
import { ProofingProvider } from '../ProofingContext';
import { PhotoGrid, type PhotoItem } from '@/app/[...path]/PhotoGrid';
import type { KioskConfig } from '@/lib/kiosk';

vi.mock('next/image', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt }: { alt?: string }) => <img alt={alt ?? ''} />,
}));
vi.mock('@/components/FadeIn', () => ({
  FadeIn: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const photo = (id: string, extra: Partial<PhotoItem> = {}): PhotoItem => ({
  id,
  type: 'image',
  thumbUrl: `/t/${id}`,
  previewUrl: `/p/${id}`,
  exifUrl: `/e/${id}`,
  aspectRatio: 1.5,
  caption: `Caption ${id}`,
  camera: 'Nikon Z8',
  lens: '35mm f/1.8',
  ...extra,
});

const ASSETS = [photo('a1'), photo('a2'), photo('a3')];

function Harness({
  assets = ASSETS,
  initialSlideshow = true,
  initialKiosk,
  siteUrl,
}: {
  assets?: PhotoItem[];
  initialSlideshow?: boolean;
  initialKiosk?: KioskConfig;
  siteUrl?: string | null;
}) {
  const [index, setIndex] = useState(0);
  return (
    <Lightbox
      assets={assets}
      currentIndex={index}
      onClose={() => {}}
      onNext={() => setIndex((i) => (i + 1) % assets.length)}
      onPrev={() => setIndex((i) => (i - 1 + assets.length) % assets.length)}
      onJumpTo={setIndex}
      initialSlideshow={initialSlideshow}
      initialKiosk={initialKiosk}
      siteUrl={siteUrl}
    />
  );
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  window.matchMedia = vi.fn(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  window.history.replaceState(null, '', '/albums/show');
  global.fetch = vi.fn(() =>
    Promise.resolve({
      ok: true,
      json: () =>
        Promise.resolve({
          description: 'Elbphilharmonie at Blue Hour',
          make: 'Nikon',
          model: 'Nikon Z8',
          lensModel: 'NIKKOR Z 35mm f/1.8 S',
          focalLength: 35,
          fNumber: 2.8,
          exposureTime: '1/125',
          iso: 800,
          city: 'Hamburg',
          country: 'Germany',
        }),
    }),
  ) as unknown as typeof fetch;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Lightbox slideshow crossfade & exhibition controls (#886)', () => {
  it('removes the countdown progress bar completely while the slideshow is running', () => {
    render(<Harness initialSlideshow />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('[class*="slideshowProgress"]')).toBeNull();
  });

  it('crossfades with an outgoing aria-hidden layer on slideshow advance and never pops in a blur background', () => {
    render(<Harness initialSlideshow />);
    const dialog = screen.getByRole('dialog');
    const stage = dialog.querySelector<HTMLDivElement>('[class*="stageCrossfade"]')!;
    expect(stage.style.backgroundImage).toBe('');

    const first = dialog.querySelector<HTMLImageElement>('img[src^="/p/a1"]')!;
    fireEvent.load(first);
    expect(stage.style.backgroundImage).toBe('');

    act(() => {
      vi.advanceTimersByTime(5_000);
    });

    const outgoing = dialog.querySelector<HTMLImageElement>(
      'img[src^="/p/a1"][aria-hidden="true"]',
    );
    const incoming = dialog.querySelector<HTMLImageElement>('img[src^="/p/a2"]');
    expect(outgoing).not.toBeNull();
    expect(incoming).not.toBeNull();
    expect(outgoing?.className).toContain('crossfadeOutgoing');
    expect(incoming?.className).toContain('crossfadeIncoming');

    fireEvent.load(incoming!);
    expect(outgoing?.className).toContain('crossfadeOutgoingFade');
    expect(incoming?.className).toContain('crossfadeIncomingLoaded');

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(dialog.querySelector('img[src^="/p/a1"]')).toBeNull();
    expect(stage.style.backgroundImage).toBe('');
  });

  it('does not render an outgoing crossfade image on manual navigation', () => {
    render(<Harness initialSlideshow />);
    const dialog = screen.getByRole('dialog');
    const first = dialog.querySelector<HTMLImageElement>('img[src^="/p/a1"]')!;
    fireEvent.load(first);

    fireEvent.click(within(dialog).getByLabelText('Next photo'));
    expect(dialog.querySelector('img[src^="/p/a1"]')).toBeNull();
    expect(dialog.querySelector('img[src^="/p/a2"]')).not.toBeNull();
  });

  it('toggles subtle pan and zoom (Ken Burns) via the options popover', () => {
    render(<Harness initialSlideshow />);
    const dialog = screen.getByRole('dialog');
    const img = dialog.querySelector<HTMLImageElement>('img[src^="/p/a1"]')!;
    fireEvent.load(img);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Slideshow options' }));
    const toggle = within(dialog).getByRole('button', { name: 'Subtle pan and zoom' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(img.className).not.toContain('kenBurnsActive');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(img.className).toContain('kenBurnsActive');
  });

  it('keeps Ken Burns active on the outgoing layer and survives cloned assets mid-crossfade', () => {
    const { rerender } = render(<Harness assets={ASSETS} initialSlideshow />);
    const dialog = screen.getByRole('dialog');
    const first = dialog.querySelector<HTMLImageElement>('img[src^="/p/a1"]')!;
    fireEvent.load(first);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Slideshow options' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Subtle pan and zoom' }));

    act(() => {
      vi.advanceTimersByTime(5_000);
    });

    const outgoing = dialog.querySelector<HTMLImageElement>(
      'img[src^="/p/a1"][aria-hidden="true"]',
    );
    expect(outgoing).not.toBeNull();
    expect(outgoing?.className).toContain('kenBurnsActive');
    expect(outgoing?.style.getPropertyValue('--kb-x')).not.toBe('');
    expect(outgoing?.style.getPropertyValue('--kb-y')).not.toBe('');

    const clonedAssets = ASSETS.map((item) => ({ ...item }));
    expect(() => rerender(<Harness assets={clonedAssets} initialSlideshow />)).not.toThrow();

    const outgoingAfterRerender = dialog.querySelector<HTMLImageElement>(
      'img[src^="/p/a1"][aria-hidden="true"]',
    );
    expect(outgoingAfterRerender).not.toBeNull();
    expect(outgoingAfterRerender?.className).toContain('kenBurnsActive');
    expect(outgoingAfterRerender?.style.getPropertyValue('--kb-x')).not.toBe('');
    expect(outgoingAfterRerender?.style.getPropertyValue('--kb-y')).not.toBe('');
  });

  it('hands the loaded photo ratio to the still frame and keeps it through the crossfade', () => {
    render(<Harness initialSlideshow />);
    const dialog = screen.getByRole('dialog');
    const first = dialog.querySelector<HTMLImageElement>('img[src^="/p/a1"]')!;
    Object.defineProperty(first, 'naturalWidth', { value: 1200 });
    Object.defineProperty(first, 'naturalHeight', { value: 800 });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Slideshow options' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Subtle pan and zoom' }));
    fireEvent.load(first);
    expect(first.style.getPropertyValue('--photo-ratio')).toBe('1.5');

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    const outgoing = dialog.querySelector<HTMLImageElement>(
      'img[src^="/p/a1"][aria-hidden="true"]',
    );
    expect(outgoing?.style.getPropertyValue('--photo-ratio')).toBe('1.5');
  });

  it('seeds --photo-ratio from asset.aspectRatio when natural dimensions are unavailable on load', () => {
    render(<Harness assets={[photo('p1', { aspectRatio: 0.75 }), photo('p2')]} initialSlideshow />);
    const dialog = screen.getByRole('dialog');
    const first = dialog.querySelector<HTMLImageElement>('img[src^="/p/p1"]')!;

    fireEvent.click(within(dialog).getByRole('button', { name: 'Slideshow options' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Subtle pan and zoom' }));
    fireEvent.load(first);

    expect(first.style.getPropertyValue('--photo-ratio')).toBe('0.75');
  });

  it('renders the museum-style placard when toggled on and keeps it visible when idle', async () => {
    render(<Harness initialSlideshow />);
    const dialog = screen.getByRole('dialog');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Slideshow options' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Exhibition placard' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Slideshow options' }));

    await waitFor(() => {
      const placard = within(dialog).getByRole('complementary', { name: 'Exhibition placard' });
      expect(placard.textContent).toContain('Elbphilharmonie at Blue Hour');
      expect(placard.textContent).toContain('Nikon Z8');
      expect(placard.textContent).toContain('35mm · ƒ/2.8 · 1/125s · ISO 800');
      expect(placard.textContent).toContain('Hamburg, Germany');
    });

    act(() => {
      vi.advanceTimersByTime(3_500);
    });
    expect(dialog.className).toContain('overlayIdle');
    expect(within(dialog).getByRole('complementary', { name: 'Exhibition placard' })).toBeTruthy();
  });

  it('renders an offline inline SVG QR code pointing to the clean album URL (and prefers siteUrl)', () => {
    window.history.replaceState(null, '', '/albums/show?kiosk=1&interval=10&qr=1&photo=a1');
    render(<Harness initialSlideshow siteUrl="https://portfolio.example.com/" />);
    const dialog = screen.getByRole('dialog');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Slideshow options' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'QR code overlay' }));
    const qrSvg = within(dialog).getByRole('img', { name: 'Scan to view album' });
    expect(qrSvg.tagName.toLowerCase()).toBe('svg');
    const path = qrSvg.querySelector('path');
    expect(path?.getAttribute('d')?.length).toBeGreaterThan(20);
    const qrContainer = qrSvg.closest('[data-qr-url]');
    expect(qrContainer?.getAttribute('data-qr-url')).toBe(
      'https://portfolio.example.com/albums/show',
    );
    expect(qrContainer?.getAttribute('title')).toBe('https://portfolio.example.com/albums/show');
  });

  it('launches PhotoGrid directly in kiosk mode from URL params and strips them on close', async () => {
    window.history.replaceState(null, '', '/albums/show?kiosk=1&interval=10&qr=1&kenburns=1');
    render(<PhotoGrid assets={ASSETS} albumName="Show" />);

    const dialog = await screen.findByRole('dialog');
    expect(dialog.className).toContain('overlayKiosk');

    const intervalTrigger = within(dialog).getByRole('button', { name: 'Slideshow interval' });
    expect(intervalTrigger.textContent).toContain('10s');
    fireEvent.click(intervalTrigger);
    expect(
      within(dialog)
        .getByRole('button', { name: 'Advance every 10 seconds' })
        .getAttribute('aria-pressed'),
    ).toBe('true');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Slideshow options' }));
    expect(
      within(dialog)
        .getByRole('button', { name: 'Subtle pan and zoom' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    expect(within(dialog).getByRole('img', { name: 'Scan to view album' })).toBeTruthy();
    expect(within(dialog).getByRole('complementary', { name: 'Exhibition placard' })).toBeTruthy();

    fireEvent.click(within(dialog).getByLabelText('Close'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('disables the QR code overlay and menu toggle on client proofing links', () => {
    window.history.replaceState(null, '', '/proof/secret-token?kiosk=1&qr=1');
    render(
      <ProofingProvider
        session={{
          token: 'secret-token',
          selected: [],
          submitted: false,
          download: 'none',
          downloadsRemaining: null,
        }}
      >
        <Harness
          initialSlideshow
          initialKiosk={{
            enabled: true,
            interval: 10,
            shuffle: false,
            placard: true,
            qr: true,
            kenBurns: false,
          }}
          siteUrl="https://portfolio.example.com/"
        />
      </ProofingProvider>,
    );

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('img', { name: 'Scan to view album' })).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Slideshow options' }));
    expect(within(dialog).queryByRole('button', { name: 'QR code overlay' })).toBeNull();
  });
});
