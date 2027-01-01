import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  clearProofUploadLog,
  getProofUploadLogSnapshot,
  recordProofUploadError,
  recordProofUploadSuccess,
} from '../proofUploadLog';

describe('proofUploadLog', () => {
  beforeEach(() => {
    clearProofUploadLog();
    vi.restoreAllMocks();
  });

  it('tracks succeeded, duplicate, and failed counts and stores newest errors first', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    recordProofUploadSuccess('created');
    recordProofUploadSuccess('created');
    recordProofUploadSuccess('duplicate');

    recordProofUploadError({
      source: 'server',
      stage: 'immich-link',
      statusCode: 403,
      message: 'First error',
      fileName: 'first.jpg',
    });
    recordProofUploadError({
      source: 'server',
      stage: 'immich-upload',
      statusCode: 502,
      message: 'Second error',
      fileName: 'second.jpg',
      upstreamStatus: 500,
    });

    const snap = getProofUploadLogSnapshot();
    expect(snap.counts).toEqual({ succeeded: 2, duplicates: 1, failed: 2 });
    expect(snap.recentErrors).toHaveLength(2);
    expect(snap.recentErrors[0].message).toBe('Second error');
    expect(snap.recentErrors[1].message).toBe('First error');
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it('sanitizes control characters, ANSI sequences, credentials, and file paths', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const entry = recordProofUploadError({
      source: 'client',
      stage: 'client',
      statusCode: 0,
      message: 'Failed\n\u001b[31mPOST /api/assets?key=SuperSecret123&slug=my-slug\u001b[0m',
      fileName: '../../secret/dir\\IMG_9999.HEIC',
      upstreamDetail: 'token?key=AnotherSecret&ok=1',
      uploader: 'Ralf\u202e\n',
    });

    expect(entry.message).not.toContain('SuperSecret123');
    expect(entry.message).not.toContain('my-slug');
    expect(entry.message).toContain('key=[redacted]');
    expect(entry.message).toContain('slug=[redacted]');
    expect(entry.message).not.toContain('\n');
    expect(entry.message).not.toContain('\u001b');
    expect(entry.fileName).toBe('IMG_9999.HEIC');
    expect(entry.upstreamDetail).toBe('token?key=[redacted]&ok=1');
    expect(entry.uploader).toBe('Ralf');
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0][0])).not.toContain('SuperSecret123');
  });

  it('caps recentErrors at 50 entries and clears cleanly', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    for (let i = 1; i <= 60; i += 1) {
      recordProofUploadError({
        source: 'server',
        stage: 'validate',
        statusCode: 400,
        message: `err-${i}`,
      });
    }

    const snap = getProofUploadLogSnapshot();
    expect(snap.counts.failed).toBe(60);
    expect(snap.recentErrors).toHaveLength(50);
    expect(snap.recentErrors[0].message).toBe('err-60');
    expect(snap.recentErrors[49].message).toBe('err-11');

    clearProofUploadLog();
    expect(getProofUploadLogSnapshot()).toEqual({
      counts: { succeeded: 0, duplicates: 0, failed: 0 },
      recentErrors: [],
    });
  });
});
