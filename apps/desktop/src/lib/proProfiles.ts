// Snapvere by Brendigo
import type { AppSettings } from "../windows/settings/preferences.ts";
import { frameRateOptions, normalizeSettings } from "../windows/settings/preferences.ts";
export const PRO_PROFILE_KEY = "proRecordingProfilesV1";
export const PROFILE_KEYS = ["recordFormat", "recordFps", "recordQuality", "recordCursor", "recordMic", "recordSystemAudio", "recordMaxSeconds"] as const;
export type Profile = Pick<AppSettings, (typeof PROFILE_KEYS)[number]>;
export const PRO_PRESET_NAMES = ["tutorial", "presentation", "compact", "webinar", "smooth", "archive", "social", "detailedGif"] as const;
export type PresetName = (typeof PRO_PRESET_NAMES)[number];
export function safeProfile(raw: unknown, linux = false): Profile | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!["gif", "mp4"].includes(obj.recordFormat as string) ||
      !frameRateOptions("mp4").includes(obj.recordFps as number) ||
      typeof obj.recordQuality !== "number" || !Number.isFinite(obj.recordQuality) ||
      obj.recordQuality < 30 || obj.recordQuality > 100 ||
      ![0, 300, 1800, 7200].includes(obj.recordMaxSeconds as number) ||
      ["recordCursor", "recordMic", "recordSystemAudio"].some(k => typeof obj[k] !== "boolean")) return null;
  const s = normalizeSettings(obj);
  const profile = Object.fromEntries(PROFILE_KEYS.map(k => [k, s[k]])) as Profile;
  if (linux) { profile.recordFormat = "gif"; profile.recordCursor = false; }
  if (profile.recordFormat === "gif") { profile.recordFps = Math.min(profile.recordFps, 50); profile.recordMic = false; profile.recordSystemAudio = false; }
  return profile;
}
export function profileSlots(raw: unknown): (Profile | null)[] {
  const entries = Array.isArray(raw) ? raw : [];
  // Keep the first three positions unchanged for users upgrading from Pro v0.2.28.
  return Array.from({ length: 6 }, (_, i) => safeProfile(entries[i]));
}
// Distinguish genuinely empty positions from unknown future data. The latter
// remains occupied and read-only, even if the current version cannot parse it.
export type ProfileSlotState = "empty" | "ready" | "unsupported";
export function profileSlotStates(raw: unknown): ProfileSlotState[] {
  if (!Array.isArray(raw)) return Array.from({length: 6}, () => "unsupported");
  return Array.from({length: 6}, (_, i) => {
    const entry = raw[i];
    if (entry == null) return "empty";
    if (!safeProfile(entry) || !Number.isInteger(entry.recordQuality)
      || Object.keys(entry).some(key => key !== "name" && !PROFILE_KEYS.includes(key as typeof PROFILE_KEYS[number]))
      || (Object.prototype.hasOwnProperty.call(entry, "name") && !validProfileName(entry.name))) return "unsupported";
    return "ready";
  });
}
// Optional names extend existing slots without resetting the catalog.
export function validProfileName(name: unknown): name is string {
  return typeof name === "string" && name.length > 0 && name === name.trim()
    && Array.from(name).length <= 80 && !/[\u0000-\u001f\u007f-\u009f]/.test(name);
}
export function profileSlotNames(raw: unknown): string[] {
  const entries = Array.isArray(raw) ? raw : [];
  return Array.from({ length: 6 }, (_, index) => {
    const entry = entries[index];
    return safeProfile(entry) && validProfileName(entry.name) ? entry.name : "";
  });
}
// Replace only the explicitly selected slot; retain unknown and future entries.
export function updateProfileSlot(raw: unknown, index: number, profile: Profile | null): unknown[] {
  if (!Number.isInteger(index) || index < 0 || index >= 6) throw new Error("Invalid profile slot");
  if (raw != null && !Array.isArray(raw)) throw new Error("Invalid profile catalog");
  const entries: unknown[] = Array.isArray(raw) ? [...raw] : [];
  const previous = entries[index];
  if (previous != null && !safeProfile(previous)) throw new Error("Unrecognized stored profile");
  const validated = profile === null ? null : safeProfile(profile);
  if (profile !== null && !validated) throw new Error("Invalid profile");
  while (entries.length < 6) entries.push(null);
  entries[index] = validated;
  return entries;
}
export function presetProfile(name: PresetName, linux = false): Profile {
  const settings: Record<PresetName, Partial<Profile>> = {
    tutorial: { recordFormat:"mp4",recordFps:30,recordQuality:95,recordCursor:true,recordMic:true,recordSystemAudio:false,recordMaxSeconds:1800 },
    presentation: { recordFormat:"mp4",recordFps:24,recordQuality:85,recordCursor:true,recordMic:false,recordSystemAudio:false,recordMaxSeconds:7200 },
    compact: { recordFormat:"gif",recordFps:15,recordQuality:45,recordCursor:false,recordMic:false,recordSystemAudio:false,recordMaxSeconds:300 },
    webinar: { recordFormat:"mp4",recordFps:30,recordQuality:90,recordCursor:false,recordMic:true,recordSystemAudio:true,recordMaxSeconds:7200 },
    smooth: { recordFormat:"mp4",recordFps:60,recordQuality:95,recordCursor:true,recordMic:false,recordSystemAudio:false,recordMaxSeconds:1800 },
    archive: { recordFormat:"mp4",recordFps:30,recordQuality:100,recordCursor:true,recordMic:false,recordSystemAudio:false,recordMaxSeconds:7200 },
    social: { recordFormat:"mp4",recordFps:30,recordQuality:80,recordCursor:false,recordMic:false,recordSystemAudio:false,recordMaxSeconds:300 },
    detailedGif: { recordFormat:"gif",recordFps:24,recordQuality:100,recordCursor:true,recordMic:false,recordSystemAudio:false,recordMaxSeconds:300 },
  };
  return safeProfile({ ...normalizeSettings(null), ...settings[name] }, linux)!;
}
