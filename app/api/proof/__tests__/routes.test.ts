import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';

/**
 * The public proofing routes against a real session store in a temp dir. Immich,
 * the asset tokens, the ZIP stream and the webhook are mocked; what is under
 * test is the authorisation: which token may change what, and when.
 */

vi.mock('@/lib/config', () => ({
  getConfig: vi.fn(() => ({
    siteUrl: null,
    proofing: { enabled: true, allowMailto: true, allowGuestUploads: true },
  })),
  getConfigOrNull: vi.fn(() => null),
}));
vi.mock('@/lib/tokens', () => ({
  decodeAssetId: vi.fn((token: string) => (token.startsWith('tok-') ? token.slice(4) : null)),
  encodeAssetId: vi.fn((id: string) => `tok-${id}`),
}));
vi.mock('@/lib/immich', () => {
  const getProofingAlbum = vi.fn();
  return {
    immich: {
      getProofingAlbum,
      invalidateProofingAlbum: vi.fn(),
      getProofingSessionAlbum: vi.fn(async (session: { albumId: string }) => {
        const album = await getProofingAlbum(session.albumId);
        return album ? { album, sourceByAssetId: new Map() } : null;
      }),
    },
    ImmichUnavailableError: class ImmichUnavailableError extends Error {},
  };
});
vi.mock('@/lib/proofUpload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/proofUpload')>()),
  uploadFileViaShareLink: vi.fn(),
}));
vi.mock('@/lib/publishedAssets', () => ({
  markPublishedAsset: vi.fn(),
}));
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: vi.fn(() => ({ success: true, resetAt: 0 })),
  peekRateLimit: vi.fn(() => ({ success: true, resetAt: 0 })),
  getClientIp: vi.fn(() => '127.0.0.1'),
  retryAfterSeconds: vi.fn(() => 60),
}));
vi.mock('@/lib/auth', () => ({
  siteLockResponse: vi.fn(() => null),
  getProofReviewerFromRequest: vi.fn(
    (session: { clientName: string; reviewers?: string[] }, req: Request) => {
      const cookie = req.headers.get('cookie') ?? '';
      const m = /test_reviewer=([^;]+)/.exec(cookie);
      if (m) return decodeURIComponent(m[1]);
      return session.reviewers?.length ? null : session.clientName;
    },
  ),
  authenticateProofReviewer: vi.fn(
    async (
      session: { clientName: string; reviewers?: string[]; passwordHash?: string },
      reviewer?: string,
      password?: string,
    ) => {
      if (session.passwordHash && password !== '1234') return null;
      if (session.reviewers?.length) {
        if (!reviewer || !session.reviewers.includes(reviewer)) return null;
        return { cookie: `test_reviewer=${encodeURIComponent(reviewer)}; HttpOnly`, reviewer };
      }
      return {
        cookie: `test_reviewer=${encodeURIComponent(session.clientName)}; HttpOnly`,
        reviewer: session.clientName,
      };
    },
  ),
  clearProofReviewerCookie: vi.fn(() => 'test_reviewer=; Max-Age=0; HttpOnly'),
  isHttpsRequest: vi.fn(() => true),
}));
vi.mock('@/lib/proofWebhook', () => ({ notifySubmitted: vi.fn(async () => {}) }));
vi.mock('@/lib/zipArchive', () => ({
  withArchiveSlot: vi.fn(
    (
      _req: unknown,
      handler: (stream: (name: string, assets: { id: string }[]) => Response) => unknown,
    ) => handler((name, assets) => Response.json({ name, ids: assets.map((a) => a.id) })),
  ),
  refusal: vi.fn((_req: unknown, status: number, reason: string) =>
    Response.json({ reason }, { status }),
  ),
}));

import { PUT } from '../[token]/selection/route';
import { POST } from '../[token]/submit/route';
import { GET, POST as archivePost } from '../[token]/archive/route';
import { POST as authPost, DELETE as authDelete } from '../[token]/auth/route';
import { PATCH as assetPatch } from '../[token]/asset/route';
import { GET as stateGet } from '../[token]/state/route';
import { POST as uploadPost } from '../[token]/upload/route';
import { POST as uploadErrorPost } from '../[token]/upload-error/route';
import { immich } from '@/lib/immich';
import { getConfig } from '@/lib/config';
import { ProofUploadError, uploadFileViaShareLink } from '@/lib/proofUpload';
import { clearProofUploadLog, getProofUploadLogSnapshot } from '@/lib/proofUploadLog';
import { markPublishedAsset } from '@/lib/publishedAssets';
import { notifySubmitted } from '@/lib/proofWebhook';
import { siteLockResponse } from '@/lib/auth';
import { peekRateLimit } from '@/lib/rate-limit';
import { createSession, getSessionById, sessionInputSchema } from '@/lib/proofSessions';

