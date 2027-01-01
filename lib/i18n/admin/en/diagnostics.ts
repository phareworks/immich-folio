/**
 * The diagnostics page (`app/admin/components/DiagnosticsView.tsx`). The doctor's
 * findings themselves are in `doctor.ts`; the alt-text finding is built here,
 * on the page, and lives under `altText`.
 */
export const diagnostics = {
  /** Groups the checks are filed under. */
  groups: {
    connection: 'Connection',
    security: 'Security',
    content: 'Content',
  },

  /** A finding's level — shown to screen readers and in the copied report. */
  levels: {
    ok: 'OK',
    warn: 'Check',
    error: 'Problem',
  },

  /** Buttons that lead to the fix for a finding. ↗ marks one that opens the docs. */
  fixes: {
    howToSetIt: 'How to set it',
    cdnSetup: 'CDN setup',
    openSettings: 'Open settings',
    openPages: 'Open pages',
    openInPages: 'Open in Pages',
    howToFix: 'How to fix',
    howToSetUp: 'How to set it up',
    apiKeyPermissions: 'API key permissions',
  },

  altText: {
    captionsOffTitle: 'Photo descriptions are not used as alt text',
    captionsOffDetail:
      '“Photo Description” is switched off in Settings → General, so every photo on the site has an empty alt text, whatever Immich holds.',
    /** Appended to the details below, so it starts with a space. */
    unreadable: (n: number) =>
      ` ${n} ${n === 1 ? 'album' : 'albums'} could not be read and are not counted.`,
    allTitle: (total: number) => `All ${total} published photos have alt text`,
    /** `unreadable` is the sentence above, or ''. */
    allDetail: (unreadable: string) => `Every photo carries its Immich description.${unreadable}`,
    missingTitle: (n: number) =>
      `${n} published ${n === 1 ? 'photo has' : 'photos have'} no alt text`,
    missingDetail: (unreadable: string) =>
      `Folio uses the Immich description as alt text. Without one, screen readers announce nothing and search engines index nothing for the photo.${unreadable}`,
    pendingTitle: 'Checking alt text…',
    pendingDetail: 'Reading every published album; large libraries take a moment.',
    failedTitle: 'Alt text could not be checked',
    failedDetail:
      'The albums did not load. If Immich is disconnected, that is the reason — try again once it is back.',
    coverage: (described: number, total: number, percent: number) =>
      `${described} of ${total} described · ${percent}%`,
    albumMissing: (missing: number, total: number) => `${missing} of ${total} missing`,
    openInImmich: (fileName: string) => `${fileName} — open in Immich`,
    more: (n: number) => `+${n} more`,
    showPhotos: 'Show photos',
    hidePhotos: 'Hide photos',
    noteAdd: 'Add the description in Immich, then press Reload in the top bar.',
    /** `{url}` is Immich's address, shown as code. */
    noteExternal: 'Photos open at {url}, Immich’s external domain.',
    /** `{setting}` is `externalDomain` below, shown in bold. */
    noteInternal:
      'Photos open at {url} — the address Folio reaches Immich at, which your browser may not be able to open. Set {setting} in Immich (Administration → Settings → Server) and the links use that instead.',
    /** The name of the setting in Immich's own (English) interface. */
    externalDomain: 'External domain',
  },

  header: {
    kicker: 'System',
    checking: 'Checking…',
    allClear: 'Nothing needs your attention',
    attention: (n: number, total: number) => `${n} of ${total} checks want a look`,
    /** `date` is already formatted for the browser's locale. */
    lastRun: (date: string) => `Last run ${date}`,
    running: 'Running the checks…',
    runAgain: 'Run again',
    copyTitle: 'Markdown, ready to paste into an issue',
    copy: 'Copy report',
    copied: 'Copied',
  },

  errors: {
    failed: (reason: string) => `Diagnostics failed. ${reason}`,
    copyFailed: 'Could not copy — your browser refused clipboard access.',
  },

  /** The Markdown report copied to the clipboard. */
  report: {
    heading: 'Immich Folio diagnostics',
    version: (version: string) => `Version ${version}`,
  },

  vitals: {
    aria: 'Overview',
    immich: 'Immich',
    connected: 'Connected',
    disconnected: 'Disconnected',
    config: 'Config',
    valid: 'Valid',
    invalid: 'Invalid',
    notSetUp: 'Not set up',
    backups: 'Backups',
    latest: (date: string) => `latest ${date}`,
    noneYet: 'none yet',
    version: 'Version',
    available: (version: string) => `${version} available`,
    upToDate: 'up to date',
  },

  needsAttention: 'Needs attention',

  storage: {
    title: 'Storage & cache',
    backupsTitle: (n: number) => `${n} config backups`,
    backupsDetail: 'Written before every admin save, ten per file.',
    manageBackups: 'Manage backups',
    cacheTitle: (n: number) => `In-memory cache holds ${n} items`,
    cacheDetail:
      'Album lists and photo metadata from Immich. Reloading clears it and re-reads the config; the next page views are slower, nothing else.',
    diskCacheOffTitle: 'Disk image cache is off',
    diskCacheOffDetail:
      'Set CACHE_DIR to persist proxied thumbnails and previews on disk across restarts.',
    diskCacheTitle: (entries: number, usedMb: string, maxMb: string) =>
      `${entries} cached ${entries === 1 ? 'image' : 'images'} on disk (${usedMb} / ${maxMb} MB)`,
    diskCacheDetail: (hits: number, misses: number) =>
      hits + misses > 0
        ? `${Math.round((hits / (hits + misses)) * 100)}% hit rate (${hits} hits, ${misses} misses). Cleared together with the in-memory cache on Reload.`
        : 'Thumbnails and previews cached on disk. Cleared together with the in-memory cache on Reload.',
    diskCachePrewarming: (warmed: number, queued: number) =>
      `Pre-warming in background (${warmed} warmed, ${queued} queued).`,
    diskCachePrewarmed: (warmed: number, skipped: number) =>
      `Last pre-warm: ${warmed} warmed, ${skipped} already cached.`,
    diskCachePrewarmFailed: (failed: number) => `${failed} failed during pre-warming.`,
    clearing: 'Reloading…',
    clearCache: 'Reload',
    clearCacheSuccess: 'Cache cleared and config reloaded.',
    clearCacheFailed: (status: number) => `Could not clear cache (HTTP ${status}).`,
    clearCacheNetworkError: 'Could not reach the server to clear cache.',
  },

  uploadLogs: {
    title: 'Guest uploads',
    summaryTitle: (succeeded: number, duplicates: number, failed: number) =>
      `Guest uploads: ${succeeded} uploaded, ${duplicates} duplicate, ${failed} failed`,
    emptyDetail: 'No upload errors recorded since the server started.',
    recentDetail: (shown: number) =>
      `Showing the last ${shown} failed upload attempt(s) in memory. Full logs are also written to container stdout/stderr.`,
    showLog: 'Show errors',
    hideLog: 'Hide errors',
    clear: 'Clear log',
    clearing: 'Clearing…',
    clearSuccess: 'Upload log cleared.',
    clearFailed: (status: number) => `Could not clear upload log (HTTP ${status}).`,
    clearNetworkError: 'Could not reach the server to clear the upload log.',
    networkError: 'Network',
    reportHeading: 'Recent guest upload errors',
  },

  banner: {
    heading: 'Admin Diagnostic: Page loaded with 0 photos',
    leadPath: (path: string) => `The page ${path} is active in your gallery configuration`,
    leadAlbums: (count: number) => ` with ${count} configured album(s)`,
    leadEnd: ', but Immich returned no accessible albums or assets.',
    checklistTitle: 'Possible Causes & Checklist:',
    causeVisibilityTitle: 'Album access in Immich:',
    causeVisibilityDetail:
      'Check that the configured albums still exist in Immich and are readable with the current API key.',
    causeCacheTitle: 'Cache lag:',
    causeCacheDetail:
      'If you just added the album or changed permissions, use Force Reload Fresh below.',
    causeUuidTitle: 'Album UUID:',
    causeUuidDetail: 'Check in Page Builder that the album UUID matches the Immich Album ID.',
    reloadFresh: 'Force Reload Fresh (?fresh=1)',
    openPages: 'Open Page Builder',
    backToGallery: 'Back to Gallery',
    reasonAlbumNotFound: (albumSlug: string) =>
      `Album “${albumSlug}” could not be found or returned no assets from Immich.`,
    reasonSingleAlbumEmpty: (albumName: string) =>
      `Single album “${albumName}” was not found or returned 0 assets.`,
    reasonStandaloneNotFound: (slug: string) =>
      `Standalone album slug “${slug}” could not be found in published Immich albums.`,
  },
};
