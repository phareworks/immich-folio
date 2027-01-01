// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import type { PhotoItem } from '@/app/[...path]/PhotoGrid';
import { ProofUploadDrawer } from '../[token]/ProofUploadDrawer';
import { ProofClusterWorkspace } from '../[token]/ProofClusterWorkspace';

const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} />
  ),
}));

function makeFile(name: string): File {
  return new File(['photo-bytes'], name, { type: 'image/jpeg', lastModified: 1_700_000_000_000 });
}

function addFilesViaInput(files: File[]) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  expect(input).not.toBeNull();
  fireEvent.change(input, { target: { files } });
}

const TARGETS = [
  { id: 'target-ralf', label: 'Ralf' },
  { id: 'target-julia', label: 'Julia' },
];

beforeEach(() => {
  refreshMock.mockReset();
  window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia;
  window.history.replaceState(null, '', '/proof/test-token');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ProofUploadDrawer upload feedback', () => {
  it('shows active uploading status and per-file uploading state while in-flight', async () => {
    let resolveUpload!: (res: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveUpload = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ProofUploadDrawer
        open
        onClose={vi.fn()}
        token="test-token"
        uploadTargets={TARGETS}
        activeReviewer="Ralf"
        onUploadedAny={vi.fn()}
      />,
    );

    addFilesViaInput([makeFile('sunset.jpg')]);

    expect(await screen.findByText('Uploading… (0 of 1 done)')).toBeTruthy();
    const list = screen.getByRole('list');
    expect(within(list).getByText('sunset.jpg')).toBeTruthy();
    expect(
      within(list).getByText('Uploading…', { selector: '.proof-upload-item__badge' }),
    ).toBeTruthy();

    resolveUpload(
      new Response(JSON.stringify({ ok: true, id: 'asset-1', status: 'created' }), {
        status: 201,
      }),
    );

    expect(await screen.findByText('1 file uploaded')).toBeTruthy();
  });

  it('shows green success banner, per-file Uploaded badges, and primary Done button after completion', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ ok: true, id: 'asset-x', status: 'created' }), {
          status: 201,
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ProofUploadDrawer
        open
        onClose={vi.fn()}
        token="test-token"
        uploadTargets={TARGETS}
        activeReviewer="Ralf"
        onUploadedAny={vi.fn()}
      />,
    );

    addFilesViaInput([makeFile('one.jpg'), makeFile('two.jpg')]);

    const banner = await screen.findByRole('status');
    expect(banner.className).toContain('proof-upload-banner--success');
    expect(within(banner).getByText('2 files uploaded')).toBeTruthy();

    const list = screen.getByRole('list');
    expect(within(list).getAllByText('Uploaded')).toHaveLength(2);

    const doneBtn = screen.getByRole('button', { name: 'Done & refresh gallery' });
    expect(doneBtn.className).toContain('proof-upload-done-btn--primary');
  });

  it('shows duplicate-only banner and Already there badge when files already exist', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, id: 'asset-dup', status: 'duplicate' }), {
        status: 201,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ProofUploadDrawer
        open
        onClose={vi.fn()}
        token="test-token"
        uploadTargets={TARGETS}
        activeReviewer="Ralf"
        onUploadedAny={vi.fn()}
      />,
    );

    addFilesViaInput([makeFile('dup.jpg')]);

    const banner = await screen.findByRole('status');
    expect(within(banner).getByText('This file is already in the album')).toBeTruthy();

    const list = screen.getByRole('list');
    expect(within(list).getByText('Already there')).toBeTruthy();
  });

  it('shows partial failure with inline error and retries only failed files', async () => {
    let callCount = 0;
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      callCount += 1;
      const body = init?.body as FormData;
      const file = body.get('file') as File;
      if (file.name === 'bad.jpg' && callCount <= 2) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'Too large' }), { status: 413 }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, id: `id-${callCount}`, status: 'created' }), {
          status: 201,
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ProofUploadDrawer
        open
        onClose={vi.fn()}
        token="test-token"
        uploadTargets={TARGETS}
        activeReviewer="Ralf"
        onUploadedAny={vi.fn()}
      />,
    );

    addFilesViaInput([makeFile('good.jpg'), makeFile('bad.jpg')]);

    const banner = await screen.findByRole('status');
    expect(banner.className).toContain('proof-upload-banner--partial');
    expect(within(banner).getByText('1 uploaded, 1 failed')).toBeTruthy();

    const list = screen.getByRole('list');
    expect(within(list).getByText('Too large')).toBeTruthy();
    expect(within(list).getByText('Failed')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/upload-error'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Retry failed' }));

    await waitFor(() => {
      expect(screen.getByText('2 files uploaded')).toBeTruthy();
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('calls onUploadedAny with summary on close and resets queue on reopen', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, id: 'asset-1', status: 'created' }), {
        status: 201,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const onClose = vi.fn();
    const onUploadedAny = vi.fn();

    const { rerender } = render(
      <ProofUploadDrawer
        open
        onClose={onClose}
        token="test-token"
        uploadTargets={TARGETS}
        activeReviewer="Julia"
        onUploadedAny={onUploadedAny}
      />,
    );

    addFilesViaInput([makeFile('beach.jpg')]);
    await screen.findByText('1 file uploaded');

    fireEvent.click(screen.getByRole('button', { name: 'Done & refresh gallery' }));

    expect(onUploadedAny).toHaveBeenCalledWith({
      created: 1,
      duplicate: 0,
      targetLabel: 'Julia',
      needsRefresh: true,
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <ProofUploadDrawer
        open={false}
        onClose={onClose}
        token="test-token"
        uploadTargets={TARGETS}
        activeReviewer="Julia"
        onUploadedAny={onUploadedAny}
      />,
    );
    rerender(
      <ProofUploadDrawer
        open
        onClose={onClose}
        token="test-token"
        uploadTargets={TARGETS}
        activeReviewer="Julia"
        onUploadedAny={onUploadedAny}
      />,
    );

    expect(screen.queryByRole('list')).toBeNull();
  });

  it('triggers onBatchComplete immediately after batch finishes and skips duplicate refresh on close', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, id: 'asset-batch', status: 'created' }), {
        status: 201,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const onBatchComplete = vi.fn();
    const onUploadedAny = vi.fn();

    render(
      <ProofUploadDrawer
        open
        onClose={vi.fn()}
        token="test-token"
        uploadTargets={TARGETS}
        activeReviewer="Julia"
        onBatchComplete={onBatchComplete}
        onUploadedAny={onUploadedAny}
      />,
    );

    addFilesViaInput([makeFile('batch.jpg')]);
    await screen.findByText('1 file uploaded');

    expect(onBatchComplete).toHaveBeenCalledWith({
      created: 1,
      duplicate: 0,
      targetLabel: 'Julia',
      needsRefresh: false,
    });
    expect(onUploadedAny).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Done & refresh gallery' }));

    expect(onUploadedAny).toHaveBeenCalledWith({
      created: 1,
      duplicate: 0,
      targetLabel: 'Julia',
      needsRefresh: false,
    });
  });

  it('places dialog semantics on the sheet, omits aria-live on the queue list, and blocks accidental close while uploading', async () => {
    let resolveUpload!: (res: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveUpload = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const onClose = vi.fn();

    render(
      <ProofUploadDrawer
        open
        onClose={onClose}
        token="test-token"
        uploadTargets={TARGETS}
        activeReviewer="Ralf"
        onUploadedAny={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('proof-upload-sheet');
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    addFilesViaInput([makeFile('active.jpg')]);
    await screen.findByText('Uploading… (0 of 1 done)');

    expect(screen.getByRole('list').getAttribute('aria-live')).toBeNull();

    const closeBtns = screen.getAllByRole('button', { name: 'Close' });
    expect(closeBtns).toHaveLength(2);
    for (const btn of closeBtns) {
      expect((btn as HTMLButtonElement).disabled).toBe(true);
    }
    const backdrop = dialog.parentElement as HTMLElement;
    fireEvent.click(backdrop);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();

    resolveUpload(
      new Response(JSON.stringify({ ok: true, id: 'asset-active', status: 'created' }), {
        status: 201,
      }),
    );
    await screen.findByText('1 file uploaded');

    const doneBtn = screen.getByRole('button', { name: 'Done & refresh gallery' });
    expect((doneBtn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('retries automatically after HTTP 429 and sends uploaderName for open guest uploads', async () => {
    let calls = 0;
    const seenUploaderNames: (FormDataEntryValue | null)[] = [];
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      calls += 1;
      const body = init?.body as FormData;
      seenUploaderNames.push(body.get('uploaderName'));
      if (calls === 1) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'Too many concurrent uploads' }), {
            status: 429,
            headers: { 'Retry-After': '0' },
          }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, id: 'asset-retry', status: 'created' }), {
          status: 201,
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ProofUploadDrawer
        open
        onClose={vi.fn()}
        token="test-token"
        uploadTargets={[{ id: 'shared-inbox', label: 'Wedding Guests' }]}
        activeReviewer=""
        allowOpenGuests
        onUploadedAny={vi.fn()}
      />,
    );

    const nameInput = screen.getByLabelText('Your name (optional)');
    fireEvent.change(nameInput, { target: { value: 'Lisa & Tom' } });
    addFilesViaInput([makeFile('dancefloor.jpg')]);

    expect(await screen.findByText('1 file uploaded')).toBeTruthy();
    expect(calls).toBe(2);
    expect(seenUploaderNames).toEqual(['Lisa & Tom', 'Lisa & Tom']);
  });

  it('automatically retries transient iOS Load failed network drops and succeeds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let calls = 0;
    const fetchMock = vi.fn().mockImplementation(() => {
      calls += 1;
      if (calls === 1) {
        return Promise.reject(new TypeError('Load failed'));
      }
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, id: 'asset-ok', status: 'created' }), {
          status: 201,
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ProofUploadDrawer
        open
        onClose={vi.fn()}
        token="test-token"
        uploadTargets={TARGETS}
        activeReviewer="Ralf"
        onUploadedAny={vi.fn()}
      />,
    );

    addFilesViaInput([makeFile('IMG_5252.jpeg')]);
    await vi.advanceTimersByTimeAsync(2000);

    expect(await screen.findByText('1 file uploaded')).toBeTruthy();
    expect(calls).toBe(2);
    vi.useRealTimers();
  });

  it('shows friendly message after exhausting transient network retries and reports to upload-error', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const uploadCalls: string[] = [];
    const errorReports: Record<string, unknown>[] = [];
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/upload-error')) {
        errorReports.push(JSON.parse(String(init?.body ?? '{}')));
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      uploadCalls.push(url);
      return Promise.reject(new TypeError('Load failed'));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ProofUploadDrawer
        open
        onClose={vi.fn()}
        token="test-token"
        uploadTargets={TARGETS}
        activeReviewer="Ralf"
        onUploadedAny={vi.fn()}
      />,
    );

    addFilesViaInput([makeFile('IMG_5253.jpeg')]);
    await vi.advanceTimersByTimeAsync(15_000);

    expect(await screen.findByText('Connection interrupted — tap retry')).toBeTruthy();
    expect(screen.queryByText('Load failed')).toBeNull();
    expect(uploadCalls).toHaveLength(4);
    expect(errorReports).toHaveLength(1);
    expect(errorReports[0]).toMatchObject({
      fileName: 'IMG_5253.jpeg',
      statusCode: 0,
      attempts: 4,
    });
    vi.useRealTimers();
  });

  it('automatically retries HTTP 408 timeout responses and succeeds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let calls = 0;
    const fetchMock = vi.fn().mockImplementation(() => {
      calls += 1;
      if (calls === 1) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'Upload timed out.' }), { status: 408 }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, id: 'asset-408-ok', status: 'created' }), {
          status: 201,
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ProofUploadDrawer
        open
        onClose={vi.fn()}
        token="test-token"
        uploadTargets={TARGETS}
        activeReviewer="Ralf"
        onUploadedAny={vi.fn()}
      />,
    );

    addFilesViaInput([makeFile('IMG_408.jpeg')]);
    await vi.advanceTimersByTimeAsync(2000);

    expect(await screen.findByText('1 file uploaded')).toBeTruthy();
    expect(calls).toBe(2);
    vi.useRealTimers();
  });

  it('renders duplicate hint and recent uploaded thumbnails, revoking object URLs on close', async () => {
    const created: string[] = [];
    const revoked: string[] = [];
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((file: Blob) => {
      const url = `blob:test/${(file as File).name}`;
      created.push(url);
      return url;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revoked.push(url);
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: true, id: 'asset-thumb', status: 'created' }), {
          status: 201,
        }),
      ),
    );

    const onClose = vi.fn();
    render(
      <ProofUploadDrawer
        open
        onClose={onClose}
        token="test-token"
        uploadTargets={TARGETS}
        activeReviewer="Ralf"
        onUploadedAny={vi.fn()}
      />,
    );

    expect(
      screen.getByText('Photos selected twice are detected and skipped automatically.'),
    ).toBeTruthy();

    addFilesViaInput([makeFile('lighthouse.jpg')]);
    expect(await screen.findByText('Uploaded so far (1)')).toBeTruthy();
    expect(screen.getByAltText('lighthouse.jpg').getAttribute('src')).toBe(
      'blob:test/lighthouse.jpg',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Done & refresh gallery' }));
    expect(revoked).toEqual(created);
    expect(onClose).toHaveBeenCalledTimes(1);

    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  });
});