const mockConfig = getConfig as unknown as ReturnType<typeof vi.fn>;
const mockAlbum = immich.getProofingAlbum as unknown as ReturnType<typeof vi.fn>;
const mockInvalidateAlbum = immich.invalidateProofingAlbum as unknown as ReturnType<typeof vi.fn>;
const mockUploadViaShare = uploadFileViaShareLink as unknown as ReturnType<typeof vi.fn>;
const mockMarkPublished = markPublishedAsset as unknown as ReturnType<typeof vi.fn>;
const mockNotify = notifySubmitted as unknown as ReturnType<typeof vi.fn>;
const mockLock = siteLockResponse as unknown as ReturnType<typeof vi.fn>;

const ALBUM_ID = '11111111-1111-1111-1111-111111111111';
const ALBUM = {
  id: ALBUM_ID,
  albumName: 'Wedding',
  assets: [
    { id: 'a1', type: 'IMAGE', originalFileName: 'a1.jpg' },
    { id: 'a2', type: 'IMAGE', originalFileName: 'a2.jpg' },
    { id: 'a3', type: 'VIDEO', originalFileName: 'a3.mp4' },
  ],
};

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-proof-routes-'));
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
  mockAlbum.mockResolvedValue(structuredClone(ALBUM));
  mockConfig.mockReturnValue({
    siteUrl: null,
    proofing: { enabled: true, allowMailto: true, allowGuestUploads: true },
  });
  mockUploadViaShare.mockReset();
  mockNotify.mockClear();
  mockLock.mockReturnValue(null);
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function session(overrides: Record<string, unknown> = {}) {
  return createSession(
    sessionInputSchema.parse({ clientName: 'Anna', albumId: ALBUM_ID, ...overrides }),
  );
}

const ctx = (token: string) => ({ params: Promise.resolve({ token }) });

function put(token: string, assets: unknown) {
  return PUT(
    new NextRequest(`https://folio.example/api/proof/${token}/selection`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ assets }),
    }),
    ctx(token),
  );
}

const submit = (token: string) =>
  POST(
    new NextRequest(`https://folio.example/api/proof/${token}/submit`, { method: 'POST' }),
    ctx(token),
  );

const archive = (token: string, scope = 'selection') =>
  GET(
    new NextRequest(`https://folio.example/api/proof/${token}/archive?scope=${scope}`),
    ctx(token),
  );

const archiveSelectionPost = (token: string, body: string, contentType = 'application/json') =>
  archivePost(
    new NextRequest(`https://folio.example/api/proof/${token}/archive`, {
      method: 'POST',
      headers: { 'content-type': contentType },
      body,
    }),
    ctx(token),
  );

describe('PUT selection', () => {
  it('saves the selection in album order', async () => {
    const s = await session();
    const res = await put(s.token, ['tok-a3', 'tok-a1']);
    expect(res.status).toBe(200);
    expect((await getSessionById(s.id))?.selection).toEqual(['a1', 'a3']);
    // The album comes from the session, not from the request.
    expect(mockAlbum).toHaveBeenCalledWith(ALBUM_ID);
  });

  it('refuses an asset from another album', async () => {
    const s = await session();
    expect((await put(s.token, ['tok-a1', 'tok-elsewhere'])).status).toBe(400);
    expect((await put(s.token, ['garbage'])).status).toBe(400);
    expect((await put(s.token, 'tok-a1')).status).toBe(400);
    expect((await getSessionById(s.id))?.selection).toEqual([]);
  });

  it('answers 404 for an unknown or expired link', async () => {
    expect((await put('x'.repeat(32), ['tok-a1'])).status).toBe(404);
    const expired = await session({ expiresOn: '2000-01-01' });
    expect((await put(expired.token, ['tok-a1'])).status).toBe(404);
  });

  it('answers 409 once submitted', async () => {
    const s = await session();
    await put(s.token, ['tok-a1']);
    await submit(s.token);
    expect((await put(s.token, ['tok-a2'])).status).toBe(409);
  });

  it('keeps the site password in charge', async () => {
    const s = await session();
    mockLock.mockReturnValue(Response.json({ error: 'locked' }, { status: 401 }));
    expect((await put(s.token, ['tok-a1'])).status).toBe(401);
  });

  it('POST archive streams a custom subset on album-download links and rejects invalid tokens', async () => {
    const selectionOnly = await session({ download: 'selection' });
    expect(
      (await archiveSelectionPost(selectionOnly.token, JSON.stringify({ assets: ['tok-a1'] })))
        .status,
    ).toBe(404);

    const albumSession = await session({ download: 'album', downloadLimit: 2 });
    const badRes = await archiveSelectionPost(
      albumSession.token,
      JSON.stringify({ assets: ['tok-a1', 'tok-elsewhere'] }),
    );
    expect(badRes.status).toBe(404);
    expect((await getSessionById(albumSession.id))?.downloadsUsed).toBe(0);

    const okForm = await archiveSelectionPost(
      albumSession.token,
      'assets=tok-a2&assets=tok-a1&assets=tok-a2',
      'application/x-www-form-urlencoded',
    );
    expect(okForm.status).toBe(200);
    expect((await getSessionById(albumSession.id))?.downloadsUsed).toBe(1);
  });
});

