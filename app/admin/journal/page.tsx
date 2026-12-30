import { JournalStudio } from '../components/journal/JournalStudio';
import { getConfigOrNull } from '@/lib/config';
import { isAdminAuthenticated, isAdminEnabled } from '@/lib/admin/auth';
import { isUuid } from '@/lib/uuid';

export default async function AdminJournalPage({
  searchParams,
}: {
  searchParams?: Promise<{ fromAlbum?: string; new?: string }>;
}) {
  // Server Components under /admin execute even before AdminShell finishes its
  // client auth check. Never serialize config.mapTiles (which can carry
  // CARTO_API_KEY) into unauthenticated RSC payloads.
  const authed = isAdminEnabled() && (await isAdminAuthenticated());
  const config = authed ? getConfigOrNull() : null;
  const resolved = await searchParams;
  const fromAlbum = resolved?.fromAlbum;
  const initialAlbumId = fromAlbum && isUuid(fromAlbum) ? fromAlbum : undefined;
  const initialCreate = resolved?.new === '1' || resolved?.new === 'true';
  return (
    <JournalStudio
      mapEnabled={Boolean(config?.map)}
      mapTiles={config?.mapTiles}
      initialAlbumId={initialAlbumId}
      initialCreate={initialCreate}
    />
  );
}
