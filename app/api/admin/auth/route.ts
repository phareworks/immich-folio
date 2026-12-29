import { NextRequest, NextResponse } from 'next/server';
import {
  verifyAdminPassword,
  createAdminToken,
  getAdminAuthSession,
  isAdminEnabled,
  isAdminPasswordEnabled,
  COOKIE_NAME,
  SESSION_DURATION_MS,
  MAX_PASSWORD_LENGTH,
} from '@/lib/admin/auth';
import { checkRateLimit, getClientIp, retryAfterSeconds } from '@/lib/rate-limit';
import { isHttpsRequest } from '@/lib/auth';
import { getConfigOrNull } from '@/lib/config';
import { pickPublicLoginPhoto } from '@/lib/admin/loginPhoto';

/** Admin login attempts per minute per IP — the highest-value credential in the app. */
const ADMIN_AUTH_RPM = 5;

/** POST: Login with admin password. */
export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`admin-auth:${ip}`, ADMIN_AUTH_RPM);
  if (!rl.success) {
    return NextResponse.json(
      { error: 'Too many requests' },
      {
        status: 429,
        headers: { 'Retry-After': String(retryAfterSeconds(rl.resetAt)) },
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

  const body = await request.json().catch(() => null);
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
  const response = NextResponse.json({ success: true });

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
  return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
}

/** GET: Check session status. */
export async function GET() {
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
  const response = NextResponse.json({ success: true });
  response.cookies.set(COOKIE_NAME, '', {
    httpOnly: true,
    secure: isHttpsRequest(request),
    sameSite: 'strict',
    path: '/',
    maxAge: 0,
  });
  return response;
}
