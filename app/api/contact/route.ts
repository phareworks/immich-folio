/**
 * Contact form submission (#702). POST /api/contact
 * { name, email, message, website (honeypot), startedAt }
 *
 * The message is stored under content/messages/ and the owner is notified
 * through contact.notifyUrl when one is set (lib/contact.ts).
 */

import { NextRequest, NextResponse } from 'next/server';
import { getConfig } from '@/lib/config';
import { notifyNewMessage, saveMessage, validateContact } from '@/lib/contact';
import { checkRateLimit, getClientIp, retryAfterSeconds } from '@/lib/rate-limit';
import { readJsonBodyCapped } from '@/lib/requestBody';
import { checkWriteOrigin } from '@/lib/originCheck';

/** A person sends one message, maybe a correction. Three a minute is generous. */
const CONTACT_RPM = 3;

/** Bodies larger than any valid message plus its fields are refused unread. */
const MAX_BODY_BYTES = 16 * 1024;

export async function POST(request: NextRequest) {
  const csrfDenied = checkWriteOrigin(request);
  if (csrfDenied) return csrfDenied;

  const config = getConfig();
  if (!config.contact.enabled) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  // No site-lock check, on purpose: proxy.ts serves /contact to a locked site,
  // because the Impressum links the form as its second contact channel. The
  // honeypot, the fill-time check, the rate limit and the inbox cap below are
  // what stand between a stranger and content/messages/, locked or not.

  const ip = getClientIp(request);
  const { success, resetAt } = checkRateLimit(`contact:${ip}`, CONTACT_RPM);
  if (!success) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers: { 'Retry-After': String(retryAfterSeconds(resetAt)) } },
    );
  }

  const parsed = await readJsonBodyCapped(request, MAX_BODY_BYTES);
  if (!parsed.ok) {
    return parsed.reason === 'too-large'
      ? NextResponse.json({ error: 'Too large' }, { status: 413 })
      : NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
  const body = parsed.data && typeof parsed.data === 'object' ? parsed.data : {};

  const result = validateContact(body as Record<string, unknown>);
  if (!result.ok) {
    // A bot gets the same answer as a person, so it has nothing to tune against.
    if (result.reason === 'spam') return NextResponse.json({ ok: true });
    // A submission on an expired page is not a bot signal to hide (#904).
    if (result.reason === 'expired') {
      return NextResponse.json({ error: 'Expired' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Invalid message' }, { status: 400 });
  }

  const saved = await saveMessage(
    { name: result.name, email: result.email, message: result.message },
    config.contact.retentionDays,
  );
  if (saved === 'full') {
    console.warn('[Folio] contact: inbox is full, message refused');
    return NextResponse.json({ error: 'Inbox full' }, { status: 503 });
  }

  const inboxUrl = config.siteUrl ? `${config.siteUrl.replace(/\/$/, '')}/admin/messages` : null;
  // Fire-and-forget so a slow or unreachable webhook never blocks the visitor's response.
  void notifyNewMessage(config.contact.notifyUrl, inboxUrl).catch((err) => {
    console.warn('[Folio] contact: notification failed:', (err as Error).message);
  });

  return NextResponse.json({ ok: true });
}
