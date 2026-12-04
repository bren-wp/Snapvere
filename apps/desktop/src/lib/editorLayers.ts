// Snapvere by Brendigo
import type { Annotation, Point } from "./types";
import { drawAnnotation } from "./canvas.ts";

export type EditorLayer = Omit<Annotation, "tool"> & {
  tool: Annotation["tool"] | "redact";
  opacity?: number;
  hidden?: boolean;
};

export type LayerHistory = { past: EditorLayer[][]; present: EditorLayer[]; future: EditorLayer[][] };
export const emptyLayerHistory = (): LayerHistory => ({ past: [], present: [], future: [] });
export function commitLayers(history: LayerHistory, next: EditorLayer[]): LayerHistory {
  if (next === history.present) return history;
  return { past: [...history.past.slice(-39), history.present], present: next, future: [] };
}
export function undoLayers(history: LayerHistory): LayerHistory {
  const previous = history.past[history.past.length - 1];
  return previous ? { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] } : history;
}
export function redoLayers(history: LayerHistory): LayerHistory {
  const next = history.future[0];
  return next ? { past: [...history.past, history.present], present: next, future: history.future.slice(1) } : history;
}

export function moveLayers(layers: EditorLayer[], ids: ReadonlySet<string>, dx: number, dy: number): EditorLayer[] {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (!dx && !dy)) return layers;
  if (!layers.some(layer => ids.has(layer.id) && layer.tool !== "redact" && !layer.hidden)) return layers;
  return layers.map(layer => ids.has(layer.id) && layer.tool !== "redact" && !layer.hidden
    ? { ...layer, points: layer.points.map(point => ({ x: point.x + dx, y: point.y + dy })) }
    : layer);
}

export function reorderLayer(layers: EditorLayer[], id: string, direction: -1 | 1): EditorLayer[] {
  const at = layers.findIndex(layer => layer.id === id);
  const target = at + direction;
  if (at < 0 || target < 0 || target >= layers.length ||
      layers[at].tool === "redact" || layers[target].tool === "redact") return layers;
  const next = layers.slice();
  [next[at], next[target]] = [next[target], next[at]];
  return next;
}

export function hitLayer(layers: EditorLayer[], point: Point): string | undefined {
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    if (layer.hidden || layer.tool === "redact" || !layer.points.length) continue;
    const pad = Math.max(8, layer.size * (layer.tool === "marker" ? 1.5 : 1));
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const p of layer.points) {
      left = Math.min(left, p.x); top = Math.min(top, p.y);
      right = Math.max(right, p.x); bottom = Math.max(bottom, p.y);
    }
    if (layer.tool === "text") {
      right += (layer.text?.length ?? 0) * layer.size * 0.7;
      bottom += layer.size * 1.5;
    }
    if (point.x >= left - pad && point.x <= right + pad && point.y >= top - pad && point.y <= bottom + pad) return layer.id;
  }
  return undefined;
}

/** Include the final pointer position without exceeding the project point limit. */
export function finishLayerPointer(layer: EditorLayer, point: Point): EditorLayer {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !layer.points.length) return layer;
  const last = layer.points[layer.points.length - 1];
  if (last.x === point.x && last.y === point.y) return layer;
  if (layer.tool === "pen" || layer.tool === "marker") {
    return { ...layer, points: [...layer.points.slice(0, 9999), point] };
  }
  if (layer.points.length !== 2) return layer;
  return { ...layer, points: [layer.points[0], point] };
}

/** Integer outward rounding covers every selected pixel. Mask is always opaque and last. */
export function opaqueMaskBounds(first: Point, last: Point, width: number, height: number) {
  if (![first.x, first.y, last.x, last.y, width, height].every(Number.isFinite) ||
      first.x === last.x || first.y === last.y || width <= 0 || height <= 0) return null;
  const x = Math.max(0, Math.floor(Math.min(first.x, last.x)));
  const y = Math.max(0, Math.floor(Math.min(first.y, last.y)));
  const right = Math.min(width, Math.ceil(Math.max(first.x, last.x)));
  const bottom = Math.min(height, Math.ceil(Math.max(first.y, last.y)));
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}

export function renderEditorLayers(ctx: CanvasRenderingContext2D, image: CanvasImageSource, layers: EditorLayer[]) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.drawImage(image, 0, 0);
  for (const layer of layers) {
    if (layer.hidden || layer.tool === "redact") continue;
    const { tool, ...annotation } = layer;
    ctx.save();
    try {
      ctx.globalAlpha = tool === "blur" ? 1 : Math.max(0, Math.min(1, layer.opacity ?? 1));
      drawAnnotation(ctx, { ...annotation, tool }, { frozen: image, originX: 0, originY: 0, scale: 1 });
    } finally { ctx.restore(); }
  }
  for (const layer of layers) {
    if (layer.tool !== "redact" || layer.points.length < 2) continue;
    const area = opaqueMaskBounds(layer.points[0], layer.points[1], ctx.canvas.width, ctx.canvas.height);
    if (!area) continue;
    ctx.save();
    try {
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#000";
      ctx.fillRect(area.x, area.y, area.width, area.height);
    } finally { ctx.restore(); }
  }
}