describe('POST submit', () => {
  it('refuses an empty selection', async () => {
    const s = await session();
    expect((await submit(s.token)).status).toBe(400);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it('locks the selection and notifies once', async () => {
    const s = await session();
    await put(s.token, ['tok-a2']);
    expect((await submit(s.token)).status).toBe(200);
    expect((await submit(s.token)).status).toBe(200);
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect((await getSessionById(s.id))?.submittedAt).toBeTruthy();
  });
});

describe('GET archive', () => {
  it('refuses when the link offers no downloads', async () => {
    const s = await session();
    await put(s.token, ['tok-a1']);
    expect((await archive(s.token)).status).toBe(404);
  });

  it('streams only the saved selection', async () => {
    const s = await session({ download: 'selection' });
    await put(s.token, ['tok-a2']);
    const res = await archive(s.token);
    expect(await res.json()).toEqual({ name: 'Wedding', ids: ['a2'] });
  });

  it('allows the whole album only when the link says so', async () => {
    const selectionOnly = await session({ download: 'selection' });
    expect((await archive(selectionOnly.token, 'album')).status).toBe(404);

    const whole = await session({ download: 'album' });
    const res = await archive(whole.token, 'album');
    expect((await res.json()).ids).toEqual(['a1', 'a2', 'a3']);
  });

  it('stops at the download limit', async () => {
    const s = await session({ download: 'album', downloadLimit: 1 });
    expect((await archive(s.token, 'album')).status).toBe(200);
    const refused = await archive(s.token, 'album');
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ reason: 'limitReached' });
  });
});

