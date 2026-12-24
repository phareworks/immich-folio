import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import os from 'os';
import path from 'path';
import { mkdtemp, rm } from 'fs/promises';
import {
  parseJournalMarkdown,
  serializeJournalMarkdown,
  sanitizeHtml,
  renderInlineMarkdown,
  isValidSlug,
  sanitizeSlug,
  calculateReadingTime,
  findFirstPhotoAssetId,
  findFirstAlbumRef,
} from '../journal';

describe('Journal Service & Parser', () => {
  describe('slug validation and sanitization', () => {
    it('validates safe alphanumeric and hyphenated slugs', () => {
      expect(isValidSlug('my-story-2026')).toBe(true);
      expect(isValidSlug('nordkap_journey')).toBe(true);
      expect(isValidSlug('story')).toBe(true);
    });

    it('rejects path traversal and illegal characters', () => {
      expect(isValidSlug('../etc/passwd')).toBe(false);
      expect(isValidSlug('..\\secret')).toBe(false);
      expect(isValidSlug('story/sub')).toBe(false);
      expect(isValidSlug('story?query=1')).toBe(false);
    });

    it('sanitizes titles to clean slugs', () => {
      expect(sanitizeSlug('Mein Trip nach Island & Co.!')).toBe('mein-trip-nach-island-co');
      expect(sanitizeSlug('  Nordkap 2026 -- Part 1  ')).toBe('nordkap-2026-part-1');
    });

    it('accepts NFC Unicode CJK slugs and rejects NFD combining marks or unsafe chars', () => {
      expect(isValidSlug('京都が大好き')).toBe(true);
      expect(isValidSlug('北京_2026')).toBe(true);
      expect(isValidSlug('京都か\u3099')).toBe(false);
      expect(isValidSlug('slug:with:colon')).toBe(false);
      expect(isValidSlug('')).toBe(false);
    });
  });

  describe('calculateReadingTime (CJK-aware)', () => {
    it('counts Latin words at ~200 wpm', () => {
      const text = Array.from({ length: 400 }, () => 'word').join(' ');
      expect(calculateReadingTime(text)).toEqual({ words: 400, minutes: 2 });
    });

    it('counts CJK characters at ~450 chars/min without needing spaces', () => {
      const jaText = 'あ'.repeat(900);
      expect(calculateReadingTime(jaText)).toEqual({ words: 900, minutes: 2 });

      const zhText = '摄'.repeat(450);
      expect(calculateReadingTime(zhText)).toEqual({ words: 450, minutes: 1 });

      const shortCjk = '京都の秋。';
      expect(calculateReadingTime(shortCjk)).toEqual({ words: 4, minutes: 1 });
    });

    it('combines mixed CJK characters and Latin words', () => {
      const mixed = `${'写'.repeat(450)} ${Array.from({ length: 200 }, () => 'photo').join(' ')}`;
      expect(calculateReadingTime(mixed)).toEqual({ words: 650, minutes: 2 });
    });
  });

  describe('sanitizeHtml & inline markdown', () => {
    it('makes script tags and inline events inert', () => {
      const malicious = 'Hello <script>alert(1)</script><img src="x" onerror="alert(2)">';
      const clean = sanitizeHtml(malicious);
      // The word "onerror" may well survive as text — what matters is that no
      // tag can form around it, so it is never an attribute. Testing for the
      // absence of the substring tested the old denylist, not the property.
      expect(clean).not.toContain('<');
      expect(clean).not.toContain('>');
      expect(clean).not.toContain('"');
    });

    it('formats bold, italic, and safe links', () => {
      const md = 'This is **bold** and *italic* and a [link](https://example.com).';
      const html = renderInlineMarkdown(md);
      expect(html).toContain('<strong>bold</strong>');
      expect(html).toContain('<em>italic</em>');
      expect(html).toContain('<a href="https://example.com"');
    });
  });

  describe('parseJournalMarkdown and serializeJournalMarkdown', () => {
    it('parses frontmatter and structured blocks', () => {
      const markdown = `---
title: "Nordkap Tour"
subtitle: "Auf den Spuren des Nordlichts"
date: "2026-08-14"
author: "Ralf"
coverAssetId: "cover-uuid-1"
draft: true
---

# Kapitel 1: Die Reise beginnt

Es war ein stürmischer Tag am Fjord.

> Das Licht im Norden ist unvergleichlich. -- Ralf

![asset-uuid-2:fullbleed](Blick über den Fjord)

![pair-1, pair-2](Zwei Perspektiven)`;

      const parsed = parseJournalMarkdown(markdown);

      expect(parsed.frontmatter.title).toBe('Nordkap Tour');
      expect(parsed.frontmatter.subtitle).toBe('Auf den Spuren des Nordlichts');
      expect(parsed.frontmatter.draft).toBe(true);
      expect(parsed.frontmatter.coverAssetId).toBe('cover-uuid-1');

      expect(parsed.blocks).toHaveLength(5);
      expect(parsed.blocks[0]).toEqual({
        type: 'heading',
        level: 1,
        text: 'Kapitel 1: Die Reise beginnt',
      });
      expect(parsed.blocks[1]).toEqual({
        type: 'paragraph',
        html: 'Es war ein stürmischer Tag am Fjord.',
      });
      expect(parsed.blocks[2]).toEqual({
        type: 'quote',
        text: 'Das Licht im Norden ist unvergleichlich.',
        author: 'Ralf',
      });
      expect(parsed.blocks[3]).toEqual({
        type: 'photo',
        assetId: 'asset-uuid-2',
        caption: 'Blick über den Fjord',
        layout: 'fullbleed',
      });
      expect(parsed.blocks[4]).toEqual({
        type: 'photo-pair',
        assetIds: ['pair-1', 'pair-2'],
        caption: 'Zwei Perspektiven',
      });

      expect(parsed.referencedAssetIds).toContain('cover-uuid-1');
      expect(parsed.referencedAssetIds).toContain('asset-uuid-2');
      expect(parsed.referencedAssetIds).toContain('pair-1');
      expect(parsed.referencedAssetIds).toContain('pair-2');
    });

    it('parses and serializes hidden (unlisted) frontmatter flag', () => {
      const markdown = `---\ntitle: "Unlisted Trip"\nhidden: true\n---\n\nDirect link only.`;
      const parsed = parseJournalMarkdown(markdown);
      expect(parsed.frontmatter.hidden).toBe(true);

      const serialized = serializeJournalMarkdown(parsed);
      expect(serialized).toContain('hidden: true');
      expect(parseJournalMarkdown(serialized).frontmatter.hidden).toBe(true);
    });

    it('serializes parsed journal back to markdown', () => {
      const markdown = `---
title: "Nordkap"
draft: true
---

# Title

A paragraph of text.

![photo-uuid:wide](Caption)`;

      const parsed = parseJournalMarkdown(markdown);
      const serialized = serializeJournalMarkdown(parsed);

      expect(serialized).toContain('title: "Nordkap"');
      expect(serialized).toContain('draft: true');
      expect(serialized).toContain('# Title');
      expect(serialized).toContain('A paragraph of text.');
      expect(serialized).toContain('![photo-uuid:wide](Caption)');
    });
  });

  describe('filesystem CRUD operations', () => {
    // The service resolves content/journal from process.cwd() at import time.
    // Without a temp cwd this wrote a real entry into the checkout's content/
    // — the live site's, in a deployment — and left a .deleted.bak behind.
    const testSlug = 'test-journey-nordkap';
    let root: string;
    let service: typeof import('../admin/journal-service');

    beforeEach(async () => {
      root = await mkdtemp(path.join(os.tmpdir(), 'folio-journal-crud-'));
      vi.spyOn(process, 'cwd').mockReturnValue(root);
      vi.resetModules();
      service = await import('../admin/journal-service');
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      await rm(root, { recursive: true, force: true });
    });

    it('writes, reads, lists and deletes journal files safely', async () => {
      const { writeJournalEntry, readJournalEntry, deleteJournalEntry, listJournalEntries } =
        service;
      const testContent = `---
title: "Vitest Journey"
date: "2026-08-14"
draft: false
---

Testing the journal filesystem operations.`;

      await writeJournalEntry(testSlug, testContent);

      const entry = await readJournalEntry(testSlug);
      expect(entry).not.toBeNull();
      expect(entry?.parsed.frontmatter.title).toBe('Vitest Journey');

      const all = await listJournalEntries();
      const found = all.find((e) => e.slug === testSlug);
      expect(found).toBeDefined();
      expect(found?.frontmatter.title).toBe('Vitest Journey');

      const deleted = await deleteJournalEntry(testSlug);
      expect(deleted).toBe(true);

      const checkAfter = await readJournalEntry(testSlug);
      expect(checkAfter).toBeNull();
    });

    it('supports write, backup, restore, list and delete with a CJK slug', async () => {
      const cjkSlug = '京都が大好き';
      const {
        writeJournalEntry,
        readJournalEntry,
        listJournalBackups,
        restoreJournalBackup,
        deleteJournalEntry,
      } = service;
      const v1 = `---\ntitle: "京都 V1"\ndate: "2026-10-01"\n---\n\n最初の記事。`;
      const v2 = `---\ntitle: "京都 V2"\ndate: "2026-10-02"\n---\n\n更新された記事。`;

      await writeJournalEntry(cjkSlug, v1);
      await writeJournalEntry(cjkSlug, v2);

      const backups = await listJournalBackups();
      expect(backups.some((b) => b.slug === cjkSlug && b.kind === 'save')).toBe(true);

      const readV2 = await readJournalEntry(cjkSlug);
      expect(readV2?.parsed.frontmatter.title).toBe('京都 V2');

      const restoredSlug = await restoreJournalBackup(backups[0].filename);
      expect(restoredSlug).toBe(cjkSlug);
      expect((await readJournalEntry(cjkSlug))?.parsed.frontmatter.title).toBe('京都 V1');

      expect(await deleteJournalEntry(cjkSlug)).toBe(true);
      expect(await readJournalEntry(cjkSlug)).toBeNull();
    });
  });

  describe('findFirstPhotoAssetId and findFirstAlbumRef (#903)', () => {
    it('finds photo from a photo block', () => {
      const parsed = parseJournalMarkdown('![photo-1:wide](A caption)');
      expect(findFirstPhotoAssetId(parsed.blocks)).toBe('photo-1');
      expect(findFirstAlbumRef(parsed.blocks)).toBeUndefined();
    });

    it('finds photo from a photo-pair or photo-grid block', () => {
      const pair = parseJournalMarkdown('![pair-1, pair-2](Two photos)');
      expect(findFirstPhotoAssetId(pair.blocks)).toBe('pair-1');

      const grid = parseJournalMarkdown('![grid-1, grid-2, grid-3](A grid)');
      expect(findFirstPhotoAssetId(grid.blocks)).toBe('grid-1');
    });

    it('finds photo from a map block with photo items', () => {
      const mapContent = '::map\nphoto: map-photo-1\n10, 20';
      const parsed = parseJournalMarkdown(mapContent);
      expect(findFirstPhotoAssetId(parsed.blocks)).toBe('map-photo-1');
    });

    it('finds album reference when no direct photo is present', () => {
      const albumContent = '::album album-xyz\nskip: 2\ncount: 5\nlayout: grid';
      const parsed = parseJournalMarkdown(albumContent);
      expect(findFirstPhotoAssetId(parsed.blocks)).toBeUndefined();
      expect(findFirstAlbumRef(parsed.blocks)).toEqual({ albumId: 'album-xyz', skip: 2 });
    });

    it('expands album block if albumLookup is supplied', () => {
      const albumContent = '::album album-xyz\nskip: 1\ncount: 5\nlayout: grid';
      const parsed = parseJournalMarkdown(albumContent);
      const lookup = (id: string) =>
        id === 'album-xyz' ? [{ id: 'album-asset-0' }, { id: 'album-asset-1' }] : undefined;
      expect(findFirstPhotoAssetId(parsed.blocks, lookup)).toBe('album-asset-1');
    });
  });
});
