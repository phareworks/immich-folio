/**
 * Subtle, theme-aware banner rendered when DEMO_MODE=true (#494).
 * Server Component — no client JavaScript needed.
 */
export function DemoBanner() {
  return (
    <div className="demo-banner" role="status">
      <span className="demo-banner__dot" aria-hidden="true" />
      <span>Demo mode — browsing bundled sample photographs with no Immich server connected.</span>
    </div>
  );
}
