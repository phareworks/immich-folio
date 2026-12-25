// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import { ProofingProvider, useProofing, type ProofSessionInit } from '../ProofingContext';
import { ProofSessionControls } from '../ProofSessionControls';

/**
 * The review dialog of a client proofing link. The selection ZIP is built from
 * what the server has saved, so it must not be offered while a heart is still
 * waiting out the autosave debounce; failed saves expose a retry control; and
 * download counts come from the server instead of optimistic decrements (#932).
 */

const TOKEN = 'k'.repeat(32);

function Heart() {
  const p = useProofing()!;
  return <button onClick={() => p.toggleFavorite('t1')}>heart t1</button>;
}

function renderControls(overrides: Partial<ProofSessionInit> = {}) {
  return render(
    <ProofingProvider
      albumTokens={['t1', 't2', 't3']}
      albumName="Wedding"
      session={{
        token: TOKEN,
        selected: ['t3'],
        submitted: false,
        download: 'album',
        downloadsRemaining: null,
        ...overrides,
      }}
    >
      <Heart />
      <ProofSessionControls />
    </ProofingProvider>,
  );
}

const selectionLink = () => screen.queryByText('Download selection (.zip)');

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('ProofSessionControls', () => {
  it('offers the selection ZIP when nothing is waiting to be saved', () => {
    renderControls();
    fireEvent.click(screen.getByText('Review & submit'));
    expect(selectionLink()).not.toBeNull();
  });

  it('withholds the selection ZIP with an explanation while a heart waits out autosave', async () => {
    renderControls();
    // A first save, so the state reads 'saved' rather than 'idle'.
    fireEvent.click(screen.getByText('heart t1'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Another heart, and the dialog opened before its save is sent.
    fireEvent.click(screen.getByText('heart t1'));
    fireEvent.click(screen.getByText('Review & submit'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(selectionLink()).toBeNull();
    expect(screen.getByText('Saving selection before download…')).toBeTruthy();

    // Once the save lands the link comes back, now for the saved selection.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(selectionLink()).not.toBeNull();
    expect(screen.queryByText('Saving selection before download…')).toBeNull();
  });

  it('shows a retry button when saving fails and retries PUT /selection', async () => {
    let shouldFail = true;
    fetchMock.mockImplementation(async () =>
      shouldFail ? new Response('{}', { status: 500 }) : new Response('{}', { status: 200 }),
    );
    renderControls();
    fireEvent.click(screen.getByText('heart t1'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(screen.getByRole('button', { name: 'Retry save' })).toBeTruthy();
    fireEvent.click(screen.getByText('Review & submit'));
    const retryButtons = screen.getAllByRole('button', { name: 'Retry save' });
    expect(retryButtons.length).toBeGreaterThanOrEqual(2);

    shouldFail = false;
    await act(async () => {
      fireEvent.click(retryButtons[retryButtons.length - 1]);
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Retry save' })).toBeNull();
    expect(selectionLink()).not.toBeNull();
  });

  it('enters preparing state and refreshes downloadsRemaining from the server instead of decrementing optimistically', async () => {
    let serverRemaining = 2;
    fetchMock.mockImplementation(async (input: string | URL | Request) => {
      if (String(input).endsWith('/status')) {
        return new Response(
          JSON.stringify({ submitted: false, downloadsRemaining: serverRemaining }),
          {
            status: 200,
          },
        );
      }
      return new Response('{}', { status: 200 });
    });

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderControls({ downloadsRemaining: 2 });
    fireEvent.click(screen.getByText('Review & submit'));
    expect(screen.getByText('2 downloads left')).toBeTruthy();

    const downloadBtn = screen.getByRole('button', { name: 'Download all photos (.zip)' });
    fireEvent.click(downloadBtn);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    // Preparing state disables both buttons and does NOT decrement before server confirms.
    expect((downloadBtn as HTMLButtonElement).disabled).toBe(true);
    expect(downloadBtn.textContent).toBe('Preparing ZIP…');
    expect(screen.getByText('2 downloads left')).toBeTruthy();

    // Server confirms 1 download left.
    serverRemaining = 1;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    expect(screen.getByText('1 download left')).toBeTruthy();

    // Cooldown ends and button re-enables; if server stays at 1, UI stays at 1.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3500);
    });
    expect((downloadBtn as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText('1 download left')).toBeTruthy();
    clickSpy.mockRestore();
  });

  it('warns in the submit modal when a collaborative reviewer has not voted yet', () => {
    renderControls({
      collaborative: true,
      reviewers: ['Anna', 'Ben'],
      activeReviewer: 'Anna',
      bookVotes: { t3: ['Anna'] },
    });
    fireEvent.click(screen.getByText('Review & submit'));
    expect(screen.getByText('Anna: 1 · Ben: 0')).toBeTruthy();
    expect(
      screen.getByText(
        'Ben has not picked any photos yet — submitting locks the gallery for everyone.',
      ),
    ).toBeTruthy();
  });

  it('hides the submit button when allowSubmit is false', () => {
    renderControls({ allowSubmit: false, download: 'none' });
    expect(screen.queryByText('Review & submit')).toBeNull();
  });
});
