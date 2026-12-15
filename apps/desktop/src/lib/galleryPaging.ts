// Snapvere by Brendigo
export type BaseGalleryFilter = "all" | "images" | "videos" | "favorites";
export type GalleryFilter = BaseGalleryFilter | `collection:${string}`;
const FAVORITE_TAG = "snapvere:favorite";
export function isFavoriteMedia(tags: readonly string[]): boolean {
  return tags.includes(FAVORITE_TAG);
}
export function userMediaTags(tags: readonly string[]): string[] {
  return tags.filter(tag => tag !== FAVORITE_TAG);
}
// Favorites are reserved metadata, not a user-defined tag.
export function hasUserMediaTags(tags: unknown): boolean {
  return Array.isArray(tags) && tags.some(tag => typeof tag === "string" && tag !== FAVORITE_TAG && tag.trim().length > 0);
}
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

export type GalleryLayout = "grid" | "list" | "details";
const LAYOUT_KEY = "snapvere.gallery.layout";

/** Pohrana izgleda ne smije spriječiti pokretanje biblioteke. */
export function readGalleryLayout(storage?: Pick<Storage, "getItem">): GalleryLayout {
  try {
    const value = (storage ?? localStorage).getItem(LAYOUT_KEY);
    return value === "list" || value === "details" ? value : "grid";
  } catch {
    return "grid";
  }
}
export function writeGalleryLayout(layout: GalleryLayout, storage?: Pick<Storage, "setItem">): void {
  try {
    (storage ?? localStorage).setItem(LAYOUT_KEY, layout);
  } catch {
    // Korisnik i dalje može promijeniti prikaz za trenutnu sesiju.
  }
}

/** Kasni događaj ne smije zamijeniti noviji spremljeni medij. */
export function latestRegisteredMedia<T extends { id: string; createdAt: number }>(
  previous: T | null, incoming: T,
): T {
  return previous && previous.id !== incoming.id && previous.createdAt > incoming.createdAt
    ? previous : incoming;
}

// Samo formati koje native dekoder stvarno podržava, uz isti limit kao backend.
export function canRecoverGalleryPreview(format: string, bytes: number, nativeMp4 = false): boolean {
  const normalized = format.toLowerCase();
  return (["png", "jpg", "jpeg", "webp", "gif"].includes(normalized) || (nativeMp4 && normalized === "mp4"))
    && Number.isSafeInteger(bytes) && bytes > 0 && bytes <= 64 * 1024 * 1024;
}

// Sort criteria describe the whole library, never just the visible page.
export const GALLERY_ORDERS = ["newest", "oldest", "largest", "smallest"] as const;
export type GalleryOrder = typeof GALLERY_ORDERS[number];
const ORDER_KEY = "snapvere.gallery.order";
export function isGalleryOrder(value: unknown): value is GalleryOrder {
  return typeof value === "string" && GALLERY_ORDERS.some(order => order === value);
}
export function readGalleryOrder(storage?: Pick<Storage, "getItem">): GalleryOrder {
  try {
    const value = (storage ?? localStorage).getItem(ORDER_KEY);
    return isGalleryOrder(value) ? value : "newest";
  } catch { return "newest"; }
}
export function writeGalleryOrder(order: GalleryOrder, storage?: Pick<Storage, "setItem">): void {
  try { (storage ?? localStorage).setItem(ORDER_KEY, order); } catch { /* Session remains usable. */ }
}
export function sortedGalleryCursor<T extends { id: string; createdAt: number; sizeBytes: number }>(
  page: readonly T[],
): { id: string; createdAt: number; sizeBytes: number } | undefined {
  const last = page[page.length - 1];
  const cursor = galleryCursor(page);
  return last && cursor ? { ...cursor, sizeBytes: last.sizeBytes } : undefined;
}
