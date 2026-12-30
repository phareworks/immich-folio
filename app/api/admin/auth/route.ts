import { NextRequest, NextResponse } from 'next/server';
import {
  verifyAdminPassword,
  createAdminToken,
  revokeAdminToken,
  getAdminAuthSession,
  isAdminEnabled,
  isAdminPasswordEnabled,
  COOKIE_NAME,
  SESSION_DURATION_MS,
  MAX_PASSWORD_LENGTH,
} from '@/lib/admin/auth';
import { checkRateLimit, getClientIp, retryAfterSeconds } from '@/lib/rate-limit';
import { isHttpsRequest } from '@/lib/auth';
import { checkWriteOrigin } from '@/lib/originCheck';
import { readJsonBodyCapped } from '@/lib/requestBody';
import { getConfigOrNull } from '@/lib/config';
import { pickPublicLoginPhoto } from '@/lib/admin/loginPhoto';

/** Admin login attempts per minute per IP — the highest-value credential in the app. */
const ADMIN_AUTH_RPM = 5;
/** Process-wide ceiling across all IPs to blunt distributed brute-force attempts. */
const ADMIN_AUTH_GLOBAL_RPM = 30;
/** Status check ceiling per IP so unauthenticated polling cannot hammer pickPublicLoginPhoto(). */
const ADMIN_STATUS_RPM = 60;
const MAX_AUTH_BODY_BYTES = 4 * 1024;

/** POST: Login with admin password. */
export async function POST(request: NextRequest) {
  const blocked = checkWriteOrigin(request);
  if (blocked) return blocked;

  const ip = getClientIp(request);
  const rl = checkRateLimit(`admin-auth:${ip}`, ADMIN_AUTH_RPM);
  if (!rl.success) {
    return NextResponse.json(
      { error: 'Too many requests' },
      {
        status: 429,
        headers: {
          'Retry-After': String(retryAfterSeconds(rl.resetAt)),
          'Cache-Control': 'no-store',
        },
      },
    );
  }
  const globalRl = checkRateLimit('admin-auth:__global__', ADMIN_AUTH_GLOBAL_RPM);
  if (!globalRl.success) {
    return NextResponse.json(
      { error: 'Too many requests' },
      {
        status: 429,
        headers: {
          'Retry-After': String(retryAfterSeconds(globalRl.resetAt)),
          'Cache-Control': 'no-store',
        },
      },
    );
  }

  if (!isAdminEnabled()) {
    return NextResponse.json(
      {
        error:
          'Admin panel is not enabled. Set ADMIN_PASSWORD (or ADMIN_AUTH_HEADER with TRUSTED_PROXY_HOPS >= 1) in your environment.',
      },
      { status: 403 },
    );
  }

  if (!isAdminPasswordEnabled()) {
    return NextResponse.json(
      { error: 'Password login is disabled. Authentication is managed by the reverse proxy.' },
      { status: 403 },
    );
  }

  const parsed = await readJsonBodyCapped(request, MAX_AUTH_BODY_BYTES);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.reason === 'too-large' ? 'Payload too large' : 'Invalid request body' },
      { status: parsed.reason === 'too-large' ? 413 : 400 },
    );
  }
  const body = parsed.data as { password?: unknown } | null;
  if (!body?.password || typeof body.password !== 'string') {
    return NextResponse.json({ error: 'Password is required' }, { status: 400 });
  }
  // Reject before hashing rather than after: nothing downstream should have to
  // carry an unbounded request body.
  if (body.password.length > MAX_PASSWORD_LENGTH) {
    return NextResponse.json({ error: 'Password is too long' }, { status: 400 });
  }

  if (!(await verifyAdminPassword(body.password))) {
    return NextResponse.json({ error: 'Invalid password' }, { status: 401 });
  }

  const token = createAdminToken();
  const response = NextResponse.json(
    { success: true },
    { headers: { 'Cache-Control': 'no-store' } },
  );

  response.cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isHttpsRequest(request),
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_DURATION_MS / 1000,
  });

  return response;
}

function sessionResponse(body: object) {
  return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store', Vary: 'Cookie' } });
}

/** GET: Check session status. */
export async function GET(request?: NextRequest) {
  if (request) {
    const ip = getClientIp(request);
    const rl = checkRateLimit(`admin-status:${ip}`, ADMIN_STATUS_RPM);
    if (!rl.success) {
      return NextResponse.json(
        { error: 'Too many requests' },
        {
          status: 429,
          headers: {
            'Retry-After': String(retryAfterSeconds(rl.resetAt)),
            'Cache-Control': 'no-store',
          },
        },
      );
    }
  }
  const session = await getAdminAuthSession();
  if (!session.enabled) {
    return sessionResponse({ authenticated: false, enabled: false });
  }

  if (session.authenticated) {
    if (!session.proxyAuthEnabled) {
      return sessionResponse({ authenticated: true, enabled: true });
    }
    return sessionResponse({
      authenticated: true,
      enabled: true,
      proxyAuth: true,
      authMethod: session.authMethod,
      ...(session.proxyUser ? { proxyUser: session.proxyUser } : {}),
      passwordEnabled: session.passwordEnabled,
    });
  }

  const loginPhotoUrl = session.passwordEnabled
    ? await pickPublicLoginPhoto(getConfigOrNull())
    : null;
  if (!session.proxyAuthEnabled) {
    return sessionResponse({
      authenticated: false,
      enabled: true,
      ...(loginPhotoUrl ? { loginPhotoUrl } : {}),
    });
  }
  return sessionResponse({
    authenticated: false,
    enabled: true,
    proxyAuth: true,
    passwordEnabled: session.passwordEnabled,
    ...(loginPhotoUrl ? { loginPhotoUrl } : {}),
  });
}

/** DELETE: Logout. */
export async function DELETE(request: NextRequest) {
  const blocked = checkWriteOrigin(request);
  if (blocked) return blocked;

  revokeAdminToken(request.cookies.get(COOKIE_NAME)?.value);

  const response = NextResponse.json(
    { success: true },
    { headers: { 'Cache-Control': 'no-store' } },
  );
  response.cookies.set(COOKIE_NAME, '', {
    httpOnly: true,
    secure: isHttpsRequest(request),
    sameSite: 'strict',
    path: '/',
    maxAge: 0,
  });
  return response;
}
