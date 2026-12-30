import { cookies } from 'next/headers';
import { immich } from '@/lib/immich';
import { isAuthenticated, isProtected, withoutLockedAlbums } from '@/lib/auth';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { parseEssayMarkdown, type EssayBlock, type ParsedEssay } from '@/lib/essay';
import { pinsForEntry } from '@/lib/journalMap';
import { expandAlbumBlocks } from '@/lib/journalAlbum';
import { mapBlockAssetIds } from '@/lib/journal';
import { assetLocationPrecisionMap } from '@/lib/assetLocation';
import { strictestPrecision, type LocationPrecision } from '@/lib/mapPrecision';
import { resolveEssayFile, generatedEssayCaption } from '@/lib/essaySource';
import { encodeAssetId } from '@/lib/tokens';
import { getServerDictionary } from '@/lib/i18n/server';
import PasswordGate from '@/components/PasswordGate';
import { SubpageFootNav } from '@/components/SubpageFootNav';
import { EssayView } from '../EssayView';
import { loadAlbumBlocks } from '../essayPayload';
import { toPhotoItems } from '../photoItems';
import type { PageContext } from '../pageContext';
import type { PathTarget } from '../resolvePath';
import { getSubpageNeighbours } from './shared';

export async function renderStory(
  target: Extract<PathTarget, { kind: 'story' }>,
  ctx: PageContext,
  forceFresh: boolean,
) {
  const { slug, subpage, albums } = target;
  const { config } = ctx;
  const cookieStore = await cookies();
  let essayParsed: ParsedEssay | null = null;

  if (subpage.essayText) {
    essayParsed = parseEssayMarkdown(subpage.essayText);
  } else if (subpage.essayFile) {
    // A borrowed journal entry keeps its own draft flag and password.
    const file = resolveEssayFile(subpage.essayFile, {
      isAdmin: await isAdminAuthenticated({ allowProxyHeader: false }),
      getCookie: (name) => cookieStore.get(name)?.value,
    });
    if (file.status === 'locked') {
      // The subpage's own title, which the nav already shows — not the
      // borrowed entry's, which the journal index hides while it is locked.
      return (
        <PasswordGate
          slug={subpage.essayFile}
          title={subpage.title || subpage.name}
          type="journal"
        />
      );
    }
    if (file.status === 'open') essayParsed = file.parsed;
  }

  // Fetch assets from the subpage's albums. An essay has no per-album
  // gate to pass through, so an album with its own password stays out
  // until it has been unlocked.
  const openAlbums = withoutLockedAlbums(albums, (name) => cookieStore.get(name)?.value);
  const [allAlbums, neighbours] = await Promise.all([
    Promise.all(openAlbums.map((a) => immich.getAlbumBySlug(a.slug, slug, forceFresh))),
    getSubpageNeighbours(slug, forceFresh),
  ]);
  const allAssets = allAlbums.flatMap((a) => (a ? a.assets : []));

  // Album blocks in an essay file: expand them the way the journal page
  // does, from a raw fetch, and add those photos to the page's assets.
  // Skip password-protected albums that this visitor has not unlocked.
  const getCookie = (name: string) => cookieStore.get(name)?.value;
  if (essayParsed?.blocks.some((b) => b.type === 'album')) {
    const allowedBlocks = essayParsed.blocks.filter(
      (b) =>
        b.type !== 'album' ||
        !isProtected(b.albumId, 'album') ||
        isAuthenticated(b.albumId, getCookie, 'album'),
    );
    const byAlbum = await loadAlbumBlocks(allowedBlocks, (albumId, error) => {
      // eslint-disable-next-line no-console
      console.warn(`[essay] ${slug}: album ${albumId} could not be loaded:`, error);
    });
    const expanded = expandAlbumBlocks(allowedBlocks, (id) => byAlbum.get(id), ctx.manualOrders());
    const albumIds = new Set(expanded.albumAssetIds);
    const known = new Set(allAssets.map((a) => a.id));
    for (const list of byAlbum.values()) {
      for (const asset of list) {
        if (!albumIds.has(asset.id) || known.has(asset.id)) continue;
        known.add(asset.id);
        allAssets.push(asset);
      }
    }
    essayParsed = {
      ...essayParsed,
      blocks: expanded.blocks,
    };
  }

  const images = toPhotoItems(
    allAssets,
    config.exif.onHover && config.exif.camera,
    config.exif.caption,
  );

  // Fallback structured essay if layout: 'essay' is set without custom markdown file
  if (!essayParsed) {
    essayParsed = {
      frontmatter: {
        title: subpage.title || subpage.name,
        subtitle: subpage.subtitle,
      },
      blocks: allAlbums
        .filter((a): a is NonNullable<typeof a> => a !== null)
        .flatMap((a) => [
          { type: 'heading' as const, level: 2, text: a.albumName },
          ...a.assets.map((asset) => ({
            type: 'photo' as const,
            assetId: encodeAssetId(asset.id),
            caption: generatedEssayCaption(asset, config.exif.caption),
            layout: 'contained' as const,
          })),
        ]),
      referencedAssetIds: [],
    };
  }

  // Map blocks: seed each asset's precision from every published album that
  // contains it (including ::album blocks and cross-referenced photos), then
  // merge with this subpage's own albums via strictestPrecision (F-21).
  if (essayParsed.blocks.some((b) => b.type === 'map')) {
    const allIds = allAssets.map((a) => a.id);
    const precisionByAsset = new Map<string, LocationPrecision>(
      await assetLocationPrecisionMap(allIds),
    );
    for (const album of allAlbums) {
      if (!album) continue;
      const level = config.albumSettings[album.id]?.locationPrecision ?? 'exact';
      for (const asset of album.assets) {
        const prev = precisionByAsset.get(asset.id);
        precisionByAsset.set(asset.id, prev ? strictestPrecision([prev, level]) : level);
      }
    }
    const precisionOf = (id: string) => precisionByAsset.get(id) ?? 'exact';
    essayParsed = {
      ...essayParsed,
      blocks: essayParsed.blocks.flatMap((b): EssayBlock[] => {
        if (b.type !== 'map') return [b];
        if (!config.map) return [];
        const pins = pinsForEntry(b.items, allAssets, allIds, precisionOf);
        return [{ type: 'map', caption: b.caption, line: b.line, items: [], pins }];
      }),
    };
  }

  // A published story is not an album handover, so an essay only gets the
  // proofing controls when its subpage asks for them explicitly — the
  // global default does not reach in here.
  const essayProofing = subpage.proofing === true;
  const { prevSubpage, nextSubpage } = neighbours;

  // Sanitise essay before passing to the Client Component (GHSA-fvgv-97g3-wjr7):
  // never forward frontmatter secrets (password hash / plaintext / draft) and
  // encode any raw Immich UUIDs inside blocks or coverAssetId.
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const encodeIfUuid = (id: string) => (UUID_RE.test(id) ? encodeAssetId(id) : id);
  const { frontmatter: rawFm } = essayParsed;
  const safeEssay: ParsedEssay = {
    frontmatter: {
      title: rawFm.title,
      ...(rawFm.subtitle !== undefined ? { subtitle: rawFm.subtitle } : {}),
      ...(rawFm.author !== undefined ? { author: rawFm.author } : {}),
      ...(rawFm.date !== undefined ? { date: rawFm.date } : {}),
      ...(rawFm.coverAssetId ? { coverAssetId: encodeIfUuid(rawFm.coverAssetId) } : {}),
    },
    blocks: essayParsed.blocks.map((b) => mapBlockAssetIds(b, encodeIfUuid)),
    referencedAssetIds: [],
  };

  return (
    <EssayView
      essay={safeEssay}
      assets={images}
      title={subpage.title || subpage.name}
      subtitle={subpage.subtitle}
      storageId={`essay:${subpage.slug}`}
      backLinkHref="/"
      backLinkLabel={getServerDictionary().common.backToGallery}
      footer={<SubpageFootNav prev={prevSubpage} next={nextSubpage} />}
      watermark={config.watermark}
      proofing={essayProofing}
      allowMailto={config.proofing.allowMailto}
      encodedMailto={ctx.encodedMailto}
      {...(essayParsed.blocks.some((b) => b.type === 'map') ? { mapTiles: config.mapTiles } : {})}
    />
  );
}
