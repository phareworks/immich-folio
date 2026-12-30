import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import { getConfigOrNull } from '@/lib/config';
import { siteLockResponse } from '@/lib/auth';
import { atomicWrite } from '@/lib/atomicWrite';
import { checkRateLimit, getClientIp, retryAfterSeconds } from '@/lib/rate-limit';
import { readJsonBodyCapped } from '@/lib/requestBody';
import { checkWriteOrigin } from '@/lib/originCheck';

const CONTENT_DIR = path.join(process.cwd(), 'content');
const ANALYTICS_FILE = path.join(CONTENT_DIR, 'analytics.json');

/** Requests per minute per IP. One real pageview fires this once. */
const ANALYTICS_RPM = 60;

/** Cap request body size so chunked payloads cannot exhaust memory. */
const MAX_BODY_BYTES = 4 * 1024;

/**
 * Distinct page paths tracked per day. Every route this comparably-sized site
 * has, many times over — high enough that no real page is ever dropped, low
 * enough that a flood of made-up paths cannot grow the file without bound.
 * A path over the cap still counts toward the day's total pageviews; it just
 * does not get its own key.
 */
const MAX_PAGES_PER_DAY = 500;

/** Retain at most one full year of daily buckets so analytics.json stays bounded. */
const MAX_ANALYTICS_DAYS = 365;

/** Shed load cleanly if disk I/O stalls under a distributed flood. */
const MAX_PENDING_WRITES = 64;

/** Well past any real route on this app; anything longer is not a path someone navigated to. */
const MAX_PATH_LENGTH = 200;

/**
 * The path as it is counted. Must start with `/` (which also keeps JS
 * Object.prototype keys like `toString`, `constructor`, `__proto__` out of
 * `dayObj.pages`). A client proofing link's path carries its token
 * (/proof/<token>), which is the client's only credential: proofing.json is
 * written 0600 for that reason, and this file is not. Every link is counted as
 * `/proof`, so the counter never holds a working link.
 */
function countedPath(raw: string): string {
  const trimmed = raw.split('?')[0].slice(0, MAX_PATH_LENGTH);
  if (!trimmed.startsWith('/')) return '/';
  return /^\/proof(?:\/|$)/.test(trimmed) ? '/proof' : trimmed;
}

interface AnalyticsData {
  summary: {
    totalViews: number;
    lastUpdated: string;
  };
  days: Record<
    string,
    {
      pageviews: number;
      pages: Record<string, number>;
      devices: Record<string, number>;
    }
  >;
}

