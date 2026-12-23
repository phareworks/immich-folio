// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import PagePanel, { type PagePanelSaveHandle } from '../components/page-builder/PagePanel';
import { ConfirmProvider } from '../components/ConfirmDialog';
import { NotificationProvider } from '../components/Notifications';
import { adminEn } from '@/lib/i18n/admin/en';

const routerPush = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush, replace: vi.fn(), refresh: vi.fn() }),
}));

const RAW_MD = `---
title: "Pricing"
description: "Wedding packages"
draft: false
---

Body copy.
`;

function mockFetchPage(rawMarkdown = RAW_MD, version = 'v1') {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            page: { slug: body.newSlug || 'pricing', rawMarkdown: body.rawMarkdown },
            version: 'v2',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (String(url).includes('/api/admin/pages/pricing')) {
        return new Response(JSON.stringify({ page: { slug: 'pricing', rawMarkdown }, version }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    }),
  );
}

function renderPanel(onDirtyStateChange?: (h: PagePanelSaveHandle | null) => void) {
  return render(
    <NotificationProvider>
      <ConfirmProvider>
        <PagePanel
          slug="pricing"
          inMenu
          onToggleMenu={vi.fn()}
          taken={{ subpages: [], albums: [], journal: [] }}
          otherPageSlugs={[]}
          onSaved={vi.fn()}
          onDeleted={vi.fn()}
          onDirtyStateChange={onDirtyStateChange}
        />
      </ConfirmProvider>
    </NotificationProvider>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  routerPush.mockReset();
  mockFetchPage();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PagePanel draft persistence & unified SaveBar handle (#930)', () => {
  it('persists unsaved metadata edits to sessionStorage and restores them with DraftNotice', async () => {
    const { unmount } = renderPanel();
    const titleInput = (await screen.findByLabelText('Title')) as HTMLInputElement;
    expect(titleInput.value).toBe('Pricing');

    fireEvent.change(titleInput, { target: { value: 'Updated Pricing' } });
    await waitFor(() => {
      expect(window.sessionStorage.getItem('folio_draft_page-meta-pricing')).toContain(
        'Updated Pricing',
      );
    });
    unmount();

    renderPanel();
    const restoredInput = (await screen.findByLabelText('Title')) as HTMLInputElement;
    expect(restoredInput.value).toBe('Updated Pricing');
    expect(
      screen.getByText(adminEn.shell.draft.restored(adminEn.shell.draft.subjects.page)),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: adminEn.shell.draft.discardChanges }));
    expect(restoredInput.value).toBe('Pricing');
    expect(window.sessionStorage.getItem('folio_draft_page-meta-pricing')).toBeNull();
  });

  it('never writes plaintext password into the sessionStorage draft', async () => {
    renderPanel();
    await screen.findByLabelText('Title');

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Secret Pricing' } });
    fireEvent.change(screen.getByLabelText('Page password'), {
      target: { value: 'super-secret-123' },
    });

    await waitFor(() => {
      const raw = window.sessionStorage.getItem('folio_draft_page-meta-pricing');
      expect(raw).toContain('Secret Pricing');
      expect(raw).not.toContain('super-secret-123');
      expect(raw).not.toContain('password');
    });
  });

  it('prompts via ConfirmDialog when clicking Edit content with unsaved changes', async () => {
    renderPanel();
    const titleInput = await screen.findByLabelText('Title');
    fireEvent.change(titleInput, { target: { value: 'Unsaved Title' } });

    const editLink = screen.getByRole('link', { name: adminEn.pages.pagePanel.editContent });
    fireEvent.click(editLink);

    expect(await screen.findByRole('alertdialog')).toBeTruthy();
    expect(routerPush).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: adminEn.shell.draft.discardChanges }));
    await waitFor(() => {
      expect(routerPush).toHaveBeenCalledWith('/admin/pages/edit/pricing');
    });
  });

  it('reports dirty state and saves through onDirtyStateChange handle', async () => {
    const holder: { current: PagePanelSaveHandle | null } = { current: null };
    const onDirtyStateChange = (h: PagePanelSaveHandle | null) => {
      holder.current = h;
    };
    renderPanel(onDirtyStateChange);
    const titleInput = await screen.findByLabelText('Title');
    expect(holder.current?.dirty).toBe(false);

    fireEvent.change(titleInput, { target: { value: 'Saved via Bar' } });
    await waitFor(() => {
      expect(holder.current?.dirty).toBe(true);
      expect(holder.current?.canSave).toBe(true);
    });

    const ok = await holder.current!.save();
    expect(ok).toBe(true);
    expect(window.sessionStorage.getItem('folio_draft_page-meta-pricing')).toBeNull();
  });
});
