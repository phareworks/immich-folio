import { getBasePath, stripBasePathPrefix, urlEndsWithBasePath, withBasePath } from '../basePath';

/**
 * Helpers for turning site-relative paths into copyable public URLs in Admin.
 *
 * When `siteUrl` (from Settings › SEO or `SITE_URL`) is configured, admin
 * copy/share links use it instead of `window.location.origin`, so accessing
 * the admin panel via a LAN host/port still produces public links (#922).
 */

export function resolvePublicBaseUrl(
  siteUrl: string | null | undefined,
  fallbackOrigin?: string,
): string {
  const configured = siteUrl?.trim().replace(/\/+$/, '');
  if (configured) return configured;
  const fallback = fallbackOrigin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  return fallback.trim().replace(/\/+$/, '');
}

export function buildPublicLink(
  siteUrl: string | null | undefined,
  path: string,
  fallbackOrigin?: string,
): string {
  const base = resolvePublicBaseUrl(siteUrl, fallbackOrigin);
  if (!path) return base;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const basePath = getBasePath();
  if (!basePath) return `${base}${normalizedPath}`;
  if (!base) return withBasePath(normalizedPath, basePath);
  if (urlEndsWithBasePath(base, basePath)) {
    const stripped = stripBasePathPrefix(normalizedPath, basePath);
    return stripped === '/' ? base : `${base}${stripped}`;
  }
  return `${base}${withBasePath(normalizedPath, basePath)}`;
}
