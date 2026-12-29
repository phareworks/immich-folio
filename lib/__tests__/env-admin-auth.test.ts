import { describe, it, expect, vi, afterEach } from 'vitest';

const ORIGINAL_HEADER = process.env.ADMIN_AUTH_HEADER;
const ORIGINAL_HOPS = process.env.TRUSTED_PROXY_HOPS;

afterEach(() => {
  if (ORIGINAL_HEADER === undefined) delete process.env.ADMIN_AUTH_HEADER;
  else process.env.ADMIN_AUTH_HEADER = ORIGINAL_HEADER;
  if (ORIGINAL_HOPS === undefined) delete process.env.TRUSTED_PROXY_HOPS;
  else process.env.TRUSTED_PROXY_HOPS = ORIGINAL_HOPS;
  vi.restoreAllMocks();
});

async function loadEnvModule() {
  vi.resetModules();
  return import('../env');
}

describe('normalizeAdminAuthHeader', () => {
  it('trims and lowercases valid HTTP header names', async () => {
    const { normalizeAdminAuthHeader } = await loadEnvModule();
    expect(normalizeAdminAuthHeader('  Remote-User  ')).toBe('remote-user');
    expect(normalizeAdminAuthHeader('X-Auth-User-2')).toBe('x-auth-user-2');
    expect(normalizeAdminAuthHeader('Tailscale-User-Login')).toBe('tailscale-user-login');
    expect(normalizeAdminAuthHeader('X-Forwarded-User')).toBe('x-forwarded-user');
    expect(normalizeAdminAuthHeader('X-Forwarded-Email')).toBe('x-forwarded-email');
  });

  it('rejects standard request and forwarding headers regardless of case', async () => {
    const { normalizeAdminAuthHeader } = await loadEnvModule();
    for (const name of [
      'Host',
      'User-Agent',
      'Accept',
      'Cookie',
      'Authorization',
      'Origin',
      'Referer',
      'X-Forwarded-For',
      'X-Forwarded-Host',
      'X-Forwarded-Proto',
      'X-Forwarded-Port',
      'X-Real-IP',
      'Forwarded',
      'Via',
      'Sec-Fetch-Site',
    ]) {
      expect(normalizeAdminAuthHeader(`  ${name}  `)).toBe('');
    }
  });

  it('returns empty string for unset or invalid header names', async () => {
    const { normalizeAdminAuthHeader } = await loadEnvModule();
    expect(normalizeAdminAuthHeader(undefined)).toBe('');
    expect(normalizeAdminAuthHeader('')).toBe('');
    expect(normalizeAdminAuthHeader('   ')).toBe('');
    expect(normalizeAdminAuthHeader('Remote User')).toBe('');
    expect(normalizeAdminAuthHeader('Remote_User')).toBe('');
    expect(normalizeAdminAuthHeader('X-User: admin')).toBe('');
    expect(normalizeAdminAuthHeader('X-User\r\nInjected')).toBe('');
  });
});

describe('env ADMIN_AUTH_HEADER parsing', () => {
  it('warns and ignores an invalid header name', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.ADMIN_AUTH_HEADER = 'Bad Header!';
    process.env.TRUSTED_PROXY_HOPS = '1';

    const { env } = await loadEnvModule();
    expect(env.ADMIN_AUTH_HEADER).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ADMIN_AUTH_HEADER'));
  });

  it('logs a security warning when set with TRUSTED_PROXY_HOPS=0 while preserving the normalized value for doctor', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.ADMIN_AUTH_HEADER = ' Remote-User ';
    process.env.TRUSTED_PROXY_HOPS = '0';

    const { env } = await loadEnvModule();
    expect(env.ADMIN_AUTH_HEADER).toBe('remote-user');
    expect(env.TRUSTED_PROXY_HOPS).toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('TRUSTED_PROXY_HOPS=0'));
  });

  it('does not warn when valid and TRUSTED_PROXY_HOPS >= 1', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.ADMIN_AUTH_HEADER = 'Remote-User';
    process.env.TRUSTED_PROXY_HOPS = '1';

    const { env } = await loadEnvModule();
    expect(env.ADMIN_AUTH_HEADER).toBe('remote-user');
    expect(env.TRUSTED_PROXY_HOPS).toBe(1);
    expect(env.TRUSTED_PROXY_HOPS_EXPLICIT).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps explicit TRUSTED_PROXY_HOPS=0 when legacy TRUSTED_PROXIES is present', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.TRUSTED_PROXY_HOPS = '0';
    process.env.TRUSTED_PROXIES = '10.0.0.1';
    process.env.ADMIN_AUTH_HEADER = 'Remote-User';

    const { env } = await loadEnvModule();
    expect(env.TRUSTED_PROXY_HOPS).toBe(0);
    expect(env.TRUSTED_PROXY_HOPS_EXPLICIT).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('TRUSTED_PROXY_HOPS=0'));
  });
});
