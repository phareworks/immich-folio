import { describe, it, expect } from 'vitest';
import {
  extractEssayChapters,
  groupChapterChips,
  slugifyChapterHeading,
} from '@/lib/essayChapters';
import type { EssayBlock } from '@/lib/essay';

describe('slugifyChapterHeading', () => {
  it('normalizes diacritics and punctuation into clean anchor slugs', () => {
    expect(slugifyChapterHeading('Day 1–3 · Schönefeld & Zürich')).toBe(
      'day-1-3-schonefeld-zurich',
    );
    expect(slugifyChapterHeading('Café de Flore!')).toBe('cafe-de-flore');
  });

  it('preserves non-Latin letters such as CJK characters', () => {
    expect(slugifyChapterHeading('東京 2026')).toBe('東京-2026');
  });
});

describe('extractEssayChapters', () => {
  it('collects only level <= 2 headings and ignores subheadings and other blocks', () => {
    const blocks: EssayBlock[] = [
      { type: 'paragraph', html: 'Intro' },
      { type: 'heading', level: 1, text: 'Arrival' },
      { type: 'heading', level: 2, text: 'Day 1 · Lusail' },
      { type: 'heading', level: 3, text: 'Lunch spot' },
      { type: 'photo', assetId: 'p1', layout: 'contained' },
      { type: 'heading', level: 2, text: 'Day 2 · Doha' },
    ];

    expect(extractEssayChapters(blocks)).toEqual([
      { blockIndex: 1, id: 'arrival', title: 'Arrival', level: 1 },
      { blockIndex: 2, id: 'day-1-lusail', title: 'Day 1 · Lusail', level: 2 },
      { blockIndex: 5, id: 'day-2-doha', title: 'Day 2 · Doha', level: 2 },
    ]);
  });

  it('deduplicates repeated headings with numeric suffixes', () => {
    const blocks: EssayBlock[] = [
      { type: 'heading', level: 2, text: 'Day 3 · Doha' },
      { type: 'heading', level: 2, text: 'Day 3 · Doha' },
      { type: 'heading', level: 2, text: 'Day 3 · Doha' },
    ];

    expect(extractEssayChapters(blocks).map((c) => c.id)).toEqual([
      'day-3-doha',
      'day-3-doha-2',
      'day-3-doha-3',
    ]);
  });

  it('strips nested and malformed HTML tags without leaving angle brackets behind', () => {
    const blocks: EssayBlock[] = [
      { type: 'heading', level: 2, text: '<<script>alert(1)</script>Day 1 · <em>Tokyo</em>' },
    ];
    const [chapter] = extractEssayChapters(blocks);
    expect(chapter.title).not.toContain('<');
    expect(chapter.title).not.toContain('>');
    expect(chapter.title).toContain('Day 1 · Tokyo');
    expect(slugifyChapterHeading('<<script>Day 1 · <em>Tokyo</em>')).toBe('day-1-tokyo');
  });
});

describe('groupChapterChips', () => {
  it('merges consecutive same-place days into ranges and leaves non-adjacent repeats separate', () => {
    const chapters = extractEssayChapters([
      { type: 'heading', level: 2, text: 'Day 1 · Bönningstedt' },
      { type: 'heading', level: 2, text: 'Day 2 · Bönningstedt' },
      { type: 'heading', level: 2, text: 'Day 2 · The Palm Jumeirah' },
      { type: 'heading', level: 2, text: 'Day 3 · The Palm Jumeirah' },
      { type: 'heading', level: 2, text: 'Day 3 · Bur Dubai' },
      { type: 'heading', level: 2, text: 'Day 4 · The Palm Jumeirah' },
    ]);

    expect(groupChapterChips(chapters)).toEqual([
      {
        id: 'day-1-bonningstedt',
        memberIds: ['day-1-bonningstedt', 'day-2-bonningstedt'],
        label: 'Day 1–2 · Bönningstedt',
      },
      {
        id: 'day-2-the-palm-jumeirah',
        memberIds: ['day-2-the-palm-jumeirah', 'day-3-the-palm-jumeirah'],
        label: 'Day 2–3 · The Palm Jumeirah',
      },
      {
        id: 'day-3-bur-dubai',
        memberIds: ['day-3-bur-dubai'],
        label: 'Day 3 · Bur Dubai',
      },
      {
        id: 'day-4-the-palm-jumeirah',
        memberIds: ['day-4-the-palm-jumeirah'],
        label: 'Day 4 · The Palm Jumeirah',
      },
    ]);
  });

  it('merges localized German day ranges and identical plain headings', () => {
    const german = extractEssayChapters([
      { type: 'heading', level: 2, text: 'Tag 1 · München' },
      { type: 'heading', level: 2, text: 'Tag 2–3 · München' },
      { type: 'heading', level: 2, text: 'Highlights' },
      { type: 'heading', level: 2, text: 'Highlights' },
    ]);

    expect(groupChapterChips(german)).toEqual([
      {
        id: 'tag-1-munchen',
        memberIds: ['tag-1-munchen', 'tag-2-3-munchen'],
        label: 'Tag 1–3 · München',
      },
      {
        id: 'highlights',
        memberIds: ['highlights', 'highlights-2'],
        label: 'Highlights',
      },
    ]);
  });
});
