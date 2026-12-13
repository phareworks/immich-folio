/**
 * Helpers for validating, parsing, and formatting `coverPosition` (CSS
 * `object-position`) in AlbumDrawer, matching `lib/config/index.ts`.
 */

const KEYWORD_RE = /^(center|top|bottom|left|right)( (center|top|bottom|left|right))?$/;
const PERCENT_RE = /^(\d{1,3})% (\d{1,3})%$/;

const KEYWORD_X: Record<string, number> = {
  left: 0,
  center: 50,
  right: 100,
};

const KEYWORD_Y: Record<string, number> = {
  top: 0,
  center: 50,
  bottom: 100,
};

export const COVER_POSITION_PRESETS = [
  { id: 'center', value: '50% 50%' },
  { id: 'top', value: '50% 0%' },
  { id: 'bottom', value: '50% 100%' },
  { id: 'left', value: '0% 50%' },
  { id: 'right', value: '100% 50%' },
] as const;

export function isValidCoverPosition(value: string): boolean {
  const pos = value.trim();
  if (!pos) return false;
  if (KEYWORD_RE.test(pos)) return true;
  const match = PERCENT_RE.exec(pos);
  if (!match) return false;
  const x = Number(match[1]);
  const y = Number(match[2]);
  return x >= 0 && x <= 100 && y >= 0 && y <= 100;
}

export function parseCoverPositionPercent(value?: string): { x: number; y: number } {
  const pos = (value ?? '').trim();
  if (!pos) return { x: 50, y: 50 };

  const pct = PERCENT_RE.exec(pos);
  if (pct) {
    return {
      x: Math.min(100, Math.max(0, Number(pct[1]))),
      y: Math.min(100, Math.max(0, Number(pct[2]))),
    };
  }

  if (KEYWORD_RE.test(pos)) {
    const parts = pos.split(' ');
    let x = 50;
    let y = 50;
    for (const part of parts) {
      if (part in KEYWORD_X && part !== 'center') x = KEYWORD_X[part];
      if (part in KEYWORD_Y && part !== 'center') y = KEYWORD_Y[part];
    }
    return { x, y };
  }

  return { x: 50, y: 50 };
}

export function formatCoverPosition(x: number, y: number): string {
  const clampedX = Math.min(100, Math.max(0, Math.round(x)));
  const clampedY = Math.min(100, Math.max(0, Math.round(y)));
  return `${clampedX}% ${clampedY}%`;
}
