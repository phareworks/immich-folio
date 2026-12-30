import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  agreedAssetIds,
  buildClientProofSnapshot,
  claimDownload,
  createSession,
  deleteSession,
  downloadsRemaining,
  findSessionByToken,
  getSessionById,
  isCollaborative,
  isExpired,
  isSubmitAllowed,
  isTokenShaped,
  listSessions,
  newToken,
  patchProofAsset,
  ProofError,
  recordUploadedAsset,
  requiresProofGate,
  saveSelection,
  sessionInputSchema,
  sessionPatchSchema,
  sessionState,
  submitSelection,
  updateSession,
  type ProofSession,
} from '../proofSessions';

const ALBUM = '11111111-1111-1111-1111-111111111111';
let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-proof-'));
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

const storePath = () => path.join(dir, 'content', 'proofing.json');

function input(overrides: Record<string, unknown> = {}) {
  return sessionInputSchema.parse({ clientName: 'Anna', albumId: ALBUM, ...overrides });
}

describe('tokens', () => {
  it('are 192-bit URL-safe strings and never repeat', () => {
    const a = newToken();
    expect(isTokenShaped(a)).toBe(true);
    expect(a).not.toBe(newToken());
  });

  it('rejects anything else before touching the store', async () => {
    expect(isTokenShaped('../../etc/passwd')).toBe(false);
    expect(isTokenShaped('short')).toBe(false);
    expect(await findSessionByToken('short')).toBeNull();
  });
});

describe('expiry', () => {
  it('is inclusive of the last day', () => {
    const session = { expiresOn: '2026-05-12' };
    expect(isExpired(session, new Date('2026-05-12T22:00:00'))).toBe(false);
    expect(isExpired(session, new Date('2026-05-13T00:00:01'))).toBe(true);
  });

  it('never expires without a date', () => {
    expect(isExpired({}, new Date('2999-01-01'))).toBe(false);
  });
});

describe('input validation', () => {
  it('requires a client name and an album UUID', () => {
    expect(sessionInputSchema.safeParse({ clientName: ' ', albumId: ALBUM }).success).toBe(false);
    expect(sessionInputSchema.safeParse({ clientName: 'A', albumId: 'nope' }).success).toBe(false);
  });

  it('rejects malformed dates and limits', () => {
    expect(sessionInputSchema.safeParse({ ...input(), expiresOn: '12.05.2026' }).success).toBe(
      false,
    );
    expect(sessionInputSchema.safeParse({ ...input(), downloadLimit: 0 }).success).toBe(false);
  });

  it('does not let a patch move a link to another album', () => {
    const parsed = sessionPatchSchema.parse({ albumId: ALBUM, clientName: 'B' });
    expect(parsed).not.toHaveProperty('albumId');
  });
});

