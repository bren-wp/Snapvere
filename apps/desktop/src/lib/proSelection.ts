// Snapvere by Brendigo
// Pro-only gallery productivity actions. Never mutate a selection owned by React.
import { isVideo, type Screenshot } from "./types.ts";
import { userMediaTags } from "./galleryPaging.ts";

export const PRO_BATCH_LIMIT = 100;
export const PRO_LARGE_FILE_BYTES = 10 * 1024 * 1024;
export const PRO_MAX_IMAGE_BYTES = 64 * 1024 * 1024;
export const PRO_MAX_IMAGE_PIXELS = 24_000_000;
export const PRO_EXPORT_PRESETS = ["original", "png", "png1280", "png1920", "png3840", "webp", "webp1280", "webp1920"] as const;
export type ProExportPreset = (typeof PRO_EXPORT_PRESETS)[number];
const PRO_EXPORT_PRESET_KEY = "snapvere-pro-export-preset-v1";

export function isProExportPreset(value: unknown): value is ProExportPreset {
  return typeof value === "string" && (PRO_EXPORT_PRESETS as readonly string[]).includes(value);
}

export function readProExportPreset(store?: Pick<Storage, "getItem">): ProExportPreset {
  try {
    const value = (store ?? localStorage).getItem(PRO_EXPORT_PRESET_KEY);
    return isProExportPreset(value) ? value : "original";
  } catch {
    return "original";
  }
}

export function writeProExportPreset(value: ProExportPreset, store?: Pick<Storage, "setItem">): void {
  if (!isProExportPreset(value)) return;
  try { (store ?? localStorage).setItem(PRO_EXPORT_PRESET_KEY, value); }
  catch { /* The in-memory preference remains usable. */ }
}
export type ProSelectionAction = "all" | "images" | "videos" | "recent" | "tagged" | "invert" | "week" | "large" | "untagged";
const RECENT_WINDOW_MS = 24 * 60 * 60 * 1000;

function hasTags(item: Screenshot): boolean {
  return Array.isArray(item.tags) && userMediaTags(item.tags).some(tag => typeof tag === "string" && tag.trim().length > 0);
}
function within(item: Screenshot, nowMs: number, duration: number): boolean {
  return Number.isFinite(nowMs) && Number.isFinite(item.createdAt) &&
    item.createdAt <= nowMs && item.createdAt > nowMs - duration;
}

export function selectProBatch(
  selected: ReadonlySet<string>,
  visible: readonly Screenshot[],
  action: ProSelectionAction,
  nowMs = Date.now(),
): Set<string> {
  const next = new Set(selected);
  // Remove previously selected loaded items first. A full batch must still
  // be invertible regardless of the order of the gallery cards.
  if (action === "invert") {
    for (const item of visible) next.delete(item.id);
    for (const item of visible) {
      if (!selected.has(item.id) && next.size < PRO_BATCH_LIMIT) next.add(item.id);
    }
    return next;
  }
  for (const item of visible) {
    if (next.size >= PRO_BATCH_LIMIT) break;
    if (
      action === "all" ||
      (action === "images" && !isVideo(item)) ||
      (action === "videos" && isVideo(item)) ||
      (action === "recent" && within(item, nowMs, RECENT_WINDOW_MS)) ||
      (action === "week" && within(item, nowMs, 7 * RECENT_WINDOW_MS)) ||
      (action === "large" && Number.isSafeInteger(item.sizeBytes) && item.sizeBytes >= PRO_LARGE_FILE_BYTES) ||
      (action === "tagged" && hasTags(item)) ||
      (action === "untagged" && !hasTags(item))
    ) next.add(item.id);
  }
  return next;
}

export function retainLoadedProSelection(selected: ReadonlySet<string>, visible: readonly Screenshot[]): Set<string> {
  const loaded = new Set(visible.map(item => item.id));
  return new Set([...selected].filter(id => loaded.has(id)));
}

export function summarizeProSelection(selected: ReadonlySet<string>, visible: readonly Screenshot[]) {
  let sizeBytes = 0;
  const seen = new Set<string>();
  for (const item of visible) {
    if (!selected.has(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    if (Number.isSafeInteger(item.sizeBytes) && item.sizeBytes >= 0) {
      sizeBytes = Math.min(Number.MAX_SAFE_INTEGER, sizeBytes + item.sizeBytes);
    }
  }
  return { loaded: seen.size, hidden: selected.size - seen.size, sizeBytes };
}

// Use only loaded metadata for immediate feedback; Rust validates the entire
// selection again, including hidden items and actual source bytes.
export function incompatibleProImageIds(selected: ReadonlySet<string>, visible: readonly Screenshot[]): Set<string> {
  const incompatible = new Set<string>();
  for (const item of visible) {
    if (!selected.has(item.id)) continue;
    const tooLarge = Number.isSafeInteger(item.sizeBytes) && item.sizeBytes > PRO_MAX_IMAGE_BYTES;
    const tooManyPixels = Number.isSafeInteger(item.width) && Number.isSafeInteger(item.height) &&
      item.width > 0 && item.height > 0 && item.width * item.height > PRO_MAX_IMAGE_PIXELS;
    if (isVideo(item) || !["png", "jpg", "jpeg", "webp"].includes(item.format) || tooLarge || tooManyPixels) {
      incompatible.add(item.id);
    }
  }
  return incompatible;
}

export function removeIncompatibleProImages(selected: ReadonlySet<string>, visible: readonly Screenshot[]): Set<string> {
  const incompatible = incompatibleProImageIds(selected, visible);
  return new Set([...selected].filter(id => !incompatible.has(id)));
}

// A delayed stop acknowledgement belongs only to the batch that requested it.
export class BatchStopGate {
  private active: symbol | null = null;
  private state: "idle" | "pending" | "accepted" = "idle";

  begin(): symbol {
    this.active = Symbol("batch");
    this.state = "idle";
    return this.active;
  }

  finish(token: symbol): void {
    if (this.active === token) {
      this.active = null;
      this.state = "idle";
    }
  }

  claim(): symbol | null {
    if (!this.active || this.state !== "idle") return null;
    this.state = "pending";
    return this.active;
  }

  settle(token: symbol, accepted: boolean): boolean {
    if (this.active !== token || this.state !== "pending") return false;
    this.state = accepted ? "accepted" : "idle";
    return true;
  }
}
