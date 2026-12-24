// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AdminDiagnosticBanner } from '@/components/AdminDiagnosticBanner';
import { adminDe } from '@/lib/i18n/admin/de';
import PageBuilder from '../PageBuilder';
import { NotificationProvider } from '../Notifications';
import { ConfirmProvider } from '../ConfirmDialog';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/admin/pages');
});

describe('AdminDiagnosticBanner localization & theme tokens', () => {
  it('renders localized German copy, links to /admin/pages, and avoids inline hex styles', () => {
    const { container } = render(
      <AdminDiagnosticBanner
        slug="trips"
        subpageName="Trips"
        configuredAlbumCount={2}
        reason={adminDe.diagnostics.banner.reasonSingleAlbumEmpty('Alps')}
        dict={adminDe.diagnostics.banner}
      />,
    );

    expect(screen.getByText('Admin-Diagnose: Seite mit 0 Fotos geladen')).toBeTruthy();
    expect(screen.getByText(/Einzelalbum „Alps“/)).toBeTruthy();
    const pagesLink = screen.getByRole('link', { name: /Seiten-Builder öffnen/ });
    expect(pagesLink.getAttribute('href')).toBe('/admin/pages');

    const root = container.querySelector('.admin-diagnostic-banner') as HTMLElement;
    expect(root).toBeTruthy();
    expect(root.getAttribute('style')).toBeNull();
  });
});

function stubPageBuilderFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === '/api/admin/gallery') {
        return new Response(
          JSON.stringify({
            gallery: {
              hero: [],
              albums: [],
              subpages: [
                { name: 'Japan', albums: [{ id: '11111111-1111-4111-8111-111111111111' }] },
              ],
              pageRefs: [{ page: 'about-notes' }],
            },
            version: 'v1',
          }),
          { status: 200 },
        );
      }
      if (url === '/api/admin/albums') {
        return new Response(JSON.stringify({ albums: [] }), { status: 200 });
      }
      if (url === '/api/admin/pages') {
        return new Response(
          JSON.stringify({
            pages: [{ slug: 'about-notes', frontmatter: { title: 'About Notes', draft: false } }],
            taken: { subpages: ['japan'], albums: [], journal: [] },
          }),
          { status: 200 },
        );
      }
      if (url === '/api/admin/pages/about-notes') {
        return new Response(
          JSON.stringify({
            page: { slug: 'about-notes', rawMarkdown: '---\ntitle: "About Notes"\n---\n\nHi\n' },
            version: 'p1',
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }),
  );
}

describe('PageBuilder URL selection sync via replaceState', () => {
  it('syncs selected subpage, page, and standalone albums view in URL and restores on reload', async () => {
    window.history.replaceState(null, '', '/admin/pages?subpage=japan');
    stubPageBuilderFetch();

    render(
      <NotificationProvider>
        <ConfirmProvider>
          <PageBuilder />
        </ConfirmProvider>
      </NotificationProvider>,
    );

    // Restores subpage from ?subpage=japan
    await screen.findByDisplayValue('Japan');
    expect(window.location.search).toBe('?subpage=japan');

    // Selecting a content page updates URL to ?page=about-notes
    fireEvent.click(screen.getByRole('button', { name: /^About Notes/ }));
    await waitFor(() => expect(window.location.search).toBe('?page=about-notes'));

    // Selecting standalone albums updates URL to ?view=albums
    fireEvent.click(screen.getByRole('button', { name: /On the home page/ }));
    await waitFor(() => expect(window.location.search).toBe('?view=albums'));

    // Selecting Hero Photos clears selection query param back to /admin/pages
    fireEvent.click(screen.getByRole('button', { name: /Hero photos/ }));
    await waitFor(() => expect(window.location.search).toBe(''));
  });
});
