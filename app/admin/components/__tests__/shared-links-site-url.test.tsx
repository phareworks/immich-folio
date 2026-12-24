// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProofingView from '../ProofingView';
import AlbumDrawer from '../page-builder/AlbumDrawer';
import { ConfirmProvider } from '../ConfirmDialog';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const session = {
  id: 's1',
  clientName: 'Anna',
  albumId: 'a1',
  albumName: 'Wedding',
  link: '/proof/tok-abc',
  createdAt: '2026-10-01T10:00:00.000Z',
  expiresOn: null,
  download: 'none',
  downloadLimit: null,
  downloadsUsed: 0,
  selected: 2,
  albumAssetCount: 10,
  submittedAt: null,
  state: 'open',
};

const setClipboard = (writeText: ReturnType<typeof vi.fn>) =>
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
});

describe('Admin copy links use configured siteUrl (#922)', () => {
  it('ProofingView copies session link using siteUrl when configured', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    setClipboard(writeText);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url === '/api/admin/albums') return json({ albums: [] });
        if (url === '/api/admin/proofing') {
          return json({
            sessions: [session],
            webhookConfigured: true,
            siteUrl: 'https://gallery.example.com/',
          });
        }
        return json({});
      }),
    );

    render(
      <ConfirmProvider>
        <ProofingView />
      </ConfirmProvider>,
    );

    const copyBtn = await screen.findByRole('button', { name: 'Copy link' });
    fireEvent.click(copyBtn);
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('https://gallery.example.com/proof/tok-abc'),
    );
  });

  it('ProofingView falls back to window.location.origin when siteUrl is null', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    setClipboard(writeText);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url === '/api/admin/albums') return json({ albums: [] });
        if (url === '/api/admin/proofing') {
          return json({
            sessions: [session],
            webhookConfigured: true,
            siteUrl: null,
          });
        }
        return json({});
      }),
    );

    render(
      <ConfirmProvider>
        <ProofingView />
      </ConfirmProvider>,
    );

    const copyBtn = await screen.findByRole('button', { name: 'Copy link' });
    fireEvent.click(copyBtn);
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/proof/tok-abc`),
    );
  });

  it('AlbumDrawer copies album link using siteUrl when configured', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    setClipboard(writeText);

    render(
      <AlbumDrawer
        album={{ id: 'alb-1' }}
        name="Summer"
        count={12}
        thumbnailId={null}
        siteUrl="https://gallery.example.com/photos/"
        onUpdate={vi.fn()}
        onRemove={vi.fn()}
        onClose={vi.fn()}
        onPickHero={vi.fn()}
        onEditOrder={vi.fn()}
        link={{ path: '/summer', slug: '', derived: 'summer', onChange: vi.fn() }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('https://gallery.example.com/photos/summer'),
    );
  });

  it('AlbumDrawer falls back to window.location.origin when siteUrl is absent', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    setClipboard(writeText);

    render(
      <AlbumDrawer
        album={{ id: 'alb-1' }}
        name="Summer"
        count={12}
        thumbnailId={null}
        onUpdate={vi.fn()}
        onRemove={vi.fn()}
        onClose={vi.fn()}
        onPickHero={vi.fn()}
        onEditOrder={vi.fn()}
        link={{ path: '/summer', slug: '', derived: 'summer', onChange: vi.fn() }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/summer`));
  });
});
