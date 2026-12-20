// Snapvere by Brendigo
/** Pixel-precise selection geometry, shared by pointer drag and keyboard nudging. */
export interface Rect { x: number; y: number; w: number; h: number }
export type ResizeDirection = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export interface Viewport { width: number; height: number }
const MIN_SIZE = 12;

export function clampRect(r: Rect, viewport: Viewport): Rect {
  const W = Number.isFinite(viewport.width) ? Math.max(1, viewport.width) : 1;
  const H = Number.isFinite(viewport.height) ? Math.max(1, viewport.height) : 1;
  const finite = (value: number, fallback: number) => Number.isFinite(value) ? value : fallback;
  const w = Math.max(Math.min(MIN_SIZE, W), Math.min(finite(r.w, MIN_SIZE), W));
  const h = Math.max(Math.min(MIN_SIZE, H), Math.min(finite(r.h, MIN_SIZE), H));
  const x = Math.max(0, Math.min(finite(r.x, 0), W - w));
  const y = Math.max(0, Math.min(finite(r.y, 0), H - h));
  return { x, y, w, h };
}

/** Use actual pointer endpoints and clip without expanding a tiny selection. */
export function pointerSelection(start: {x:number;y:number}, end: {x:number;y:number}, viewport: Viewport): Rect | null {
  if (![start.x,start.y,end.x,end.y,viewport.width,viewport.height].every(Number.isFinite) ||
      viewport.width <= 0 || viewport.height <= 0) return null;
  const edge = (value: number, limit: number) => Math.max(0, Math.min(limit, value));
  const x = edge(Math.min(start.x,end.x),viewport.width);
  const y = edge(Math.min(start.y,end.y),viewport.height);
  const right = edge(Math.max(start.x,end.x),viewport.width);
  const bottom = edge(Math.max(start.y,end.y),viewport.height);
  return {x,y,w:right-x,h:bottom-y};
}

export function applyResize(dir: ResizeDirection, s: Rect, dx: number, dy: number, viewport: Viewport): Rect {
  const rect = clampRect(s, viewport);
  const W = Number.isFinite(viewport.width) ? Math.max(1, viewport.width) : 1;
  const H = Number.isFinite(viewport.height) ? Math.max(1, viewport.height) : 1;
  const minW = Math.min(MIN_SIZE, W), minH = Math.min(MIN_SIZE, H);
  const deltaX = Number.isFinite(dx) ? dx : 0, deltaY = Number.isFinite(dy) ? dy : 0;
  let left = rect.x, right = rect.x + rect.w;
  let top = rect.y, bottom = rect.y + rect.h;
  if (dir.includes("w")) left = Math.max(0, Math.min(right - minW, rect.x + deltaX));
  if (dir.includes("e")) right = Math.min(W, Math.max(left + minW, right + deltaX));
  if (dir.includes("n")) top = Math.max(0, Math.min(bottom - minH, rect.y + deltaY));
  if (dir.includes("s")) bottom = Math.min(H, Math.max(top + minH, bottom + deltaY));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Map CSS selection edges to an integer, half-open physical pixel rectangle.
 * Round edges independently, never round the extent separately or resample.
 */
export function physicalSelection(rect: Rect, viewport: Viewport, frame: Viewport) {
  if (![viewport.width, viewport.height, frame.width, frame.height].every(v => Number.isFinite(v) && v > 0) ||
      !Number.isSafeInteger(frame.width) || !Number.isSafeInteger(frame.height) ||
      ![rect.x, rect.y, rect.w, rect.h, rect.x + rect.w, rect.y + rect.h].every(Number.isFinite) ||
      rect.w <= 0 || rect.h <= 0) return null;
  const scaleX = frame.width / viewport.width, scaleY = frame.height / viewport.height;
  if (!Number.isFinite(scaleX) || !Number.isFinite(scaleY)) return null;
  const edge = (v: number, limit: number, scale: number) => Math.round(Math.max(0, Math.min(limit, v * scale)));
  const x = edge(rect.x, frame.width, scaleX), y = edge(rect.y, frame.height, scaleY);
  const right = edge(rect.x + rect.w, frame.width, scaleX), bottom = edge(rect.y + rect.h, frame.height, scaleY);
  if (right <= x || bottom <= y) return null;
  return { x, y, width: right - x, height: bottom - y, scaleX, scaleY };
}

export function physicalPixel(x: number, y: number, viewport: Viewport, frame: Viewport) {
  if (![x, y, viewport.width, viewport.height, frame.width, frame.height].every(Number.isFinite) ||
      viewport.width <= 0 || viewport.height <= 0 ||
      !Number.isSafeInteger(frame.width) || !Number.isSafeInteger(frame.height) ||
      frame.width <= 0 || frame.height <= 0) return null;
  return {
    x: Math.floor(Math.max(0, Math.min(frame.width - 1, (x / viewport.width) * frame.width))),
    y: Math.floor(Math.max(0, Math.min(frame.height - 1, (y / viewport.height) * frame.height))),
  };
}