async function getAnalytics(): Promise<AnalyticsData> {
  try {
    const raw = await fs.readFile(ANALYTICS_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return { summary: { totalViews: 0, lastUpdated: new Date().toISOString() }, days: {} };
  }
}

async function saveAnalytics(data: AnalyticsData) {
  try {
    await fs.mkdir(CONTENT_DIR, { recursive: true });
    // Temp-file + rename, not a plain write: a process killed mid-write used
    // to truncate the file, and a truncated (unparseable) file made the next
    // getAnalytics() silently reset every count to zero. Compact JSON keeps
    // disk writes small and fast.
    await atomicWrite(ANALYTICS_FILE, JSON.stringify(data));
  } catch (err) {
    console.error('[Analytics] Failed to save analytics data:', err);
  }
}

/**
 * Process-wide write queue via globalThis so concurrent requests across route
 * bundles cannot race on analytics.json, with a bounded queue depth.
 */
const ANALYTICS_QUEUE_KEY = Symbol.for('immich-folio.analytics-write-queue.v1');
type AnalyticsQueueState = { queue: Promise<void>; pending: number };

function analyticsQueueState(): AnalyticsQueueState {
  const g = globalThis as Record<symbol, AnalyticsQueueState | undefined>;
  return (g[ANALYTICS_QUEUE_KEY] ??= { queue: Promise.resolve(), pending: 0 });
}

export async function POST(req: NextRequest) {
  const csrfDenied = checkWriteOrigin(req);
  if (csrfDenied) return csrfDenied;

  // A locked site accepts nothing from strangers, the same rule as
  // /api/contact: without it anyone could write paths of their choosing into
  // analytics.json. The gate page itself is not counted — the layout mounts
  // no tracker there — so a visitor who unlocked the site loses nothing.
  const locked = siteLockResponse(req);
  if (locked) return locked;

  try {
    const config = getConfigOrNull();
    if (config?.analytics === false) {
      return NextResponse.json({ ok: true, trackingDisabled: true });
    }

    const ip = getClientIp(req);
    const { success, resetAt } = checkRateLimit(`analytics:${ip}`, ANALYTICS_RPM);
    if (!success) {
      return NextResponse.json(
        { error: 'Too many requests' },
        {
          status: 429,
          headers: {
            'Retry-After': String(retryAfterSeconds(resetAt)),
            'Cache-Control': 'no-store',
          },
        },
      );
    }

    const parsed = await readJsonBodyCapped(req, MAX_BODY_BYTES);
    if (!parsed.ok && parsed.reason === 'too-large') {
      return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
    }
    const body =
      parsed.ok && parsed.data && typeof parsed.data === 'object'
        ? (parsed.data as Record<string, unknown>)
        : null;
    const rawPath = typeof body?.path === 'string' ? body.path : '/';
    const pagePath = countedPath(rawPath);
    const userAgent = req.headers.get('user-agent') || '';
    const isMobile = /mobile|iphone|ipad|android/i.test(userAgent);
    const deviceType = isMobile ? 'mobile' : 'desktop';
    const dateKey = new Date().toISOString().split('T')[0];

    const state = analyticsQueueState();
    if (state.pending >= MAX_PENDING_WRITES) {
      return NextResponse.json(
        { error: 'Service busy' },
        { status: 503, headers: { 'Retry-After': '5', 'Cache-Control': 'no-store' } },
      );
    }

    state.pending += 1;
    const run = state.queue.then(async () => {
      try {
        const data = await getAnalytics();

        data.summary.totalViews = (data.summary.totalViews || 0) + 1;
        data.summary.lastUpdated = new Date().toISOString();

        if (!Object.hasOwn(data.days, dateKey)) {
          data.days[dateKey] = { pageviews: 0, pages: {}, devices: {} };
        }

        const dayObj = data.days[dateKey];
        dayObj.pageviews = (dayObj.pageviews || 0) + 1;
        dayObj.devices[deviceType] =
          (Object.hasOwn(dayObj.devices, deviceType) &&
          typeof dayObj.devices[deviceType] === 'number'
            ? dayObj.devices[deviceType]
            : 0) + 1;

        // An already-tracked path may still increment past the cap; only a
        // brand-new key is refused once the day is full.
        const hasKey = Object.hasOwn(dayObj.pages, pagePath);
        if (hasKey || Object.keys(dayObj.pages).length < MAX_PAGES_PER_DAY) {
          const prev =
            hasKey &&
            typeof dayObj.pages[pagePath] === 'number' &&
            Number.isFinite(dayObj.pages[pagePath])
              ? dayObj.pages[pagePath]
              : 0;
          dayObj.pages[pagePath] = prev + 1;
        }

        // Prune days beyond the rolling retention window.
        const dayKeys = Object.keys(data.days).sort();
        if (dayKeys.length > MAX_ANALYTICS_DAYS) {
          for (const oldKey of dayKeys.slice(0, dayKeys.length - MAX_ANALYTICS_DAYS)) {
            delete data.days[oldKey];
          }
        }

        await saveAnalytics(data);
      } finally {
        state.pending = Math.max(0, state.pending - 1);
      }
    });
    state.queue = run.catch(() => {});
    await run;

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Failed to record tracking' }, { status: 500 });
  }
}
