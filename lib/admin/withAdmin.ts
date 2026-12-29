import { NextResponse } from 'next/server';
import { env } from '@/lib/env';
import { isAdminAuthenticated, isAdminEnabled } from './auth';

/** Browser writes must come from our own origin. CLI clients can omit both headers. */
function isCrossOriginWrite(request: Request): boolean {
  if (request.method === 'GET' || request.method === 'HEAD') return false;

  const rawSite = request.headers.get('sec-fetch-site');
  if (rawSite !== null) {
    const site = rawSite.trim().toLowerCase();
    return site !== 'same-origin' && site !== 'none';
  }

  const origin = request.headers.get('origin');
  if (origin === null) return false;

  // Next may construct the URL with an internal hostname behind a reverse proxy.
  const url = new URL(request.url);
  const forwarded = (name: string) =>
    env.TRUSTED_PROXY_HOPS > 0 ? request.headers.get(name)?.split(',').pop()?.trim() : undefined;
  const host = forwarded('x-forwarded-host') || request.headers.get('host') || url.host;
  const protocol = forwarded('x-forwarded-proto') || url.protocol.slice(0, -1);
  try {
    return origin !== new URL(`${protocol}://${host}`).origin;
  } catch {
    return true;
  }
}

/**
 * Wraps an admin route handler in the enabled + authenticated check.
 *
 * Every handler under /api/admin is defined inside this wrapper, so a route
 * that forgets its guard is not a diff that merely looks fine: there is no
 * plain `export async function GET` left to copy from. The one exception is
 * /api/admin/auth, the login endpoint, which must stay reachable without a
 * session.
 *
 * The two refusals are kept distinct, as the hand-written copies had them:
 * 403 means the admin panel is switched off for this deployment, 401 means it
 * is on and this caller is not signed in.
 *
 * The handler's own parameters are passed through untouched, so routes taking
 * `(request)`, `(request, context)` or nothing at all all wrap the same way.
 */
export function withAdmin<Args extends unknown[]>(
  handler: (...args: Args) => Response | Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args: Args): Promise<Response> => {
    if (!isAdminEnabled()) {
      return NextResponse.json({ error: 'Admin not enabled' }, { status: 403 });
    }
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // Next passes the request even when the handler declares no parameters.
    const request = args[0];
    if (request instanceof Request && isCrossOriginWrite(request)) {
      return NextResponse.json({ error: 'Cross-origin admin request' }, { status: 403 });
    }
    return handler(...args);
  };
}
