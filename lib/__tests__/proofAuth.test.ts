import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/config', () => ({
  getConfig: () => ({
    authSecret: 'test-auth-secret-32-chars-long-min',
    subpages: [],
    albumSettings: {},
    standaloneAlbums: [],
  }),
}));

import {
  authenticateProofReviewer,
  clearProofReviewerCookie,
  getProofReviewer,
  getProofReviewerFromRequest,
  proofReviewerCookieName,
} from '@/lib/auth';
import { generateScryptHash } from '@/lib/password';

function cookieValue(setCookie: string): string {
  const first = setCookie.split(';')[0];
  const eq = first.indexOf('=');
  return first.slice(eq + 1);
}

describe('collaborative proofing reviewer auth', () => {
  it('returns clientName directly when neither reviewers nor password are configured', () => {
    const session = { id: 's1', clientName: 'Anna' };
    expect(getProofReviewer(session, () => undefined)).toBe('Anna');
  });

  it('requires a signed cookie when reviewers are configured', async () => {
    const session = { id: 's1', clientName: 'Anna & Ben', reviewers: ['Anna', 'Ben'] };
    expect(getProofReviewer(session, () => undefined)).toBeNull();

    const auth = await authenticateProofReviewer(session, 'anna', undefined, false);
    expect(auth).not.toBeNull();
    expect(auth?.reviewer).toBe('Anna');
    expect(auth?.cookie).toContain(`${proofReviewerCookieName('s1')}=`);
    expect(auth?.cookie).toContain('HttpOnly');
    expect(auth?.cookie).toContain('SameSite=Strict');
    expect(auth?.cookie).not.toContain('; Secure');

    const val = cookieValue(auth!.cookie);
    expect(
      getProofReviewer(session, (n) => (n === proofReviewerCookieName('s1') ? val : undefined)),
    ).toBe('Anna');

    const req = new Request('http://localhost/proof/tok', {
      headers: { cookie: `${proofReviewerCookieName('s1')}=${val}` },
    });
    expect(getProofReviewerFromRequest(session, req)).toBe('Anna');
  });

  it('rejects unconfigured reviewers and tampered cookies', async () => {
    const session = { id: 's1', clientName: 'Anna & Ben', reviewers: ['Anna', 'Ben'] };
    expect(await authenticateProofReviewer(session, 'Mallory', undefined)).toBeNull();

    const auth = await authenticateProofReviewer(session, 'Ben', undefined);
    const val = cookieValue(auth!.cookie);
    const parts = val.split('.');
    const tampered = `${parts[0]}.${parts[1]}.${'0'.repeat(parts[2].length)}`;
    expect(getProofReviewer(session, () => tampered)).toBeNull();
  });

  it('verifies scrypt PIN/password and invalidates cookies when PIN changes', async () => {
    const hash1 = await generateScryptHash('1234');
    const hash2 = await generateScryptHash('5678');
    const session = {
      id: 's2',
      clientName: 'Client',
      reviewers: ['Anna', 'Ben'],
      passwordHash: hash1,
    };

    expect(await authenticateProofReviewer(session, 'Anna', 'wrong')).toBeNull();
    const ok = await authenticateProofReviewer(session, 'Anna', '1234', true);
    expect(ok).not.toBeNull();
    expect(ok?.cookie).toContain('; Secure');

    const val = cookieValue(ok!.cookie);
    expect(getProofReviewer(session, () => val)).toBe('Anna');

    // Rotating the PIN invalidates existing cookies automatically.
    const rotated = { ...session, passwordHash: hash2 };
    expect(getProofReviewer(rotated, () => val)).toBeNull();
  });

  it('supports PIN-only sessions without named reviewers and clears cookies', async () => {
    const hash = await generateScryptHash('secret');
    const session = { id: 's3', clientName: 'Guest', passwordHash: hash };
    expect(getProofReviewer(session, () => undefined)).toBeNull();

    const ok = await authenticateProofReviewer(session, undefined, 'secret', false);
    expect(ok?.reviewer).toBe('Guest');
    expect(getProofReviewer(session, () => cookieValue(ok!.cookie))).toBe('Guest');

    const cleared = clearProofReviewerCookie('s3', false);
    expect(cleared).toContain(`${proofReviewerCookieName('s3')}=;`);
    expect(cleared).toContain('Max-Age=0');
  });

  it('allows free-text guest names when allowOpenGuests is enabled', async () => {
    const standalone = { id: 's4', clientName: 'Wedding', allowOpenGuests: true };
    expect(getProofReviewer(standalone, () => undefined)).toBeNull();
    expect(await authenticateProofReviewer(standalone, '   ', undefined, false)).toBeNull();

    const ok = await authenticateProofReviewer(standalone, 'Lisa & Tom', undefined, false);
    expect(ok?.reviewer).toBe('Lisa & Tom');
    expect(getProofReviewer(standalone, () => cookieValue(ok!.cookie))).toBe('Lisa & Tom');

    const hybrid = {
      id: 's5',
      clientName: 'Wedding',
      reviewers: ['Anna', 'Ben'],
      allowOpenGuests: true,
    };
    const hybridOk = await authenticateProofReviewer(hybrid, 'Tante Maria', undefined, false);
    expect(hybridOk?.reviewer).toBe('Tante Maria');
    expect(getProofReviewer(hybrid, () => cookieValue(hybridOk!.cookie))).toBe('Tante Maria');
  });
});
