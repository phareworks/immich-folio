import { NextResponse } from 'next/server';
import { withAdmin } from '@/lib/admin/withAdmin';
import {
  sanitizeSlug,
  isValidSlug,
  parseJournalMarkdown,
  serializeJournalMarkdown,
  type JournalFrontmatter,
} from '@/lib/journal';
import { hashFrontmatterPassword } from '@/lib/admin/passwordHashing';
import { isUuid } from '@/lib/uuid';
import {
  listJournalEntries,
  writeJournalEntry,
  readJournalEntry,
} from '@/lib/admin/journal-service';
import { schedulePrewarmPublished } from '@/lib/diskCachePrewarm';

export const GET = withAdmin(async () => {
  try {
    const entries = await listJournalEntries();
    return NextResponse.json({ entries });
  } catch (err) {
    console.error('[Admin API] Failed to list journal entries:', err);
    return NextResponse.json({ error: 'Failed to list journal entries' }, { status: 500 });
  }
});

export const POST = withAdmin(async (request: Request) => {
  try {
    const body = await request.json();
    const rawTitle = typeof body.title === 'string' ? body.title.trim() : 'Untitled';
    const slug = sanitizeSlug(typeof body.slug === 'string' && body.slug ? body.slug : rawTitle);

    if (!isValidSlug(slug)) {
      return NextResponse.json({ error: 'Invalid slug' }, { status: 400 });
    }

    const existing = await readJournalEntry(slug);
    if (existing) {
      return NextResponse.json(
        { error: 'A journal entry with this slug already exists' },
        { status: 409 },
      );
    }

    const coverAssetId =
      typeof body.coverAssetId === 'string' && body.coverAssetId.trim()
        ? body.coverAssetId.trim()
        : undefined;
    if (coverAssetId && !isUuid(coverAssetId)) {
      return NextResponse.json({ error: 'Invalid coverAssetId' }, { status: 400 });
    }

    const frontmatter: JournalFrontmatter = {
      title: rawTitle,
      date: new Date().toISOString().slice(0, 10),
      draft: true,
      ...(typeof body.subtitle === 'string' && body.subtitle ? { subtitle: body.subtitle } : {}),
      ...(typeof body.author === 'string' && body.author ? { author: body.author } : {}),
      ...(coverAssetId ? { coverAssetId } : {}),
    };

    let initialMarkdown: string;
    if (typeof body.content === 'string' && body.content.trim()) {
      const parsed = parseJournalMarkdown(body.content);
      if (parsed.frontmatter.coverAssetId && !isUuid(parsed.frontmatter.coverAssetId)) {
        return NextResponse.json({ error: 'Invalid coverAssetId in frontmatter' }, { status: 400 });
      }
      initialMarkdown = await hashFrontmatterPassword(serializeJournalMarkdown(parsed), null);
    } else {
      initialMarkdown = serializeJournalMarkdown({
        frontmatter,
        blocks: [],
        referencedAssetIds: [],
      });
    }

    await writeJournalEntry(slug, initialMarkdown);
    schedulePrewarmPublished('journal-save');
    const created = await readJournalEntry(slug);

    return NextResponse.json({ success: true, entry: created }, { status: 201 });
  } catch (err) {
    console.error('[Admin API] Failed to create journal entry:', err);
    return NextResponse.json({ error: 'Failed to create journal entry' }, { status: 500 });
  }
});
