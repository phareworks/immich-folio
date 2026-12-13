import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const studioCss = readFileSync(
  join(root, 'app/admin/components/journal/journal-studio.css'),
  'utf8',
);
const tokensCss = readFileSync(join(root, 'app/admin/styles/tokens.css'), 'utf8');

function ruleBody(css: string, selector: string): string {
  const idx = css.indexOf(`${selector} {`);
  expect(idx).toBeGreaterThanOrEqual(0);
  const end = css.indexOf('}', idx);
  return css.slice(idx, end);
}

describe('Journal Studio CSS theme tokens', () => {
  it('defines light-mode admin surface and contrast tokens in tokens.css', () => {
    expect(tokensCss).toContain('--admin-bg-raised: #ffffff;');
    expect(tokensCss).toContain('--admin-text: #1a1a1a;');
    expect(tokensCss).toContain('--admin-accent: #1d4ed8;');
    expect(tokensCss).toContain('--admin-success: #166534;');
    expect(tokensCss).toContain('--admin-warning: #92400e;');
    expect(tokensCss).toContain('--admin-error: #b91c1c;');
  });

  it('does not reference the undefined --admin-surface token', () => {
    expect(studioCss).not.toContain('--admin-surface');
  });

  it('uses adaptive admin tokens for modal card, topbar, and raw editor', () => {
    const modalCard = ruleBody(studioCss, '.journal-modal-card');
    expect(modalCard).toContain('background: var(--admin-bg-raised);');
    expect(modalCard).toContain('color: var(--admin-text);');
    expect(modalCard).not.toContain('#18181b');

    const topbar = ruleBody(studioCss, '.journal-editor-topbar');
    expect(topbar).toContain('background: var(--admin-bg-raised);');
    expect(topbar).not.toContain('#18181b');

    const rawEditor = ruleBody(studioCss, '.journal-raw-markdown-editor');
    expect(rawEditor).toContain('background: var(--admin-bg-input);');
    expect(rawEditor).toContain('color: var(--admin-text);');
    expect(rawEditor).not.toContain('#f4f4f5');

    const cardMeta = ruleBody(studioCss, '.journal-admin-card-meta');
    expect(cardMeta).not.toContain('opacity:');
    expect(cardMeta).toContain('color: var(--admin-text-secondary);');
  });
});
