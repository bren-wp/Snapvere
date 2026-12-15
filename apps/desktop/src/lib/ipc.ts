// Snapvere by Brendigo
// Typed wrapperi oko Tauri `invoke`. Jedina dodirna točka frontenda i Rust jezgre.
// Tauri v2 automatski mapira camelCase (JS) → snake_case (Rust) argumente.

import { invoke } from "@tauri-apps/api/core";
import type { CapturePreferences } from "./capturePreferences";
import type { Profile } from "./proProfiles";
import type { DesktopRegion } from "./desktopRegion";
import type { ProExportPreset } from "./proSelection";
import type { SavedCollection } from "./proSavedWorkspaces";
import type { GalleryFilter } from "./galleryPaging";
import type {
  BatchExportReport,
  FileBatchHistoryPage,
  CaptureAction,
  ImageFormat,
  LinuxAudioSnapshot,
  MonitorInfo,
  PixelRect,
  PlatformCapabilities,
  RecFrameRect,
  RecordOptions,
  RecordStatus,
  Region,
  LogicalRecordingSelection,
  Screenshot,
} from "./types";

export type EditorRequest = { pathB64: string; session: string; projectSource?: string | null };
export type OcrResult = { text: string; meanConfidence: number | null };

export type WindowSnapshot = {
  id: number; pid: number; title: string; x: number; y: number; width: number; height: number;
};

export type ManualCollection = { id: string; name: string; count: number };

export type PreviewMark = {
  kind: "rectangle" | "mask" | "ellipse" | "line" | "arrow" | "pen" | "marker" | "text" | "step";
  rect: PixelRect;
  points?: { x: number; y: number }[];
  glyph?: number[];
  style?: { rgb: [number, number, number]; width: number; opacity: number };
};
export type CropPreview = {
  session: string;
  width: number;
  height: number;
  remaining: number;
  undoCount: number;
  redoCount: number;
  frameId: number;
  timestamp100ns: number;
  revision: number;
  captureToSampleUs: number;
  encoderToSampleUs: number;
  sampleAgeUs: number;
};

