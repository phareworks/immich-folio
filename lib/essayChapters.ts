import type { EssayBlock } from './essay';

export interface EssayChapter {
  blockIndex: number;
  id: string;
  title: string;
  level: number;
}

/**
 * Linear character scanner that strips HTML tags (and any unclosed `<` / stray
 * `>`) without regex multi-character replacement, avoiding CodeQL
 * `js/incomplete-multi-character-sanitization` findings.
 */
function stripHtmlTags(input: string): string {
  let out = '';
  let inTag = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '<') {
      inTag = true;
    } else if (ch === '>') {
      inTag = false;
    } else if (!inTag) {
      out += ch;
    }
  }
  return out;
}

/**
 * Turn a chapter heading into a stable, URL-safe anchor slug.
 * Uses Unicode letters/numbers so German umlauts, accented Latin, and CJK
 * headings keep readable, meaningful slugs instead of collapsing to empty.
 */
export function slugifyChapterHeading(text: string): string {
  return stripHtmlTags(text)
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
    const title = stripHtmlTags(block.text).trim();
    if (!title) continue;

    const base = slugifyChapterHeading(title) || `chapter-${i + 1}`;
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    const id = count === 0 ? base : `${base}-${count + 1}`;

    chapters.push({ blockIndex: i, id, title, level: block.level });
  }

  return chapters;
}

export interface EssayChapterChip {
  /** Anchor ID of the first heading in this chip group (scroll target). */
  id: string;
  /** All heading IDs covered by this chip (used by scroll-spy). */
  memberIds: string[];
  /** Display label, e.g. `"Day 2–3 · The Palm Jumeirah"`. */
  label: string;
}

const DAY_HEADING_RE = /^([\p{L}]+)\s+(\d+)(?:\s*[–-]\s*(\d+))?\s*·\s*(.+)$/u;

function parseDayHeading(
  title: string,
): { prefix: string; start: number; end: number; place: string } | null {
  const match = title.trim().match(DAY_HEADING_RE);
  if (!match) return null;
  const start = Number(match[2]);
  const end = match[3] ? Number(match[3]) : start;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return { prefix: match[1], start, end, place: match[4].trim() };
}

/**
 * Collapse consecutive same-place chapter chips into compact day ranges
 * (e.g. `Day 2 · The Palm Jumeirah` + `Day 3 · The Palm Jumeirah` →
 * `Day 2–3 · The Palm Jumeirah`) while keeping every individual heading anchor
 * intact for scroll-spy and deep links.
 */
export function groupChapterChips(chapters: readonly EssayChapter[]): EssayChapterChip[] {
  const chips: Array<
    EssayChapterChip & {
      parsed: { prefix: string; start: number; end: number; place: string } | null;
      firstTitle: string;
    }
  > = [];

  for (const ch of chapters) {
    const parsed = parseDayHeading(ch.title);
    const prev = chips[chips.length - 1];

    if (prev) {
      if (
        prev.parsed &&
        parsed &&
        prev.parsed.prefix.toLowerCase() === parsed.prefix.toLowerCase() &&
        prev.parsed.place.toLowerCase() === parsed.place.toLowerCase() &&
        parsed.start >= prev.parsed.end
      ) {
        const mergedEnd = Math.max(prev.parsed.end, parsed.end);
        prev.parsed.end = mergedEnd;
        prev.memberIds.push(ch.id);
        prev.label =
          prev.parsed.start === mergedEnd
            ? `${prev.parsed.prefix} ${prev.parsed.start} · ${prev.parsed.place}`
            : `${prev.parsed.prefix} ${prev.parsed.start}–${mergedEnd} · ${prev.parsed.place}`;
        continue;
      }

      if (!parsed && !prev.parsed && prev.firstTitle.toLowerCase() === ch.title.toLowerCase()) {
        prev.memberIds.push(ch.id);
        continue;
      }
    }

    chips.push({
      id: ch.id,
      memberIds: [ch.id],
      label: ch.title,
      parsed,
      firstTitle: ch.title,
    });
  }

  return chips.map(({ id, memberIds, label }) => ({ id, memberIds, label }));
}
