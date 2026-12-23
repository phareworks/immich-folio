import { describe, it, expect } from 'vitest';
import { extractEssayChapters, slugifyChapterHeading } from '@/lib/essayChapters';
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
});
