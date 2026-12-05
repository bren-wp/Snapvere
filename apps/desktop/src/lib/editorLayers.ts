// Snapvere by Brendigo
import type { Annotation, Point } from "./types";
import { drawAnnotation } from "./canvas.ts";
import { paintSoftBlur } from "./editorBlur.ts";

export type EditorLayer = Omit<Annotation, "tool"> & {
  tool: Annotation["tool"] | "redact" | "softBlur";
  opacity?: number;
  hidden?: boolean;
};

export function moveLayers(layers: EditorLayer[], ids: ReadonlySet<string>, dx: number, dy: number): EditorLayer[] {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (!dx && !dy)) return layers;
  if (!layers.some(layer => ids.has(layer.id) && layer.tool !== "redact" && !layer.hidden)) return layers;
  return layers.map(layer => ids.has(layer.id) && layer.tool !== "redact" && !layer.hidden
    ? { ...layer, points: layer.points.map(point => ({ x: point.x + dx, y: point.y + dy })) }
    : layer);
}

export type LayerAlignment = "left" | "centerX" | "right" | "top" | "centerY" | "bottom";

function alignmentBounds(layer: EditorLayer) {
  // Align geometric control-point bounds, not glyph or stroke extents.
  // Never reposition secure masks, pixelation, hidden layers or text/step labels.
  if (!["arrow","rect","ellipse","line","pen","marker"].includes(layer.tool) ||
      layer.hidden || !layer.points.length ||
      layer.points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const p of layer.points) {
    left = Math.min(left,p.x); right = Math.max(right,p.x);
    top = Math.min(top,p.y); bottom = Math.max(bottom,p.y);
  }
  return {left,right,top,bottom};
}

export function canAlignLayers(layers: EditorLayer[], ids: ReadonlySet<string>): boolean {
  return layers.filter(layer => ids.has(layer.id) && alignmentBounds(layer)).length >= 2;
}

export function alignLayers(layers: EditorLayer[], ids: ReadonlySet<string>, alignment: LayerAlignment): EditorLayer[] {
  const selected = layers.flatMap(layer => {
    const bounds = ids.has(layer.id) ? alignmentBounds(layer) : null;
    return bounds ? [{layer,bounds}] : [];
  });
  if (selected.length < 2) return layers;
  const left = Math.min(...selected.map(v => v.bounds.left));
  const right = Math.max(...selected.map(v => v.bounds.right));
  const top = Math.min(...selected.map(v => v.bounds.top));
  const bottom = Math.max(...selected.map(v => v.bounds.bottom));
  const moved = new Map<string, EditorLayer>();
  for (const {layer,bounds:b} of selected) {
    let dx = 0, dy = 0;
    switch (alignment) {
      case "left": dx = left-b.left; break;
      case "centerX": dx = (left+right-b.left-b.right)/2; break;
      case "right": dx = right-b.right; break;
      case "top": dy = top-b.top; break;
      case "centerY": dy = (top+bottom-b.top-b.bottom)/2; break;
      case "bottom": dy = bottom-b.bottom; break;
      default: return layers;
    }
    if (!dx && !dy) continue;
    const points = layer.points.map(p => ({x:p.x+dx,y:p.y+dy}));
    if (points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y) ||
        Math.abs(p.x)>10_000_000 || Math.abs(p.y)>10_000_000)) return layers;
    moved.set(layer.id,{...layer,points});
  }
  return moved.size ? layers.map(layer => moved.get(layer.id) ?? layer) : layers;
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
  try {
    for (const layer of layers) {
      if (layer.hidden || layer.tool === "redact") continue;
      const { tool, ...annotation } = layer;
      ctx.save();
      try {
        if (tool === "softBlur") {
          if (layer.points.length !== 2) continue;
          const area=opaqueMaskBounds(layer.points[0],layer.points[1],ctx.canvas.width,ctx.canvas.height);
          if (area) paintSoftBlur(ctx,area,layer.size);
        } else {
          ctx.globalAlpha = tool === "blur" ? 1 : Math.max(0, Math.min(1, layer.opacity ?? 1));
          drawAnnotation(ctx, { ...annotation, tool }, { frozen: image, originX: 0, originY: 0, scale: 1 });
        }
      } finally { ctx.restore(); }
    }
  } finally {
    // Even if an ordinary effect fails, the preview must retain opaque masks.
    // The error propagates, so export cannot publish a partially rendered file.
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
}
