/**
 * SubpageFootNav — symmetric "← previous / next →" foot navigation between
 * top-level subpages in nav order (#591, #933).
 *
 * Distinct from `SubpageNav`, which renders the header's nav links.
 */

import Link from 'next/link';
import { getServerDictionary } from '@/lib/i18n/server';

export interface SubpageNavItem {
  slug: string;
  name: string;
}

interface SubpageFootNavProps {
  prev?: SubpageNavItem;
  next?: SubpageNavItem;
}

function Chevron({ direction }: { direction: 'prev' | 'next' }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points={direction === 'prev' ? '15 18 9 12 15 6' : '9 18 15 12 9 6'} />
    </svg>
  );
}

export function SubpageFootNav({ prev, next }: SubpageFootNavProps) {
  const t = getServerDictionary();
  if (!prev && !next) return null;

  return (
    <nav className="album-nav" aria-label={t.subpage.subpageNavAria}>
      {prev ? (
        <Link
          href={`/${prev.slug}`}
          className="album-nav__link album-nav__link--prev"
          aria-label={t.subpage.prevSubpageAria(prev.name)}
        >
          <Chevron direction="prev" />
          <span className="album-nav__text">
            <span className="album-nav__kicker">{t.subpage.prevSubpage}</span>
            <span className="album-nav__name">{prev.name}</span>
          </span>
        </Link>
      ) : (
        /* Holds the next link against the right edge when there is no previous. */
        <span aria-hidden="true" />
      )}
      {next && (
        <Link
          href={`/${next.slug}`}
          className="album-nav__link album-nav__link--next"
          aria-label={t.subpage.nextSubpageAria(next.name)}
        >
          <span className="album-nav__text">
            <span className="album-nav__kicker">{t.subpage.nextSubpage}</span>
            <span className="album-nav__name">{next.name}</span>
          </span>
          <Chevron direction="next" />
        </Link>
      )}
    </nav>
  );
}
