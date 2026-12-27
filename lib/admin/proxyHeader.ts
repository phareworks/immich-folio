// These headers can be supplied by clients or generated without authentication.
const RESERVED_HEADERS = new Set([
  'accept',
  'accept-charset',
  'accept-encoding',
  'accept-language',
  'authorization',
  'cache-control',
  'connection',
  'content-length',
  'content-type',
  'cookie',
  'date',
  'expect',
  'forwarded',
  'host',
  'max-forwards',
  'origin',
  'pragma',
  'proxy-authorization',
  'range',
  'referer',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'user-agent',
  'via',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-port',
  'x-forwarded-prefix',
  'x-forwarded-proto',
  'x-forwarded-server',
  'x-forwarded-ssl',
  'x-real-ip',
  'x-requested-with',
]);

/** Return a normalized identity header name, or an empty string for unsafe names. */
export function normalizeAdminAuthHeader(raw: string | undefined): string {
  const value = raw?.trim().toLowerCase() ?? '';
  if (!/^[a-z0-9-]+$/.test(value) || RESERVED_HEADERS.has(value) || value.startsWith('sec-')) {
    return '';
  }
  return value;
}
