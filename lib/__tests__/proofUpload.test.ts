import { describe, it, expect, vi } from 'vitest';
import {
  isAllowedUploadFile,
  listImmichUploadSharedAlbums,
  MAX_PROOF_UPLOAD_BYTES,
  parseImmichShareInput,
  ProofUploadError,
  resolveImmichShareById,
  resolveImmichShareLink,
  uploadFileViaShareLink,
} from '../proofUpload';

vi.mock('../config', () => ({
  getConfig: () => ({
    immich: { apiUrl: 'http://immich.internal:2283/api', apiKey: 'SUPER_SECRET_READ_KEY' },
  }),
}));

describe('parseImmichShareInput', () => {
  it('parses share URLs, custom slugs, query params, and bare keys', () => {
    expect(parseImmichShareInput('https://immich.local/share/AbCdEfGh123456')).toEqual({
      kind: 'key',
      value: 'AbCdEfGh123456',
    });
    expect(parseImmichShareInput('https://immich.local/s/katar-julia-2025')).toEqual({
      kind: 'slug',
      value: 'katar-julia-2025',
    });
    expect(parseImmichShareInput('/share/AbCdEfGh123456/photos')).toEqual({
      kind: 'key',
      value: 'AbCdEfGh123456',
    });
    expect(parseImmichShareInput('https://immich.local/albums?key=QueryKey_98765')).toEqual({
      kind: 'key',
      value: 'QueryKey_98765',
    });
    expect(parseImmichShareInput('BareShareKey_12345678')).toEqual({
      kind: 'key',
      value: 'BareShareKey_12345678',
    });
  });

  it('rejects invalid or unsafe inputs', () => {
    expect(parseImmichShareInput('')).toBeNull();
    expect(parseImmichShareInput('short')).toBeNull();
    expect(parseImmichShareInput('https://immich.local/albums/abc')).toBeNull();
    expect(parseImmichShareInput('not valid spaces!')).toBeNull();
  });
});

describe('isAllowedUploadFile', () => {
  it('accepts iPhone HEIC files even when browser omits mimeType', () => {
    expect(isAllowedUploadFile('IMG_1234.HEIC', '', 2_500_000)).toBe(true);
    expect(isAllowedUploadFile('clip.mov', 'video/quicktime', 25_000_000)).toBe(true);
    expect(isAllowedUploadFile('photo.jpg', 'image/jpeg', 500_000)).toBe(true);
  });

  it('rejects SVG, scripts, spoofed extensions, empty files, and oversized uploads', () => {
    expect(isAllowedUploadFile('vector.svg', 'image/jpeg', 1024)).toBe(false);
    expect(isAllowedUploadFile('page.html', 'image/jpeg', 1024)).toBe(false);
    expect(isAllowedUploadFile('script.js', 'image/png', 1024)).toBe(false);
    expect(isAllowedUploadFile('photo', 'image/jpeg', 1024)).toBe(true);
    expect(isAllowedUploadFile('vector.svg', 'image/svg+xml', 1024)).toBe(false);
    expect(isAllowedUploadFile('script.html', 'text/html', 1024)).toBe(false);
    expect(isAllowedUploadFile('empty.jpg', 'image/jpeg', 0)).toBe(false);
    expect(isAllowedUploadFile('huge.mov', 'video/mp4', MAX_PROOF_UPLOAD_BYTES + 1)).toBe(false);
  });
});

