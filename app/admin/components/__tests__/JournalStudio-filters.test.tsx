// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { JournalStudio } from '../journal/JournalStudio';
import { ConfirmProvider } from '../ConfirmDialog';
import { NotificationProvider } from '../Notifications';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/admin/journal');
});

const ENTRIES = [
  {
    slug: 'alps-hike',
    excerpt: 'Mountain ridges at dawn',
    readingTimeMinutes: 4,
    fallbackCoverAssetId: null,
    frontmatter: {
      title: 'Alps Hike',
      date: '2026-08-01',
      draft: false,
    },
  },
  {
    slug: 'studio-notes',
    excerpt: 'Work in progress',
    readingTimeMinutes: 2,
    fallbackCoverAssetId: null,
    frontmatter: {
      title: 'Studio Notes',
      date: '2026-09-12',
      draft: true,
    },
  },
];

function stubEntries(entries = ENTRIES) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request) => {
      if (String(input) === '/api/admin/journal') {
        return new Response(JSON.stringify({ entries }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${String(input)}`);
    }),
  );
}

describe('JournalStudio search, status filter, draft guard & ?new=1', () => {
  it('opens the create modal on initialCreate and drops ?new=1 via replaceState', async () => {
    window.history.replaceState(null, '', '/admin/journal?new=1');
    stubEntries([]);
    render(
      <NotificationProvider>
        <ConfirmProvider>
          <JournalStudio initialCreate />
        </ConfirmProvider>
      </NotificationProvider>,
    );

    expect(await screen.findByRole('dialog', { name: 'Create New Journal Entry' })).toBeTruthy();
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('filters entries by status and search query and disables live link on drafts', async () => {
    stubEntries();
    render(
      <NotificationProvider>
        <ConfirmProvider>
          <JournalStudio />
        </ConfirmProvider>
      </NotificationProvider>,
    );

    await screen.findByText('Alps Hike');
    expect(screen.getByText('Studio Notes')).toBeTruthy();

    // Draft card live button is disabled while published card keeps an anchor link.
    const disabledDraftBtn = screen.getByRole('button', {
      name: 'Publish this entry first to open its live page',
    }) as HTMLButtonElement;
    expect(disabledDraftBtn.disabled).toBe(true);
    expect(screen.getByTitle('View live page').getAttribute('href')).toBe('/journal/alps-hike');

    fireEvent.click(screen.getByRole('button', { name: 'Drafts (1)' }));
    expect(screen.queryByText('Alps Hike')).toBeNull();
    expect(screen.getByText('Studio Notes')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'All (2)' }));
    fireEvent.change(screen.getByLabelText('Search journal entries'), {
      target: { value: 'dawn' },
    });
    expect(screen.getByText('Alps Hike')).toBeTruthy();
    expect(screen.queryByText('Studio Notes')).toBeNull();

    fireEvent.change(screen.getByLabelText('Search journal entries'), {
      target: { value: 'nonexistent-query' },
    });
    expect(screen.getByText('No journal entries match your current filter.')).toBeTruthy();
    const clearButtons = screen.getAllByRole('button', { name: 'Clear filters' });
    fireEvent.click(clearButtons[clearButtons.length - 1]);
    expect(screen.getByText('Studio Notes')).toBeTruthy();
  });
});
