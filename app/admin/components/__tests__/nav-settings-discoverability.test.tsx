// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import DiagnosticsView from '../DiagnosticsView';
import AnalyticsView from '../AnalyticsView';
import SeoSection from '../settings/SeoSection';
import SettingsEditor from '../SettingsEditor';
import { NotificationProvider } from '../Notifications';
import { ConfirmProvider } from '../ConfirmDialog';

const nav = vi.hoisted(() => ({ section: 'theme' }));

vi.mock('next/navigation', () => ({
  useParams: () => ({ section: nav.section }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

beforeEach(() => {
  nav.section = 'theme';
  window.sessionStorage.clear();
  document.documentElement.removeAttribute('data-preset');
  document.documentElement.style.removeProperty('--accent');
  document.documentElement.style.removeProperty('--admin-accent');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-preset');
  document.documentElement.style.removeProperty('--accent');
  document.documentElement.style.removeProperty('--admin-accent');
});

describe('DiagnosticsView clearCache toast feedback', () => {
  it('shows a success toast after reloading cache', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/admin/reload' && init?.method === 'POST') {
          return new Response(null, { status: 200 });
        }
        if (url === '/api/admin/doctor') {
          return new Response(JSON.stringify({ findings: [], level: 'ok' }), { status: 200 });
        }
        if (url === '/api/admin/status') {
          return new Response(JSON.stringify({ cache: { size: 0 } }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    render(
      <NotificationProvider>
        <DiagnosticsView />
      </NotificationProvider>,
    );

    const reloadBtn = await screen.findByRole('button', { name: 'Reload' });
    fireEvent.click(reloadBtn);

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain(
        'Cache cleared and config reloaded.',
      ),
    );
  });
});

describe('AnalyticsView settings link', () => {
  it('links the disabled tracking notice directly to /admin/settings/general', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              trackingEnabled: false,
              summary: { totalViews: 0, lastUpdated: '' },
              days: {},
              topPages: [],
              devices: { desktop: 0, mobile: 0 },
            }),
            { status: 200 },
          ),
      ),
    );

    render(<AnalyticsView />);
    const link = await screen.findByRole('link', { name: 'Settings → General' });
    expect(link.getAttribute('href')).toBe('/admin/settings/general');
  });
});

describe('SeoSection effective SITE_URL surfacing', () => {
  it('shows siteUrlInfo.effective as placeholder and inline hint when sourced from env', () => {
    render(
      <SeoSection
        settings={{}}
        update={() => {}}
        updateMany={() => {}}
        siteUrlInfo={{ effective: 'https://photos.example.org', source: 'env' }}
      />,
    );

    const input = screen.getByLabelText('Site URL') as HTMLInputElement;
    expect(input.getAttribute('placeholder')).toBe('https://photos.example.org');
    expect(screen.getAllByText('https://photos.example.org').length).toBeGreaterThanOrEqual(2);
  });
});

describe('SettingsEditor theme accent cleanup', () => {
  it('removes inline --accent and --admin-accent when theme accent is cleared or unmounted', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              settings: { theme: { preset: 'studio' } },
              envLocks: {},
              version: 'v1',
            }),
            { status: 200 },
          ),
      ),
    );

    const { unmount } = render(
      <NotificationProvider>
        <ConfirmProvider>
          <SettingsEditor />
        </ConfirmProvider>
      </NotificationProvider>,
    );

    const hexInput = (await screen.findByLabelText('Accent colour (hex)')) as HTMLInputElement;
    fireEvent.change(hexInput, { target: { value: '#123456' } });
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#123456');
    expect(document.documentElement.style.getPropertyValue('--admin-accent')).toBe('#123456');

    fireEvent.change(hexInput, { target: { value: '' } });
    await waitFor(() => {
      expect(document.documentElement.style.getPropertyValue('--accent')).toBe('');
      expect(document.documentElement.style.getPropertyValue('--admin-accent')).toBe('');
    });

    fireEvent.change(hexInput, { target: { value: '#654321' } });
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#654321');
    unmount();
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('');
    expect(document.documentElement.style.getPropertyValue('--admin-accent')).toBe('');
  });
});