describe('collaborative auth, asset PATCH & state polling', () => {
  it('requires reviewer auth on collaborative sessions and issues cookie via POST /auth', async () => {
    const s = await session({ reviewers: ['Anna', 'Ben'], password: '1234' });

    const unauth = await assetPatch(
      new NextRequest(`https://folio.example/api/proof/${s.token}/asset`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op: 'toggleBookVote', assetToken: 'tok-a1' }),
      }),
      ctx(s.token),
    );
    expect(unauth.status).toBe(401);

    const badAuth = await authPost(
      new NextRequest(`https://folio.example/api/proof/${s.token}/auth`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reviewer: 'Anna', password: 'wrong' }),
      }),
      ctx(s.token),
    );
    expect(badAuth.status).toBe(401);

    const okAuth = await authPost(
      new NextRequest(`https://folio.example/api/proof/${s.token}/auth`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reviewer: 'Anna', password: '1234' }),
      }),
      ctx(s.token),
    );
    expect(okAuth.status).toBe(200);
    expect(okAuth.headers.get('set-cookie')).toContain('test_reviewer=Anna');

    const delAuth = await authDelete(
      new NextRequest(`https://folio.example/api/proof/${s.token}/auth`, { method: 'DELETE' }),
      ctx(s.token),
    );
    expect(delAuth.status).toBe(200);
    expect(delAuth.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('attributes votes/comments from cookie, toggles needsEdit, and supports state polling', async () => {
    const s = await session({ reviewers: ['Anna', 'Ben'] });

    const voteRes = await assetPatch(
      new NextRequest(`https://folio.example/api/proof/${s.token}/asset`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: 'test_reviewer=Anna' },
        body: JSON.stringify({ op: 'toggleBookVote', assetToken: 'tok-a1' }),
      }),
      ctx(s.token),
    );
    expect(voteRes.status).toBe(200);
    const voteData = await voteRes.json();
    expect(voteData.bookVotes).toEqual(['Anna']);

    const editRes = await assetPatch(
      new NextRequest(`https://folio.example/api/proof/${s.token}/asset`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: 'test_reviewer=Ben' },
        body: JSON.stringify({ op: 'toggleNeedsEdit', assetToken: 'tok-a1', value: true }),
      }),
      ctx(s.token),
    );
    expect(editRes.status).toBe(200);
    expect((await editRes.json()).needsEdit).toBe(true);

    const commentRes = await assetPatch(
      new NextRequest(`https://folio.example/api/proof/${s.token}/asset`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: 'test_reviewer=Ben' },
        body: JSON.stringify({ op: 'addComment', assetToken: 'tok-a1', text: 'Crop tighter' }),
      }),
      ctx(s.token),
    );
    expect(commentRes.status).toBe(200);
    const commentJson = await commentRes.json();
    expect(commentJson.comments[0]).toMatchObject({ author: 'Ben', text: 'Crop tighter' });

    const sameState = await stateGet(
      new NextRequest(
        `https://folio.example/api/proof/${s.token}/state?since=${commentJson.revision}`,
        {
          headers: { cookie: 'test_reviewer=Anna' },
        },
      ),
      ctx(s.token),
    );
    expect(await sameState.json()).toEqual({ unchanged: true, revision: commentJson.revision });

    const fullState = await stateGet(
      new NextRequest(`https://folio.example/api/proof/${s.token}/state?since=0`, {
        headers: { cookie: 'test_reviewer=Anna' },
      }),
      ctx(s.token),
    );
    const full = await fullState.json();
    expect(full.unchanged).toBe(false);
    expect(full.reviewer).toBe('Anna');
    expect(full.bookVotes['tok-a1']).toEqual(['Anna']);
    expect(full.needsEdit).toEqual(['tok-a1']);
  });
});

