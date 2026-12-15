// Snapvere by Brendigo
import type { BaseGalleryFilter, GallerySelection } from "./galleryPaging.ts";
import { isProExportPreset, type ProExportPreset } from "./proSelection.ts";

export type SavedCollection = { name: string; query: string; filter: BaseGalleryFilter };
export type SavedExportProfile = { name: string; preset: ProExportPreset };
export const SAVED_LIMIT = 12;
export const COLLECTION_KEY = "snapvere-pro-collections-v1";
export const EXPORT_PROFILE_KEY = "snapvere-pro-export-profiles-v1";
type Store = Pick<Storage, "getItem" | "setItem">;

function nameOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name.length > 0 && name.length <= 48 && !/[\u0000-\u001f\u007f]/.test(name) ? name : null;
}
function fields(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}
function collection(value: unknown): SavedCollection | null {
  const entry = fields(value);
  const name = nameOf(entry?.name);
  if (!entry || !name || typeof entry.query !== "string" || entry.query.length > 128 ||
      /[\u0000-\u001f\u007f]/.test(entry.query) ||
      (entry.filter !== "all" && entry.filter !== "images" && entry.filter !== "videos" && entry.filter !== "favorites")) return null;
  return { name, query: entry.query, filter: entry.filter };
}
function profile(value: unknown): SavedExportProfile | null {
  const entry = fields(value);
  const name = nameOf(entry?.name);
  if (!entry || !name || !isProExportPreset(entry.preset)) return null;
  return { name, preset: entry.preset };
}
const MAX_STORAGE_LENGTH = 8192;

// Display may degrade gracefully, but mutations must not overwrite data
// after a read failure or while the stored representation is unknown.
function readRaw(key: string, store?: Store): unknown[] {
  const json = (store ?? localStorage).getItem(key);
  if (json === null) return [];
  if (json.length > MAX_STORAGE_LENGTH) throw new Error("Saved workspace storage limit");
  const raw: unknown = JSON.parse(json);
  if (!Array.isArray(raw)) throw new Error("Invalid saved workspace storage");
  return raw;
}
function read<T extends { name: string }>(key: string, parse: (v: unknown) => T | null, store?: Store): T[] {
  try {
    const names = new Set<string>();
    const result: T[] = [];
    for (const value of readRaw(key, store)) {
      const entry = parse(value);
      if (entry && !names.has(entry.name)) {
        names.add(entry.name);
        result.push(entry);
        if (result.length === SAVED_LIMIT) break;
      }
    }
    return result;
  } catch { return []; }
}
function mutationEntries<T extends { name: string }>(raw: unknown[], parse: (v: unknown) => T | null): T[] {
  const valid: T[] = [];
  const names = new Set<string>();
  for (const value of raw) {
    const entry = parse(value);
    if (!entry) continue;
    if (names.has(entry.name)) throw new Error("Ambiguous saved workspace names");
    names.add(entry.name);
    valid.push(entry);
  }
  if (valid.length > SAVED_LIMIT) throw new Error("Saved workspace limit");
  return valid;
}
function write(key: string, raw: unknown[], store?: Store): void {
  const json = JSON.stringify(raw);
  if (json.length > MAX_STORAGE_LENGTH) throw new Error("Saved workspace storage limit");
  (store ?? localStorage).setItem(key, json);
}
function save<T extends { name: string }>(key: string, entry: T | null, parse: (v: unknown) => T | null, store?: Store): T[] {
  if (!entry) throw new Error("Invalid saved workspace");
  const raw = readRaw(key, store);
  const current = mutationEntries(raw, parse);
  if (current.some(item => item.name === entry.name) || current.length >= SAVED_LIMIT) {
    throw new Error("Duplicate name or saved workspace limit");
  }
  // Retain unrecognized legacy entries and additional fields verbatim as data.
  write(key, [...raw, entry], store);
  return [...current, entry];
}
function remove<T extends { name: string }>(key: string, name: string, parse: (v: unknown) => T | null, store?: Store): T[] {
  const raw = readRaw(key, store);
  const current = mutationEntries(raw, parse);
  if (!current.some(item => item.name === name)) return current;
  write(key, raw.filter(value => parse(value)?.name !== name), store);
  return current.filter(item => item.name !== name);
}
export const readCollections = (store?: Store) => read(COLLECTION_KEY, collection, store);
export const readExportProfiles = (store?: Store) => read(EXPORT_PROFILE_KEY, profile, store);
export function saveCollection(name: string, selection: GallerySelection, store?: Store) {
  return save(COLLECTION_KEY, collection({ ...selection, name }), collection, store);
}
export function saveExportProfile(name: string, preset: ProExportPreset, store?: Store) {
  return save(EXPORT_PROFILE_KEY, profile({ name, preset }), profile, store);
}
export function deleteCollection(name: string, store?: Store) {
  return remove(COLLECTION_KEY, name, collection, store);
}
export function deleteExportProfile(name: string, store?: Store) {
  return remove(EXPORT_PROFILE_KEY, name, profile, store);
}
