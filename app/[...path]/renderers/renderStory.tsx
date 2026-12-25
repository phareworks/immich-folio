import { cookies } from 'next/headers';
import { immich } from '@/lib/immich';
import { withoutLockedAlbums } from '@/lib/auth';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { parseEssayMarkdown, type EssayBlock, type ParsedEssay } from '@/lib/essay';
import { pinsForEntry } from '@/lib/journalMap';
import { expandAlbumBlocks } from '@/lib/journalAlbum';
import { mapBlockAssetIds } from '@/lib/journal';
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
      isAdmin: await isAdminAuthenticated(),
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
  // Their ids are encoded here because this path hands EssayView tokens.
  if (essayParsed?.blocks.some((b) => b.type === 'album')) {
    const byAlbum = await loadAlbumBlocks(essayParsed.blocks, (albumId, error) => {
      // eslint-disable-next-line no-console
      console.warn(`[essay] ${slug}: album ${albumId} could not be loaded:`, error);
    });
    const expanded = expandAlbumBlocks(
      essayParsed.blocks,
      (id) => byAlbum.get(id),
      ctx.manualOrders(),
    );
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
      blocks: expanded.blocks.map((b) =>
        mapBlockAssetIds(b, (id) => (albumIds.has(id) ? encodeAssetId(id) : id)),
      ),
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

  // Map blocks: pins from the subpage's own albums, each album's
  // `location:` precision applied (an asset in two albums takes the
  // stricter). Dropped entirely when the site has no map.
  if (essayParsed.blocks.some((b) => b.type === 'map')) {
    const precisionByAsset = new Map<string, LocationPrecision>();
    for (const album of allAlbums) {
      if (!album) continue;
      const level = config.albumSettings[album.id]?.locationPrecision ?? 'exact';
      for (const asset of album.assets) {
        const prev = precisionByAsset.get(asset.id);
        precisionByAsset.set(asset.id, prev ? strictestPrecision([prev, level]) : level);
      }
    }
    const precisionOf = (id: string) => precisionByAsset.get(id) ?? 'exact';
    const allIds = allAssets.map((a) => a.id);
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

  return (
    <EssayView
      essay={essayParsed}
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
