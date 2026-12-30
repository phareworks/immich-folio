import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';

import { resolveAuthSecret, weakAuthSecretReason } from '@/lib/secret';
import { checkAuthSecret } from '@/lib/admin/doctor';
import { checkWriteOrigin } from '@/lib/originCheck';
import {
  __resetRevokedAdminTokensForTests,
  createAdminToken,
  revokeAdminToken,
  verifyAdminToken,
} from '@/lib/admin/auth';
import { normalizeClientIp } from '@/lib/rate-limit';
import { generateScryptHash, verifyScrypt } from '@/lib/password';
import { isHttpsRequest } from '@/lib/auth';
import { env } from '@/lib/env';
import { isBlockedEgressIp, validateEgressUrl } from '@/lib/egressGuard';
import { normalizeApiBase } from '@/lib/install';
import { resolveTheme } from '@/lib/config/theme';
import { deriveGallery } from '@/lib/config';
import type { GalleryYaml } from '@/lib/config/schema';
import { parseJournalMarkdown, serializeJournalMarkdown } from '@/lib/journal';
import { Mp4LocationScrubber } from '@/lib/mp4Location';
import { scrubLocationStream, scrubTiffGps } from '@/lib/locationScrub';

const ROOT = path.resolve(__dirname, '../..');

// ── Binary helpers for Batch 6 MP4 / TIFF regression tests ──────────────────

const ascii = (s: string) => new Uint8Array(Buffer.from(s, 'latin1'));
const be32 = (n: number) =>
  new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
const le16 = (n: number) => new Uint8Array([n & 0xff, (n >>> 8) & 0xff]);
const le32 = (n: number) =>
  new Uint8Array([n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]);

function cat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function box(type: string, ...body: Uint8Array[]): Uint8Array {
  const payload = cat(...body);
  return cat(be32(8 + payload.length), ascii(type), payload);
}

function fullBox(type: string, version: number, flags: number, ...body: Uint8Array[]): Uint8Array {
  const vf = new Uint8Array([version, (flags >>> 16) & 0xff, (flags >>> 8) & 0xff, flags & 0xff]);
  return box(type, vf, ...body);
}