describe('ProofClusterWorkspace post-upload notice', () => {
  it('shows confirmation notice after closing upload drawer, refreshes router, and filters to contributor', async () => {
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/upload')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, id: 'asset-new', status: 'created' }), {
            status: 201,
          }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ unchanged: true, revision: 1 }), { status: 200 }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const images: PhotoItem[] = [
      {
        id: 'p1',
        type: 'image',
        thumbUrl: '/t/p1',
        previewUrl: '/p/p1',
        exifUrl: '/e/p1',
        aspectRatio: 1.5,
      },
      {
        id: 'p2',
        type: 'image',
        thumbUrl: '/t/p2',
        previewUrl: '/p/p2',
        exifUrl: '/e/p2',
        aspectRatio: 1.5,
        contributor: 'Julia',
      },
    ];

    render(
      <ProofClusterWorkspace
        albumName="Qatar 2025"
        images={images}
        clusters={[]}
        defaultToClusters={false}
        showClusteringControls={false}
        clientName="Ralf & Julia"
        validUntil={null}
        showExifPanel={false}
        proofSession={{
          token: 'test-token',
          selected: [],
          submitted: false,
          download: 'none',
          downloadsRemaining: null,
          useAtomic: true,
          collaborative: true,
          reviewers: ['Ralf', 'Julia'],
          activeReviewer: 'Julia',
          bookVotes: {},
          needsEdit: [],
          comments: {},
          revision: 1,
          uploadTargets: TARGETS,
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add your photos' }));
    addFilesViaInput([makeFile('mine.jpg')]);
    await screen.findByText('1 file uploaded');

    expect(refreshMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Done & refresh gallery' }));

    expect(refreshMock).toHaveBeenCalledTimes(1);
    const noticeText = await screen.findByText('1 file uploaded and added to the gallery.');
    expect(noticeText).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Show my uploads' }));

    const sourceGroup = screen.getByRole('group', { name: 'Filter by source' });
    const juliaBtn = within(sourceGroup).getByRole('button', { name: /Julia/ });
    expect(juliaBtn.getAttribute('aria-pressed')).toBe('true');
  });
});
