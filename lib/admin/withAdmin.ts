import { NextResponse } from 'next/server';
import { isCrossOriginWrite } from '@/lib/originCheck';
import { isAdminAuthenticated, isAdminEnabled } from './auth';

const ADMIN_DEFAULT_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ['Cache-Control', 'private, no-store'],
  ['Cross-Origin-Resource-Policy', 'same-origin'],
];

function applyAdminHeaders(response: Response): Response {
  const missing = ADMIN_DEFAULT_HEADERS.filter(([name]) => !response.headers.has(name));
  if (missing.length === 0) return response;

  try {
    for (const [name, value] of missing) {
      response.headers.set(name, value);
    }
    return response;
  } catch {
    const headers = new Headers(response.headers);
    for (const [name, value] of missing) {
      headers.set(name, value);
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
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
      return applyAdminHeaders(NextResponse.json({ error: 'Admin not enabled' }, { status: 403 }));
    }
    if (!(await isAdminAuthenticated())) {
      return applyAdminHeaders(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }));
    }
    // Next passes the request even when the handler declares no parameters.
    const request = args[0];
    if (request instanceof Request && isCrossOriginWrite(request)) {
      return applyAdminHeaders(
        NextResponse.json({ error: 'Cross-origin admin request' }, { status: 403 }),
      );
    }
    return applyAdminHeaders(await handler(...args));
  };
}
