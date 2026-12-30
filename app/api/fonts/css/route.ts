import { NextRequest, NextResponse } from 'next/server';
import { getConfig } from '@/lib/config';
import { resolveTheme } from '@/lib/config/theme';
import { getGoogleCss, parseFamilies, rewriteCss } from '@/lib/fonts';
import { checkRateLimit, getClientIp, retryAfterSeconds } from '@/lib/rate-limit';

/** Dedicated font stylesheet limit (a browser caches this for 24 h). */
const FONTS_CSS_RPM = 60;

/**
 * The theme's font stylesheet, fetched from Google by the server and served
 * from this origin (lib/fonts.ts).
 *
 * Not behind the site password: the password gate itself is set in the
 * theme's fonts, and a stylesheet naming three public fonts gives nothing away.
 */
export async function GET(request: NextRequest) {
  const config = getConfig();
  const ip = getClientIp(request);
  const limit = Math.min(config.rateLimitRpm ?? FONTS_CSS_RPM, FONTS_CSS_RPM);
  const { success, resetAt } = checkRateLimit(`fonts-css:${ip}`, limit);
  if (!success) {
    return new NextResponse(null, {
      status: 429,
      headers: { 'Retry-After': String(retryAfterSeconds(resetAt)), 'Cache-Control': 'no-store' },
    });
  }

  const families = parseFamilies(request.nextUrl.searchParams.getAll('family'));
  if (!families) {
    return new NextResponse('/* invalid font families */', {
      status: 400,
      headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  // Outside dev mode (where DevToolbar previews other presets), only serve
  // font families actually configured on this site's active theme so strangers
  // cannot abuse this endpoint as an open Google Fonts disk-fill proxy.
  if (process.env.NODE_ENV !== 'development') {
    const theme = config.theme ?? resolveTheme();
    const allowed = new Set(
      [theme.fonts.heading, theme.fonts.body, theme.fonts.caption].filter(Boolean),
    );
    if (!families.every((family) => allowed.has(family))) {
      return new NextResponse('/* font family not configured */', {
        status: 400,
        headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
  }

  const css = await getGoogleCss(families);
  if (css === null) {
    // The theme CSS names a system fallback after every family, so an empty
    // stylesheet degrades to those. A short max-age lets the page pick the
    // fonts up once Google answers again.
    return new NextResponse('/* fonts unavailable, using system fallbacks */', {
      headers: {
        'Content-Type': 'text/css; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    });
  }

  return new NextResponse(rewriteCss(css), {
    headers: {
      'Content-Type': 'text/css; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}
