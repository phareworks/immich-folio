import { NextResponse } from 'next/server';
import { withAdmin } from '@/lib/admin/withAdmin';
import { immich } from '@/lib/immich';
import { getConfig } from '@/lib/config';
import { cache } from '@/lib/cache';
import { diskImageCache } from '@/lib/diskCache';
import { getPrewarmStatus } from '@/lib/diskCachePrewarm';
import { getProofUploadLogSnapshot } from '@/lib/proofUploadLog';
import { listBackups, readGalleryYaml, readSettingsYaml } from '@/lib/admin/yaml-service';
import { getUpdateStatus } from '@/lib/updateCheck';

export const GET = withAdmin(async () => {
  const [
    immichOk,
    galleryResult,
    settingsValid,
    galleryBackups,
    settingsBackups,
    update,
    diskStats,
  ] = await Promise.all([
    immich.ping().catch((err) => {
      console.error('[Admin API] Immich ping failed:', err);
      return false;
    }),
    readGalleryYaml()
      .then((gallery) => ({ galleryValid: !!gallery, galleryMissing: !gallery }))
      .catch((err) => {
        console.error('[Admin API] Gallery YAML parse failed:', err);
        return { galleryValid: false, galleryMissing: false };
      }),
    readSettingsYaml()
      .then(() => true)
      .catch((err) => {
        console.error('[Admin API] Settings YAML parse failed:', err);
        return false;
      }),
    listBackups('gallery.yaml'),
    listBackups('settings.yaml'),
    // Answered from a day-long cache and never throws, so a blocked or offline
    // instance still gets the rest of its status.
    getUpdateStatus(),
    diskImageCache.stats(),
  ]);

  const { galleryValid, galleryMissing } = galleryResult;
  const backupCount = galleryBackups.length + settingsBackups.length;

  // Find timestamp of the latest backup
  let lastBackup: string | null = null;
  const allBackups = [...galleryBackups, ...settingsBackups].sort().reverse();
  if (allBackups.length > 0) {
    // Filename format: filename.yaml.2026-05-31T17-30-00-000Z.bak
    const match = allBackups[0].match(/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}/);
    if (match) {
      lastBackup = match[0].replace(/-/g, ':').replace(/(\d{4}):(\d{2}):(\d{2})T/, '$1-$2-$3T');
    } else {
      lastBackup = allBackups[0]; // fallback
    }
  }

  const config = getConfig();

  return NextResponse.json({
    immich: {
      status: immichOk ? 'connected' : 'disconnected',
    },
    setup: {
      complete: !config.needsSetup,
      credentials: config.needsCredentials ? 'missing' : 'present',
      gallery: config.needsGallery ? 'missing' : 'present',
    },
    config: {
      status: galleryValid && settingsValid ? 'valid' : galleryMissing ? 'setup' : 'invalid',
      gallery: galleryValid ? 'valid' : galleryMissing ? 'missing' : 'invalid',
      settings: settingsValid ? 'valid' : 'invalid',
    },
    cache: {
      size: cache.size,
      disk: diskStats,
      prewarm: getPrewarmStatus(),
    },
    backups: {
      count: backupCount,
      lastBackup,
    },
    proofUploads: getProofUploadLogSnapshot(),
    update,
  });
});
