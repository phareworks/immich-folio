import { NextResponse } from 'next/server';
import { withAdmin } from '@/lib/admin/withAdmin';
import fs from 'fs/promises';
import path from 'path';
import { getConfigOrNull } from '@/lib/config';

const ANALYTICS_FILE = path.join(process.cwd(), 'content', 'analytics.json');

export const GET = withAdmin(async () => {
  try {
    const config = getConfigOrNull();
    let data;
    try {
      const raw = await fs.readFile(ANALYTICS_FILE, 'utf8');
      data = JSON.parse(raw);
    } catch {
      data = { summary: { totalViews: 0, lastUpdated: new Date().toISOString() }, days: {} };
    }

    // Compute top pages across all days using a Map so prototype keys like
    // `toString` or `constructor` in legacy files cannot corrupt aggregation.
    const topPagesMap = new Map<string, number>();
    let desktopCount = 0;
    let mobileCount = 0;

    for (const day of Object.values((data.days || {}) as Record<string, unknown>)) {
      if (!day || typeof day !== 'object') continue;
      const d = day as { pages?: Record<string, unknown>; devices?: Record<string, unknown> };
      for (const [p, count] of Object.entries(d.pages || {})) {
        if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
          topPagesMap.set(p, (topPagesMap.get(p) ?? 0) + count);
        }
      }
      if (typeof d.devices?.desktop === 'number' && Number.isFinite(d.devices.desktop)) {
        desktopCount += d.devices.desktop;
      }
      if (typeof d.devices?.mobile === 'number' && Number.isFinite(d.devices.mobile)) {
        mobileCount += d.devices.mobile;
      }
    }

    const topPages = Array.from(topPagesMap.entries())
      .map(([p, count]) => ({ path: p, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    return NextResponse.json({
      trackingEnabled: config?.analytics !== false,
      summary: data.summary,
      days: data.days,
      topPages,
      devices: {
        desktop: desktopCount,
        mobile: mobileCount,
      },
    });
  } catch (err) {
    console.error('[Analytics] Failed to fetch analytics:', err);
    return NextResponse.json({ error: 'Failed to fetch analytics' }, { status: 500 });
  }
});
