import { getConfigOrNull } from '@/lib/config';
import { isAdminAuthenticated, isAdminEnabled } from '@/lib/admin/auth';
import { isUuid } from '@/lib/uuid';
import { TravelAssistant } from '../../components/journal/travel/TravelAssistant';

export default async function TravelAssistantPage({
  searchParams,
}: {
  searchParams?: Promise<{ album?: string }>;
}) {
  const authed = isAdminEnabled() && (await isAdminAuthenticated());
  const config = authed ? getConfigOrNull() : null;
  const resolved = await searchParams;
  const rawAlbum = resolved?.album;
  const initialAlbumId = rawAlbum && isUuid(rawAlbum) ? rawAlbum : undefined;

  return (
    <TravelAssistant
      initialAlbumId={initialAlbumId}
      mapEnabled={Boolean(config?.map)}
      mapTiles={config?.mapTiles}
    />
  );
}
