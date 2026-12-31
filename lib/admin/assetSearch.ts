/**
 * Immich search bodies for the asset picker's All Photos tab, which covers the
 * photos the API key's user owns *and* those in albums shared with that user.
 *
 * Immich's flat search fields only ever look at the user's own (and partner)
 * library, so an install whose API key belongs to a separate account that
 * albums are merely shared with got an empty picker. The structured `filter`
 * (Immich 3.2+) can `or` the two sources, and Immich then sorts, dedupes and
 * pages them as one list.
 */

export interface TakenRange {
  takenAfter: string;
  takenBefore: string;
}

type FilterBranch = Record<string, unknown>;

export interface LibraryFilter {
  type: { eq: 'IMAGE' };
  trashedAt: { eq: null };
  takenAt?: { gte: string; lte: string };
  or: FilterBranch[];
}

/**
 * `sharedAlbumIds` must not be empty: Immich rejects an empty `any` list.
 * `text` matches the filename or the description; leave it out for smart
 * search, where the query is not a filter.
 */
export function libraryFilter(
  sharedAlbumIds: string[],
  { text, range }: { text?: string; range?: TakenRange | null } = {},
): LibraryFilter {
  // A branch without `albumIds` is what Immich limits to the user's own
  // library. It may not be empty, hence the repeated type.
  const sources: FilterBranch[] = [
    { type: { eq: 'IMAGE' } },
    { albumIds: { any: sharedAlbumIds } },
  ];
  return {
    type: { eq: 'IMAGE' },
    // Unlike the flat fields, `filter` returns trashed photos unless told not to.
    trashedAt: { eq: null },
    ...(range ? { takenAt: { gte: range.takenAfter, lte: range.takenBefore } } : {}),
    or: text
      ? sources.flatMap((source) => [
          { ...source, originalFileName: { like: text } },
          { ...source, description: { like: text } },
        ])
      : sources,
  };
}

/**
 * Immich before 3.2 ignores the unknown `filter` and answers with the whole
 * library, videos included. Only versions that know it send `nextCursor`, so
 * its absence means the answer must not be used.
 */
export function understandsFilter(assets: object | undefined): boolean {
  return assets !== undefined && 'nextCursor' in assets;
}
