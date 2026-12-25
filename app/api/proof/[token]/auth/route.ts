/**
 * POST /api/proof/:token/auth — authenticate a reviewer for a proofing link.
 * DELETE /api/proof/:token/auth — clear the reviewer cookie to switch reviewers.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  authenticateProofReviewer,
  clearProofReviewerCookie,
  isHttpsRequest,
  siteLockResponse,
} from '@/lib/auth';
import { proofError } from '@/lib/proofAccess';
import { findSessionByToken, isExpired } from '@/lib/proofSessions';
import { checkRateLimit, getClientIp, peekRateLimit, retryAfterSeconds } from '@/lib/rate-limit';
import { readJsonCapped } from '@/lib/requestBody';

export const dynamic = 'force-dynamic';

const AUTH_OPEN_RPM = 120;
const AUTH_FAIL_RPM = 10;
const MAX_BODY_BYTES = 4096;

const authBodySchema = z.object({
  reviewer: z.string().trim().min(1).max(40).optional(),
  password: z.string().min(1).max(120).optional(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const ip = getClientIp(request);
  const openRl = checkRateLimit(`proof-auth-open:${ip}`, AUTH_OPEN_RPM);
  if (!openRl.success) {
    return proofError(429, 'Too many requests', {
      'Retry-After': String(retryAfterSeconds(openRl.resetAt)),
    });
  }

  const failPeek = peekRateLimit(`proof-auth-fail:${ip}`, AUTH_FAIL_RPM);
  if (!failPeek.success) {
    return proofError(429, 'Too many requests', {
      'Retry-After': String(retryAfterSeconds(failPeek.resetAt)),
    });
  }

  const locked = siteLockResponse(request);
  if (locked) return locked;

  const { token } = await params;
  const session = await findSessionByToken(token);
  if (!session || isExpired(session)) return proofError(404, 'Not found');

  const raw = await readJsonCapped(request, MAX_BODY_BYTES);
  const parsed = authBodySchema.safeParse(raw ?? {});
  if (!parsed.success) {
    return proofError(400, 'Invalid credentials payload');
  }

  const result = await authenticateProofReviewer(
    session,
    parsed.data.reviewer,
    parsed.data.password,
    isHttpsRequest(request),
  );
  if (!result) {
    const failRl = checkRateLimit(`proof-auth-fail:${ip}`, AUTH_FAIL_RPM);
    if (!failRl.success) {
      return proofError(429, 'Too many requests', {
        'Retry-After': String(retryAfterSeconds(failRl.resetAt)),
      });
    }
    return proofError(401, 'Invalid reviewer or password');
  }

  return NextResponse.json(
    { ok: true, reviewer: result.reviewer },
    {
      headers: {
        'Cache-Control': 'no-store',
        'Set-Cookie': result.cookie,
      },
    },
  );
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`proof-auth-logout:${ip}`, 30);
  if (!rl.success) {
    return proofError(429, 'Too many requests', {
      'Retry-After': String(retryAfterSeconds(rl.resetAt)),
    });
  }

  const locked = siteLockResponse(request);
  if (locked) return locked;

  const { token } = await params;
  const session = await findSessionByToken(token);
  if (!session || isExpired(session)) return proofError(404, 'Not found');

  const cookie = clearProofReviewerCookie(session.id, isHttpsRequest(request));
  return NextResponse.json(
    { ok: true },
    {
      headers: {
        'Cache-Control': 'no-store',
        'Set-Cookie': cookie,
      },
    },
  );
}
