import Link from 'next/link';
import { IconGear, IconRefresh } from './Icons';
import { adminEn } from '@/lib/i18n/admin/en';
import type { AdminDictionary } from '@/lib/i18n/admin';

interface AdminDiagnosticBannerProps {
  slug: string;
  subpageName?: string;
  configuredAlbumCount?: number;
  reason?: string;
  dict?: AdminDictionary['diagnostics']['banner'];
}

export function AdminDiagnosticBanner({
  slug,
  subpageName,
  configuredAlbumCount = 0,
  reason,
  dict = adminEn.diagnostics.banner,
}: AdminDiagnosticBannerProps) {
  const pathLabel = subpageName ? `/${slug} (“${subpageName}”)` : `/${slug}`;
  // Encode each path segment individually and strip empty segments so a
  // percent-decoded leading slash (e.g. `/%2Fattacker.example` → `/attacker.example`)
  // can never turn `/${slug}` into a protocol-relative open redirect `//attacker.example`.
  const safePath = slug
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const reloadHref = safePath ? `/${safePath}?fresh=1` : '/?fresh=1';

  return (
    <div className="admin-diagnostic-banner" role="region" aria-label={dict.heading}>
      <div className="admin-diagnostic-banner__header">
        <svg
          width={20}
          height={20}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="svg-icon admin-diagnostic-banner__icon"
          aria-hidden="true"
        >
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </svg>
        <h2>{dict.heading}</h2>
      </div>

      <p className="admin-diagnostic-banner__lead">
        {dict.leadPath(pathLabel)}
        {configuredAlbumCount > 0 ? dict.leadAlbums(configuredAlbumCount) : ''}
        {dict.leadEnd}
      </p>

      {reason && <div className="admin-diagnostic-banner__reason">{reason}</div>}

      <div className="admin-diagnostic-banner__checklist">
        <h3>{dict.checklistTitle}</h3>
        <ul>
          <li>
            <strong>{dict.causeVisibilityTitle}</strong> {dict.causeVisibilityDetail}
          </li>
          <li>
            <strong>{dict.causeCacheTitle}</strong> {dict.causeCacheDetail}
          </li>
          <li>
            <strong>{dict.causeUuidTitle}</strong> {dict.causeUuidDetail}
          </li>
        </ul>
      </div>

      <div className="admin-diagnostic-banner__actions">
        <a href={reloadHref} className="empty-state__button">
          <IconRefresh size={14} aria-hidden="true" /> {dict.reloadFresh}
        </a>
        <Link href="/admin/pages" className="empty-state__button empty-state__button--quiet">
          <IconGear size={14} aria-hidden="true" /> {dict.openPages}
        </Link>
        <Link href="/" className="admin-diagnostic-banner__back">
          {dict.backToGallery}
        </Link>
      </div>
    </div>
  );
}