describe('resolveImmichShareLink & uploadFileViaShareLink', () => {
  const ALBUM_UUID = '22222222-2222-4222-8222-222222222222';
  const ASSET_UUID = '33333333-3333-4333-8333-333333333333';

  it('verifies an upload-enabled album share without sending x-api-key', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get('x-api-key')).toBeNull();
      return new Response(
        JSON.stringify({
          type: 'ALBUM',
          allowUpload: true,
          album: { id: ALBUM_UUID, albumName: 'Julia Katar Inbox' },
        }),
        { status: 200 },
      );
    });

    const resolved = await resolveImmichShareLink(
      { kind: 'key', value: 'ShareKey123456' },
      fetchMock as unknown as typeof fetch,
    );
    expect(resolved).toEqual({
      albumId: ALBUM_UUID,
      albumName: 'Julia Katar Inbox',
      allowUpload: true,
      shareKey: 'ShareKey123456',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://immich.internal:2283/api/shared-links/me?key=ShareKey123456',
      expect.any(Object),
    );
  });

  it('rejects share links with allowUpload disabled', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            type: 'ALBUM',
            allowUpload: false,
            album: { id: ALBUM_UUID, albumName: 'Read only' },
          }),
          { status: 200 },
        ),
    );

    await expect(
      resolveImmichShareLink(
        { kind: 'key', value: 'ShareKey123456' },
        fetchMock as unknown as typeof fetch,
      ),
    ).rejects.toBeInstanceOf(ProofUploadError);
  });

  it('uploads via POST /assets and verifies membership via GET /assets/:id without calling PUT or sending x-api-key', async () => {
    const calls: { url: string; method: string; hasApiKey: boolean }[] = [];
    let uploadForm: FormData | null = null;
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(url),
        method: init?.method ?? 'GET',
        hasApiKey: headers.has('x-api-key'),
      });
      if (String(url).includes('/assets?') && (init?.method ?? 'GET') === 'POST') {
        uploadForm = init?.body instanceof FormData ? init.body : null;
        return new Response(JSON.stringify({ id: ASSET_UUID, status: 'created' }), { status: 201 });
      }
      return new Response(JSON.stringify({ id: ASSET_UUID }), { status: 200 });
    });

    const file = new File([new Uint8Array([1, 2, 3, 4])], 'IMG_001.HEIC', {
      type: '',
      lastModified: 1_750_000_000_000,
    });

    const result = await uploadFileViaShareLink(
      {
        shareKey: 'ShareKey123456',
        albumId: ALBUM_UUID,
        file,
        reviewer: 'Julia',
        sessionId: 'sess-1',
      },
      fetchMock as unknown as typeof fetch,
    );

    expect(result).toEqual({ assetId: ASSET_UUID, status: 'created' });
    expect(uploadForm).not.toBeNull();
    expect(uploadForm!.get('assetData')).toBeTruthy();
    expect(uploadForm!.get('fileCreatedAt')).toBe(new Date(1_750_000_000_000).toISOString());
    expect(uploadForm!.get('fileModifiedAt')).toBe(new Date(1_750_000_000_000).toISOString());
    expect(uploadForm!.has('deviceId')).toBe(false);
    expect(uploadForm!.has('deviceAssetId')).toBe(false);
    expect(calls).toEqual([
      {
        url: 'http://immich.internal:2283/api/assets?key=ShareKey123456',
        method: 'POST',
        hasApiKey: false,
      },
      {
        url: `http://immich.internal:2283/api/assets/${ASSET_UUID}?key=ShareKey123456`,
        method: 'GET',
        hasApiKey: false,
      },
    ]);
  });

  it('accepts duplicate uploads when Immich confirms membership via GET /assets/:id (avoids 403 PUT)', async () => {
    const calls: { url: string; method: string }[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), method: init?.method ?? 'GET' });
      if ((init?.method ?? 'GET') === 'POST') {
        return new Response(JSON.stringify({ id: ASSET_UUID, status: 'duplicate' }), {
          status: 200,
        });
      }
      if ((init?.method ?? 'GET') === 'GET') {
        return new Response(JSON.stringify({ id: ASSET_UUID }), { status: 200 });
      }
      return new Response(JSON.stringify({ message: 'Forbidden' }), { status: 403 });
    });

    const file = new File([new Uint8Array([1, 2])], 'dup.jpg', { type: 'image/jpeg' });
    const result = await uploadFileViaShareLink(
      {
        shareKey: 'ShareKey123456',
        albumId: ALBUM_UUID,
        file,
        reviewer: 'Julia',
        sessionId: 'sess-1',
      },
      fetchMock as unknown as typeof fetch,
    );

    expect(result).toEqual({ assetId: ASSET_UUID, status: 'duplicate' });
    expect(calls).toEqual([
      { url: 'http://immich.internal:2283/api/assets?key=ShareKey123456', method: 'POST' },
      {
        url: `http://immich.internal:2283/api/assets/${ASSET_UUID}?key=ShareKey123456`,
        method: 'GET',
      },
    ]);
  });

  it('falls back to PUT /albums/:id/assets when GET /assets/:id does not confirm membership (legacy Immich)', async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${String(url)}`);
      if (method === 'POST') {
        return new Response(JSON.stringify({ id: ASSET_UUID, status: 'created' }), { status: 201 });
      }
      if (method === 'GET') {
        return new Response('Not found', { status: 404 });
      }
      return new Response(JSON.stringify([{ id: ASSET_UUID, success: true }]), { status: 200 });
    });

    const file = new File([new Uint8Array([1, 2])], 'legacy.jpg', { type: 'image/jpeg' });
    const result = await uploadFileViaShareLink(
      {
        shareKey: 'ShareKey123456',
        albumId: ALBUM_UUID,
        file,
        reviewer: 'Julia',
        sessionId: 'sess-1',
      },
      fetchMock as unknown as typeof fetch,
    );

    expect(result).toEqual({ assetId: ASSET_UUID, status: 'created' });
    expect(calls).toEqual([
      'POST http://immich.internal:2283/api/assets?key=ShareKey123456',
      `GET http://immich.internal:2283/api/assets/${ASSET_UUID}?key=ShareKey123456`,
      `PUT http://immich.internal:2283/api/albums/${ALBUM_UUID}/assets?key=ShareKey123456`,
    ]);
  });

  it('clamps out-of-range lastModified timestamps instead of throwing RangeError', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes('/assets?') && (init?.method ?? 'GET') === 'POST') {
        return new Response(JSON.stringify({ id: ASSET_UUID, status: 'created' }), { status: 201 });
      }
      return new Response(JSON.stringify({ id: ASSET_UUID }), { status: 200 });
    });

    const file = new File([new Uint8Array([1, 2])], 'photo.jpg', { type: 'image/jpeg' });
    const result = await uploadFileViaShareLink(
      {
        shareKey: 'ShareKey123456',
        albumId: ALBUM_UUID,
        file,
        reviewer: 'Julia',
        sessionId: 'sess-1',
        lastModified: 9e18,
      },
      fetchMock as unknown as typeof fetch,
    );
    expect(result).toEqual({ assetId: ASSET_UUID, status: 'created' });
  });

  it('rejects duplicate uploads when both GET verification and PUT fallback return 403', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes('/assets?') && (init?.method ?? 'GET') === 'POST') {
        return new Response(JSON.stringify({ id: ASSET_UUID, status: 'duplicate' }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ message: 'Forbidden' }), { status: 403 });
    });

    const file = new File([new Uint8Array([1, 2])], 'photo.jpg', { type: 'image/jpeg' });
    await expect(
      uploadFileViaShareLink(
        {
          shareKey: 'ShareKey123456',
          albumId: ALBUM_UUID,
          file,
          reviewer: 'Julia',
          sessionId: 'sess-1',
        },
        fetchMock as unknown as typeof fetch,
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
      meta: {
        stage: 'immich-link',
        upstreamStatus: 403,
        upstreamDetail: 'Forbidden',
      },
    });
  });

  it('captures upstreamStatus and upstreamDetail when POST /assets fails', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ message: 'Quota has been exceeded!' }), { status: 400 }),
    );

    const file = new File([new Uint8Array([1, 2])], 'photo.jpg', { type: 'image/jpeg' });
    await expect(
      uploadFileViaShareLink(
        {
          shareKey: 'ShareKey123456',
          albumId: ALBUM_UUID,
          file,
          reviewer: 'Julia',
          sessionId: 'sess-1',
        },
        fetchMock as unknown as typeof fetch,
      ),
    ).rejects.toMatchObject({
      statusCode: 502,
      meta: {
        stage: 'immich-upload',
        upstreamStatus: 400,
        upstreamDetail: 'Quota has been exceeded!',
      },
    });
  });
});

