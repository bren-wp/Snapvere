// Snapvere by Brendigo
import type { EditorLayer } from "./editorLayers";
import { validImageDimensions } from "./editorTransform.ts";

const MAX_PROJECT_CHARS = 512 * 1024;
const MAX_LAYERS = 1000;
const TOOLS = new Set(["arrow", "rect", "ellipse", "line", "pen", "marker", "blur", "softBlur", "text", "step", "redact"]);
const FIELDS = new Set(["id", "tool", "color", "size", "points", "text", "opacity", "hidden"]);

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function finite(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
function invalid(): never { throw new Error("Invalid or incompatible image project"); }

export function readProject(raw: string, source: string, width: number, height: number): EditorLayer[] {
  if (raw.length > MAX_PROJECT_CHARS || !/^[a-f0-9]{64}$/.test(source)
    || !validImageDimensions(width,height)) invalid();
  const project: unknown = JSON.parse(raw);
  if (!record(project) || Object.keys(project).some(key => !["version", "source", "width", "height", "layers"].includes(key))
    || project.version !== 1 || project.source !== source || project.width !== width || project.height !== height
    || !Array.isArray(project.layers) || project.layers.length > MAX_LAYERS) invalid();
  const ids = new Set<string>();
  for (const layer of project.layers) {
    if (!record(layer) || Object.keys(layer).some(key => !FIELDS.has(key))
      || typeof layer.id !== "string" || !/^a[1-9][0-9]{0,8}$/.test(layer.id) || ids.has(layer.id)
      || typeof layer.tool !== "string" || !TOOLS.has(layer.tool)
      || typeof layer.color !== "string" || !/^#[a-fA-F0-9]{6}$/.test(layer.color)
      || !finite(layer.size, 1, 112) || !Array.isArray(layer.points) || !layer.points.length
      || layer.points.length > 10_000
      || (layer.opacity !== undefined && !finite(layer.opacity, 0, 1))
      || (layer.hidden !== undefined && typeof layer.hidden !== "boolean")
      || (layer.text !== undefined && (typeof layer.text !== "string" || layer.text.length > 512))) invalid();
    ids.add(layer.id);
    for (const point of layer.points) {
      if (!record(point) || Object.keys(point).some(key => key !== "x" && key !== "y")
        || !finite(point.x, -10_000_000, 10_000_000) || !finite(point.y, -10_000_000, 10_000_000)) invalid();
    }
    const points = layer.points as {x: number; y: number}[];
    if (layer.tool === "text" || layer.tool === "step") {
      if (points.length !== 1 || typeof layer.text !== "string" || !layer.text.trim()) invalid();
      if (layer.tool === "step" && !/^[1-9][0-9]{0,8}$/.test(layer.text)) invalid();
    } else if (layer.tool !== "pen" && layer.tool !== "marker" && points.length !== 2) invalid();
    if (layer.tool === "redact" || layer.tool === "softBlur") {
      const [a, b] = points;
      if (a.x === b.x || a.y === b.y || Math.max(a.x, b.x) <= 0 || Math.min(a.x, b.x) >= width
        || Math.max(a.y, b.y) <= 0 || Math.min(a.y, b.y) >= height) invalid();
    }
  }
  return project.layers as EditorLayer[];
}

export function writeProject(layers: EditorLayer[], source: string, width: number, height: number): string {
  const raw = JSON.stringify({ version: 1, source, width, height, layers });
  readProject(raw, source, width, height);
  return raw;
}

export function projectStorageKey(source: string): string {
  if (!/^[a-f0-9]{64}$/.test(source)) invalid();
  return "snapvere.image-project.v1." + source;
}

/** Separate recovery slot: never replace an explicitly saved project. */
export function recoveryStorageKey(source: string): string {
  return projectStorageKey(source).replace(".image-project.", ".image-recovery.");
}

export type EditorPreferences = { color: string; size: number; zoom: number };
export const EDITOR_PREFERENCES_KEY = "snapvere.editor-preferences.v1";
export function readEditorPreferences(raw: string | null): EditorPreferences {
  const defaults = { color: "#ef4444", size: 6, zoom: 0 };
  try {
    const value: unknown = JSON.parse(raw ?? "null");
    if (!record(value)) return defaults;
    return {
      color: typeof value.color === "string" && /^#[a-fA-F0-9]{6}$/.test(value.color) ? value.color : defaults.color,
      size: finite(value.size, 2, 28) && Number.isInteger(value.size) ? value.size : defaults.size,
      zoom: typeof value.zoom === "number" && [0,25,50,100,200,400,800].includes(value.zoom) ? value.zoom : defaults.zoom,
    };
  } catch { return defaults; }
}

/** Sample only a rendered, nontransparent canvas pixel, not the hidden source. */
export function sampleEditorColor(ctx: CanvasRenderingContext2D, point: {x: number; y: number}): string | null {
  const x = Math.floor(point.x), y = Math.floor(point.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= ctx.canvas.width || y >= ctx.canvas.height) return null;
  const [r,g,b,a] = ctx.getImageData(x,y,1,1).data;
  if (a === 0) return null;
  return "#" + [r,g,b].map(value => value.toString(16).padStart(2,"0")).join("");
}

/** Hash the loaded original's decoded RGBA tiles, not edited pixels or a mutable path alone.
 * A tile costs at most 4 MiB of pixel data. No original/preview is persisted in the project.
 */
export async function fingerprintProjectSource(image: HTMLImageElement, pathReference: string): Promise<string> {
  const width = image.naturalWidth, height = image.naturalHeight;
  if (!validImageDimensions(width,height)) invalid();
  const tile = document.createElement("canvas");
  const ctx = tile.getContext("2d", { willReadFrequently: true });
  if (!ctx || !globalThis.crypto?.subtle) throw new Error("Image project storage unavailable");
  const hash = async (bytes: Uint8Array<ArrayBuffer>) =>
    Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
  const digests = [await hash(new TextEncoder().encode(JSON.stringify([1, pathReference, width, height])))];
  try {
    for (let y = 0; y < height; y += 1024) {
      for (let x = 0; x < width; x += 1024) {
        const w = Math.min(1024, width - x), h = Math.min(1024, height - y);
        tile.width = w; tile.height = h;
        ctx.drawImage(image, x, y, w, h, 0, 0, w, h);
        digests.push(await hash(new Uint8Array(ctx.getImageData(0, 0, w, h).data)));
      }
    }
    return await hash(new TextEncoder().encode(digests.join("")));
  } finally { tile.width = 0; tile.height = 0; }
}

/** Stable content identity for sidecars across different local paths.
 * A portable sidecar requires the same decoded image pixels and dimensions.
 * Keep the legacy path-bound project fingerprint unchanged.
 */
export function fingerprintPortableSource(image: HTMLImageElement): Promise<string> {
  return fingerprintProjectSource(image, "snapvere-portable-project-v1");
}

/** Serialize native project operations, but never dispatch a queued operation
 * after its source has been replaced or its editor has been closed. A failure
 * must not poison the queue. Already dispatched IPC is allowed to finish. */
export function createEditorProjectQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return function enqueue<T>(isCurrent: () => boolean, task: () => Promise<T>): Promise<T | undefined> {
    const result = tail.then(() => isCurrent() ? task() : undefined);
    tail = result.catch(() => undefined);
    return result;
  };
}

/** Persisted annotation IDs and numbered steps accept at most nine digits.
 * Wrap without reusing any identity still reachable through undo or redo.
 */
export function nextEditorNumber(current: number, occupied: ReadonlySet<number>): number {
  const max = 999_999_999;
  let candidate = Number.isSafeInteger(current) && current >= 0 && current <= max ? current : 0;
  for (let attempt = 0; attempt <= occupied.size && attempt < max; attempt++) {
    candidate = candidate === max ? 1 : candidate + 1;
    if (!occupied.has(candidate)) return candidate;
  }
  throw new Error("No available editor identity");
}
