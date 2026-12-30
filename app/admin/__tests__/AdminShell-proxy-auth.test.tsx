// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import AdminShell from '../AdminShell';
import { SESSION_EXPIRED_EVENT } from '../components/sessionExpiry';

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AdminShell reverse-proxy auth states', () => {
  it('renders the dashboard directly without a password prompt when authenticated via proxy', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/admin/auth') {
          return new Response(
            JSON.stringify({
              authenticated: true,
              enabled: true,
              proxyAuth: true,
              authMethod: 'proxy',
              proxyUser: 'alice@example.com',
              passwordEnabled: false,
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ messages: [] }), { status: 200 });
      }),
    );

    render(
      <AdminShell>
        <div>Dashboard Content</div>
      </AdminShell>,
    );

    await waitFor(() => expect(screen.getByText('Dashboard Content')).toBeTruthy());
    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    expect(screen.getByText('alice@example.com')).toBeTruthy();

    fireEvent(window, new Event(SESSION_EXPIRED_EVENT));
    expect(screen.getByText('Admin Access Required')).toBeTruthy();
    expect(screen.queryByLabelText('Password')).toBeNull();
  });

  it('shows a clear unauthorized message instead of password login when proxy-only auth has no header', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              authenticated: false,
              enabled: true,
              proxyAuth: true,
              passwordEnabled: false,
            }),
            { status: 200 },
          ),
      ),
    );

    render(
      <AdminShell>
        <div>Dashboard Content</div>
      </AdminShell>,
    );

    await waitFor(() => expect(screen.getByText('Admin Access Required')).toBeTruthy());
    expect(screen.getByText(/Authentication is managed by your reverse proxy/)).toBeTruthy();
    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(screen.queryByText(/not enabled/i)).toBeNull();
  });
});
