// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InstallWizard } from '@/app/install/InstallWizard';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('InstallWizard connection step', () => {
  it('keeps Continue disabled until both Immich credentials are entered, then tests the connection', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ albums: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <InstallWizard
        initialApiUrl="https://photos.example.com"
        hasConfiguredCredentials={false}
        setupToken="setup-token"
      />,
    );

    const continueButton = screen.getByRole('button', { name: 'Test connection & continue' });
    expect(continueButton).toHaveProperty('disabled', true);
    expect(
      screen.getByText(
        'Enter both the Immich server URL and API key to enable the continue button.',
      ),
    ).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Immich API key'), {
      target: { value: 'immich-key' },
    });
    expect(continueButton).toHaveProperty('disabled', false);

    fireEvent.click(continueButton);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(fetchMock).toHaveBeenCalledWith('/api/install/albums', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-setup-token': 'setup-token' },
      body: JSON.stringify({ apiUrl: 'https://photos.example.com', apiKey: 'immich-key' }),
    });
    expect(await screen.findByText(/Pick albums to publish/)).toBeTruthy();
  });

  it('does not enable Continue for whitespace-only credentials', () => {
    render(
      <InstallWizard initialApiUrl=" " hasConfiguredCredentials={false} setupToken="setup-token" />,
    );

    fireEvent.change(screen.getByLabelText('Immich API key'), { target: { value: '  ' } });
    expect(screen.getByRole('button', { name: 'Test connection & continue' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('uses server-configured credentials without exposing the API key to the browser', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ albums: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <InstallWizard
        initialApiUrl="https://photos.example.com"
        hasConfiguredCredentials
        setupToken="setup-token"
      />,
    );

    expect(screen.getByRole('button', { name: 'Test connection & continue' })).toHaveProperty(
      'disabled',
      false,
    );
    expect(screen.getByLabelText('Immich API key')).toHaveProperty('required', false);
    expect(
      screen.getByText(
        'The configured API key is reused only for the configured Immich server. Enter a key if you use another URL.',
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Test connection & continue' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(fetchMock).toHaveBeenCalledWith('/api/install/albums', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-setup-token': 'setup-token' },
      body: JSON.stringify({ apiUrl: 'https://photos.example.com', apiKey: '' }),
    });
    expect(await screen.findByText(/Pick albums to publish/)).toBeTruthy();
  });

  it('requires a new API key when changing away from the configured Immich URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ albums: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <InstallWizard
        initialApiUrl="https://photos.example.com"
        hasConfiguredCredentials
        setupToken="setup-token"
      />,
    );

    fireEvent.change(screen.getByLabelText('Immich server URL'), {
      target: { value: 'https://other-photos.example.com' },
    });
    expect(screen.getByLabelText('Immich API key')).toHaveProperty('required', true);
    expect(screen.getByRole('button', { name: 'Test connection & continue' })).toHaveProperty(
      'disabled',
      true,
    );

    fireEvent.change(screen.getByLabelText('Immich API key'), {
      target: { value: 'other-server-key' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Test connection & continue' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(fetchMock).toHaveBeenCalledWith('/api/install/albums', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-setup-token': 'setup-token' },
      body: JSON.stringify({
        apiUrl: 'https://other-photos.example.com',
        apiKey: 'other-server-key',
      }),
    });
  });

  it('renders the decorative header visual hidden from screen readers', () => {
    const { container } = render(
      <InstallWizard
        initialApiUrl="https://photos.example.com"
        hasConfiguredCredentials={false}
        setupToken="setup-token"
      />,
    );
    const visual = container.querySelector('.install-card__visual');
    expect(visual).toBeTruthy();
    expect(visual?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('InstallWizard UX polish (upfront notices, thumbnails, select-all & admin-disabled copy)', () => {
  it('shows upfront config/env notices, album thumbnails, select-all/clear, and avoids promising /admin when disabled', async () => {
    const createObjectURL = vi.fn(() => 'blob:mock-thumb-1');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });

    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/install/albums') {
        return {
          ok: true,
          json: async () => ({
            albums: [
              {
                id: 'a1',
                albumName: 'Alps',
                assetCount: 10,
                description: '',
                thumbnailAssetId: '11111111-1111-4111-8111-111111111111',
              },
              {
                id: 'a2',
                albumName: 'Baltic',
                assetCount: 5,
                description: '',
                thumbnailAssetId: null,
              },
            ],
          }),
        };
      }
      if (url === '/api/install/thumbnail') {
        return {
          ok: true,
          blob: async () => new Blob(['img'], { type: 'image/jpeg' }),
        };
      }
      if (url === '/api/install') {
        return {
          ok: true,
          json: async () => ({ ok: true, galleryWritten: false, settingsWritten: false }),
        };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(
      <InstallWizard
        initialApiUrl="https://photos.example.com"
        hasConfiguredCredentials
        hasExistingGallery
        hasExistingSettings
        hasEnvAdminPassword={false}
        setupToken="setup-token"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Test connection & continue' }));

    // Step 1: upfront gallery.yaml notice, thumbnail fetch, and select-all/clear.
    expect(await screen.findByText(/An existing/)).toBeTruthy();
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
    const thumbImg = container.querySelector('img.install-albums__thumb') as HTMLImageElement;
    expect(thumbImg.getAttribute('src')).toBe('blob:mock-thumb-1');

    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByText('2 of 2 selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('0 of 2 selected')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Skip — continue/ }));

    // Step 2: upfront settings.yaml notice.
    expect(await screen.findByText(/settings\.yaml/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Review install' }));

    // Step 3: Admin panel shows Disabled.
    expect(screen.getByText('Disabled')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Install' }));

    // Done screen: does not link to /admin and mentions direct YAML editing.
    await screen.findByText('Install complete');
    expect(screen.queryByRole('link', { name: 'Open admin panel' })).toBeNull();
    expect(screen.getByText(/The admin panel is disabled/)).toBeTruthy();
    expect(screen.getByText(/settings\.yaml already existed/)).toBeTruthy();
  });

  it('surfaces ADMIN_PASSWORD env upfront and keeps /admin CTA when password input is blank', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/install/albums') {
          return { ok: true, json: async () => ({ albums: [] }) };
        }
        return {
          ok: true,
          json: async () => ({ ok: true, galleryWritten: true, settingsWritten: true }),
        };
      }),
    );

    render(
      <InstallWizard
        initialApiUrl="https://photos.example.com"
        hasConfiguredCredentials
        hasEnvAdminPassword
        setupToken="setup-token"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Test connection & continue' }));
    await screen.findByText(/No albums found/);
    fireEvent.click(screen.getByRole('button', { name: /Skip — continue/ }));

    expect(await screen.findByText(/is already configured in the environment/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Review install' }));
    expect(screen.getByText('Enabled (via ADMIN_PASSWORD env)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Install' }));
    await screen.findByText('Install complete');
    const adminLink = screen.getByRole('link', { name: 'Open admin panel' });
    expect(adminLink.getAttribute('href')).toBe('/admin');
  });

  it('allows completing install without a password when reverse-proxy admin auth is enabled', async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === '/api/install/albums') {
        return { ok: true, json: async () => ({ albums: [] }) };
      }
      return {
        ok: true,
        json: async () => ({ success: true, galleryWritten: true, settingsWritten: true }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <InstallWizard
        initialApiUrl="https://photos.example.com"
        hasConfiguredCredentials
        hasProxyAdminAuth
        setupToken="setup-token"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Test connection & continue' }));
    await screen.findByText(/No albums found/);
    fireEvent.click(screen.getByRole('button', { name: /Skip — continue/ }));

    expect(await screen.findByText(/Reverse-proxy admin authentication is enabled/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Review install' }));
    expect(screen.getByText('Enabled (via ADMIN_AUTH_HEADER proxy auth)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Install' }));
    await screen.findByText('Install complete');
    const adminLink = screen.getByRole('link', { name: 'Open admin panel' });
    expect(adminLink.getAttribute('href')).toBe('/admin');

    const installCall = fetchMock.mock.calls.find(([url]) => url === '/api/install');
    expect(JSON.parse(installCall![1]!.body as string)).not.toHaveProperty('adminPassword');
  });
});
