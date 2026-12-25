// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { adminMutate } from '../useAdminFetch';
import { SESSION_EXPIRED_EVENT } from '../sessionExpiry';
import { useModalDialog } from '@/hooks/useModalDialog';
import AssetOrderEditor from '../AssetOrderEditor';
import BackupManagerModal from '../BackupManagerModal';
import AssetPicker from '../AssetPicker';
import ProofingView from '../ProofingView';
import AdminLogin from '../AdminLogin';
import { InstallWizard } from '@/app/install/InstallWizard';
import SettingsEditor from '../SettingsEditor';
import { ConfirmProvider } from '../ConfirmDialog';
import { NotificationProvider } from '../Notifications';

const nav = vi.hoisted(() => ({ section: 'legal' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  useParams: () => ({ section: nav.section }),
  usePathname: () => `/admin/settings/${nav.section}`,
}));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  nav.section = 'legal';
  window.sessionStorage.clear();
  document.body.style.overflow = '';
  document.body.style.paddingRight = '';
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.style.overflow = '';
  document.body.style.paddingRight = '';
});

describe('adminMutate', () => {
  it('handles 204, parsed error JSON, 401 expiry, and offline errors', async () => {
    const expired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(json({ error: 'Invalid input' }, 400))
        .mockResolvedValueOnce(json({}, 401))
        .mockRejectedValueOnce(new TypeError('offline')),
    );

    const ok204 = await adminMutate('/api/test', { method: 'DELETE' });
    expect(ok204.error).toBeNull();

    const err400 = await adminMutate('/api/test', { method: 'POST' });
    if (err400.error === null) throw new Error('expected 400 error');
    expect(err400.error).toBe('Invalid input');
    expect(err400.status).toBe(400);

    const err401 = await adminMutate('/api/test', { method: 'POST' });
    if (err401.error === null) throw new Error('expected 401 error');
    expect(err401.status).toBe(401);
    expect(expired).toHaveBeenCalledTimes(1);

    const offline = await adminMutate('/api/test', { method: 'POST' });
    if (offline.error === null) throw new Error('expected offline error');
    expect(offline.status).toBeNull();
    expect(offline.error).toBeTruthy();

    window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
  });
});

describe('useModalDialog scroll lock & focus trap', () => {
  function Dialog({ label, onClose }: { label: string; onClose: () => void }) {
    const ref = useModalDialog(onClose);
    return (
      <div ref={ref} role="dialog" aria-modal="true" aria-label={label}>
        <button type="button">{label} first</button>
        <button type="button">{label} last</button>
      </div>
    );
  }

  it('reference-counts nested body scroll locks', () => {
    const { rerender, unmount } = render(
      <>
        <Dialog label="Outer" onClose={() => {}} />
      </>,
    );
    expect(document.body.style.overflow).toBe('hidden');

    rerender(
      <>
        <Dialog label="Outer" onClose={() => {}} />
        <Dialog label="Inner" onClose={() => {}} />
      </>,
    );
    expect(document.body.style.overflow).toBe('hidden');

    rerender(<Dialog label="Outer" onClose={() => {}} />);
    expect(document.body.style.overflow).toBe('hidden');

    unmount();
    expect(document.body.style.overflow).toBe('');
  });

  it('wraps Tab focus inside the dialog', () => {
    render(<Dialog label="Trap" onClose={() => {}} />);
    const first = screen.getByRole('button', { name: 'Trap first' });
    const last = screen.getByRole('button', { name: 'Trap last' });
    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
  });
});

describe('AssetOrderEditor', () => {
  it('renders unpin as a sibling button outside the drag activator button', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json({
          assets: [
            {
              id: 'a1',
              type: 'IMAGE',
              originalFileName: 'sunset.jpg',
              fileCreatedAt: '2025-01-01T00:00:00Z',
            },
          ],
        }),
      ),
    );
    const onSave = vi.fn();
    render(
      <AssetOrderEditor
        albumId="alb-1"
        albumName="Trip"
        assetOrder={['a1']}
        onSave={onSave}
        onClose={() => {}}
      />,
    );

    const dragBtn = await screen.findByRole('button', { name: 'sunset.jpg' });
    const unpinBtn = screen.getByRole('button', { name: /Unpin sunset\.jpg/i });
    expect(dragBtn.contains(unpinBtn)).toBe(false);
    expect(dragBtn.parentElement).toBe(unpinBtn.parentElement);
    fireEvent.click(unpinBtn);
    fireEvent.click(screen.getByRole('button', { name: /Apply order/i }));
    expect(onSave).toHaveBeenCalledWith([]);
  });
});

