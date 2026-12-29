// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import ProofingView from '../ProofingView';
import MessagesView from '../MessagesView';
import { NotificationProvider } from '../Notifications';
import { ConfirmProvider } from '../ConfirmDialog';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ProofingView AlbumPicker & session editing', () => {
  it('uses AlbumPicker to create a link and patches expiry/downloads on an active session', async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        const body = init?.body ? JSON.parse(init.body as string) : undefined;
        calls.push({ url, method, body });

        if (url === '/api/admin/albums') {
          return new Response(
            JSON.stringify({
              albums: [
                {
                  id: 'alb-1',
                  albumName: 'Wedding Studio',
                  description: '',
                  thumbnailAssetId: null,
                  assetCount: 40,
                  isConfigured: false,
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url === '/api/admin/proofing' && method === 'GET') {
          return new Response(
            JSON.stringify({
              webhookConfigured: true,
              sessions: [
                {
                  id: 'sess-1',
                  clientName: 'Anna & Ben',
                  albumId: 'alb-1',
                  albumName: 'Wedding Studio',
                  albumAssetCount: 40,
                  selected: 0,
                  createdAt: '2026-10-01T10:00:00.000Z',
                  expiresOn: '2026-11-01',
                  submittedAt: null,
                  download: 'selection',
                  downloadLimit: 5,
                  downloadsUsed: 1,
                  state: 'open',
                  link: '/proof/tok-1',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url === '/api/admin/proofing/sess-1' && method === 'GET') {
          return new Response(JSON.stringify({ picks: [] }), { status: 200 });
        }
        if (url === '/api/admin/proofing/sess-1' && method === 'PATCH') {
          return new Response(JSON.stringify({ session: { id: 'sess-1' } }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    render(
      <NotificationProvider>
        <ConfirmProvider>
          <ProofingView />
        </ConfirmProvider>
      </NotificationProvider>,
    );

    const albumTrigger = await screen.findByRole('button', { name: /Choose an Immich album/i });
    await waitFor(() => expect((albumTrigger as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(albumTrigger);

    const picker = await screen.findByRole('dialog', { name: 'Select Album' });
    expect(picker).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Wedding Studio/ }));
    expect(screen.getByRole('button', { name: /Wedding Studio \(40\)/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Selection/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit settings' }));

    // Two inputs share the label text (CreateForm + edit form); pick the edit form one by id.
    const editExp = document.getElementById('proof-edit-expires-sess-1') as HTMLInputElement;
    fireEvent.change(editExp, { target: { value: '2026-12-31' } });
    fireEvent.change(document.getElementById('proof-edit-download-sess-1')!, {
      target: { value: 'album' },
    });
    fireEvent.change(document.getElementById('proof-edit-limit-sess-1')!, {
      target: { value: '12' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));

    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.url === '/api/admin/proofing/sess-1' &&
            c.method === 'PATCH' &&
            JSON.stringify(c.body) ===
              JSON.stringify({ expiresOn: '2026-12-31', download: 'album', downloadLimit: 12 }),
        ),
      ).toBe(true),
    );
  });

  it('uses searchable AlbumPicker for extra albums and supports single-link collect creation', async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        const body = init?.body ? JSON.parse(init.body as string) : undefined;
        calls.push({ url, method, body });

        if (url === '/api/admin/albums') {
          return new Response(
            JSON.stringify({
              albums: [
                {
                  id: '11111111-1111-4111-8111-111111111111',
                  albumName: 'Main Shoot',
                  description: '',
                  thumbnailAssetId: null,
                  assetCount: 20,
                  isConfigured: false,
                },
                {
                  id: '22222222-2222-4222-8222-222222222222',
                  albumName: 'Guests Inbox',
                  description: '',
                  thumbnailAssetId: null,
                  assetCount: 5,
                  isConfigured: false,
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url === '/api/admin/proofing' && method === 'GET') {
          return new Response(
            JSON.stringify({
              webhookConfigured: true,
              guestUploadsEnabled: true,
              uploadSharedAlbums: [
                {
                  shareId: 'share-dk',
                  albumId: '22222222-2222-4222-8222-222222222222',
                  albumName: 'DK 2026 Silvester',
                  expiresAt: null,
                },
              ],
              sessions: [],
            }),
            { status: 200 },
          );
        }
        if (url === '/api/admin/proofing/resolve-share' && method === 'POST') {
          return new Response(
            JSON.stringify({
              albumId: '22222222-2222-4222-8222-222222222222',
              albumName: 'DK 2026 Silvester',
              shareKey: 'SilvesterKey12345',
            }),
            { status: 200 },
          );
        }
        if (url === '/api/admin/proofing' && method === 'POST') {
          return new Response(JSON.stringify({ session: { id: 'sess-new' } }), { status: 201 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    render(
      <NotificationProvider>
        <ConfirmProvider>
          <ProofingView />
        </ConfirmProvider>
      </NotificationProvider>,
    );

    // Verify no native mega-<select> exists inside contributor albums editor.
    const extraBtn = await screen.findByRole('button', {
      name: /Or merge an existing Immich album/i,
    });
    expect(document.getElementById('proof-create-contrib-select')?.tagName).toBe('BUTTON');
    fireEvent.click(extraBtn);
    expect(await screen.findByRole('dialog', { name: /Select Albums/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    // Switch to Event / guest uploads (collect mode) and pick the detected upload album in one click.
    fireEvent.click(screen.getByRole('button', { name: 'Event / guest uploads' }));
    const detectedBtn = await screen.findByRole('button', { name: 'DK 2026 Silvester' });
    fireEvent.click(detectedBtn);

    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.url === '/api/admin/proofing/resolve-share' &&
            c.method === 'POST' &&
            JSON.stringify(c.body) === JSON.stringify({ shareId: 'share-dk' }),
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect((document.getElementById('proof-client') as HTMLInputElement).value).toBe(
        'DK 2026 Silvester',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create link' }));

    await waitFor(() => {
      const post = calls.find((c) => c.url === '/api/admin/proofing' && c.method === 'POST');
      expect(post?.body).toMatchObject({
        mode: 'collect',
        albumId: '22222222-2222-4222-8222-222222222222',
        clientName: 'DK 2026 Silvester',
        download: 'album',
        allowOpenGuests: true,
        allowSubmit: false,
        contributorAlbums: [
          {
            albumId: '22222222-2222-4222-8222-222222222222',
            shareKey: 'SilvesterKey12345',
          },
        ],
      });
    });
  });
});

describe('MessagesView unread filter, mark-all-read & copy-email', () => {
  it('filters unread messages while keeping opened message visible, copies email, and marks all read', async () => {
    const patchCalls: unknown[] = [];
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === '/api/admin/messages' && method === 'GET') {
          return new Response(
            JSON.stringify({
              enabled: true,
              notifyConfigured: true,
              retentionDays: 90,
              messages: [
                {
                  id: '1700000000002-aaaa1111',
                  name: 'Clara',
                  email: 'clara@example.com',
                  message: 'Booking inquiry',
                  receivedAt: '2026-10-10T10:00:00.000Z',
                  read: false,
                },
                {
                  id: '1700000000001-bbbb2222',
                  name: 'David',
                  email: 'david@example.com',
                  message: 'Old note',
                  receivedAt: '2026-10-09T10:00:00.000Z',
                  read: true,
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url === '/api/admin/messages' && method === 'PATCH') {
          patchCalls.push(JSON.parse(init!.body as string));
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    render(
      <NotificationProvider>
        <ConfirmProvider>
          <MessagesView />
        </ConfirmProvider>
      </NotificationProvider>,
    );

    await screen.findByText('Clara');
    expect(screen.getByText('David')).toBeTruthy();

    // Switch to Unread filter: David disappears, Clara remains.
    fireEvent.click(screen.getByRole('button', { name: 'Unread (1)' }));
    expect(screen.queryByText('David')).toBeNull();
    expect(screen.getByText('Clara')).toBeTruthy();

    // Opening Clara marks her read, yet keeps the expanded thread visible in Unread view.
    fireEvent.click(screen.getByRole('button', { name: /Clara/ }));
    await screen.findByRole('button', { name: 'Copy email' });
    expect(screen.getAllByText('Booking inquiry').length).toBe(2);

    // Copy email copies sender address.
    fireEvent.click(screen.getByRole('button', { name: 'Copy email' }));
    expect(writeText).toHaveBeenCalledWith('clara@example.com');

    // Mark unread again, then trigger Mark all read.
    fireEvent.click(screen.getByRole('button', { name: 'Mark unread' }));
    const markAllBtn = await screen.findByRole('button', { name: 'Mark all read' });
    fireEvent.click(markAllBtn);

    await waitFor(() => expect(patchCalls).toContainEqual({ all: true, read: true }));
  });
});
