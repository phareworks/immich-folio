import { env } from '@/lib/env';

/**
 * Resolve the public origin of the incoming request, accounting for trusted
 * reverse proxy headers when `TRUSTED_PROXY_HOPS > 0`. Uses the outermost
 * forwarded entry (`split(',')[0]`) to stay consistent with `isHttpsRequest()`.
 */
export function resolveExpectedOrigin(request: Request): string | null {
  const url = new URL(request.url);
  const forwarded = (name: string) =>
    env.TRUSTED_PROXY_HOPS > 0 ? request.headers.get(name)?.split(',')[0]?.trim() : undefined;
  const host = forwarded('x-forwarded-host') || request.headers.get('host') || url.host;
  const protocol = forwarded('x-forwarded-proto') || url.protocol.slice(0, -1);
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
 * `same-site` (so compromised sibling subdomains cannot forge writes).
 */
export function isCrossOriginWrite(request: Request): boolean {
  if (request.method === 'GET' || request.method === 'HEAD') return false;

  const rawSite = request.headers.get('sec-fetch-site');
  if (rawSite !== null) {
    return rawSite.trim().toLowerCase() !== 'same-origin';
  }

  const origin = request.headers.get('origin');
  if (origin !== null) {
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
    const expected = resolveExpectedOrigin(request);
    return !expected || origin !== expected;
  }

  return false;
}
