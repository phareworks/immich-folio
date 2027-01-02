import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const state = vi.hoisted(() => ({
  builds: 0,
  assets: [{ id: 'proof-a1' }] as { id: string }[],
}));

vi.mock('../config', () => ({
  getConfig: () => ({
    albums: [],
    standaloneAlbums: [],
    heroImages: [],
    gate: { layout: 'card', image: 'stock' },
    albumSettings: {},
    subpages: [],
    cacheTtl: 300,
  }),
}));

vi.mock('../immich', () => ({
  immich: {
    getAlbum: async () => null,
    getProofingAlbum: async () => ({
      albumThumbnailAssetId: null,
      assets: [...state.assets],
    }),
    getAlbumAssetsRaw: async () => [],
  },
}));

vi.mock('../admin/journal-service', () => ({
  listJournalEntries: async () => {
    state.builds += 1;
    return [];
  },
  readJournalEntry: async () => null,
}));

vi.mock('../admin/pages-service', () => ({
  listPages: async () => [],
  readPage: async () => null,
}));

import {
  clearUploadedPublishedAssets,
  isPublishedAsset,
  markPublishedAsset,
  resetPublishedAssetsForTest,
} from '../publishedAssets';
import {
  createSession,
  patchProofAsset,
  sessionInputSchema,
  updateSession,
} from '../proofSessions';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-pub-proof-'));
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
  fs.mkdirSync(path.join(dir, 'content'), { recursive: true });
  resetPublishedAssetsForTest();
  state.builds = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('publishedAssets proofing stamp stability', () => {
  it('does not rebuild when votes, edit flags, or comments mutate proofing.json', async () => {
    const session = await createSession(
      sessionInputSchema.parse({
        clientName: 'Anna & Ben',
        albumId: '11111111-1111-1111-1111-111111111111',
        reviewers: ['Anna', 'Ben'],
      }),
    );

    expect(await isPublishedAsset('proof-a1')).toBe(true);
    expect(state.builds).toBe(1);

    await patchProofAsset(session.token, {
      op: 'toggleBookVote',
      assetId: 'proof-a1',
      reviewer: 'Anna',
    });
    await patchProofAsset(session.token, {
      op: 'toggleNeedsEdit',
      assetId: 'proof-a1',
      value: true,
    });
    await patchProofAsset(session.token, {
      op: 'addComment',
      assetId: 'proof-a1',
      author: 'Ben',
      text: 'Great!',
    });

    expect(await isPublishedAsset('proof-a1')).toBe(true);
    expect(state.builds).toBe(1);

    // Expiring the session changes the structural stamp and rebuilds immediately
    // (1 stamp rebuild + 1 initial miss-check rebuild = 3 total).
    await updateSession(session.id, { expiresOn: '2000-01-01' });
    expect(await isPublishedAsset('proof-a1')).toBe(false);
    expect(state.builds).toBe(3);
  });

  it('expires upload grace entries and invalidates them on stamp change or reload clear', async () => {
    vi.useFakeTimers();
    try {
      const session = await createSession(
        sessionInputSchema.parse({
          clientName: 'Grace Test',
          albumId: '11111111-1111-1111-1111-111111111111',
        }),
      );
      expect(await isPublishedAsset('proof-a1')).toBe(true);

      markPublishedAsset('fresh-upload-1');
      expect(await isPublishedAsset('fresh-upload-1')).toBe(true);

      // Admin reload clears grace immediately.
      clearUploadedPublishedAssets();
      expect(await isPublishedAsset('fresh-upload-1')).toBe(false);

      // Stamp change (session expiry/revocation) invalidates grace immediately.
      markPublishedAsset('fresh-upload-2');
      await updateSession(session.id, { expiresOn: '2000-01-01' });
      expect(await isPublishedAsset('fresh-upload-2')).toBe(false);

      // Time-based expiry removes grace after 30s.
      markPublishedAsset('fresh-upload-3');
      vi.advanceTimersByTime(31_000);
      expect(await isPublishedAsset('fresh-upload-3')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
