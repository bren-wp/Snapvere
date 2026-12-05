// Snapvere by Brendigo
import { readProject, projectStorageKey, recoveryStorageKey } from "./editorProject.ts";
import { defaultTransform, outputGeometry, isImageEffect, type TransformDraft } from "./editorTransform.ts";
import type { EditorLayer } from "./editorLayers";

export type ProjectState = { layers: EditorLayer[]; transform: TransformDraft };
export type ProjectHistory = { past: ProjectState[]; present: ProjectState; future: ProjectState[] };
const LIMIT = 40;
const MAX_CHARS = 512 * 1024;
export const emptyProjectHistory = (): ProjectHistory => ({
  past: [], present: {layers: [], transform: defaultTransform()}, future: [],
});
export function commitProject(history: ProjectHistory, next: ProjectState): ProjectHistory {
  if (next.layers === history.present.layers &&
      JSON.stringify(next.transform) === JSON.stringify(history.present.transform)) return history;
  return {past: [...history.past.slice(-(LIMIT-1)), history.present], present: next, future: []};
}
export function undoProject(h: ProjectHistory): ProjectHistory {
  const prior = h.past[h.past.length-1];
  return prior ? {past:h.past.slice(0,-1), present:prior, future:[h.present,...h.future]} : h;
}
export function redoProject(h: ProjectHistory): ProjectHistory {
  const next = h.future[0];
  return next ? {past:[...h.past,h.present],present:next,future:h.future.slice(1)} : h;
}
export function restoreProject(current: ProjectHistory, loaded: ProjectHistory): ProjectHistory {
  const untouched = !current.past.length && !current.future.length && !current.present.layers.length &&
    JSON.stringify(current.present.transform) === JSON.stringify(defaultTransform());
  return untouched ? loaded : commitProject(current, loaded.present);
}
export function projectHistoryKey(source: string, recovery = false): string {
  return (recovery ? recoveryStorageKey(source) : projectStorageKey(source)).replace(".v1.", ".v2.");
}
function record(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
function invalid(): never { throw new Error("Invalid or oversized project history"); }
function validateState(v: unknown, source: string, width: number, height: number): ProjectState {
  if (!record(v) || Object.keys(v).sort().join(",") !== "layers,transform" || !record(v.transform)) invalid();
  const d = v.transform;
  const keys = Object.keys(d).sort().join(",");
  if (keys !== "flipX,flipY,height,outputHeight,outputWidth,rotation,width,x,y" &&
      (keys !== "effect,flipX,flipY,height,outputHeight,outputWidth,rotation,width,x,y" || !isImageEffect(d.effect))) invalid();
  for (const key of ["x","y","width","height","outputWidth","outputHeight"]) {
    if (typeof d[key] !== "string" || (d[key] as string).length > 10) invalid();
  }
  if (typeof d.rotation !== "number" || typeof d.flipX !== "boolean" || typeof d.flipY !== "boolean") invalid();
  const transform = d as TransformDraft;
  if (!outputGeometry(transform,width,height)) invalid();
  const layers = readProject(JSON.stringify({version:1,source,width,height,layers:v.layers}),source,width,height);
  return {layers,transform};
}
export function readProjectHistory(raw: string, source: string, width: number, height: number): ProjectHistory {
  if (raw.length > MAX_CHARS) invalid();
  const value: unknown = JSON.parse(raw);
  if (!record(value)) invalid();
  if (value.version === 1) return {
    past:[],present:{layers:readProject(raw,source,width,height),transform:defaultTransform()},future:[],
  };
  if (Object.keys(value).sort().join(",") !== "future,height,past,present,source,version,width" ||
      value.version !== 2 || value.source !== source || value.width !== width || value.height !== height ||
      !Array.isArray(value.past) || !Array.isArray(value.future) || value.past.length + value.future.length > LIMIT) invalid();
  const validate = (v: unknown) => validateState(v,source,width,height);
  return {past:value.past.map(validate),present:validate(value.present),future:value.future.map(validate)};
}
export function writeProjectHistory(h: ProjectHistory, source: string, width: number, height: number): string {
  // Temporary invalid numeric input states can be undone during the session,
  // but must never become restorable export configurations.
  const valid = (v: ProjectState) => outputGeometry(v.transform,width,height) !== null;
  const raw = JSON.stringify({version:2,source,width,height,past:h.past.filter(valid),present:h.present,future:h.future.filter(valid)});
  readProjectHistory(raw,source,width,height);
  return raw;
}
