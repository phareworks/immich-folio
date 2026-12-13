// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import SettingsEditor from '../SettingsEditor';
import { NotificationProvider } from '../Notifications';
import { ConfirmProvider } from '../ConfirmDialog';

const nav = vi.hoisted(() => ({ section: 'theme' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  useParams: () => ({ section: nav.section }),
  usePathname: () => `/admin/settings/${nav.section}`,
}));

beforeEach(() => {
  window.sessionStorage.clear();
  document.documentElement.setAttribute('data-preset', 'noir');
  document.documentElement.style.setProperty('--accent', '#112233');
  document.documentElement.style.setProperty('--admin-accent', '#112233');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-preset');
  document.documentElement.style.removeProperty('--accent');
  document.documentElement.style.removeProperty('--admin-accent');
});

function mount() {
  return render(
    <NotificationProvider>
      <ConfirmProvider>
        <SettingsEditor />
      </ConfirmProvider>
    </NotificationProvider>,
  );
}

describe('SettingsEditor SaveBar (#981)', () => {
  it('shows Abort Changes while dirty and reverts settings + DOM theme preview when clicked', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              settings: { theme: { preset: 'noir', accent: '#112233' } },
              version: 'v1',
              envLocks: {},
            }),
            { status: 200 },
          ),
      ),
    );

    mount();
    const accent = (await screen.findByLabelText('Accent colour (hex)')) as HTMLInputElement;
    expect(accent.value).toBe('#112233');

    fireEvent.change(accent, { target: { value: '#e60012' } });

    const abortButton = screen.getByRole('button', { name: 'Abort Changes' });
    const saveButton = screen.getByRole('button', { name: 'Save Changes' });
    expect(abortButton).toBeTruthy();
    expect(saveButton).toHaveProperty('disabled', false);
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#e60012');
    expect(document.documentElement.style.getPropertyValue('--admin-accent')).toBe('#e60012');

    // Pick another preset too, then abort and ensure preset & accent both revert.
    const salonButton = screen.getByRole('button', { name: /Aa Salon/i });
    fireEvent.click(salonButton);
    expect(document.documentElement.getAttribute('data-preset')).toBe('salon');

    fireEvent.click(abortButton);

    expect((screen.getByLabelText('Accent colour (hex)') as HTMLInputElement).value).toBe(
      '#112233',
    );
    expect(document.documentElement.getAttribute('data-preset')).toBe('noir');
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#112233');
    expect(document.documentElement.style.getPropertyValue('--admin-accent')).toBe('#112233');
    expect(screen.queryByRole('button', { name: 'Abort Changes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save Changes' })).toBeNull();
  });

  it('shows Visit Page link after clicking Save Changes in settings', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        return new Response(JSON.stringify({ version: 'v2' }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          settings: { theme: { preset: 'noir', accent: '#112233' } },
          version: 'v1',
          envLocks: {},
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    mount();
    const accent = (await screen.findByLabelText('Accent colour (hex)')) as HTMLInputElement;
    fireEvent.change(accent, { target: { value: '#b89053' } });

    expect(screen.queryByRole('link', { name: /Visit Page/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    const visitLink = await screen.findByRole('link', { name: /Visit Page/ });
    expect(visitLink).toHaveProperty('href', expect.stringContaining('/?fresh=1'));
    expect(visitLink.getAttribute('target')).toBe('_blank');
    expect(visitLink.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.queryByRole('button', { name: 'Abort Changes' })).toBeNull();
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/admin/settings',
        expect.objectContaining({ method: 'PUT' }),
      ),
    );
  });
});
