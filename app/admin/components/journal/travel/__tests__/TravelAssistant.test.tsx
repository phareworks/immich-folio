// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { TravelAssistant } from '../TravelAssistant';

const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: () => {}, replace: () => {} }),
}));

vi.mock('next/dynamic', () => ({
  default: () => () => <div data-testid="mock-map" />,
}));

vi.mock('../../JournalPreview', () => ({
  JournalPreview: ({ parsed }: { parsed: { frontmatter: { title?: string } } }) => (
    <div data-testid="mock-journal-preview">{parsed.frontmatter.title}</div>
  ),
}));

const ALBUM_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const sampleAssets = [
  {
    id: 'a1',
    type: 'IMAGE',
    originalFileName: 'asakusa-1.jpg',
    fileCreatedAt: '2026-05-01T09:00:00Z',
    captureTime: '2026-05-01T09:00:00Z',
    city: 'Tokyo',
    lat: 35.71,
    lng: 139.79,
    isFavorite: true,
    aspectRatio: 1.5,
  },
  {
    id: 'a2',
    type: 'IMAGE',
    originalFileName: 'asakusa-2.jpg',
    fileCreatedAt: '2026-05-01T09:00:30Z',
    captureTime: '2026-05-01T09:00:30Z',
    city: 'Tokyo',
    lat: 35.71,
    lng: 139.79,
    isFavorite: false,
    aspectRatio: 1.5,
  },
  {
    id: 'a3',
    type: 'IMAGE',
    originalFileName: 'shibuya-1.jpg',
    fileCreatedAt: '2026-05-02T14:00:00Z',
    captureTime: '2026-05-02T14:00:00Z',
    city: 'Tokyo',
    lat: 35.66,
    lng: 139.7,
    isFavorite: false,
    aspectRatio: 1.5,
  },
  {
    id: 'a4',
    type: 'IMAGE',
    originalFileName: 'shibuya-2.jpg',
    fileCreatedAt: '2026-05-02T14:05:00Z',
    captureTime: '2026-05-02T14:05:00Z',
    city: 'Tokyo',
    lat: 35.66,
    lng: 139.7,
    isFavorite: false,
    aspectRatio: 1.5,
  },
];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  pushMock.mockClear();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('TravelAssistant 3-step workflow', () => {
  it('loads album, splits Tokyo stop, opens Loupe, and creates draft via POST /api/admin/journal', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/admin/albums') {
        return json({
          albums: [
            {
              id: ALBUM_ID,
              albumName: 'Japan 2026',
              assetCount: 4,
              thumbnailAssetId: 'a1',
            },
          ],
        });
      }
      if (url.startsWith(`/api/admin/albums/${ALBUM_ID}/assets?meta=1`)) {
        return json({ assets: sampleAssets, nextPage: null });
      }
      if (url === '/api/admin/journal' && init?.method === 'POST') {
        return json({ success: true, entry: { slug: 'japan-2026' } }, 201);
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<TravelAssistant initialAlbumId={ALBUM_ID} mapEnabled mapTiles={undefined} />);

    // Step 1: single merged Tokyo stop with Split by day button
    expect(await screen.findByDisplayValue(/Day 1–2 · Tokyo/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Split by day' }));
    expect(await screen.findByDisplayValue('Day 1 · Tokyo')).toBeTruthy();
    expect(screen.getByDisplayValue('Day 2 · Tokyo')).toBeTruthy();

    // Open Step 2 on first stop, verify eager thumbnail sizing attributes, expand burst, open Loupe, press Escape
    fireEvent.click(screen.getAllByRole('button', { name: 'Pick photos' })[0]);
    expect(await screen.findByRole('button', { name: /Compare 2 shots/i })).toBeTruthy();
    const gridImgs = document.querySelectorAll('.travel-photo-grid img');
    expect(gridImgs.length).toBeGreaterThan(0);
    for (const img of gridImgs) {
      expect(img.getAttribute('width')).toBe('320');
      expect(img.getAttribute('height')).toBe('240');
      expect(img.getAttribute('decoding')).toBe('async');
      expect(img.getAttribute('loading')).toBe('eager');
    }
    fireEvent.click(screen.getByRole('button', { name: 'Open quick preview' }));
    expect(await screen.findByRole('dialog', { name: 'Photo quick preview' })).toBeTruthy();

    // Clicking a sibling inside the burst strip keeps the Loupe on that sibling (not index 0)
    const siblingBtn = screen.getByRole('button', { name: 'asakusa-2.jpg' });
    fireEvent.click(siblingBtn);
    await waitFor(() => {
      const stageImg = document.querySelector('.travel-loupe-stage img');
      expect(stageImg?.getAttribute('src')).toBe('/api/admin/thumbnail/a2?size=preview');
      expect(siblingBtn.className).toContain('is-current');
    });
    // Pressing P picks the active sibling without jumping away
    fireEvent.keyDown(window, { key: 'p' });
    await waitFor(() => {
      const stageImg = document.querySelector('.travel-loupe-stage img');
      expect(stageImg?.getAttribute('src')).toBe('/api/admin/thumbnail/a2?size=preview');
      expect(siblingBtn.className).toContain('is-picked');
    });

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    // Step 3: Live preview & submit
    fireEvent.click(screen.getByRole('button', { name: '3. Style & preview' }));
    expect(await screen.findByTestId('mock-journal-preview')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create draft and open in editor' }));

    await waitFor(() => {
      const posts = fetchMock.mock.calls.filter(
        ([url, init]) => String(url) === '/api/admin/journal' && init?.method === 'POST',
      );
      expect(posts.length).toBe(1);
      expect(pushMock).toHaveBeenCalledWith('/admin/journal/japan-2026');
    });
  });
});
