// Snapvere by Brendigo
/** Output geometry is intentionally independent of source-layer coordinates. */
export type ImageEffect = "grayscale" | "sepia" | "contrast";
export function isImageEffect(value: unknown): value is ImageEffect {
  return value === "grayscale" || value === "sepia" || value === "contrast";
}
export type TransformDraft = {
  effect?: ImageEffect;
  x: string; y: string; width: string; height: string;
  rotation: number; flipX: boolean; flipY: boolean;
  outputWidth: string; outputHeight: string;
};
export type OutputGeometry = {
  x: number; y: number; width: number; height: number;
  rotation: number; flipX: boolean; flipY: boolean;
  outputWidth: number; outputHeight: number;
};
export const defaultTransform = (): TransformDraft => ({
  x:"0", y:"0", width:"", height:"", rotation:0, flipX:false, flipY:false,
  outputWidth:"", outputHeight:"",
});
const MAX_PIXELS = 50_000_000;
const MAX_DIM = 32768;
function integer(text: string, fallback: number): number {
  return text === "" ? fallback : /^\d+$/.test(text) ? Number(text) : NaN;
}
export function validImageDimensions(w: number, h: number): boolean {
  return Number.isSafeInteger(w) && Number.isSafeInteger(h) &&
    w > 0 && h > 0 && w <= MAX_DIM && h <= MAX_DIM && w*h <= MAX_PIXELS;
}
export function outputGeometry(draft: TransformDraft, sourceWidth: number, sourceHeight: number): OutputGeometry | null {
  if (!validImageDimensions(sourceWidth, sourceHeight) || (draft.effect !== undefined && !isImageEffect(draft.effect))) return null;
  const x = integer(draft.x, 0), y = integer(draft.y, 0);
  const width = integer(draft.width, sourceWidth-x), height = integer(draft.height, sourceHeight-y);
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || x < 0 || y < 0 ||
      !validImageDimensions(width,height) || x+width > sourceWidth || y+height > sourceHeight ||
      ![0,90,180,270].includes(draft.rotation) ||
      typeof draft.flipX !== "boolean" || typeof draft.flipY !== "boolean") return null;
  const swapped = draft.rotation === 90 || draft.rotation === 270;
  const w = swapped ? height : width, h = swapped ? width : height;
  const outputWidth = integer(draft.outputWidth, w), outputHeight = integer(draft.outputHeight, h);
  if (!validImageDimensions(outputWidth,outputHeight)) return null;
  return {x,y,width,height,rotation:draft.rotation,flipX:draft.flipX,flipY:draft.flipY,outputWidth,outputHeight};
}

/** Input must already be a flattened, masked canvas. Never read the original. */
export function transformedPng(source: HTMLCanvasElement, draft: TransformDraft): string {
  const g = outputGeometry(draft, source.width, source.height);
  if (!g) throw new Error("Invalid output geometry");
  if (g.x === 0 && g.y === 0 && g.width === source.width && g.height === source.height &&
      g.rotation === 0 && !g.flipX && !g.flipY &&
      g.outputWidth === source.width && g.outputHeight === source.height && !draft.effect) return source.toDataURL("image/png");
  const output = document.createElement("canvas");
  output.width = g.outputWidth;
  output.height = g.outputHeight;
  try {
    const ctx = output.getContext("2d");
    if (!ctx) throw new Error("Output canvas unavailable");
    // Nearest-neighbor preserves exact right-angle transforms and avoids
    // interpolation across the edge of a previously applied opaque mask.
    ctx.imageSmoothingEnabled = false;
    ctx.translate(g.outputWidth/2,g.outputHeight/2);
    ctx.scale(g.flipX ? -1 : 1,g.flipY ? -1 : 1);
    ctx.rotate(g.rotation*Math.PI/180);
    const swap = g.rotation === 90 || g.rotation === 270;
    const w = swap ? g.outputHeight : g.outputWidth, h = swap ? g.outputWidth : g.outputHeight;
    ctx.drawImage(source,g.x,g.y,g.width,g.height,-w/2,-h/2,w,h);
    if (draft.effect) applyCanvasEffect(ctx, draft.effect);
    return output.toDataURL("image/png");
  } finally { output.width=0; output.height=0; }
}

/** Image output canvases, not platform upload or video encoder guarantees. */
export const SOCIAL_IMAGE_PRESETS = [
  {id:"vertical", label:"Reels / Shorts · 9:16", width:1080, height:1920, ratioWidth:9, ratioHeight:16},
  {id:"square", label:"Instagram · 1:1", width:1080, height:1080, ratioWidth:1, ratioHeight:1},
  {id:"portrait", label:"Instagram · 4:5", width:1080, height:1350, ratioWidth:4, ratioHeight:5},
  {id:"landscape", label:"YouTube · 16:9", width:1920, height:1080, ratioWidth:16, ratioHeight:9},
] as const;

/** Replace only output geometry with the largest exact-ratio centered crop
 * of the original source. Layers, opaque redactions and source stay intact.
 * Very small sources that cannot represent the exact ratio are rejected. */
export function socialImageTransform(id: string, sourceWidth: number, sourceHeight: number): TransformDraft | null {
  const preset = SOCIAL_IMAGE_PRESETS.find(item => item.id === id);
  if (!preset || !validImageDimensions(sourceWidth, sourceHeight)) return null;
  const scale = Math.floor(Math.min(sourceWidth/preset.ratioWidth, sourceHeight/preset.ratioHeight));
  if (scale < 1) return null;
  const width = scale * preset.ratioWidth, height = scale * preset.ratioHeight;
  const draft: TransformDraft = {...defaultTransform(),
    x:String(Math.floor((sourceWidth-width)/2)), y:String(Math.floor((sourceHeight-height)/2)),
    width:String(width), height:String(height),
    outputWidth:String(preset.width), outputHeight:String(preset.height)};
  return outputGeometry(draft, sourceWidth, sourceHeight) ? draft : null;
}

/** Bounded, deterministic RGB effects. Alpha and black redaction pixels
 * are preserved. Only the already flattened output is ever processed. */
export function applyImageEffect(pixels: Uint8ClampedArray, effect: ImageEffect): void {
  if (!isImageEffect(effect) || pixels.length % 4 !== 0) throw new Error("Invalid image effect");
  for (let i=0; i<pixels.length; i+=4) {
    const r=pixels[i], g=pixels[i+1], b=pixels[i+2];
    if (effect === "grayscale") {
      const y=Math.round((299*r+587*g+114*b)/1000);
      pixels[i]=y; pixels[i+1]=y; pixels[i+2]=y;
    } else if (effect === "sepia") {
      pixels[i]=Math.round((393*r+769*g+189*b)/1000);
      pixels[i+1]=Math.round((349*r+686*g+168*b)/1000);
      pixels[i+2]=Math.round((272*r+534*g+131*b)/1000);
    } else {
      pixels[i]=Math.round((r-128)*1.25+128);
      pixels[i+1]=Math.round((g-128)*1.25+128);
      pixels[i+2]=Math.round((b-128)*1.25+128);
    }
  }
}

function applyCanvasEffect(ctx: CanvasRenderingContext2D, effect: ImageEffect): void {
  const {width,height}=ctx.canvas;
  const rows=Math.max(1,Math.floor(262144/width));
  for (let y=0;y<height;y+=rows) {
    const tile=ctx.getImageData(0,y,width,Math.min(rows,height-y));
    applyImageEffect(tile.data,effect);
    ctx.putImageData(tile,0,y);
  }
}