describe('listImmichUploadSharedAlbums & resolveImmichShareById', () => {
  const ALBUM_A = '11111111-1111-4111-8111-111111111111';
  const ALBUM_B = '22222222-2222-4222-8222-222222222222';
  const ALBUM_C = '33333333-3333-4333-8333-333333333333';

  it('returns only valid, unexpired, password-free upload-enabled album shares without raw keys', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify([
            {
              id: 'share-dk',
              type: 'ALBUM',
              allowUpload: true,
              key: 'SecretKeyDK',
              slug: null,
              password: null,
              expiresAt: null,
              album: { id: ALBUM_A, albumName: 'DK 2026 Silvester Urlaub' },
            },
            {
              id: 'share-ro',
              type: 'ALBUM',
              allowUpload: false,
              key: 'ReadOnlyKey',
              album: { id: ALBUM_B, albumName: 'Published Gallery' },
            },
            {
              id: 'share-exp',
              type: 'ALBUM',
              allowUpload: true,
              key: 'ExpiredKey',
              expiresAt: '2020-01-01T00:00:00.000Z',
              album: { id: ALBUM_C, albumName: 'Expired Upload' },
            },
            {
              id: 'share-pw',
              type: 'ALBUM',
              allowUpload: true,
              key: 'PwKey',
              password: 'secret',
              album: { id: ALBUM_C, albumName: 'Locked Upload' },
            },
            {
              id: 'share-ind',
              type: 'INDIVIDUAL',
              allowUpload: true,
              key: 'IndKey',
            },
          ]),
          { status: 200 },
        ),
    );

    const list = await listImmichUploadSharedAlbums(fetchMock as unknown as typeof fetch);
    expect(list).toEqual([
      {
        shareId: 'share-dk',
        albumId: ALBUM_A,
        albumName: 'DK 2026 Silvester Urlaub',
        expiresAt: null,
      },
    ]);
    expect(JSON.stringify(list)).not.toContain('SecretKeyDK');
  });

  it('returns an empty array when Immich denies listing shared links', async () => {
    const fetchMock = vi.fn(async () => new Response('Forbidden', { status: 403 }));
    await expect(
      listImmichUploadSharedAlbums(fetchMock as unknown as typeof fetch),
    ).resolves.toEqual([]);
  });

  it('resolves a shareId into scoped key/slug credentials and rejects non-upload links', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify([
            {
              id: 'share-dk',
              type: 'ALBUM',
              allowUpload: true,
              key: 'SecretKeyDK',
              slug: 'dk-2026',
              album: { id: ALBUM_A, albumName: 'DK 2026' },
            },
            {
              id: 'share-ro',
              type: 'ALBUM',
              allowUpload: false,
              key: 'ReadOnlyKey',
              album: { id: ALBUM_B, albumName: 'Read Only' },
            },
          ]),
          { status: 200 },
        ),
    );

    await expect(
      resolveImmichShareById('share-dk', fetchMock as unknown as typeof fetch),
    ).resolves.toEqual({
      albumId: ALBUM_A,
      albumName: 'DK 2026',
      allowUpload: true,
      shareSlug: 'dk-2026',
    });

    await expect(
      resolveImmichShareById('share-ro', fetchMock as unknown as typeof fetch),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      resolveImmichShareById('missing', fetchMock as unknown as typeof fetch),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