describe('Tablist ARIA & Retry', () => {
  it('exposes tablist/tab/tabpanel semantics on BackupManagerModal', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ gallery: [], settings: [], pages: [], journal: [] })),
    );
    render(<BackupManagerModal isOpen onClose={() => {}} onRestoreSuccess={() => {}} />);
    expect(await screen.findByRole('tablist')).toBeTruthy();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.length).toBeGreaterThanOrEqual(2);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel')).toBeTruthy();
  });

  it('offers Retry on AssetPicker load failure', async () => {
    let fail = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        fail
          ? json({ error: 'temporary outage' }, 502)
          : json({
              assets: [
                {
                  id: 'p1',
                  originalFileName: 'recovered.jpg',
                  fileCreatedAt: '2025-02-01T00:00:00Z',
                  isFavorite: true,
                },
              ],
              nextPage: null,
            }),
      ),
    );
    render(<AssetPicker onSelect={() => {}} onClose={() => {}} />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('tablist')).toBeTruthy();
    expect(screen.getByRole('tabpanel')).toBeTruthy();

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: /Try again/i }));
    expect(await screen.findByRole('button', { name: /recovered\.jpg/i })).toBeTruthy();
  });
});

describe('ProofingView ConfirmDialog and inline copy fallback', () => {
  it('uses ConfirmDialog instead of window.confirm and inline copy input without clipboard', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const promptSpy = vi.spyOn(window, 'prompt');
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });

    const session = {
      id: 's1',
      clientName: 'Mia',
      albumId: 'a1',
      albumName: 'Beach',
      albumAssetCount: 5,
      link: '/proof/s1',
      state: 'open',
      createdAt: '2026-01-01T10:00:00.000Z',
      expiresOn: null,
      download: 'none',
      downloadLimit: null,
      downloadsUsed: 0,
      selected: 0,
      submittedAt: null,
    };

    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/admin/albums') return json({ albums: [] });
      if (url === '/api/admin/proofing')
        return json({ sessions: [session], webhookConfigured: true });
      if (url === '/api/admin/proofing/s1' && init?.method === 'DELETE') return json({ ok: true });
      if (url === '/api/admin/proofing/s1') return json({ picks: [] });
      throw new Error(`Unexpected ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <NotificationProvider>
        <ConfirmProvider>
          <ProofingView />
        </ConfirmProvider>
      </NotificationProvider>,
    );

    expect(await screen.findByText('Mia')).toBeTruthy();

    // Copy fallback uses inline readonly input, never window.prompt
    fireEvent.click(screen.getByRole('button', { name: /Copy link/i }));
    const copyInput = (await screen.findByLabelText(/Copy/i)) as HTMLInputElement;
    expect(copyInput.readOnly).toBe(true);
    expect(copyInput.value).toContain('/proof/s1');
    expect(promptSpy).not.toHaveBeenCalled();

    // Expand & delete uses ConfirmDialog, never window.confirm
    fireEvent.click(screen.getByRole('button', { name: /^Selection$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Delete link/i }));
    expect(await screen.findByRole('alertdialog')).toBeTruthy();
    expect(confirmSpy).not.toHaveBeenCalled();

    confirmSpy.mockRestore();
    promptSpy.mockRestore();
  });
});

describe('Login and InstallWizard alert semantics', () => {
  it('links AdminLogin error to password input via aria-invalid and role="alert"', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ error: 'Wrong password' }, 401)),
    );
    render(<AdminLogin onSuccess={() => {}} />);
    const input = screen.getByLabelText(/password/i);
    fireEvent.change(input, { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Wrong password');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(alert.id);
  });

  it('links InstallWizard error to URL and API key inputs via aria-invalid and role="alert"', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ error: 'Connection refused' }, 502)),
    );
    render(
      <InstallWizard
        initialApiUrl="https://immich.example.com"
        hasConfiguredCredentials={false}
        setupToken="tok"
      />,
    );
    const keyInput = screen.getByLabelText('Immich API key');
    fireEvent.change(keyInput, { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: /Test connection/i }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Connection refused');
    expect(keyInput.getAttribute('aria-invalid')).toBe('true');
    expect(keyInput.getAttribute('aria-describedby')).toBe(alert.id);
  });
});

describe('SettingsEditor unified PrivacyEditor save', () => {
  it('marks the global SaveBar dirty when privacy.md is edited and saves it', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/admin/settings') {
        return json({ settings: { title: 'Test' }, version: 's1' });
      }
      if (url === '/api/admin/privacy' && (!init?.method || init.method === 'GET')) {
        return json({
          body: 'Initial policy',
          enabled: true,
          facts: [],
          starter: '## Intro',
          version: 'p1',
        });
      }
      if (url === '/api/admin/privacy' && init?.method === 'PUT') {
        return json({ ok: true, version: 'p2' });
      }
      throw new Error(`Unexpected ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <NotificationProvider>
        <ConfirmProvider>
          <SettingsEditor />
        </ConfirmProvider>
      </NotificationProvider>,
    );

    const textarea = (await screen.findByLabelText(
      'Privacy policy (Markdown)',
    )) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Updated policy' } });

    const saveBtn = await screen.findByRole('button', { name: /Save changes/i });
    expect((saveBtn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(saveBtn);

    await waitFor(() => {
      const puts = fetchMock.mock.calls.filter(
        ([url, init]) => String(url) === '/api/admin/privacy' && init?.method === 'PUT',
      );
      expect(puts.length).toBe(1);
    });
  });
});