describe('store', () => {
  it('creates, finds and lists a session, written 0600', async () => {
    const session = await createSession(input({ download: 'selection', downloadLimit: 2 }));
    expect(session.selection).toEqual([]);
    expect(session.downloadsUsed).toBe(0);
    expect(await findSessionByToken(session.token)).toMatchObject({ id: session.id });
    expect(await getSessionById(session.id)).toMatchObject({ clientName: 'Anna' });
    expect(await listSessions()).toHaveLength(1);
    if (process.platform !== 'win32') {
      expect(fs.statSync(storePath()).mode & 0o777).toBe(0o600);
    }
  });

  it('saves and de-duplicates a selection', async () => {
    const { token } = await createSession(input());
    const saved = await saveSelection(token, ['a', 'b', 'a']);
    expect(saved.selection).toEqual(['a', 'b']);
    expect(saved.updatedAt).toBeTruthy();
  });

  it('serialises concurrent saves instead of losing one', async () => {
    const one = await createSession(input({ clientName: 'One' }));
    const two = await createSession(input({ clientName: 'Two' }));
    await Promise.all([saveSelection(one.token, ['x']), saveSelection(two.token, ['y'])]);
    expect((await getSessionById(one.id))?.selection).toEqual(['x']);
    expect((await getSessionById(two.id))?.selection).toEqual(['y']);
  });

  it('locks the selection on submit, and only the first submit counts', async () => {
    const { token, id } = await createSession(input());
    await saveSelection(token, ['a']);
    const first = await submitSelection(token);
    const second = await submitSelection(token);
    expect(first.firstSubmit).toBe(true);
    expect(second.firstSubmit).toBe(false);
    await expect(saveSelection(token, ['b'])).rejects.toMatchObject({ code: 'submitted' });
    expect(sessionState((await getSessionById(id)) as ProofSession)).toBe('submitted');

    // The photographer can reopen it.
    await updateSession(id, { reopen: true });
    expect((await saveSelection(token, ['b'])).selection).toEqual(['b']);
  });

  it('refuses every client action on an expired link', async () => {
    const { token } = await createSession(input({ expiresOn: '2000-01-01' }));
    await expect(saveSelection(token, ['a'])).rejects.toMatchObject({ code: 'expired' });
    await expect(submitSelection(token)).rejects.toMatchObject({ code: 'expired' });
  });

  it('counts downloads against the limit', async () => {
    const created = await createSession(input({ download: 'album', downloadLimit: 2 }));
    await claimDownload(created.token);
    const after = await claimDownload(created.token);
    expect(downloadsRemaining(after)).toBe(0);
    await expect(claimDownload(created.token)).rejects.toMatchObject({ code: 'limit' });

    await updateSession(created.id, { resetDownloads: true });
    expect(downloadsRemaining(await claimDownload(created.token))).toBe(1);
  });

  it('refuses to submit an empty selection, decided under the write lock', async () => {
    const { token, id } = await createSession(input());
    await saveSelection(token, ['a']);
    // A save of [] landing between the route's snapshot and the submit.
    await saveSelection(token, []);
    await expect(submitSelection(token)).rejects.toMatchObject({ code: 'empty' });
    expect((await getSessionById(id))?.submittedAt).toBeUndefined();
  });

  it('re-checks the download scope under the lock', async () => {
    const { token, id } = await createSession(input({ download: 'album' }));
    // The photographer narrows the link while a request is on its way.
    await updateSession(id, { download: 'selection' });
    await expect(claimDownload(token, 'album')).rejects.toMatchObject({ code: 'not-found' });
    await expect(claimDownload(token, 'selection')).resolves.toBeTruthy();
  });

  it('refuses downloads on a link that offers none', async () => {
    const { token } = await createSession(input());
    await expect(claimDownload(token)).rejects.toBeInstanceOf(ProofError);
  });

  it('clears optional fields with null in a patch', async () => {
    const { id } = await createSession(
      input({ expiresOn: '2030-01-01', download: 'album', downloadLimit: 3 }),
    );
    const patched = await updateSession(id, { expiresOn: null, downloadLimit: null });
    expect(patched.expiresOn).toBeUndefined();
    expect(patched.downloadLimit).toBeUndefined();
    expect(downloadsRemaining(patched)).toBeNull();
  });

  it('deletes a link, which stops it working', async () => {
    const { id, token } = await createSession(input());
    await deleteSession(id);
    expect(await findSessionByToken(token)).toBeNull();
    await expect(deleteSession(id)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('does not overwrite a store it cannot parse', async () => {
    fs.mkdirSync(path.dirname(storePath()), { recursive: true });
    fs.writeFileSync(storePath(), '{ not json');
    await expect(createSession(input())).rejects.toThrow();
    expect(fs.readFileSync(storePath(), 'utf8')).toBe('{ not json');
    // …and the queue is not stuck behind the failure.
    fs.writeFileSync(storePath(), '{"sessions":[]}');
    await expect(createSession(input())).resolves.toBeTruthy();
  });

  it('supports collaborative reviewers, scrypt PIN, atomic per-asset mutations, and consensus', async () => {
    const created = await createSession(
      input({
        reviewers: ['Anna', 'Ben', 'anna'],
        password: 'my-secret-pin',
        clustering: 'always',
      }),
    );

    expect(created.reviewers).toEqual(['Anna', 'Ben']);
    expect(created.passwordHash).toMatch(/^scrypt:/);
    expect(created.clustering).toBe('always');
    expect(isCollaborative(created)).toBe(true);
    expect(requiresProofGate(created)).toBe(true);

    // Concurrent votes from Anna and Ben on different/same assets never clobber each other.
    await Promise.all([
      patchProofAsset(created.token, { op: 'toggleBookVote', assetId: 'a1', reviewer: 'Anna' }),
      patchProofAsset(created.token, { op: 'toggleBookVote', assetId: 'a1', reviewer: 'Ben' }),
      patchProofAsset(created.token, { op: 'toggleBookVote', assetId: 'a2', reviewer: 'Anna' }),
      patchProofAsset(created.token, { op: 'toggleNeedsEdit', assetId: 'a2', value: true }),
      patchProofAsset(created.token, {
        op: 'addComment',
        assetId: 'a1',
        author: 'Ben',
        text: 'Cover shot',
      }),
    ]);

    const updated = (await getSessionById(created.id))!;
    expect(updated.bookVotes?.a1).toEqual(expect.arrayContaining(['Anna', 'Ben']));
    expect(updated.bookVotes?.a2).toEqual(['Anna']);
    expect(updated.selection).toEqual(expect.arrayContaining(['a1', 'a2']));
    expect(agreedAssetIds(updated)).toEqual(['a1']);
    expect(updated.needsEdit).toEqual(['a2']);
    expect(updated.comments?.a1).toHaveLength(1);
    expect(updated.revision).toBe(5);

    const snapshot = buildClientProofSnapshot(
      updated,
      [{ id: 'a1' }, { id: 'a2' }],
      (id) => `tok-${id}`,
    );
    expect(snapshot.bookVotes['tok-a2']).toEqual(['Anna']);
    expect(snapshot.needsEdit).toEqual(['tok-a2']);
    expect(snapshot.comments['tok-a1'][0].text).toBe('Cover shot');

    // Only author can delete their own comment.
    const commentId = updated.comments!.a1[0].id;
    await patchProofAsset(created.token, {
      op: 'deleteComment',
      assetId: 'a1',
      commentId,
      author: 'Anna',
    });
    expect((await getSessionById(created.id))?.comments?.a1).toHaveLength(1);
    await patchProofAsset(created.token, {
      op: 'deleteComment',
      assetId: 'a1',
      commentId,
      author: 'Ben',
    });
    expect((await getSessionById(created.id))?.comments).toBeUndefined();

    // Clearing password via null patch removes passwordHash.
    const cleared = await updateSession(created.id, { password: null, clustering: 'auto' });
    expect(cleared.passwordHash).toBeUndefined();
    expect(cleared.clustering).toBeUndefined();
  });

  it('serialises concurrent writes across separate module instances via globalThis queue', async () => {
    const one = await createSession(input({ clientName: 'Chunk A' }));
    const two = await createSession(input({ clientName: 'Chunk B' }));

    vi.resetModules();
    const otherInstance = await import('../proofSessions');
    await Promise.all([
      saveSelection(one.token, ['a1']),
      otherInstance.saveSelection(two.token, ['b1']),
    ]);

    expect((await getSessionById(one.id))?.selection).toEqual(['a1']);
    expect((await getSessionById(two.id))?.selection).toEqual(['b1']);
  });

  it('supports >10 reviewers, open guest mode, disabled submit, and per-asset uploader attribution', async () => {
    const manyReviewers = Array.from({ length: 20 }, (_, i) => `Guest ${i + 1}`);
    const created = await createSession(
      input({
        reviewers: manyReviewers,
        allowOpenGuests: true,
        allowSubmit: false,
      }),
    );

    expect(created.reviewers).toHaveLength(20);
    expect(created.allowOpenGuests).toBe(true);
    expect(isSubmitAllowed(created)).toBe(false);
    expect(isCollaborative(created)).toBe(true);
    expect(requiresProofGate(created)).toBe(true);

    await saveSelection(created.token, ['a1']);
    await expect(submitSelection(created.token)).rejects.toMatchObject({ code: 'forbidden' });

    await recordUploadedAsset(created.token, 'asset-w1', '  Lisa & Tom  ');
    const afterUpload = (await getSessionById(created.id))!;
    expect(afterUpload.uploadedBy?.['asset-w1']).toBe('Lisa & Tom');
    const firstUploadedAt = afterUpload.uploadedAt?.['asset-w1'];
    expect(typeof firstUploadedAt).toBe('string');
    expect(Number.isNaN(Date.parse(firstUploadedAt!))).toBe(false);

    // Re-recording the same asset keeps the original upload timestamp
    await recordUploadedAsset(created.token, 'asset-w1', 'Lisa & Tom');
    const afterSecond = (await getSessionById(created.id))!;
    expect(afterSecond.uploadedAt?.['asset-w1']).toBe(firstUploadedAt);

    // Recording without an uploader name still stores uploadedAt
    await recordUploadedAsset(created.token, 'asset-w2');
    const afterAnon = (await getSessionById(created.id))!;
    expect(typeof afterAnon.uploadedAt?.['asset-w2']).toBe('string');
    expect(afterAnon.uploadedBy?.['asset-w2']).toBeUndefined();

    const reenabled = await updateSession(created.id, {
      allowSubmit: true,
      allowOpenGuests: false,
    });
    expect(reenabled.allowSubmit).toBeUndefined();
    expect(reenabled.allowOpenGuests).toBeUndefined();
    expect(isSubmitAllowed(reenabled)).toBe(true);
  });

  it('allows same-album upload target in collect mode and keeps classic proofing restricted', async () => {
    const albumId = '11111111-1111-4111-8111-111111111111';
    const collect = await createSession(
      input({
        clientName: 'DK 2026',
        mode: 'collect',
        albumId,
        download: 'album',
        contributorAlbums: [{ albumId, label: 'DK 2026', shareKey: 'CollectKey12345' }],
      }),
    );

    expect(collect.mode).toBe('collect');
    expect(collect.allowOpenGuests).toBe(true);
    expect(isSubmitAllowed(collect)).toBe(false);
    expect(collect.contributorAlbums).toHaveLength(1);
    expect(collect.contributorAlbums?.[0].albumId).toBe(albumId);
    expect(collect.contributorAlbums?.[0].shareKey).toBe('CollectKey12345');

    const proofing = await createSession(
      input({
        clientName: 'Classic',
        mode: 'proofing',
        albumId,
        contributorAlbums: [{ albumId, label: 'Classic', shareKey: 'ClassicKey12345' }],
      }),
    );
    expect(proofing.mode).toBeUndefined();
    expect(proofing.contributorAlbums).toBeUndefined();

    // Switching an existing proofing session to collect permits linking its own album.
    const converted = await updateSession(proofing.id, {
      mode: 'collect',
      contributorAlbums: [{ albumId, label: 'Classic', shareKey: 'ClassicKey12345' }],
    });
    expect(converted.mode).toBe('collect');
    expect(isSubmitAllowed(converted)).toBe(false);
    expect(converted.contributorAlbums?.[0].albumId).toBe(albumId);
  });
});
