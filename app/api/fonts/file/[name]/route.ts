import { NextRequest, NextResponse } from 'next/server';
import { getConfig } from '@/lib/config';
import { getFontFile } from '@/lib/fonts';
import { checkRateLimit, getClientIp, retryAfterSeconds } from '@/lib/rate-limit';

/** Dedicated font file limit (files are immutable and cached for 1 year). */
const FONTS_FILE_RPM = 120;

/**
 * One font file named by a stylesheet from /api/fonts/css (lib/fonts.ts).
 * The name is a hash of the gstatic URL, so a file never changes under it.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const ip = getClientIp(request);
  const limit = Math.min(getConfig().rateLimitRpm ?? FONTS_FILE_RPM, FONTS_FILE_RPM);
  const { success, resetAt } = checkRateLimit(`fonts-file:${ip}`, limit);
  if (!success) {
    return new NextResponse(null, {
      status: 429,
      headers: { 'Retry-After': String(retryAfterSeconds(resetAt)), 'Cache-Control': 'no-store' },
    });
  }

  const data = await getFontFile((await params).name);
  if (!data) {
    return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  return new NextResponse(data as BodyInit, {
    headers: {
      'Content-Type': 'font/woff2',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