describe('POST upload', () => {
  const INBOX_ALBUM_ID = '22222222-2222-4222-8222-222222222222';
  const UPLOADED_ASSET_ID = '33333333-3333-4333-8333-333333333333';

  function uploadRequest(token: string, cookie?: string) {
    const form = new FormData();
    form.set('file', new File([new Uint8Array([1, 2, 3])], 'julia.jpg', { type: 'image/jpeg' }));
    form.set('targetId', `tok-${INBOX_ALBUM_ID}`);
    return new NextRequest(`https://folio.example/api/proof/${token}/upload`, {
      method: 'POST',
      headers: cookie ? { cookie } : undefined,
      body: form,
    });
  }

  it('rejects uploads when no upload targets are configured (403)', async () => {
    const s = await session();
    const res = await uploadPost(uploadRequest(s.token), ctx(s.token));
    expect(res.status).toBe(403);
  });

  it('proxies uploads to contributor inbox album and invalidates caches (201)', async () => {
    mockUploadViaShare.mockResolvedValueOnce({ assetId: UPLOADED_ASSET_ID, status: 'created' });
    const s = await session({
      reviewers: ['Ralf', 'Julia'],
      contributorAlbums: [
        {
          albumId: INBOX_ALBUM_ID,
          label: 'Julia',
          shareKey: 'JuliaShareKey123',
        },
      ],
    });

    const res = await uploadPost(uploadRequest(s.token, 'test_reviewer=Julia'), ctx(s.token));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toEqual({
      ok: true,
      id: `tok-${UPLOADED_ASSET_ID}`,
      status: 'created',
    });
    expect(mockInvalidateAlbum).toHaveBeenCalledWith(INBOX_ALBUM_ID);
    expect(mockMarkPublished).toHaveBeenCalledWith(UPLOADED_ASSET_ID);
  });

  it('rejects uploads after session submission (409)', async () => {
    const s = await session({
      contributorAlbums: [
        {
          albumId: INBOX_ALBUM_ID,
          label: 'Julia',
          shareKey: 'JuliaShareKey123',
        },
      ],
    });
    await put(s.token, ['tok-a1']);
    await submit(s.token);

    const res = await uploadPost(uploadRequest(s.token), ctx(s.token));
    expect(res.status).toBe(409);
  });

  it('blocks uploads and hides uploadTargets when guest uploads are disabled in settings (403)', async () => {
    mockConfig.mockReturnValue({
      siteUrl: null,
      proofing: { enabled: true, allowMailto: true, allowGuestUploads: false },
    });
    const s = await session({
      contributorAlbums: [
        {
          albumId: INBOX_ALBUM_ID,
          label: 'Julia',
          shareKey: 'JuliaShareKey123',
        },
      ],
    });

    const uploadRes = await uploadPost(uploadRequest(s.token), ctx(s.token));
    expect(uploadRes.status).toBe(403);
    expect(mockUploadViaShare).not.toHaveBeenCalled();

    const stateRes = await stateGet(
      new NextRequest(`https://folio.example/api/proof/${s.token}/state`),
      ctx(s.token),
    );
    expect(stateRes.status).toBe(200);
    const stateJson = await stateRes.json();
    expect(stateJson.unchanged).toBe(false);
    expect(stateJson.uploadTargets).toEqual([]);
  });

  it('rejects oversized uploads with 413 based on Content-Length before reading body', async () => {
    const s = await session({
      contributorAlbums: [
        {
          albumId: INBOX_ALBUM_ID,
          label: 'Julia',
          shareKey: 'JuliaShareKey123',
        },
      ],
    });
    const req = new NextRequest(`https://folio.example/api/proof/${s.token}/upload`, {
      method: 'POST',
      headers: {
        'content-type': 'multipart/form-data; boundary=---test',
        'content-length': String(101 * 1024 * 1024),
      },
    });
    const res = await uploadPost(req, ctx(s.token));
    expect(res.status).toBe(413);
    expect(mockUploadViaShare).not.toHaveBeenCalled();
  });

  it('rejects chunked oversized upload bodies with 413 without buffering unbounded data', async () => {
    const s = await session({
      contributorAlbums: [
        {
          albumId: INBOX_ALBUM_ID,
          label: 'Julia',
          shareKey: 'JuliaShareKey123',
        },
      ],
    });
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= 102) {
          controller.close();
          return;
        }
        sent += 1;
        controller.enqueue(chunk);
      },
    });
    const req = new NextRequest(`https://folio.example/api/proof/${s.token}/upload`, {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=---test' },
      body: stream,
      duplex: 'half',
    });
    const res = await uploadPost(req, ctx(s.token));
    expect(res.status).toBe(413);
    expect(mockUploadViaShare).not.toHaveBeenCalled();
  });

  it('returns unchanged: true from /state without loading the Immich album', async () => {
    const s = await session();
    mockAlbum.mockClear();

    const stateRes = await stateGet(
      new NextRequest(`https://folio.example/api/proof/${s.token}/state?since=99`),
      ctx(s.token),
    );
    expect(stateRes.status).toBe(200);
    expect(await stateRes.json()).toMatchObject({ unchanged: true });
    expect(mockAlbum).not.toHaveBeenCalled();
  });

  it('rejects /submit with 403 when allowSubmit is false', async () => {
    const s = await session({ allowSubmit: false });
    const res = await POST(
      new NextRequest(`https://folio.example/api/proof/${s.token}/submit`, { method: 'POST' }),
      ctx(s.token),
    );
    expect(res.status).toBe(403);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it('records uploaderName in session.uploadedBy on successful guest upload', async () => {
    clearProofUploadLog();
    const s = await session({
      allowOpenGuests: true,
      contributorAlbums: [
        {
          albumId: INBOX_ALBUM_ID,
          label: 'Wedding Guests',
          shareKey: 'GuestShareKey123',
        },
      ],
    });
    mockUploadViaShare.mockResolvedValueOnce({ assetId: 'asset-guest-1', status: 'created' });

    const form = new FormData();
    form.set('file', new File(['img'], 'toast.jpg', { type: 'image/jpeg' }));
    form.set('uploaderName', 'Lisa & Tom');
    const req = new NextRequest(`https://folio.example/api/proof/${s.token}/upload`, {
      method: 'POST',
      body: form,
    });
    const res = await uploadPost(req, ctx(s.token));
    expect(res.status).toBe(201);
    const updated = await getSessionById(s.id);
    expect(updated?.uploadedBy?.['asset-guest-1']).toBe('Lisa & Tom');
    expect(getProofUploadLogSnapshot().counts.succeeded).toBe(1);
  });

  it('logs ProofUploadError details and unexpected server errors in proofUploadLog', async () => {
    clearProofUploadLog();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const s = await session({
      allowOpenGuests: true,
      contributorAlbums: [
        {
          albumId: INBOX_ALBUM_ID,
          label: 'Wedding Guests',
          shareKey: 'GuestShareKey123',
        },
      ],
    });

    mockUploadViaShare.mockRejectedValueOnce(
      new ProofUploadError(403, 'Could not link uploaded photo to contributor album (HTTP 403).', {
        stage: 'immich-link',
        upstreamStatus: 403,
        upstreamDetail: 'Forbidden',
      }),
    );
    const form1 = new FormData();
    form1.set('file', new File(['img'], 'sixth.heic', { type: 'image/heic' }));
    const res1 = await uploadPost(
      new NextRequest(`https://folio.example/api/proof/${s.token}/upload`, {
        method: 'POST',
        body: form1,
      }),
      ctx(s.token),
    );
    expect(res1.status).toBe(403);

    mockUploadViaShare.mockRejectedValueOnce(new Error('disk full'));
    const form2 = new FormData();
    form2.set('file', new File(['img'], 'seventh.jpg', { type: 'image/jpeg' }));
    const res2 = await uploadPost(
      new NextRequest(`https://folio.example/api/proof/${s.token}/upload`, {
        method: 'POST',
        body: form2,
      }),
      ctx(s.token),
    );
    expect(res2.status).toBe(500);

    const snap = getProofUploadLogSnapshot();
    expect(snap.counts.failed).toBe(2);
    expect(snap.recentErrors[0]).toMatchObject({
      source: 'server',
      stage: 'server',
      statusCode: 500,
      fileName: 'seventh.jpg',
      upstreamDetail: 'disk full',
    });
    expect(snap.recentErrors[1]).toMatchObject({
      source: 'server',
      stage: 'immich-link',
      statusCode: 403,
      upstreamStatus: 403,
      upstreamDetail: 'Forbidden',
      fileName: 'sixth.heic',
    });
  });

  it('POST /upload-error records client errors and enforces upload gate and size limit', async () => {
    clearProofUploadLog();
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const s = await session({
      allowOpenGuests: true,
      contributorAlbums: [
        {
          albumId: INBOX_ALBUM_ID,
          label: 'Wedding Guests',
          shareKey: 'GuestShareKey123',
        },
      ],
    });

    const okRes = await uploadErrorPost(
      new NextRequest(`https://folio.example/api/proof/${s.token}/upload-error`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          fileName: 'IMG_6000.HEIC',
          fileSize: 4200000,
          fileType: 'image/heic',
          statusCode: 0,
          message: 'Connection interrupted — tap retry',
          attempts: 4,
          uploaderName: 'Lisa',
        }),
      }),
      ctx(s.token),
    );
    expect(okRes.status).toBe(204);
    expect(getProofUploadLogSnapshot().recentErrors[0]).toMatchObject({
      source: 'client',
      stage: 'client',
      statusCode: 0,
      fileName: 'IMG_6000.HEIC',
      fileSize: 4200000,
      attempts: 4,
      uploader: 'Lisa',
    });

    const badJson = await uploadErrorPost(
      new NextRequest(`https://folio.example/api/proof/${s.token}/upload-error`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{invalid',
      }),
      ctx(s.token),
    );
    expect(badJson.status).toBe(400);

    const tooBig = await uploadErrorPost(
      new NextRequest(`https://folio.example/api/proof/${s.token}/upload-error`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'x'.repeat(5000) }),
      }),
      ctx(s.token),
    );
    expect(tooBig.status).toBe(413);

    const noUploadsSession = await session();
    const denied = await uploadErrorPost(
      new NextRequest(`https://folio.example/api/proof/${noUploadsSession.token}/upload-error`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'nope' }),
      }),
      ctx(noUploadsSession.token),
    );
    expect(denied.status).toBe(403);
  });

  it('returns 429 from /auth when the failed-attempts bucket is exhausted', async () => {
    const s = await session({ reviewers: ['Anna'] });
    const mockPeek = peekRateLimit as unknown as ReturnType<typeof vi.fn>;
    mockPeek.mockReturnValueOnce({ success: false, resetAt: Date.now() + 30_000 });

    const res = await authPost(
      new NextRequest(`https://folio.example/api/proof/${s.token}/auth`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reviewer: 'Anna' }),
      }),
      ctx(s.token),
    );
    expect(res.status).toBe(429);
  });
});