function streamFrom(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

// ── Batch 4: Auth, CSRF, Revocation, Rate-Limit, Crypto & Proxy ─────────────

describe('Batch 4 regression: AUTH_SECRET validation (F-12)', () => {
  it('flags short and placeholder secrets and accepts random 64-char hex', () => {
    expect(weakAuthSecretReason('short-secret')).toBe('short');
    expect(weakAuthSecretReason('change-me-to-a-long-random-string')).toBe('placeholder');
    expect(weakAuthSecretReason('placeholder-secret-for-ci-builds-must-be-32-chars-long')).toBe(
      'placeholder',
    );
    expect(weakAuthSecretReason(crypto.randomBytes(32).toString('hex'))).toBeNull();
  });

  it('reports placeholder AUTH_SECRET as error in Config Doctor', () => {
    const finding = checkAuthSecret('change-me-to-a-long-random-string');
    expect(finding.level).toBe('error');
  });

  it('deprecates 16-31 char AUTH_SECRET until v0.27.0 while still rejecting <16 and placeholders in production', async () => {
    const origNodeEnv = process.env.NODE_ENV;
    const origNextPhase = process.env.NEXT_PHASE;
    const origAuthSecret = process.env.AUTH_SECRET;
    const origDemoMode = process.env.DEMO_MODE;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const g = globalThis as Record<symbol, { shortWarned?: boolean } | undefined>;
    const key = Symbol.for('immich-folio.fallback-auth-secret.v1');
    const prevState = g[key];

    const setEnv = (secret: string) => {
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      delete process.env.NEXT_PHASE;
      delete process.env.DEMO_MODE;
      process.env.AUTH_SECRET = secret;
    };

    try {
      // 29-char legacy secret keeps running with a one-time v0.27.0 deprecation warning
      g[key] = undefined;
      setEnv('a'.repeat(29));
      const { env } = await import('@/lib/env');
      const prevEnvSecret = env.AUTH_SECRET;
      const prevEnvDemo = env.DEMO_MODE;
      try {
        (env as { AUTH_SECRET?: string }).AUTH_SECRET = 'a'.repeat(29);
        (env as { DEMO_MODE: boolean }).DEMO_MODE = false;
        expect(resolveAuthSecret()).toBe('a'.repeat(29));
        expect(errSpy).toHaveBeenCalledTimes(1);
        expect(errSpy.mock.calls[0][0]).toContain('v0.27.0');

        // <16 chars still hard-fails
        (env as { AUTH_SECRET?: string }).AUTH_SECRET = 'short-secret';
        expect(() => resolveAuthSecret()).toThrow(/SECURITY ERROR:.*16 characters/);

        // placeholder still hard-fails
        (env as { AUTH_SECRET?: string }).AUTH_SECRET = 'change-me-to-a-long-random-string';
        expect(() => resolveAuthSecret()).toThrow(/SECURITY ERROR:.*placeholder/);
      } finally {
        (env as { AUTH_SECRET?: string }).AUTH_SECRET = prevEnvSecret;
        (env as { DEMO_MODE: boolean }).DEMO_MODE = prevEnvDemo;
      }
    } finally {
      g[key] = prevState;
      (process.env as Record<string, string | undefined>).NODE_ENV = origNodeEnv;
      if (origNextPhase === undefined) delete process.env.NEXT_PHASE;
      else process.env.NEXT_PHASE = origNextPhase;
      if (origAuthSecret === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = origAuthSecret;
      if (origDemoMode === undefined) delete process.env.DEMO_MODE;
      else process.env.DEMO_MODE = origDemoMode;
      errSpy.mockRestore();
    }
  });
});

describe('Batch 4 regression: Same-Origin CSRF & Content-Type guard (F-15)', () => {
  const post = (headers: Record<string, string>) =>
    new NextRequest('https://photos.example.com/api/admin/settings', {
      method: 'POST',
      headers,
    });

  it('rejects cross-site, sibling-subdomain same-site, Origin: null and foreign Origins', () => {
    expect(checkWriteOrigin(post({ 'sec-fetch-site': 'cross-site' }))?.status).toBe(403);
    expect(checkWriteOrigin(post({ 'sec-fetch-site': 'same-site' }))?.status).toBe(403);
    expect(checkWriteOrigin(post({ origin: 'null' }))?.status).toBe(403);
    expect(checkWriteOrigin(post({ origin: 'https://evil.example.com' }))?.status).toBe(403);
    expect(checkWriteOrigin(post({ referer: 'https://evil.example.com/pwn' }))?.status).toBe(403);
  });

  it('blocks text/plain CORS simple requests on JSON endpoints while allowing opted-in multipart/form', () => {
    const textPlain = post({
      origin: 'https://photos.example.com',
      'sec-fetch-site': 'same-origin',
      'content-type': 'text/plain',
    });
    expect(checkWriteOrigin(textPlain)?.status).toBe(415);

    const jsonReq = post({
      origin: 'https://photos.example.com',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
    });
    expect(checkWriteOrigin(jsonReq)).toBeNull();

    const multipartReq = post({
      origin: 'https://photos.example.com',
      'sec-fetch-site': 'same-origin',
      'content-type': 'multipart/form-data; boundary=----abc',
    });
    expect(checkWriteOrigin(multipartReq)?.status).toBe(415);
    expect(checkWriteOrigin(multipartReq, { allowMultipart: true })).toBeNull();

    const formReq = post({
      origin: 'https://photos.example.com',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/x-www-form-urlencoded',
    });
    expect(checkWriteOrigin(formReq)?.status).toBe(415);
    expect(checkWriteOrigin(formReq, { allowForm: true })).toBeNull();
  });
});

describe('Batch 4 regression: Admin session revocation via jti (F-16)', () => {
  afterEach(() => __resetRevokedAdminTokensForTests());

  it('immediately invalidates a previously valid admin session token upon revokeAdminToken()', () => {
    const token = createAdminToken();
    expect(verifyAdminToken(token)).toBe(true);
    revokeAdminToken(token);
    expect(verifyAdminToken(token)).toBe(false);
  });
});

describe('Batch 4 regression: IPv6 /64 normalization & scrypt v2/v1 compatibility (F-17, F-36)', () => {
  it('collapses distinct hosts in the same IPv6 /64 subnet and unwraps IPv4-mapped IPv6', () => {
    const a = normalizeClientIp('2001:db8:abcd:1234::1');
    const b = normalizeClientIp('2001:db8:abcd:1234:ffff:eeee:dddd:cccc');
    const c = normalizeClientIp('2001:db8:abcd:9999::1');
    expect(a).toBe(b);
    expect(a).toBe('2001:0db8:abcd:1234::/64');
    expect(a).not.toBe(c);

    expect(normalizeClientIp('::ffff:203.0.113.42')).toBe('203.0.113.42');
    expect(normalizeClientIp('203.0.113.42:54321')).toBe('203.0.113.42');
  });

  it('generates versioned scrypt:v2 hashes and verifies both v2 and legacy v1 hashes', async () => {
    const v2 = await generateScryptHash('north-sea-passphrase');
    expect(v2).toMatch(/^scrypt:v2:65536:8:1:[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(await verifyScrypt('north-sea-passphrase', v2)).toBe(true);
    expect(await verifyScrypt('wrong-passphrase', v2)).toBe(false);

    // Legacy v1 format: scrypt:<salt>:<hash> using Node default parameters
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync('legacy-pass', salt, 64).toString('hex');
    const v1 = `scrypt:${salt}:${derived}`;
    expect(await verifyScrypt('legacy-pass', v1)).toBe(true);
    expect(await verifyScrypt('nope', v1)).toBe(false);
  });
});

describe('Batch 4 regression: isHttpsRequest right-side hop & RFC 7239 Forwarded (F-37)', () => {
  const originalHops = env.TRUSTED_PROXY_HOPS;

  beforeEach(() => {
    (env as { TRUSTED_PROXY_HOPS: number }).TRUSTED_PROXY_HOPS = 1;
  });

  afterEach(() => {
    (env as { TRUSTED_PROXY_HOPS: number }).TRUSTED_PROXY_HOPS = originalHops;
  });

  it('reads X-Forwarded-Proto from the right so a spoofed leftmost value cannot strip Secure', () => {
    const req = new Request('http://127.0.0.1:7211/api/admin/auth', {
      headers: { 'x-forwarded-proto': 'http, https' },
    });
    expect(isHttpsRequest(req)).toBe(true);

    const spoofedHttps = new Request('http://127.0.0.1:7211/api/admin/auth', {
      headers: { 'x-forwarded-proto': 'https, http' },
    });
    expect(isHttpsRequest(spoofedHttps)).toBe(false);
  });

  it('supports RFC 7239 Forwarded proto=https', () => {
    const req = new Request('http://127.0.0.1:7211/api/admin/auth', {
      headers: { forwarded: 'for=198.51.100.1;proto=http, for=10.0.0.1;proto=https' },
    });
    expect(isHttpsRequest(req)).toBe(true);
  });
});

// ── Batch 5: SSRF Guard, Input Validation & Config Hardening ────────────────

describe('Batch 5 regression: Outbound SSRF egress guard (F-23, F-24)', () => {
  it('always blocks cloud metadata & link-local IPs even when allowPrivateLan is enabled', () => {
    const alwaysBlocked = [
      '169.254.169.254',
      '169.254.170.2',
      '0.0.0.0',
      'fe80::1',
      'fd00:ec2::254',
      '::ffff:169.254.169.254',
      '64:ff9b::169.254.169.254',
      '::',
    ];
    for (const ip of alwaysBlocked) {
      expect(isBlockedEgressIp(ip, false), ip).toBe(true);
      expect(isBlockedEgressIp(ip, true), `${ip} (allowPrivateLan)`).toBe(true);
    }
  });

  it('blocks loopback & RFC1918/ULA by default and permits them only with allowPrivateLan', () => {
    const privateIps = ['127.0.0.1', '10.0.0.5', '172.16.1.1', '192.168.1.50', '::1', 'fd12::1'];
    for (const ip of privateIps) {
      expect(isBlockedEgressIp(ip, false), ip).toBe(true);
      expect(isBlockedEgressIp(ip, true), `${ip} (allowPrivateLan)`).toBe(false);
    }
    expect(isBlockedEgressIp('93.184.216.34', false)).toBe(false);
  });

  it('rejects metadata hostnames, credentials, non-http schemes and DNS-rebound private IPs', async () => {
    expect(
      (
        await validateEgressUrl('http://metadata.google.internal/computeMetadata/v1/', {
          allowPrivateLan: true,
        })
      ).ok,
    ).toBe(false);
    expect((await validateEgressUrl('https://user:pass@ntfy.sh/topic')).ok).toBe(false);
    expect((await validateEgressUrl('file:///etc/passwd')).ok).toBe(false);

    const dnsRebind = await validateEgressUrl('https://rebind.example.com/hook', {
      lookup: async () => [{ address: '169.254.169.254', family: 4 }],
    });
    expect(dnsRebind).toEqual({ ok: false, reason: 'blocked-resolved-ip' });

    const publicHook = await validateEgressUrl('https://hooks.example.com/notify', {
      lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    expect(publicHook.ok).toBe(true);
  });
});

describe('Batch 5 regression: API URL, Theme font & Journal frontmatter hardening (F-33, F-41, F-42)', () => {
  it('rejects credentials, query strings, fragments and non-HTTP schemes in normalizeApiBase()', () => {
    expect(normalizeApiBase('http://immich.local:2283/')).toBe('http://immich.local:2283/api');
    expect(normalizeApiBase('ftp://immich.local:2283')).toBeNull();
    expect(normalizeApiBase('http://user:pass@immich.local:2283')).toBeNull();
    expect(normalizeApiBase('http://immich.local:2283/?foo=bar')).toBeNull();
    expect(normalizeApiBase('http://immich.local:2283/#frag')).toBeNull();
  });

  it('rejects CSS-injection payloads in theme.fonts.* and falls back to preset defaults', () => {
    const theme = resolveTheme({
      fonts: {
        heading: 'Inter; background: url(https://evil.example/x)',
        body: 'Roboto" onclick="alert(1)',
        caption: 'JetBrains Mono',
      },
    });
    expect(theme.fonts.heading).not.toContain('background');
    expect(theme.fonts.heading).not.toContain(';');
    expect(theme.fonts.body).not.toContain('onclick');
    expect(theme.fonts.caption).toBe('JetBrains Mono');
  });

  it('strips CR/LF line breaks in serialized journal frontmatter strings', () => {
    const parsed = parseJournalMarkdown('---\ntitle: Safe\n---\n\nHello world');
    parsed.frontmatter.title = 'Safe\npassword: injected\ndraft: false';
    const serialized = serializeJournalMarkdown(parsed);
    const reparsed = parseJournalMarkdown(serialized);
    expect(reparsed.frontmatter.password).toBeUndefined();
    expect(reparsed.frontmatter.title).not.toContain('\n');
  });
});

// ── Batch 6: Location Privacy & Binary GPS Scrubbing ────────────────────────

describe('Batch 6 regression: Multi-subpage location precision & offline exclusion (F-21)', () => {
  const A = '11111111-1111-4111-8111-111111111111';
  const B = '22222222-2222-4222-8222-222222222222';

  it('applies strictestPrecision when an album appears on multiple subpages regardless of order', () => {
    const g1: GalleryYaml = {
      subpages: [
        { name: 'Private', location: 'hidden', albums: [A] },
        { name: 'Public', location: 'exact', albums: [A] },
      ],
    };
    const g2: GalleryYaml = {
      subpages: [
        { name: 'Public', location: 'city', albums: [A] },
        { name: 'Private', location: 'country', albums: [A] },
      ],
    };
    expect(deriveGallery(g1).albumSettings[A]?.locationPrecision).toBe('hidden');
    expect(deriveGallery(g2).albumSettings[A]?.locationPrecision).toBe('country');
  });

  it('ignores disabled subpages when deriving albumLocationPrecision', () => {
    const gallery: GalleryYaml = {
      subpages: [
        { name: 'Draft', enabled: false, location: 'hidden', albums: [B] },
        { name: 'Live', enabled: true, location: 'city', albums: [B] },
      ],
    };
    expect(deriveGallery(gallery).albumSettings[B]?.locationPrecision).toBe('city');
  });
});

describe('Batch 6 regression: MP4, TIFF & streaming timed-GPS scrubbing (F-22)', () => {
  it('zeroes unknown vendor udta boxes (GPMF, gps ) while preserving ©mak', () => {
    const gpmf = box('GPMF', ascii('GPS5+53.5511+009.9937'));
    const mak = box('©mak', ascii('Fujifilm'));
    const mp4 = cat(
      box('ftyp', ascii('isom'), be32(0), ascii('isom')),
      box('moov', box('udta', gpmf, mak)),
    );
    const copy = mp4.slice();
    const scrubber = new Mp4LocationScrubber(0);
    scrubber.advance(copy, 0, true);
    const text = Buffer.from(copy).toString('latin1');
    expect(text).not.toContain('GPS5');
    expect(text).not.toContain('53.5511');
    expect(text).toContain('Fujifilm');
  });

  it('scrubs location metadata inside fragmented moof/traf/udta and meta/xml boxes', () => {
    const xmp = '<x:xmpmeta><rdf:RDF exif:GPSLatitude="53,33.0N" /></x:xmpmeta>';
    const moof = box('moof', box('traf', box('udta', box('©xyz', ascii('+53.5511+009.9937/')))));
    const metaXml = fullBox('meta', 0, 0, fullBox('xml ', 0, 0, ascii(xmp)));
    const mp4 = cat(box('ftyp', ascii('isom'), be32(0), ascii('isom')), moof, metaXml);
    const copy = mp4.slice();
    const scrubber = new Mp4LocationScrubber(0);
    scrubber.advance(copy, 0, true);
    const text = Buffer.from(copy).toString('latin1');
    expect(text).not.toContain('+53.5511');
    expect(text).not.toContain('53,33.0N');
  });

  it('scrubs freeform ---- ilst items even when data appears before name', () => {
    const dataAtom = fullBox('data', 0, 1, be32(0), ascii('+53.5511+009.9937/'));
    const meanAtom = fullBox('mean', 0, 0, ascii('com.apple.quicktime'));
    const nameAtom = fullBox('name', 0, 0, ascii('location.ISO6709'));
    const freeform = box('----', dataAtom, meanAtom, nameAtom);
    const mp4 = cat(
      box('ftyp', ascii('isom'), be32(0), ascii('isom')),
      box('moov', box('udta', fullBox('meta', 0, 0, box('ilst', freeform)))),
    );
    const copy = mp4.slice();
    const scrubber = new Mp4LocationScrubber(0);
    scrubber.advance(copy, 0, true);
    expect(Buffer.from(copy).toString('latin1')).not.toContain('+53.5511');
  });

  it('scrubs IPTC sublocation (0x83bb) inside TIFF blocks', () => {
    // IPTC IIM record 2:92 (sub-location) = "Secret Street 42"
    const subloc = ascii('Secret Street 42');
    const iim = cat(new Uint8Array([0x1c, 0x02, 0x5c, 0x00, subloc.length]), subloc);
    // Minimal little-endian TIFF with 1 IFD0 entry: tag 0x83bb, type UNDEFINED (7), count=iim.length, offset=26
    const tiff = cat(
      ascii('II'),
      le16(42),
      le32(8), // IFD0 offset
      le16(1), // 1 entry
      le16(0x83bb),
      le16(7),
      le32(iim.length),
      le32(8 + 2 + 12 + 4),
      le32(0), // next IFD
      iim,
    );
    const copy = tiff.slice();
    expect(scrubTiffGps(copy, 0, copy.length)).toBe(true);
    expect(Buffer.from(copy).toString('latin1')).not.toContain('Secret Street 42');
  });

  it('refuses fast-start MP4 containing a gpmd timed metadata track in scrubLocationStream()', async () => {
    const hdlr = fullBox(
      'hdlr',
      0,
      0,
      be32(0),
      ascii('gpmd'),
      be32(0),
      be32(0),
      be32(0),
      ascii('GoPro MET\0'),
    );
    const moov = box('moov', box('trak', box('mdia', hdlr)));
    const mp4 = cat(
      box('ftyp', ascii('mp42'), be32(0), ascii('mp42')),
      moov,
      box('mdat', ascii('secret-gps-samples')),
    );
    const result = await scrubLocationStream(streamFrom(mp4));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toMatch(/gpmd/i);
    }
  });
});

// ── Batch 7: Infra, Docker, Compose & CI/CD Security Policies ───────────────

describe('Batch 7 regression: Docker, Compose & GitHub Actions hardening (F-13, F-14, F-31)', () => {
  it('pins node:22-alpine by digest, uses --ignore-scripts and keeps app code owned by root in Dockerfile', () => {
    const dockerfile = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
    expect(dockerfile).toMatch(/^FROM node:22-alpine@sha256:[0-9a-f]{64} AS base$/m);
    expect(dockerfile).toContain('npm ci --omit=dev --ignore-scripts');
    expect(dockerfile).toContain('npm ci --ignore-scripts');
    expect(dockerfile).not.toMatch(/COPY --from=builder --chown=nextjs:nodejs \/app\/\.next/);
    expect(dockerfile).toContain('RUN chmod -R a+rX /app && chown -R nextjs:nodejs /app/content');
  });

  it('allows /app/cache and non-system paths in docker-entrypoint.sh while refusing unsafe CACHE_DIR values', () => {
    const entrypoint = fs.readFileSync(path.join(ROOT, 'docker-entrypoint.sh'), 'utf8');
    const blockMatch = entrypoint.match(/if \[ -n "\$CACHE_DIR" \]; then[\s\S]*?\nfi/);
    expect(blockMatch).toBeTruthy();

    const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-sh-stubs-'));
    try {
      for (const name of ['mkdir', 'chown', 'su-exec']) {
        const stub = path.join(stubDir, name);
        fs.writeFileSync(stub, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      }

      const probe = (input: string) =>
        execFileSync(
          '/bin/sh',
          ['-c', `${blockMatch![0]}\nprintf '%s' "\${CACHE_DIR:-__UNSET__}"`],
          {
            env: {
              ...process.env,
              PATH: `${stubDir}:${process.env.PATH ?? ''}`,
              CACHE_DIR: input,
            },
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
          },
        );

      expect(probe('/app/cache')).toBe('/app/cache');
      expect(probe('/app/cache/')).toBe('/app/cache');
      expect(probe('/app//cache/sub')).toBe('/app/cache/sub');
      expect(probe('/var/cache/immich-folio')).toBe('/var/cache/immich-folio');

      for (const unsafe of [
        '/app',
        '/app/content',
        '/app/.next',
        '/app/public',
        '/app/cache-evil',
        '/app/cache/../content',
        '/app/cache/..',
        '/etc',
        '/',
        'cache',
      ]) {
        expect(probe(unsafe), `expected ${unsafe} to be refused`).toBe('__UNSET__');
      }
    } finally {
      fs.rmSync(stubDir, { recursive: true, force: true });
    }
  });

  it('hardens docker-compose.yml with read_only, no-new-privileges, cap_drop ALL and loopback binding', () => {
    const compose = fs.readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8');
    expect(compose).toContain('read_only: true');
    expect(compose).toContain('no-new-privileges:true');
    expect(compose).toContain('- ALL');
    expect(compose).toContain('mem_limit:');
    expect(compose).toContain('pids_limit:');
    expect(compose).toContain('127.0.0.1');
  });

  it('pins every GitHub Action to a 40-hex commit SHA with least-privilege permissions and pre-merge scan', () => {
    for (const file of ['.github/workflows/ci.yml', '.github/workflows/docker-publish.yml']) {
      const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
      expect(text, file).toMatch(/^permissions:\s*\{\}$/m);
      const usesLines = [...text.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)].map((m) => m[1]);
      expect(usesLines.length, file).toBeGreaterThan(0);
      for (const ref of usesLines) {
        expect(ref, `${file}: ${ref}`).toMatch(/@[0-9a-f]{40}$/);
      }
      const checkouts = [...text.matchAll(/uses:\s*actions\/checkout@/g)].length;
      const persistFalse = [...text.matchAll(/persist-credentials:\s*false/g)].length;
      expect(persistFalse, file).toBe(checkouts);
    }

    const publish = fs.readFileSync(
      path.join(ROOT, '.github/workflows/docker-publish.yml'),
      'utf8',
    );
    expect(publish).toContain('needs: [build, scan]');
    expect(publish).toContain("exit-code: '1'");
    expect(publish).toContain('sbom: true');
    expect(publish).toContain('provenance: mode=max');
  });
});