export const ipc = {
  // Language preferences are read-only to non-settings windows.
  getAppLanguage: () => invoke<string>("get_app_language"),
  getMediaNameTemplate: () => invoke<string>("get_media_name_template"),
  setMediaNameTemplate: (template: string) => invoke<void>("set_media_name_template", { template }),
  getPlatformCapabilities: () => invoke<PlatformCapabilities>("get_platform_capabilities"),
  listLinuxAudioDevices: () => invoke<LinuxAudioSnapshot | null>("list_linux_audio_devices"),
  selectLinuxAudioDevices: (cookie: number, microphone: string | null, monitor: string | null) =>
    invoke<void>("select_linux_audio_devices", { cookie, microphone, monitor }),
  setAppLanguage: (language: string) =>
    invoke<void>("set_app_language", { language }),
  // ── least-privilege settings snapshots ──
  readCapturePreferences: () => invoke<CapturePreferences>("get_capture_preferences"),
  getCaptureRecordingSettings: () => invoke<unknown>("get_capture_recording_settings"),
  takeSettingsRequest: () => invoke<boolean>("take_settings_request"),
  openGalleryEditor: (id: string) => invoke<void>("open_gallery_editor", {id}),
  currentEditorRequest: () => invoke<EditorRequest|null>("current_editor_request"),
  closeEditorSession: (session:string) => invoke<void>("close_editor_session", {session}),
  getStartupPreference: () => invoke<boolean>("get_startup_preference"),
  setStartupPreference: (enabled: boolean) => invoke<void>("set_startup_preference", { enabled }),
  openSettingsResource: (resource: "website" | "license" | "download" | "log") =>
    invoke<void>("open_settings_resource", { resource }),
  setCaptureRecordingSetting: (key: string, value: string | number | boolean) =>
    invoke<void>("set_capture_recording_setting", { key, value }),
  chooseCaptureDestination: () => invoke<string | null>("choose_capture_destination"),
  getRecordingProfiles: () => invoke<{ current: unknown; slots: unknown; startupSlot: number | null; destinations: (string | null)[] }>("get_recording_profiles"),
  setStartupRecordingProfile: (index: number | null) =>
    invoke<void>("set_startup_recording_profile", { index }),
  saveRecordingProfileSlot: (index: number, profile: Profile | null) =>
    invoke<unknown>("save_recording_profile_slot", { index, profile }),
  renameRecordingProfileSlot: (index: number, name: string) =>
    invoke<unknown>("rename_recording_profile_slot", { index, name }),
  duplicateRecordingProfileSlot: (index: number) =>
    invoke<unknown>("duplicate_recording_profile_slot", { index }),
  applyRecordingProfile: (profile: Profile) => invoke<void>("apply_recording_profile", { profile }),
  applySavedRecordingProfile: (index: number) => invoke<void>("apply_saved_recording_profile", { index }),
  setRecordingProfileDestination: (index: number, choose: boolean) =>
    invoke<boolean>("set_recording_profile_destination", { index, choose }),
  getCaptureDestination: () => invoke<string>("get_capture_destination"),
  getScreenshotCursor: () => invoke<boolean | null>("get_screenshot_cursor"),
  setScreenshotCursor: (enabled: boolean) => invoke<void>("set_screenshot_cursor", { enabled }),
  getOverlayRecordingPreferences: () =>
    invoke<{ recordMic: boolean; recordSystemAudio: boolean; recordFormat: "mp4" | "gif" }>(
      "get_overlay_recording_preferences",
    ),
  setOverlayAudioPreference: (key: "recordMic" | "recordSystemAudio", enabled: boolean) =>
    invoke<void>("set_overlay_audio_preference", { key, enabled }),
  // ── capture ──
  listMonitors: () => invoke<MonitorInfo[]>("list_monitors"),
  beginRegionCapture: (mode: "shot" | "record" = "shot") =>
    invoke<void>("begin_region_capture", { mode }),
  getFrozenFrame: (monitorId: number, token: number) =>
    invoke<string>("get_frozen_frame", { monitorId, token }),
  getFrozenRgba: (monitorId: number, token: number) =>
    invoke<ArrayBuffer>("get_frozen_rgba", { monitorId, token }),
  finishRegionCapture: (
    region: Region,
    action: CaptureAction,
    format: ImageFormat,
    quality: number,
    token: number,
  ) =>
    invoke<Screenshot | null>("finish_region_capture", {
      region,
      action,
      format,
      quality,
      token,
    }),
  cancelCapture: (token: number) => invoke<void>("cancel_capture", { token }),
  /** Overlay se prikazuje cloakan (DWM) — otkrij ga kad je novi frame iscrtan. */
  revealOverlay: (token: number) => invoke<void>("reveal_overlay", { token }),
  captureFullscreen: (format: ImageFormat, quality: number, expectedMonitors: MonitorInfo[], monitorId?: number, allMonitorIds?: number[]) =>
    invoke<Screenshot>("capture_fullscreen", { format, quality, monitorId, allMonitorIds, expectedMonitors }),

  captureDesktopRegion: (format: ImageFormat, quality: number, expectedMonitors: MonitorInfo[], region: DesktopRegion) =>
    invoke<Screenshot>("capture_desktop_region", { format, quality, expectedMonitors, region }),

  listCaptureWindows: () => invoke<WindowSnapshot[]>("list_capture_windows"),
  captureWindow: (format: ImageFormat, quality: number, expected: WindowSnapshot | null) =>
    invoke<Screenshot>("capture_window", { format, quality, expected }),

  // ── snimanje ekrana ──
  startRecording: (
    token: number,
    region: Region | null,
    monitorId?: number,
    options?: Partial<RecordOptions>,
    logicalSelection?: LogicalRecordingSelection,
    cursorZoom?: boolean,
  ) =>
    invoke<RecordStatus>("start_recording", { token, region, monitorId, options, logicalSelection, cursorZoom }),
  stopRecording: (sessionId: string) => invoke<void>("stop_recording", { sessionId }),
  cancelRecording: (sessionId: string) => invoke<void>("cancel_recording", { sessionId }),
  pauseRecording: (paused: boolean, sessionId: string) =>
    invoke<RecordStatus>("pause_recording", { paused, sessionId }),
  recordingStatus: () => invoke<RecordStatus>("recording_status"),
  getCropPreview: () => invoke<CropPreview>("get_crop_preview"),
  getCropPreviewPacket: (session: string, after: number) =>
    invoke<ArrayBuffer>("get_crop_preview_packet", { session, after }),
  acknowledgeCropPreview: (session: string, frameId: number) =>
    invoke<number>("acknowledge_crop_preview", { session, frameId }),
  resumeCropPreview: (session: string, marks: PreviewMark[], historyDelta: number) =>
    invoke<RecordStatus>("resume_crop_preview", { session, marks, historyDelta }),
  closeRecHud: (sessionId: string) => invoke<void>("close_rec_hud", { sessionId }),
  /** Expand the native HUD viewport to show its palette/error, then shrink. */
  setRecHudExpanded: (expanded: boolean) =>
    invoke<void>("set_rec_hud_expanded", { expanded }),
  /** Snimano područje za okvir (null izvan snimanja). */
  recFrameRect: () => invoke<RecFrameRect | null>("rec_frame_rect"),
  /** true = sloj za crtanje hvata miš; false = klikovi prolaze kroz njega. */
  setDrawInteractive: (interactive: boolean) =>
    invoke<void>("set_draw_interactive", { interactive }),
  /** Redact zone koje Rust pikselizira u svakom frameu snimke. */
  setBlurRegions: (sessionId: string, rects: PixelRect[], viewportWidth: number, viewportHeight: number) =>
    invoke<number>("set_blur_regions", { sessionId, rects, viewportWidth, viewportHeight }),

  // ── editor ──
  storeEditorProject: (source: string, recovery: boolean, payload: string, session: string) =>
    invoke<void>("store_editor_project", { source, recovery, payload, session }),
  loadEditorProject: (source: string, recovery: boolean, previous: boolean, session: string) =>
    invoke<string | null>("load_editor_project", { source, recovery, previous, session }),
  exportEditorProject: (source: string, payload: string, session: string) =>
    invoke<boolean>("export_editor_project", { source, payload, session }),
  importEditorProject: (source: string, session: string) =>
    invoke<string | null>("import_editor_project", { source, session }),
  saveEditedImage: (base64Png: string, format: ImageFormat, quality: number, session?: string) =>
    invoke<Screenshot>("save_edited_image", { base64Png, format, quality, session }),
  /** Rust opens the OS Save As picker. True = exported; false = user cancelled. */
  saveImageAs: (base64Png: string, format: ImageFormat, quality: number, session?: string) =>
    invoke<boolean>("save_image_as", { base64Png, format, quality, session }),
  copyBase64ToClipboard: (base64Png: string, session?: string) =>
    invoke<void>("copy_base64_to_clipboard", { base64Png, session }),
  /** Import the PNG the user explicitly copied from a browser extension. */
  importClipboardImage: () =>
    invoke<Screenshot>("import_clipboard_image"),
  importLocalImage: () => invoke<Screenshot | null>("import_local_image"),

  // ── galerija ──
  loadSmartCollections: (legacy: SavedCollection[]) => invoke<SavedCollection[]>("load_smart_collections", { legacy }),
  saveSmartCollection: (collection: SavedCollection) => invoke<SavedCollection[]>("save_smart_collection", { collection }),
  removeSmartCollection: (name: string) => invoke<SavedCollection[]>("remove_smart_collection", { name }),
  listManualCollections: () => invoke<ManualCollection[]>("list_manual_collections"),
  createManualCollection: (name: string) => invoke<ManualCollection>("create_manual_collection", { name }),
  removeManualCollection: (id: string) => invoke<void>("remove_manual_collection", { id }),
  changeManualCollectionMembers: (id: string, ids: string[], add: boolean) => invoke<void>("change_manual_collection_members", { id, ids, add }),
  getGalleryRevision: () => invoke<string>("get_gallery_revision"),
  recoverGalleryPreview: (id: string) => invoke<string>("recover_gallery_preview", { id }),
  renameGalleryMedia: (id: string, name: string) => invoke<Screenshot>("rename_gallery_media", { id, name }),
  moveGalleryMedia: (id: string) => invoke<Screenshot | null>("move_gallery_media", { id }),
  verifyGalleryMedia: (id: string) => invoke<string>("verify_gallery_media", { id }),
  ocrAvailable: () => invoke<boolean>("ocr_available"),
  ocrModels: () => invoke<string[]>("ocr_models"),
  exportOcrText: (text: string) => invoke<boolean>("export_ocr_text", { text }),
  recognizeGalleryOcr: (id: string, language: string, region: PixelRect | null, persist: boolean, operationId: string) =>
    invoke<OcrResult>("recognize_gallery_ocr", { id, language, region, persist, operationId }),
  readGalleryOcr: (id: string) => invoke<OcrResult | null>("read_gallery_ocr", { id }),
  clearGalleryOcr: (id: string) => invoke<void>("clear_gallery_ocr", { id }),
  copyOcrText: (text: string) => invoke<void>("copy_ocr_text", { text }),
  indexMediaLibrary: (cursor?: import("./types").MediaIndexCursor) => invoke<import("./types").MediaIndexPage>("index_media_library", { cursor }),
  findExactMediaDuplicates: (id: string, cursor?: import("./types").DuplicateScanCursor) => invoke<import("./types").DuplicateReport>("find_exact_media_duplicates", { id, cursor }),
  findSimilarMedia: (id: string, cursor?: import("./types").DuplicateScanCursor) => invoke<import("./types").DuplicateReport>("find_similar_media", { id, cursor }),
  dragGalleryMedia: (ids: string[]) => invoke<void>("drag_gallery_media", { ids }),
  duplicateGalleryMedia: (id: string) => invoke<Screenshot>("duplicate_gallery_media", { id }),
  joinScrollCaptures: (topId: string, bottomId: string) => invoke<Screenshot>("join_scroll_captures", { topId, bottomId }),
  duplicateGalleryBatch: (ids: string[], operationId: string) => invoke<BatchExportReport>("duplicate_gallery_batch", { ids, operationId }),
  moveGalleryBatch: (ids: string[], operationId: string) => invoke<BatchExportReport>("move_gallery_batch", { ids, operationId }),
  deleteGalleryBatch: (ids: string[], operationId: string) => invoke<BatchExportReport>("delete_gallery_batch", { ids, operationId }),
  cancelGalleryBatch: (operationId: string) => invoke<boolean>("cancel_gallery_batch", { operationId }),
  listFileBatchHistory: (after: string) => invoke<FileBatchHistoryPage>("list_file_batch_history", { after }),
  skipPendingFileBatch: (operationId: string) => invoke<number>("skip_pending_file_batch", { operationId }),
  listScreenshots: (limit?: number, offset?: number, kind?: GalleryFilter, cursor?: { createdAt: number; id: string; sizeBytes?: number }, order?: "newest" | "oldest" | "largest" | "smallest") =>
    invoke<Screenshot[]>("list_screenshots", { limit, offset, kind, cursor, order }),
  searchScreenshots: (query: string, limit?: number, offset?: number, kind?: GalleryFilter, cursor?: { createdAt: number; id: string; sizeBytes?: number }, order?: "newest" | "oldest" | "largest" | "smallest") =>
    invoke<Screenshot[]>("search_screenshots", { query, limit, offset, kind, cursor, order }),
  deleteScreenshot: (id: string) =>
    invoke<boolean>("delete_screenshot", { id }),
  listMoveRecovery: (after: string) => invoke<import("./types").RetainedMove[]>("list_move_recovery", { after }),
  exportMoveRecovery: (token: string) => invoke<boolean>("export_move_recovery", { token }),
  restoreLatestQuarantinedCapture: () =>
    invoke<boolean>("restore_latest_quarantined_capture"),
  setMediaFavorite: (id: string, favorite: boolean) => invoke<void>("set_media_favorite", { id, favorite }),
  changeBatchMediaTag: (ids: string[], tag: string, add: boolean) => invoke<void>("change_batch_media_tag", { ids, tag, add }),

  // ── preglednik (po id-u zapisa, ne po putanji) ──
  /** Otvori u zadanom programu sustava. */
  openMedia: (id: string) => invoke<void>("open_media", { id }),
  checkLinuxFullUpdate: () => invoke<string|null>("check_linux_full_update"),
  beginUpdateDownload: (catalog:string, version:string, name:string, size:number, sha256:string) => invoke<string|null>("begin_update_download", {catalog,version,name,size,sha256}),
  writeUpdateDownload: (token:string, offset:number, block:string) => invoke<void>("write_update_download", {token,offset,block}),
  finishUpdateDownload: (token:string) => invoke<void>("finish_update_download", {token}),
  abortUpdateDownload: (token:string) => invoke<void>("abort_update_download", {token}),
  installUpdate: (token:string) => invoke<boolean>("install_update", {token}),
  /** Pokaži datoteku u Exploreru. */
  revealMedia: (id: string) => invoke<void>("reveal_media", { id }),
  copyMediaImage: (id: string) => invoke<void>("copy_media_image", { id }),
  copyMediaPath: (id: string) => invoke<void>("copy_media_path", { id }),
  trimGalleryGif: (id: string, startCs: number, endCs: number, operationId: string) =>
    invoke<boolean>("trim_gallery_gif", { id, startCs, endCs, operationId }),
  storeVideoReview: (id: string, streamToken: string, review: { duration: number; start: number; end: number }) =>
    invoke<void>("store_video_review", { id, streamToken, review }),
  loadVideoReview: (id: string, streamToken: string, previous = false) => invoke<{ duration: number; start: number; end: number } | null>("load_video_review", { id, streamToken, previous }),
  editVideoTimeline: (id: string, streamToken: string, action: VideoTimelineAction) =>
    invoke<VideoTimelineSnapshot | null>("edit_video_timeline", { id, streamToken, action }),
  openVideoStream: (id: string) => invoke<string>("open_video_stream", { id }),
  closeVideoStream: (token: string) => invoke<void>("close_video_stream", { token }),
  readBufferedVideo: (token: string) => invoke<ArrayBuffer>("read_buffered_video", { token }),
  beginShareMedia: (id: string) => invoke<{token:string;size:number;sha256:string}>("begin_share_media", { id }),
  readShareChunk: (token: string, offset: number) => invoke<ArrayBuffer>("read_share_chunk", { token, offset }),
  closeShareMedia: (token: string) => invoke<void>("close_share_media", { token }),
  protectVaultPassphrase: (scope: "history" | "transfer", passphrase: string) =>
    invoke<string>("protect_vault_passphrase", { scope, passphrase }),
  unprotectVaultPassphrase: (scope: "history" | "transfer", wrapped: string) =>
    invoke<string>("unprotect_vault_passphrase", { scope, wrapped }),
  /** Pro native builds only: bounded, ID-based, user-approved local folder export. */
  proExportBatch: (ids: string[], preset: ProExportPreset, operationId: string) =>
    invoke<BatchExportReport>("pro_export_batch", { ids, preset, operationId }),

  // ── sustav ──
  updateHotkey: (accelerator: string) =>
    invoke<void>("update_hotkey", { accelerator }),
  updateRecordHotkey: (accelerator: string) =>
    invoke<void>("update_record_hotkey", { accelerator }),
  /** [capture, record] — stvarno registrirani hotkeyi (default može pasti na fallback). */
  activeHotkeys: () => invoke<[string | null, string | null]>("active_hotkeys"),
  logFilePath: () => invoke<string | null>("log_file_path"),
  openCaptureFolder: () => invoke<void>("open_capture_folder"),
  openDataFolder: () => invoke<void>("open_data_folder"),
};

// Local timeline metadata only; no source paths or encoded media.
export type VideoTimeline = {
  durationMs: number;
  clips: { startMs: number; endMs: number; speedPermille: number; muted: boolean }[];
};
export type VideoTimelineAction =
  | { action: "load" }
  | { action: "save"; expectedRevision: number; timeline: VideoTimeline }
  | { action: "undo" | "redo"; expectedRevision: number };
export type VideoTimelineSnapshot = {
  revision: number;
  timeline: VideoTimeline;
  canUndo: boolean;
  canRedo: boolean;
};
