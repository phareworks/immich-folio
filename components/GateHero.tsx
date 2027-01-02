'use client';

/**
 * The site password page in the shape of the home page.
 *
 * Uses the home page's own hero classes (app/(home)/page.tsx), so every preset
 * dresses both pages alike. The form stands where the home page has its links:
 * the links would give away the shape of a site that is still locked.
 */

import type { ReactNode } from 'react';
import Image from 'next/image';
import type { ThemeConfig } from '@/lib/config/schema';
import type { GateImage } from '@/lib/gate';
import { HeroCarousel } from './HeroCarousel';
import styles from './PasswordGate.module.css';

interface GateHeroProps {
  heroStyle: ThemeConfig['heroStyle'];
  title: string;
  kicker?: string;
  images: GateImage[];
  children: ReactNode;
}

export function GateHero({ heroStyle, title, kicker, images, children }: GateHeroProps) {
  // The wrappers stand in for the home page's <FadeIn>; presets order by them.
  const text = (
    <>
      <div>
        <h1 className="hero__title">{title}</h1>
      </div>
      {kicker && (
        <div>
          <p className="hero__subtitle">{kicker}</p>
        </div>
      )}
    </>
  );
  const panel = <div className={styles.panel}>{children}</div>;
  const picture = (sizes?: string) =>
    images.length > 0 ? (
      <HeroCarousel images={images} sizes={sizes} />
    ) : (
      <div className={styles.stock} aria-hidden="true" />
    );

  switch (heroStyle) {
    case 'typographic':
    case 'minimal':
      return (
        <div className={`hero hero--${heroStyle}`}>
          <div className="hero__content">
            {text}
            {heroStyle === 'typographic' && <div className="hero__divider" />}
            {panel}
          </div>
        </div>
      );

    case 'cover':
    case 'fullbleed':
      return (
        <div className={`hero hero--${heroStyle}`}>
          {picture()}
          <div className={`hero__${heroStyle}-overlay`}>
            {text}
            {panel}
          </div>
        </div>
      );

    case 'stacked':
      return (
        <div className="hero hero--stacked">
          <div className="hero__stacked-image">
            {picture()}
            <div className="hero__stacked-overlay">{text}</div>
          </div>
          {panel}
        </div>
      );

    case 'mosaic':
      return (
        <div className="hero hero--mosaic">
          {images.length > 0 ? (
            <div className="hero__mosaic-grid">
              {images.map((img, i) => (
                <div key={i} className={`hero__mosaic-cell hero__mosaic-cell--${i + 1}`}>
                  <Image
                    src={img.src}
                    alt=""
                    fill
                    sizes="(max-width: 640px) 100vw, 50vw"
                    priority={i < 2}
                    {...(img.blurDataURL
                      ? { placeholder: 'blur' as const, blurDataURL: img.blurDataURL }
                      : {})}
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="hero__mosaic-grid">
              <div className={`hero__mosaic-cell ${styles.wholeMosaic}`}>{picture()}</div>
            </div>
          )}
          <div className="hero__mosaic-overlay">
            {text}
            {panel}
          </div>
        </div>
      );

    default:
      return (
        <div className="hero hero--split">
          <div className="hero__left">
            <div className="hero__content">
              {text}
              {panel}
            </div>
          </div>
          <div className="hero__right">{picture('(max-width: 640px) 100vw, 50vw')}</div>
        </div>
      );
  }
}
