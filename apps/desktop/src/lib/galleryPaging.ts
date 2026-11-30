// Snapvere by Brendigo
export type GalleryFilter = "all" | "images" | "videos";
export type GallerySelection = Readonly<{ query: string; filter: GalleryFilter }>;

/**
 * Stable gallery selection shared by event callbacks and async continuations.
 * Delayed clipboard imports and recording completions must query the CURRENT
 * selected category, not the category captured when a callback was created.
 * Snapshots are independent so pending SQL requests keep their own criteria.
 */
export function createGallerySelectionStore() {
  let selection: GallerySelection = { query: "", filter: "all" };
  return {
    snapshot: (): GallerySelection => selection,
    setQuery: (query: string): void => {
      selection = { ...selection, query };
    },
    setFilter: (filter: GalleryFilter): void => {
      selection = { ...selection, filter };
    },
  };
}

/** Cursor is the last returned row, not the look-ahead or visible count. */
export function galleryCursor<T extends { id: string; createdAt: number }>(
  page: readonly T[],
): { id: string; createdAt: number } | undefined {
  const last = page[page.length - 1];
  return last ? { id: last.id, createdAt: last.createdAt } : undefined;
}

/** Fetch one extra SQL row to determine whether another page really exists.
 * The look-ahead row is never rendered or used as the next cursor.
 */
export function splitGalleryPage<T>(fetched: readonly T[], pageSize: number): {
  page: T[];
  hasMore: boolean;
} {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) {
    throw new Error("Invalid gallery page size");
  }
  return {
    page: fetched.slice(0, pageSize),
    hasMore: fetched.length > pageSize,
  };
}

/** Merge overlapping gallery pages without duplicates, including duplicates within a page. */
export function mergeUniqueById<T extends { id: string }>(
  existing: T[],
  incoming: T[],
): T[] {
  const seen = new Set(existing.map((item) => item.id));
  return existing.concat(
    incoming.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    }),
  );
}

// Prefer the small thumbnail. Only still images may fall back to their
// registered original; do not feed a recording into an image decoder.
export function galleryPreviewPaths(thumbPath: string | null, filePath: string, video: boolean): string[] {
  const candidates = video ? [thumbPath] : [thumbPath, filePath];
  return [...new Set(candidates.filter((path): path is string => typeof path === "string" && path.trim().length > 0))];
}
