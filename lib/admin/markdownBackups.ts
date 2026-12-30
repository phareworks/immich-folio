/**
 * Shared path containment and rotating backup helpers for markdown content
 * services (`journal-service.ts` and `pages-service.ts`).
 */

import fs from 'fs/promises';
import path from 'path';
import { isValidSlug } from '../journal';

const MAX_MARKDOWN_BACKUPS = 10;

/**
 * Names written into `.backups/`, and the only ones restored from:
 * `<slug>.md.<timestamp>[.deleted|.pre-restore].bak`.
 * `[\p{L}\p{N}_-]` matches the `isValidSlug` alphabet (Unicode NFC) and
 * neither `/` nor `.`.
 */
const MARKDOWN_BACKUP_NAME = /^([\p{L}\p{N}_-]+)\.md\.[\w-]+\.(?:(deleted|pre-restore)\.)?bak$/u;

export interface MarkdownBackup {
  filename: string;
  slug: string;
  /** `save` rotates; `deleted` and `pre-restore` snapshots are never pruned. */
  kind: 'save' | 'deleted' | 'pre-restore';
}

/**
 * Join a filename onto a directory, or return null if the result would escape it.
 * `isValidSlug()` already rejects dots and separators; this provides a second lock
 * and an explicit path-containment barrier.
 */
export function containedPath(dir: string, filename: string): string | null {
  const base = path.resolve(dir);
  const resolved = path.resolve(base, filename);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) return null;
  return resolved;
}

/** Parse and validate a backup filename, or return null if unrecognised. */
export function parseMarkdownBackupFilename(
  backupFilename: string,
): { slug: string; kind: MarkdownBackup['kind'] } | null {
  const normalized = backupFilename.normalize('NFC');
  const match = MARKDOWN_BACKUP_NAME.exec(normalized);
  if (!match || path.basename(backupFilename) !== backupFilename || !isValidSlug(match[1])) {
    return null;
  }
  return {
    slug: match[1],
    kind: (match[2] ?? 'save') as MarkdownBackup['kind'],
  };
}

/** Copy a markdown file into `backupDir`. Throws when the copy fails. */
export async function snapshotMarkdownFile(
  backupDir: string,
  filePath: string,
  filename: string,
  kind?: 'deleted' | 'pre-restore',
): Promise<void> {
  await fs.mkdir(backupDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const suffix = kind ? `.${kind}` : '';
  const backupPath = containedPath(backupDir, `${filename}.${timestamp}${suffix}.bak`);
  if (!backupPath) {
    throw new Error(`Refusing to write a backup outside ${backupDir}: "${filename}"`);
  }
  await fs.copyFile(filePath, backupPath);
}

/**
 * Keep the newest `maxBackups` save backups AND the newest `maxBackups`
 * pre-restore snapshots of one entry (counted separately so saves never push
 * out a restore undo snapshot); deleted snapshots stay untouched.
 */
export async function pruneMarkdownBackups(
  backupDir: string,
  filename: string,
  maxBackups = MAX_MARKDOWN_BACKUPS,
): Promise<void> {
  const targetFilename = filename.normalize('NFC');
  const entries = await fs.readdir(backupDir);
  const saveBackups: string[] = [];
  const preRestoreBackups: string[] = [];

  for (const f of entries) {
    const match = MARKDOWN_BACKUP_NAME.exec(f.normalize('NFC'));
    if (match === null || `${match[1]}.md` !== targetFilename) continue;
    if (match[2] === undefined) saveBackups.push(f);
    else if (match[2] === 'pre-restore') preRestoreBackups.push(f);
  }

  for (const group of [saveBackups.sort(), preRestoreBackups.sort()]) {
    for (const old of group.slice(0, Math.max(0, group.length - maxBackups))) {
      await fs.unlink(path.join(backupDir, old)).catch(() => {});
    }
  }
}

/** Every markdown backup in `backupDir`, newest filename first. */
export async function listMarkdownBackups(backupDir: string): Promise<MarkdownBackup[]> {
  let files: string[];
  try {
    files = await fs.readdir(backupDir);
  } catch {
    return [];
  }
  return files
    .map((filename) => {
      const parsed = parseMarkdownBackupFilename(filename);
      if (!parsed) return null;
      return { filename, slug: parsed.slug, kind: parsed.kind };
    })
    .filter((b): b is MarkdownBackup => b !== null)
    .sort((a, b) => b.filename.localeCompare(a.filename));
}
