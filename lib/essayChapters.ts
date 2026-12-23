import type { EssayBlock } from './essay';

export interface EssayChapter {
  blockIndex: number;
  id: string;
  title: string;
  level: number;
}

/**
 * Turn a chapter heading into a stable, URL-safe anchor slug.
 * Uses Unicode letters/numbers so German umlauts, accented Latin, and CJK
 * headings keep readable, meaningful slugs instead of collapsing to empty.
 */
export function slugifyChapterHeading(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Extract top-level chapter headings (`level <= 2`) from parsed essay blocks
 * with collision-free anchor IDs in reading order.
 */
export function extractEssayChapters(blocks: readonly EssayBlock[]): EssayChapter[] {
  const used = new Map<string, number>();
  const chapters: EssayChapter[] = [];

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.type !== 'heading' || block.level > 2) continue;
    const title = block.text.replace(/<[^>]+>/g, '').trim();
    if (!title) continue;

    const base = slugifyChapterHeading(title) || `chapter-${i + 1}`;
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    const id = count === 0 ? base : `${base}-${count + 1}`;

    chapters.push({ blockIndex: i, id, title, level: block.level });
  }

  return chapters;
}
