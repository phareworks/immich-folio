import { getConfig } from '@/lib/config';
import { isUuid } from '@/lib/uuid';
import { TravelAssistant } from '../../components/journal/travel/TravelAssistant';

export default async function TravelAssistantPage({
  searchParams,
}: {
  searchParams?: Promise<{ album?: string }>;
}) {
  const config = getConfig();
  const resolved = await searchParams;
  const rawAlbum = resolved?.album;
  const initialAlbumId = rawAlbum && isUuid(rawAlbum) ? rawAlbum : undefined;

  return (
    <TravelAssistant
      initialAlbumId={initialAlbumId}
      mapEnabled={config.map}
      mapTiles={config.mapTiles}
    />
  );
}
