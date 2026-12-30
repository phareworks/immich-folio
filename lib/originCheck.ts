import { NextResponse } from 'next/server';
import { env } from '@/lib/env';

export interface WriteOriginOptions {
  /** Allow `multipart/form-data` (e.g. favicon or proofing photo uploads). */
  allowMultipart?: boolean;
  /** Allow `application/x-www-form-urlencoded` (e.g. archive form download POST). */
  allowForm?: boolean;
}

/**
 * Pick the trusted entry from a comma-separated forwarded header from the
 * right, matching `TRUSTED_PROXY_HOPS` so a client-supplied leftmost entry
 * cannot spoof the expected origin.
 */
function pickTrustedHeader(request: Request, name: string): string | undefined {
  const hops = env.TRUSTED_PROXY_HOPS;
  if (hops <= 0) return undefined;
  const raw = request.headers.get(name);
  if (!raw) return undefined;
  const chain = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (chain.length === 0) return undefined;
  return chain[Math.max(0, chain.length - hops)];
}

/**
 * Resolve the public origin of the incoming request, accounting for trusted
 * reverse proxy headers when `TRUSTED_PROXY_HOPS > 0`.
 */
export function resolveExpectedOrigin(request: Request): string | null {
  const url = new URL(request.url);
  const host =
    pickTrustedHeader(request, 'x-forwarded-host') || request.headers.get('host') || url.host;
  const protocol = pickTrustedHeader(request, 'x-forwarded-proto') || url.protocol.slice(0, -1);
  try {
    return new URL(`${protocol}://${host}`).origin;
  } catch {
    return null;
  }
}

/**
 * Browser writes must come from our own origin. CLI clients without Fetch
 * Metadata, Origin, or Referer headers are allowed through (admin cookies and
 * proofing tokens still authenticate them).
 *
 * Rejects `Sec-Fetch-Site: none` on writes as well as `cross-site` and
 * `same-site` (so compromised sibling subdomains cannot forge writes), as well
 * as `Origin: null`.
 */
export function isCrossOriginWrite(request: Request): boolean {
  if (request.method === 'GET' || request.method === 'HEAD') return false;

  const rawSite = request.headers.get('sec-fetch-site');
  if (rawSite !== null) {
    return rawSite.trim().toLowerCase() !== 'same-origin';
  }

  const origin = request.headers.get('origin');
  if (origin !== null) {
    if (origin.trim().toLowerCase() === 'null') return true;
    const expected = resolveExpectedOrigin(request);
    return !expected || origin !== expected;
  }

  const referer = request.headers.get('referer');
  if (referer !== null) {
    const expected = resolveExpectedOrigin(request);
    if (!expected) return true;
    try {
      return new URL(referer).origin !== expected;
    } catch {
      return true;
    }
  }

  return false;
}

function isAllowedWriteContentType(raw: string, options?: WriteOriginOptions): boolean {
  const mediaType = raw.split(';')[0].trim().toLowerCase();
  if (mediaType === 'application/json' || mediaType.endsWith('+json')) return true;
  if (options?.allowMultipart && mediaType === 'multipart/form-data') return true;
  if (options?.allowForm && mediaType === 'application/x-www-form-urlencoded') return true;
  return false;
}

/**
 * Guard mutating endpoints against cross-origin CSRF and CORS simple-request
 * (`text/plain`) payloads. Returns a 403/415 response when blocked, or `null`.
 */
export function checkWriteOrigin(
  request: Request,
  options?: WriteOriginOptions,
): NextResponse | null {
  if (request.method === 'GET' || request.method === 'HEAD') return null;

  if (isCrossOriginWrite(request)) {
    return NextResponse.json(
      { error: 'Cross-site request rejected' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const isBrowserRequest =
    request.headers.get('origin') !== null || request.headers.get('sec-fetch-site') !== null;
  const contentType = request.headers.get('content-type');
  if (isBrowserRequest && contentType && !isAllowedWriteContentType(contentType, options)) {
    return NextResponse.json(
      { error: 'Unsupported content type' },
      { status: 415, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  return null;
}

/**
 * Guard state-changing GET endpoints (such as download-limited ZIP archives)
 * against cross-site or sibling-subdomain triggers while still allowing direct
 * address-bar navigations (`Sec-Fetch-Site: none`).
 */
export function isCrossOriginNavigation(request: Request): boolean {
  const rawSite = request.headers.get('sec-fetch-site');
  if (rawSite !== null) {
    const site = rawSite.trim().toLowerCase();
    return site !== 'same-origin' && site !== 'none';
  }

  const origin = request.headers.get('origin');
  if (origin !== null) {
    if (origin.trim().toLowerCase() === 'null') return true;
    const expected = resolveExpectedOrigin(request);
    return !expected || origin !== expected;
  }

  return false;
}
