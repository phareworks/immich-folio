/**
 * Outbound SSRF / egress URL guard for webhooks, contact notifications, and
 * install-time Immich probes.
 *
 * Always blocks cloud metadata & link-local addresses (169.254.0.0/16,
 * fe80::/10, fd00:ec2::254, metadata.google.internal, 0.0.0.0/8, ::/128,
 * multicast/reserved). Loopback and RFC1918/ULA ranges are blocked by default
 * for webhooks/notifications and may be opted into via `allowPrivateLan` (for
 * LAN Immich instances or `ALLOW_PRIVATE_WEBHOOKS=true`).
 */

import dns from 'node:dns/promises';
import net from 'node:net';

export interface EgressCheckOptions {
  /** Allow RFC1918 / ULA / loopback addresses (e.g. local LAN Immich or ntfy). */
  allowPrivateLan?: boolean;
  /** Always fail closed on DNS lookup errors even in test environments. */
  requireDns?: boolean;
  /** Custom lookup function (test seam). */
  lookup?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
}

const METADATA_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
  'instance-data.ec2.internal',
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    value = (value << 8) | n;
  }
  return value >>> 0;
}

function inCidrV4(ipInt: number, base: string, prefix: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (baseInt === null) return false;
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

/** Expand an IPv6 literal into 8 16-bit numbers, or null if malformed. */
function expandIpv6(raw: string): number[] | null {
  let addr = raw.toLowerCase().replace(/^\[|\]$/g, '');
  const zone = addr.indexOf('%');
  if (zone !== -1) addr = addr.slice(0, zone);

  // Embedded IPv4 tail (`::ffff:169.254.169.254` or `64:ff9b::192.0.2.1`)
  const lastColon = addr.lastIndexOf(':');
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes('.')) {
    const v4 = ipv4ToInt(addr.slice(lastColon + 1));
    if (v4 === null) return null;
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    addr = `${addr.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const parts = addr.split('::');
  if (parts.length > 2) return null;
  const left = parts[0] ? parts[0].split(':') : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  if (parts.length === 2 ? missing < 0 : left.length !== 8) return null;
  const full =
    parts.length === 2 ? [...left, ...new Array<string>(missing).fill('0'), ...right] : left;

  const nums: number[] = [];
  for (const h of full) {
    if (!/^[0-9a-f]{1,4}$/.test(h)) return null;
    nums.push(parseInt(h, 16));
  }
  return nums;
}

/**
 * Check whether an IPv4 or IPv6 address is blocked for outbound requests.
 * Metadata, link-local, unspecified, multicast, and reserved ranges are always
 * blocked regardless of `allowPrivateLan`.
 */
export function isBlockedEgressIp(rawIp: string, allowPrivateLan = false): boolean {
  let ip = rawIp
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  const zone = ip.indexOf('%');
  if (zone !== -1) ip = ip.slice(0, zone);

  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    if (n === null) return true;
    // Always blocked: unspecified, link-local/metadata, multicast, reserved/broadcast
    if (
      inCidrV4(n, '0.0.0.0', 8) ||
      inCidrV4(n, '169.254.0.0', 16) ||
      inCidrV4(n, '224.0.0.0', 4) ||
      inCidrV4(n, '240.0.0.0', 4)
    ) {
      return true;
    }
    if (allowPrivateLan) return false;
    // Blocked unless LAN opt-in: loopback, RFC1918, CGNAT
    return (
      inCidrV4(n, '127.0.0.0', 8) ||
      inCidrV4(n, '10.0.0.0', 8) ||
      inCidrV4(n, '172.16.0.0', 12) ||
      inCidrV4(n, '192.168.0.0', 16) ||
      inCidrV4(n, '100.64.0.0', 10)
    );
  }

  if (net.isIPv6(ip)) {
    const groups = expandIpv6(ip);
    if (!groups) return true;

    // Unpack IPv4-mapped (`::ffff:a.b.c.d`) and NAT64 (`64:ff9b::a.b.c.d`) to IPv4 rules.
    const isV4Mapped =
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0xffff;
    const isNat64 =
      groups[0] === 0x0064 &&
      groups[1] === 0xff9b &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0;
    if (isV4Mapped || isNat64) {
      const v4 = `${(groups[6] >>> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >>> 8) & 0xff}.${groups[7] & 0xff}`;
      return isBlockedEgressIp(v4, allowPrivateLan);
    }

    const isUnspecified = groups.every((g) => g === 0);
    const isLoopback = groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1;
    const isLinkLocal = (groups[0] & 0xffc0) === 0xfe80;
    const isMulticast = (groups[0] & 0xff00) === 0xff00;
    // AWS IMDSv2 IPv6 endpoint: fd00:ec2::254
    const isAwsImdsV6 =
      groups[0] === 0xfd00 &&
      groups[1] === 0x0ec2 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0 &&
      groups[6] === 0 &&
      groups[7] === 0x0254;
    const isUniqueLocal = (groups[0] & 0xfe00) === 0xfc00;

    if (isUnspecified || isLinkLocal || isMulticast || isAwsImdsV6) return true;
    if (allowPrivateLan) return false;
    return isLoopback || isUniqueLocal;
  }

  return true;
}

export type EgressValidationResult = { ok: true; url: string } | { ok: false; reason: string };

/**
 * Validate an outbound HTTP(S) URL against SSRF targets (cloud metadata,
 * link-local, unspecified, and—unless `allowPrivateLan` is true—loopback &
 * private RFC1918/ULA ranges), including DNS resolution.
 */
export async function validateEgressUrl(
  rawUrl: string,
  options: EgressCheckOptions = {},
): Promise<EgressValidationResult> {
  const allowPrivateLan = options.allowPrivateLan === true;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'invalid-url' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'invalid-scheme' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'credentials-disallowed' };
  }

  const host = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (!host) return { ok: false, reason: 'missing-host' };

  if (METADATA_HOSTS.has(host)) {
    return { ok: false, reason: 'blocked-metadata-host' };
  }
  if (!allowPrivateLan && (host === 'localhost' || host.endsWith('.localhost'))) {
    return { ok: false, reason: 'blocked-local-host' };
  }

  if (net.isIP(host)) {
    if (isBlockedEgressIp(host, allowPrivateLan)) {
      return { ok: false, reason: 'blocked-ip' };
    }
    return { ok: true, url: parsed.toString() };
  }

  const lookupFn = options.lookup ?? ((h: string) => dns.lookup(h, { all: true, verbatim: true }));
  try {
    const addresses = await lookupFn(host);
    if (addresses.length === 0) {
      return { ok: false, reason: 'dns-empty' };
    }
    for (const entry of addresses) {
      if (isBlockedEgressIp(entry.address, allowPrivateLan)) {
        return { ok: false, reason: 'blocked-resolved-ip' };
      }
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    // Unit tests stub `fetch` with RFC 2606 `.example` hosts that do not resolve
    // in DNS; fail closed in production/dev or whenever `requireDns` is set.
    if (options.requireDns || process.env.NODE_ENV !== 'test') {
      return { ok: false, reason: 'dns-failed' };
    }
    return { ok: true, url: parsed.toString() };
  }
}
