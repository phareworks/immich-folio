/**
 * Optional subpath prefix (`BASE_PATH`) for deploying Immich Folio under a
 * sub-path of a domain, e.g. `/gallery` or `/sub/portfolio`.
 *
 * Next.js bakes `basePath` into client bundles at build time. `next.config.ts`
 * normalises `process.env.BASE_PATH` and exposes it to client and server code
 * via `env: { NEXT_PUBLIC_BASE_PATH: basePath }`.
 *
 * Zero imports so this module is safe in `next.config.ts`, Client Components,
 * Server Components, `proxy.ts`, and `npm run doctor` (Node type-stripping).
 */

const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const NON_ROOT_PREFIX_RE = /^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|\/\/|#|\?)/;
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const FORBIDDEN_CHARS_RE = /[?#\\\s]/;

/**
 * Normalise a `BASE_PATH` value:
 * - empty, whitespace-only, or `/` -> `""`
 * - ensures a single leading slash and strips trailing slashes
 *   (e.g. `"portfolio/"` -> `"/portfolio"`, `"/sub/gallery/"` -> `"/sub/gallery"`)
 * - throws a descriptive Error for full URLs, protocol-relative URLs,
 *   queries, fragments, backslashes, whitespace/control characters, empty
 *   interior segments (`//`), malformed percent-encoding, or `.` / `..` segments.
 */
export function normalizeBasePath(raw: string | undefined | null): string {
  if (raw && CONTROL_CHAR_RE.test(raw)) {
    throw new Error(
      `Invalid BASE_PATH ${JSON.stringify(raw)}: must not contain control characters.`,
    );
  }
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';

  if (SCHEME_RE.test(trimmed)) {
    throw new Error(
      `Invalid BASE_PATH "${trimmed}": must be a path prefix like "/gallery", not a URL with a scheme.`,
    );
  }
  if (trimmed.startsWith('//')) {
    throw new Error(
      `Invalid BASE_PATH "${trimmed}": protocol-relative paths starting with "//" are not allowed.`,
    );
  }
  if (FORBIDDEN_CHARS_RE.test(trimmed)) {
    throw new Error(
      `Invalid BASE_PATH "${trimmed}": must not contain query strings, fragments, backslashes, or whitespace.`,
    );
  }

  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const stripped = withLeading.replace(/\/+$/, '');
  if (!stripped) return '';

  const segments = stripped.slice(1).split('/');
  for (const segment of segments) {
    if (!segment) {
      throw new Error(
        `Invalid BASE_PATH "${trimmed}": consecutive slashes are not allowed inside the path.`,
      );
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      throw new Error(`Invalid BASE_PATH "${trimmed}": malformed percent-encoding.`);
    }
    if (
      segment === '.' ||
      segment === '..' ||
      decoded === '.' ||
      decoded === '..' ||
      decoded.includes('/') ||
      decoded.includes('\\')
    ) {
      throw new Error(`Invalid BASE_PATH "${trimmed}": path traversal segments are not allowed.`);
    }
  }

  return stripped;
}

/**
 * The active normalised base path (empty string when served from the root).
 * Prefers `NEXT_PUBLIC_BASE_PATH` (inlined by `next.config.ts` at build time)
 * and falls back to `BASE_PATH` when the former is unset (e.g. in unit tests).
 */
export function getBasePath(): string {
  return normalizeBasePath(process.env.NEXT_PUBLIC_BASE_PATH ?? process.env.BASE_PATH);
}

/** True when `path` already begins with `basePath` on a path boundary. */
export function hasBasePathPrefix(path: string, basePath: string): boolean {
  if (!basePath) return false;
  if (path === basePath) return true;
  const next = path[basePath.length];
  return path.startsWith(basePath) && (next === '/' || next === '?' || next === '#');
}

/**
 * Prefix a root-relative path with the active base path.
 *
 * Leaves empty strings, external/protocol-relative URLs, query-only, hash-only,
 * and non-root-relative paths unchanged. Idempotent when `path` is already
 * prefixed with `basePath` on a segment boundary.
 */
export function withBasePath(path: string, basePath: string = getBasePath()): string {
  if (!path || NON_ROOT_PREFIX_RE.test(path) || !path.startsWith('/')) return path;
  const base = normalizeBasePath(basePath);
  if (!base) return path;
  if (hasBasePathPrefix(path, base)) return path;
  if (path === '/') return base;
  if (path.startsWith('/?') || path.startsWith('/#')) return `${base}${path.slice(1)}`;
  return `${base}${path}`;
}

/**
 * Remove a leading `basePath` prefix on a segment boundary, returning `'/'`
 * when the path equals `basePath`.
 */
export function stripBasePathPrefix(path: string, basePath: string = getBasePath()): string {
  const base = normalizeBasePath(basePath);
  if (!base || !hasBasePathPrefix(path, base)) return path;
  if (path === base) return '/';
  const rest = path.slice(base.length);
  return rest.startsWith('/') ? rest : `/${rest}`;
}

/**
 * True when an absolute URL's pathname already ends with `basePath` on a
 * segment boundary (e.g. `https://example.com/gallery` with `/gallery`).
 */
export function urlEndsWithBasePath(url: string, basePath: string = getBasePath()): boolean {
  const base = normalizeBasePath(basePath);
  if (!base) return false;
  try {
    const pathname = new URL(url).pathname.replace(/\/+$/, '');
    return pathname === base || pathname.endsWith(base);
  } catch {
    return false;
  }
}
