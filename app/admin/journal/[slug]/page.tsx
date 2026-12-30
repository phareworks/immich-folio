import { JournalStudio } from '../../components/journal/JournalStudio';
import { getConfigOrNull } from '@/lib/config';
import { isAdminAuthenticated, isAdminEnabled } from '@/lib/admin/auth';

export default async function AdminJournalEntryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const authed = isAdminEnabled() && (await isAdminAuthenticated());
  const config = authed ? getConfigOrNull() : null;
  return (
    <JournalStudio slug={slug} mapEnabled={Boolean(config?.map)} mapTiles={config?.mapTiles} />
  );
}
