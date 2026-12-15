//! Snapvere by Brendigo — desktop IPC commands and capture services.
//! Frontend ih zove preko `invoke()` (vidi `src/lib/ipc.ts`).
//!
//! Pravilo dretvi: NIŠTA što dira ekran (xcap, DXGI, enkoder) ne smije se izvoditi
//! na glavnoj dretvi ni u callbacku globalnog hotkeya. Sinkrone Tauri komande rade
//! na glavnoj dretvi, a hotkey callback na dretvi listenera — grafički capture na
//! bilo kojoj od njih zna blokirati petlju poruka ili paničariti u tuđem FFI kodu,
//! što je uz `panic = "abort"` značilo trenutni nestanak aplikacije.

mod batch_control;
mod editor_source;
mod fullscreen_selection;
mod gallery_cursor;
mod gallery_helpers;
mod gif_trim;
mod image_export;
mod image_transport;
mod media_copy;
mod media_drag;
mod media_duplicates;
mod media_import;
mod media_index;
mod media_recovery;
mod ocr;
mod platform_capabilities;
mod pro_batch;
mod project_file;
mod record_preferences;
mod record_windows;
mod scroll_stitch;
mod visual_similarity;

use fullscreen_selection::valid_fullscreen_selection;
pub use gallery_cursor::GalleryCursor;
pub(crate) use platform_capabilities::installed_update_eligible;
pub use platform_capabilities::PlatformCapabilities;
use record_preferences::session_configuration;
use record_windows::{resolve_target, show_rec_draw, show_rec_frame, show_rec_hud};

use gallery_helpers::{allow_media_dirs, decode_copy_image_file, media_path};
#[cfg(test)]
use gallery_helpers::{can_copy_image, MAX_CLIPBOARD_FILE_BYTES};

#[cfg(test)]
use image_export::validate_editor_png_header;
use image_export::{decode_editor_png, validate_export_path, MAX_EDITOR_PIXELS};
use image_transport::{frame_to_rgba_packet, valid_clipboard_image};

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};

use base64::Engine;
use tauri::ipc::Response;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl,
    WebviewWindowBuilder,
};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_store::StoreExt;
use uuid::Uuid;

use crate::capture;
use crate::logging::{self, log};
use crate::models::{
    CaptureAction, CaptureSource, ImageFormat, MonitorInfo, PixelRect, RecFrameRect, RecordFormat,
    RecordOptions, RecordStatus, Region, Screenshot,
};
use crate::record;
use crate::state::{lock, AppState};

fn estr<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn capture_failure_toast(error: &str) -> &'static str {
    let _ = error;
    "Screen capture failed. Open Diagnostics for details."
}

pub(crate) fn require_window_label(label: &str, allowed: &[&str]) -> Result<(), String> {
    if allowed.contains(&label) {
        Ok(())
    } else {
        Err(format!("Window {label} is not authorized for this action"))
    }
}

#[tauri::command]
pub fn get_platform_capabilities(
    window: tauri::WebviewWindow,
) -> Result<PlatformCapabilities, String> {
    require_window_label(window.label(), &["home", "settings", "overlay"])?;
    Ok(platform_capabilities::capabilities_for(window.app_handle()))
}

/// Device discovery is available only in the explicitly enabled native Linux build.
#[tauri::command]
pub async fn list_linux_audio_devices(
    window: tauri::WebviewWindow,
) -> Result<Option<crate::models::LinuxAudioSnapshot>, String> {
    require_window_label(window.label(), &["home", "settings"])?;
    #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
    {
        tauri::async_runtime::spawn_blocking(|| record::linux_audio::devices().map(Some))
            .await
            .map_err(estr)?
    }
    #[cfg(not(all(target_os = "linux", feature = "linux-native-media")))]
    Ok(None)
}

/// Only Settings may approve explicitly selected live node identities.
#[tauri::command]
pub async fn select_linux_audio_devices(
    window: tauri::WebviewWindow,
    cookie: u32,
    microphone: Option<String>,
    monitor: Option<String>,
) -> Result<(), String> {
    require_window_label(window.label(), &["home", "settings"])?;
    #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
    {
        tauri::async_runtime::spawn_blocking(move || {
            record::linux_audio::select(cookie, microphone, monitor)
        })
        .await
        .map_err(estr)?
    }
    #[cfg(not(all(target_os = "linux", feature = "linux-native-media")))]
    {
        let _ = (cookie, microphone, monitor);
        Err("Audio device selection is unavailable".into())
    }
}

// No arbitrary store keys or language identifiers may be supplied by a WebView.
fn supported_language(code: &str) -> bool {
    matches!(
        code,
        "en" | "hr" | "de" | "es" | "fr" | "it" | "pt" | "nl" | "pl" | "cs" | "sk" | "sl"
    )
}

/// Expose only the saved UI language; no generic settings read permission.
#[tauri::command]
pub fn get_app_language(window: tauri::WebviewWindow, app: AppHandle) -> Result<String, String> {
    require_window_label(
        window.label(),
        &[
            "home",
            "settings",
            "overlay",
            "editor",
            "recbar",
            "recdraw",
            "recframe",
            "recpreview",
        ],
    )?;
    let store = app.store("settings.json").map_err(estr)?;
    let saved = store
        .get("language")
        .and_then(|value| value.as_str().map(str::to_owned))
        .unwrap_or_else(|| "en".to_owned());
    Ok(if supported_language(&saved) {
        saved
    } else {
        "en".to_owned()
    })
}

/// Only the Settings window can persist a validated language change.
#[tauri::command]
pub fn set_app_language(
    window: tauri::WebviewWindow,
    app: AppHandle,
    language: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home", "settings"])?;
    if !supported_language(&language) {
        return Err("Unsupported application language".into());
    }
    let store = app.store("settings.json").map_err(estr)?;
    store.set("language", language.clone());
    store.save().map_err(estr)?;
    crate::tray::set_language(&app, &language);
    app.emit("snapvere:language-changed", language)
        .map_err(estr)
}

/// Only Settings may read or update the persistent media naming template.
#[tauri::command]
pub fn get_media_name_template(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<String, String> {
    require_window_label(window.label(), &["home", "settings"])?;
    let state = app.state::<AppState>();
    let template = lock(&state.db).media_name_template().map_err(estr)?;
    Ok(template)
}

#[tauri::command]
pub fn set_media_name_template(
    window: tauri::WebviewWindow,
    app: AppHandle,
    template: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home", "settings"])?;
    let state = app.state::<AppState>();
    lock(&state.db)
        .set_media_name_template(&template)
        .map_err(estr)?;
    Ok(())
}

#[cfg(test)]
#[test]
fn language_codes_are_strictly_whitelisted() {
    for code in [
        "en", "hr", "de", "es", "fr", "it", "pt", "nl", "pl", "cs", "sk", "sl",
    ] {
        assert!(supported_language(code));
    }
    for code in ["", "EN", "en-US", "xx", "../settings.json", "hr\0"] {
        assert!(!supported_language(code));
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturePreferenceSnapshot {
    format: ImageFormat,
    quality: u8,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayRecordingPreferences {
    record_mic: bool,
    record_system_audio: bool,
    record_format: RecordFormat,
}

/// The caller never chooses a store path or can read arbitrary settings keys.
#[tauri::command]
pub fn get_capture_preferences(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<CapturePreferenceSnapshot, String> {
    require_window_label(window.label(), &["home", "overlay", "editor"])?;
    let store = app.store("settings.json").map_err(estr)?;
    let format = match store
        .get("format")
        .and_then(|value| value.as_str().map(str::to_owned))
        .as_deref()
    {
        Some("jpg") => ImageFormat::Jpg,
        Some("webp") => ImageFormat::Webp,
        _ => ImageFormat::Png,
    };
    let quality = store
        .get("quality")
        .and_then(|value| value.as_f64())
        .filter(|value| value.is_finite())
        .map(|value| value.round().clamp(1.0, 100.0) as u8)
        .unwrap_or(92);
    Ok(CapturePreferenceSnapshot { format, quality })
}

#[tauri::command]
pub fn get_overlay_recording_preferences(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<OverlayRecordingPreferences, String> {
    require_window_label(window.label(), &["overlay"])?;
    let _preferences_guard = lock(&RECORD_PREFERENCES_LOCK);
    let store = recording_preference_snapshot(&app)?;
    let get_flag = |key| {
        store
            .get(key)
            .and_then(|value| value.as_bool())
            .unwrap_or(false)
    };
    let stored_format = store.get("recordFormat").and_then(|v| v.as_str());
    let record_format = record_preferences::normalize_record_format(stored_format);
    let supports_audio = record_preferences::record_audio_allowed(record_format);
    Ok(OverlayRecordingPreferences {
        record_mic: supports_audio && get_flag("recordMic"),
        record_system_audio: supports_audio && get_flag("recordSystemAudio"),
        record_format,
    })
}

// The seven existing persisted recording fields are the entire profile IPC surface.
// Never allow a caller to supply a store path or a preference key.
const RECORD_PROFILE_KEYS: [&str; 7] = [
    "recordFormat",
    "recordFps",
    "recordQuality",
    "recordCursor",
    "recordMic",
    "recordSystemAudio",
    "recordMaxSeconds",
];
const RECORD_PROFILE_CATALOG: &str = "proRecordingProfilesV1";
// Serialize native profile read/modify/write and embedded settings operations.
static RECORD_PREFERENCES_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

// Initialize before any window or tray can read the preferences. An existing
// committed snapshot is authoritative even when the legacy store has changed.
pub(crate) fn initialize_recording_preferences(
    app: &AppHandle,
    db: &crate::db::Db,
) -> Result<(), String> {
    if db.recording_preferences().map_err(estr)?.is_some() {
        return Ok(());
    }
    let store = app.store("settings.json").map_err(estr)?;
    let legacy = crate::db::recording_preferences::KEYS
        .iter()
        .filter_map(|key| store.get(*key).map(|value| ((*key).to_owned(), value)))
        .collect();
    db.initialize_recording_preferences(legacy).map_err(estr)
}

pub(crate) fn recording_preference_snapshot(
    app: &AppHandle,
) -> Result<serde_json::Map<String, serde_json::Value>, String> {
    let state = app.state::<AppState>();
    let result = lock(&state.db).recording_preferences().map_err(estr)?;
    result.ok_or_else(|| "Recording preferences not initialized".into())
}

// Callers hold RECORD_PREFERENCES_LOCK. Recording fields commit in SQLite;
// screenshot and destination preferences still use the legacy store.
fn persist_recording_updates(
    app: &AppHandle,
    updates: &[(&str, serde_json::Value)],
) -> Result<(), String> {
    let recording = crate::db::recording_preferences::KEYS;
    if updates.iter().all(|(key, _)| recording.contains(key)) {
        let state = app.state::<AppState>();
        let result = lock(&state.db)
            .update_recording_preferences(updates)
            .map_err(estr);
        return result;
    }
    if updates.iter().any(|(key, _)| recording.contains(key)) {
        return Err("Mixed recording and legacy preference update".into());
    }
    let store = app.store("settings.json").map_err(estr)?;
    let previous: Vec<_> = updates
        .iter()
        .map(|(key, _)| (*key, store.get(*key)))
        .collect();
    for (key, value) in updates {
        store.set(*key, value.clone());
    }
    if let Err(error) = store.save() {
        for (key, value) in previous {
            if let Some(value) = value {
                store.set(key, value);
            } else {
                store.delete(key);
            }
        }
        return Err(estr(error));
    }
    Ok(())
}

fn valid_record_profile(value: &serde_json::Value, enforce_platform: bool) -> bool {
    let Some(profile) = value.as_object() else {
        return false;
    };
    let format = profile.get("recordFormat").and_then(|v| v.as_str());
    let fps = profile.get("recordFps").and_then(|v| v.as_u64());
    let quality = profile.get("recordQuality").and_then(|v| v.as_u64());
    let duration = profile.get("recordMaxSeconds").and_then(|v| v.as_u64());
    if !matches!(format, Some("gif" | "mp4"))
        || !matches!(
            fps,
            Some(15 | 24 | 30 | 50 | 60 | 90 | 120 | 144 | 165 | 180 | 240 | 300 | 360 | 480)
        )
        || !matches!(quality, Some(30..=100))
        || !matches!(duration, Some(0 | 300 | 1800 | 7200))
        || ["recordCursor", "recordMic", "recordSystemAudio"]
            .iter()
            .any(|key| profile.get(*key).and_then(|v| v.as_bool()).is_none())
    {
        return false;
    }
    if !enforce_platform {
        return true;
    }
    if profile.len() != RECORD_PROFILE_KEYS.len() {
        return false;
    }
    let enabled = |key| profile.get(key).and_then(|v| v.as_bool()) == Some(true);
    if !cfg!(windows) && (format != Some("gif") || enabled("recordCursor")) {
        return false;
    }
    format != Some("gif")
        || (matches!(fps, Some(15 | 24 | 30 | 50))
            && !enabled("recordMic")
            && !enabled("recordSystemAudio"))
}

#[tauri::command]
pub fn get_recording_profiles(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<serde_json::Value, String> {
    require_window_label(window.label(), &["home", "settings"])?;
    let _preferences_guard = lock(&RECORD_PREFERENCES_LOCK);
    let store = app.store("settings.json").map_err(estr)?;
    let snapshot = recording_preference_snapshot(&app)?;
    let current: serde_json::Map<String, serde_json::Value> = RECORD_PROFILE_KEYS
        .iter()
        .filter_map(|key| {
            snapshot
                .get(*key)
                .map(|value| ((*key).to_owned(), value.clone()))
        })
        .collect();
    let legacy = store
        .get(RECORD_PROFILE_CATALOG)
        .unwrap_or(serde_json::Value::Null);
    let state = app.state::<AppState>();
    let db = lock(&state.db);
    let catalog = db.recording_profile_catalog(legacy).map_err(estr)?;
    let startup_slot = db.startup_recording_profile_slot().map_err(estr)?;
    let slots = match catalog {
        serde_json::Value::Null => serde_json::json!([]),
        serde_json::Value::Array(items) => {
            serde_json::Value::Array(items.into_iter().take(6).collect())
        }
        _ => serde_json::json!({"unsupported": true}),
    };
    Ok(serde_json::json!({
        "current": current,
        "slots": slots,
        "startupSlot": startup_slot,
        "destinations": db.recording_profile_destinations().map_err(estr)?
    }))
}

fn recognized_record_profile(value: &serde_json::Value) -> bool {
    if !valid_record_profile(value, false) {
        return false;
    }
    let Some(profile) = value.as_object() else {
        return false;
    };
    if profile
        .keys()
        .any(|key| !RECORD_PROFILE_KEYS.contains(&key.as_str()) && key != "name")
    {
        return false;
    }
    match profile.get("name") {
        None => true,
        Some(name) => name.as_str().is_some_and(valid_record_profile_name),
    }
}

// Normalize a saved cross-platform profile without changing its catalog entry.
fn startup_profile_updates(
    profile: &serde_json::Value,
) -> Result<Vec<(&'static str, serde_json::Value)>, String> {
    if !recognized_record_profile(profile) {
        return Err("Unrecognized stored recording profile".into());
    }
    let mut settings = serde_json::Value::Object(
        RECORD_PROFILE_KEYS
            .iter()
            .map(|key| ((*key).to_owned(), profile[*key].clone()))
            .collect(),
    );
    if !cfg!(windows) {
        settings["recordFormat"] = serde_json::json!("gif");
        settings["recordCursor"] = serde_json::json!(false);
    }
    if settings["recordFormat"] == "gif" {
        if settings["recordFps"].as_u64().is_some_and(|fps| fps > 50) {
            settings["recordFps"] = serde_json::json!(50);
        }
        settings["recordMic"] = serde_json::json!(false);
        settings["recordSystemAudio"] = serde_json::json!(false);
    }
    if !valid_record_profile(&settings, true) {
        return Err("Invalid startup recording profile".into());
    }
    Ok(RECORD_PROFILE_KEYS
        .into_iter()
        .map(|key| (key, settings[key].clone()))
        .collect())
}

// Startup selection is explicit. Ordinary settings remain editable until the
// next application launch; this never starts a recording or changes the catalog.
pub(crate) fn apply_startup_recording_profile(db: &crate::db::Db) -> Result<(), String> {
    let Some(index) = db.startup_recording_profile_slot().map_err(estr)? else {
        return Ok(());
    };
    let catalog = db
        .recording_profile_catalog(serde_json::Value::Null)
        .map_err(estr)?;
    let profile = catalog
        .get(index)
        .ok_or("Startup recording profile missing")?;
    apply_saved_profile(db, index, profile)
}

fn apply_saved_profile(
    db: &crate::db::Db,
    index: usize,
    profile: &serde_json::Value,
) -> Result<(), String> {
    let mut updates = startup_profile_updates(profile)?;
    let destinations = db.recording_profile_destinations().map_err(estr)?;
    let destination = destinations
        .get(index)
        .ok_or("Invalid recording profile slot")?;
    if let Some(path) = destination {
        validate_recording_destination(path)?;
    }
    updates.push(("recordDestination", serde_json::json!(destination)));
    db.update_recording_preferences(&updates).map_err(estr)
}

fn validate_recording_destination(path: &str) -> Result<(), String> {
    let folder = Path::new(path);
    if !folder.is_absolute() || !folder.is_dir() {
        return Err("Recording destination is unavailable".into());
    }
    Ok(())
}

fn recording_destination(
    app: &AppHandle,
    snapshot: &serde_json::Map<String, serde_json::Value>,
) -> Result<PathBuf, String> {
    match snapshot.get("recordDestination") {
        None | Some(serde_json::Value::Null) => gallery_dir(app),
        Some(serde_json::Value::String(path)) => {
            validate_recording_destination(path)?;
            Ok(PathBuf::from(path))
        }
        _ => Err("Invalid recording destination".into()),
    }
}

#[tauri::command]
pub fn apply_saved_recording_profile(
    window: tauri::WebviewWindow,
    app: AppHandle,
    index: usize,
) -> Result<(), String> {
    require_window_label(window.label(), &["home", "settings"])?;
    let _preferences_guard = lock(&RECORD_PREFERENCES_LOCK);
    let store = app.store("settings.json").map_err(estr)?;
    let legacy = store
        .get(RECORD_PROFILE_CATALOG)
        .unwrap_or(serde_json::Value::Null);
    let state = app.state::<AppState>();
    let db = lock(&state.db);
    let catalog = db.recording_profile_catalog(legacy).map_err(estr)?;
    let profile = catalog
        .get(index)
        .filter(|_| index < 6)
        .ok_or("Invalid recording profile slot")?;
    apply_saved_profile(&db, index, profile)
}

#[tauri::command]
pub async fn set_recording_profile_destination(
    window: tauri::WebviewWindow,
    app: AppHandle,
    index: usize,
    choose: bool,
) -> Result<bool, String> {
    require_window_label(window.label(), &["home", "settings"])?;
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let store = app.store("settings.json").map_err(estr)?;
        let legacy = store
            .get(RECORD_PROFILE_CATALOG)
            .unwrap_or(serde_json::Value::Null);
        let state = app.state::<AppState>();
        let expected = {
            let _guard = lock(&RECORD_PREFERENCES_LOCK);
            let catalog = lock(&state.db)
                .recording_profile_catalog(legacy.clone())
                .map_err(estr)?;
            catalog
                .get(index)
                .filter(|entry| index < 6 && recognized_record_profile(entry))
                .cloned()
                .ok_or("Invalid recording profile slot")?
        };
        let destination = if choose {
            let _guard = image_export::SaveAsGuard::acquire()?;
            let selected = app
                .dialog()
                .file()
                .set_parent(&window)
                .set_title("Snapvere")
                .blocking_pick_folder();
            let Some(selected) = selected else {
                return Ok(false);
            };
            let folder = selected.into_path().map_err(estr)?;
            let path = folder.to_str().ok_or("Unsupported recording folder path")?;
            validate_recording_destination(path)?;
            Some(path.to_owned())
        } else {
            None
        };
        let _guard = lock(&RECORD_PREFERENCES_LOCK);
        lock(&state.db)
            .set_recording_profile_destination(legacy, index, &expected, destination.as_deref())
            .map_err(estr)?;
        Ok(true)
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub fn set_startup_recording_profile(
    window: tauri::WebviewWindow,
    app: AppHandle,
    index: Option<usize>,
) -> Result<(), String> {
    require_window_label(window.label(), &["home", "settings"])?;
    let _preferences_guard = lock(&RECORD_PREFERENCES_LOCK);
    let store = app.store("settings.json").map_err(estr)?;
    let legacy = store
        .get(RECORD_PROFILE_CATALOG)
        .unwrap_or(serde_json::Value::Null);
    let state = app.state::<AppState>();
    let db = lock(&state.db);
    if let Some(index) = index {
        let catalog = db.recording_profile_catalog(legacy.clone()).map_err(estr)?;
        let profile = catalog
            .get(index)
            .filter(|_| index < 6)
            .ok_or("Startup recording profile missing")?;
        startup_profile_updates(profile)?;
    }
    db.set_startup_recording_profile(legacy, index)
        .map_err(estr)
}

#[cfg(test)]
#[test]
fn startup_profile_is_platform_safe_and_preserves_catalog() {
    let profile = serde_json::json!({
        "recordFormat": "mp4",
        "recordFps": 120,
        "recordQuality": 90,
        "recordCursor": true,
        "recordMic": true,
        "recordSystemAudio": true,
        "recordMaxSeconds": 1800,
        "name": "Tutorial"
    });
    let updated = serde_json::Value::Object(
        startup_profile_updates(&profile)
            .unwrap()
            .into_iter()
            .map(|(key, value)| (key.to_owned(), value))
            .collect(),
    );
    assert!(valid_record_profile(&updated, true));
    assert_eq!(updated["recordMic"], cfg!(windows));
    assert_eq!(updated["recordFps"], if cfg!(windows) { 120 } else { 50 });
    assert_eq!(profile["recordMic"], true);
    assert_eq!(profile["name"], "Tutorial");
    assert!(startup_profile_updates(&serde_json::json!({"future":true})).is_err());
}

fn valid_record_profile_name(name: &str) -> bool {
    !name.is_empty()
        && name == name.trim()
        && name.chars().count() <= 80
        && !name.chars().any(char::is_control)
}

fn rename_record_profile_slot(
    catalog: serde_json::Value,
    index: usize,
    name: String,
) -> Result<Vec<serde_json::Value>, String> {
    if index >= 6 || !valid_record_profile_name(&name) {
        return Err("Invalid recording profile name".into());
    }
    let serde_json::Value::Array(mut entries) = catalog else {
        return Err("Unrecognized recording profile catalog".into());
    };
    let entry = entries
        .get_mut(index)
        .filter(|entry| recognized_record_profile(entry))
        .ok_or("Unrecognized stored recording profile")?;
    entry["name"] = serde_json::Value::String(name);
    Ok(entries)
}

#[tauri::command]
pub fn rename_recording_profile_slot(
    window: tauri::WebviewWindow,
    app: AppHandle,
    index: usize,
    name: String,
) -> Result<Vec<serde_json::Value>, String> {
    require_window_label(window.label(), &["home", "settings"])?;
    let _preferences_guard = lock(&RECORD_PREFERENCES_LOCK);
    let store = app.store("settings.json").map_err(estr)?;
    let legacy = store
        .get(RECORD_PROFILE_CATALOG)
        .unwrap_or(serde_json::Value::Null);
    let state = app.state::<AppState>();
    let entries = lock(&state.db)
        .update_recording_profile_catalog(legacy, |catalog| {
            rename_record_profile_slot(catalog, index, name)
        })
        .map_err(estr)?;
    Ok(entries.into_iter().take(6).collect())
}

// Copy the stored profile exactly, including its name and cross-platform settings.
// Never overwrite an occupied, unknown or future slot to create a duplicate.
fn duplicate_record_profile_slot(
    catalog: serde_json::Value,
    index: usize,
) -> Result<Vec<serde_json::Value>, String> {
    let serde_json::Value::Array(mut entries) = catalog else {
        return Err("Unrecognized recording profile catalog".into());
    };
    let profile = entries
        .get(index)
        .filter(|entry| index < 6 && recognized_record_profile(entry))
        .cloned()
        .ok_or("Unrecognized stored recording profile")?;
    if entries.len() < 6 {
        entries.resize(6, serde_json::Value::Null);
    }
    let destination = entries
        .iter_mut()
        .take(6)
        .find(|entry| entry.is_null())
        .ok_or("No empty recording profile slot")?;
    *destination = profile;
    Ok(entries)
}

#[tauri::command]
pub fn duplicate_recording_profile_slot(
    window: tauri::WebviewWindow,
    app: AppHandle,
    index: usize,
) -> Result<Vec<serde_json::Value>, String> {
    require_window_label(window.label(), &["home", "settings"])?;
    let _preferences_guard = lock(&RECORD_PREFERENCES_LOCK);
    let store = app.store("settings.json").map_err(estr)?;
    let legacy = store
        .get(RECORD_PROFILE_CATALOG)
        .unwrap_or(serde_json::Value::Null);
    let state = app.state::<AppState>();
    let entries = lock(&state.db)
        .duplicate_recording_profile_catalog(legacy, index, |catalog| {
            duplicate_record_profile_slot(catalog, index)
        })
        .map_err(estr)?;
    Ok(entries.into_iter().take(6).collect())
}

#[cfg(test)]
#[test]
fn duplicate_profile_never_overwrites_opaque_or_existing_slots() {
    let profile = serde_json::json!({
        "recordFormat": "mp4",
        "recordFps": 60,
        "recordQuality": 95,
        "recordCursor": true,
        "recordMic": true,
        "recordSystemAudio": false,
        "recordMaxSeconds": 1800,
        "name": "Tutorial"
    });
    let opaque = serde_json::json!({"version": 2, "data": "preserve"});
    let catalog = serde_json::json!([profile, opaque, null, null, null, null, opaque]);
    let result = duplicate_record_profile_slot(catalog.clone(), 0).unwrap();
    assert_eq!(result[0], catalog[0]);
    assert_eq!(result[1], catalog[1]);
    assert_eq!(result[2], catalog[0]);
    assert_eq!(result[6], catalog[6]);
    assert!(duplicate_record_profile_slot(catalog.clone(), 1).is_err());
    assert!(duplicate_record_profile_slot(catalog.clone(), 6).is_err());
    assert!(duplicate_record_profile_slot(serde_json::json!(result), 2).is_ok());
    let full = serde_json::Value::Array(vec![catalog[0].clone(); 6]);
    assert!(duplicate_record_profile_slot(full, 0).is_err());
}

fn replace_record_profile_slot(
    catalog: serde_json::Value,
    index: usize,
    profile: serde_json::Value,
) -> Result<Vec<serde_json::Value>, String> {
    if index >= 6 || (!profile.is_null() && !valid_record_profile(&profile, true)) {
        return Err("Invalid recording profile slot".into());
    }
    let mut entries = match catalog {
        serde_json::Value::Null => Vec::new(),
        serde_json::Value::Array(entries) => entries,
        _ => return Err("Unrecognized recording profile catalog".into()),
    };
    if let Some(previous) = entries.get(index) {
        if !previous.is_null() && !recognized_record_profile(previous) {
            return Err("Unrecognized stored recording profile".into());
        }
    }
    if entries.len() < 6 {
        entries.resize(6, serde_json::Value::Null);
    }
    let mut profile = profile;
    if !profile.is_null() {
        if let Some(name) = entries[index].get("name") {
            profile["name"] = name.clone();
        }
    }
    entries[index] = profile;
    Ok(entries)
}

#[tauri::command]
pub fn save_recording_profile_slot(
    window: tauri::WebviewWindow,
    app: AppHandle,
    index: usize,
    profile: serde_json::Value,
) -> Result<Vec<serde_json::Value>, String> {
    require_window_label(window.label(), &["home", "settings"])?;
    let _preferences_guard = lock(&RECORD_PREFERENCES_LOCK);
    let store = app.store("settings.json").map_err(estr)?;
    let legacy = store
        .get(RECORD_PROFILE_CATALOG)
        .unwrap_or(serde_json::Value::Null);
    let state = app.state::<AppState>();
    let entries = lock(&state.db)
        .update_recording_profile_catalog(legacy, |catalog| {
            replace_record_profile_slot(catalog, index, profile)
        })
        .map_err(estr)?;
    Ok(entries.into_iter().take(6).collect())
}

#[tauri::command]
pub fn apply_recording_profile(
    window: tauri::WebviewWindow,
    app: AppHandle,
    profile: serde_json::Value,
) -> Result<(), String> {
    require_window_label(window.label(), &["home", "settings"])?;
    if !valid_record_profile(&profile, true) {
        return Err("Invalid recording profile".into());
    }
    let _preferences_guard = lock(&RECORD_PREFERENCES_LOCK);
    let mut updates = RECORD_PROFILE_KEYS
        .map(|key| (key, profile[key].clone()))
        .to_vec();
    updates.push(("recordDestination", serde_json::Value::Null));
    persist_recording_updates(&app, &updates)
}

#[cfg(test)]
#[test]
fn recording_profile_validation_and_slot_preservation() {
    let profile = serde_json::json!({
        "recordFormat": "gif",
        "recordFps": 24,
        "recordQuality": 80,
        "recordCursor": false,
        "recordMic": false,
        "recordSystemAudio": false,
        "recordMaxSeconds": 0
    });
    assert!(valid_record_profile(&profile, true));
    let mut invalid = profile.clone();
    invalid["recordMic"] = serde_json::json!(true);
    assert!(!valid_record_profile(&invalid, true));
    invalid = profile.clone();
    invalid["saveFolder"] = serde_json::json!("/untrusted");
    assert!(!valid_record_profile(&invalid, true));
    let opaque = serde_json::json!({"version": 2});
    let catalog = serde_json::json!([
        profile.clone(),
        opaque.clone(),
        null,
        null,
        null,
        null,
        opaque.clone()
    ]);
    let next = replace_record_profile_slot(catalog.clone(), 2, profile.clone()).unwrap();
    assert_eq!(next[0], profile);
    assert_eq!(next[1], opaque);
    assert_eq!(next[6], opaque);
    assert!(replace_record_profile_slot(catalog.clone(), 1, serde_json::Value::Null).is_err());
    assert!(replace_record_profile_slot(catalog.clone(), 6, serde_json::Value::Null).is_err());
    let cleared =
        replace_record_profile_slot(serde_json::Value::Array(next), 2, serde_json::Value::Null)
            .unwrap();
    assert!(cleared[2].is_null());
    assert_eq!(cleared[0], catalog[0]);
    assert_eq!(cleared[1], catalog[1]);
    assert_eq!(cleared[6], catalog[6]);
    assert!(
        replace_record_profile_slot(serde_json::json!({"version": 2}), 0, profile.clone()).is_err()
    );
    let mut invalid = profile.clone();
    invalid["recordFormat"] = serde_json::json!("avi");
    assert!(replace_record_profile_slot(catalog, 2, invalid).is_err());
    let last = replace_record_profile_slot(serde_json::Value::Null, 5, profile.clone()).unwrap();
    assert_eq!(last.len(), 6);
    assert_eq!(last[5], profile);
    assert!(last[..5].iter().all(serde_json::Value::is_null));
}

#[cfg(test)]
#[test]
fn recording_profile_names_preserve_legacy_values_and_unknown_entries() {
    let profile = serde_json::json!({
        "recordFormat": "gif",
        "recordFps": 24,
        "recordQuality": 80,
        "recordCursor": false,
        "recordMic": false,
        "recordSystemAudio": false,
        "recordMaxSeconds": 0
    });
    let opaque = serde_json::json!({"version": 2});
    let catalog = serde_json::json!([profile.clone(), opaque.clone()]);
    let named = rename_record_profile_slot(catalog.clone(), 0, "My tutorial".into()).unwrap();
    assert_eq!(named[0]["name"], "My tutorial");
    assert_eq!(named[0]["recordFps"], 24);
    assert_eq!(named[1], opaque);
    let updated =
        replace_record_profile_slot(serde_json::Value::Array(named), 0, profile.clone()).unwrap();
    assert_eq!(updated[0]["name"], "My tutorial");
    assert!(rename_record_profile_slot(catalog.clone(), 1, "Other".into()).is_err());
    assert!(rename_record_profile_slot(catalog.clone(), 0, " ".into()).is_err());
    assert!(rename_record_profile_slot(catalog, 0, "a".repeat(81)).is_err());
    let mut future = profile.clone();
    future["version"] = serde_json::json!(2);
    assert!(replace_record_profile_slot(serde_json::json!([future]), 0, profile).is_err());
}

const CAPTURE_RECORDING_SETTING_KEYS: [&str; 12] = [
    "format",
    "quality",
    "recordFormat",
    "recordFps",
    "recordQuality",
    "recordCursor",
    "recordMic",
    "recordSystemAudio",
    "recordMaxSeconds",
    "proMicGain",
    "proSystemGain",
    "saveFolder",
];

#[tauri::command]
pub fn get_capture_recording_settings(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<serde_json::Value, String> {
    require_window_label(window.label(), &["home"])?;
    let _preferences_guard = lock(&RECORD_PREFERENCES_LOCK);
    let store = app.store("settings.json").map_err(estr)?;
    let snapshot = recording_preference_snapshot(&app)?;
    let mut values: serde_json::Map<String, serde_json::Value> = CAPTURE_RECORDING_SETTING_KEYS
        .iter()
        .filter_map(|key| {
            let value = if crate::db::recording_preferences::KEYS.contains(key) {
                snapshot.get(*key).cloned()
            } else {
                store.get(*key)
            };
            value.map(|value| ((*key).to_owned(), value))
        })
        .collect();
    values.insert(
        "saveFolder".into(),
        serde_json::json!(gallery_dir(&app)?.to_string_lossy()),
    );
    Ok(serde_json::Value::Object(values))
}

fn valid_capture_recording_setting(key: &str, value: &serde_json::Value, mp4: bool) -> bool {
    match key {
        "format" => matches!(value.as_str(), Some("png" | "jpg" | "webp")),
        "quality" => matches!(value.as_u64(), Some(50..=100)),
        "recordFormat" => value.as_str() == Some("gif") || (mp4 && value.as_str() == Some("mp4")),
        "recordFps" => {
            matches!(
                value.as_u64(),
                Some(15 | 24 | 30 | 50 | 60 | 90 | 120 | 144 | 165 | 180 | 240 | 300 | 360 | 480)
            ) && (mp4 || value.as_u64().is_some_and(|fps| fps <= 50))
        }
        "recordQuality" => matches!(value.as_u64(), Some(30..=100)),
        "recordCursor" => value
            .as_bool()
            .is_some_and(|enabled| cfg!(windows) || !enabled),
        "recordMic" | "recordSystemAudio" => value.as_bool().is_some_and(|enabled| mp4 || !enabled),
        "recordMaxSeconds" => matches!(value.as_u64(), Some(0 | 300 | 1800 | 7200)),
        "proMicGain" | "proSystemGain" => cfg!(windows) && matches!(value.as_u64(), Some(0..=200)),
        _ => false,
    }
}

fn capture_setting_updates<'a>(
    key: &'a str,
    value: serde_json::Value,
    previous_fps: Option<&serde_json::Value>,
) -> Vec<(&'a str, serde_json::Value)> {
    let clamp_fps = key == "recordFormat"
        && value.as_str() == Some("gif")
        && previous_fps
            .and_then(|v| v.as_u64())
            .is_some_and(|fps| fps > 50);
    let mut updates = vec![(key, value)];
    if clamp_fps {
        updates.push(("recordFps", serde_json::json!(50)));
    }
    updates
}

#[cfg(test)]
#[test]
fn gif_transition_clamps_high_fps_without_changing_other_preferences() {
    let fps = serde_json::json!(120);
    let gif = serde_json::json!("gif");
    assert_eq!(
        capture_setting_updates("recordFormat", gif.clone(), Some(&fps)),
        vec![
            ("recordFormat", gif.clone()),
            ("recordFps", serde_json::json!(50))
        ]
    );
    let low = serde_json::json!(24);
    assert_eq!(
        capture_setting_updates("recordFormat", gif.clone(), Some(&low)),
        vec![("recordFormat", gif)]
    );
    let mp4 = serde_json::json!("mp4");
    assert_eq!(
        capture_setting_updates("recordFormat", mp4.clone(), Some(&fps)),
        vec![("recordFormat", mp4)]
    );
    assert_eq!(
        capture_setting_updates("recordQuality", serde_json::json!(80), None),
        vec![("recordQuality", serde_json::json!(80))]
    );
}

#[tauri::command]
pub fn set_capture_recording_setting(
    window: tauri::WebviewWindow,
    app: AppHandle,
    key: String,
    value: serde_json::Value,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    let _preferences_guard = lock(&RECORD_PREFERENCES_LOCK);
    let store = recording_preference_snapshot(&app)?;
    let format = store.get("recordFormat").and_then(|v| v.as_str());
    let mp4 = cfg!(windows) && (key == "recordFormat" || format != Some("gif"));
    if !valid_capture_recording_setting(&key, &value, mp4) {
        return Err("Invalid capture or recording setting".into());
    }
    let previous_fps = store.get("recordFps");
    let updates = capture_setting_updates(&key, value, previous_fps);
    persist_recording_updates(&app, &updates)
}

#[tauri::command]
pub async fn choose_capture_destination(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<Option<String>, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let _guard = image_export::SaveAsGuard::acquire()?;
        let selected = app
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Snapvere")
            .blocking_pick_folder();
        let Some(selected) = selected else {
            return Ok(None);
        };
        let folder = selected.into_path().map_err(estr)?;
        if !folder.is_absolute() || !folder.is_dir() {
            return Err("Invalid capture folder".into());
        }
        let path = folder
            .to_str()
            .ok_or("Unsupported capture folder path")?
            .to_owned();
        let _preferences_guard = lock(&RECORD_PREFERENCES_LOCK);
        persist_recording_updates(&app, &[("saveFolder", serde_json::json!(path))])?;
        Ok(Some(path))
    })
    .await
    .map_err(estr)?
}

#[cfg(test)]
#[test]
fn embedded_capture_settings_reject_unapproved_keys_and_values() {
    assert!(!valid_capture_recording_setting(
        "saveFolder",
        &serde_json::json!("/arbitrary"),
        true
    ));
    assert!(!valid_capture_recording_setting(
        "language",
        &serde_json::json!("en"),
        true
    ));
    assert!(valid_capture_recording_setting(
        "format",
        &serde_json::json!("png"),
        false
    ));
    assert!(!valid_capture_recording_setting(
        "recordFps",
        &serde_json::json!(480),
        false
    ));
}

/// Only the recording overlay can persist these two boolean recording toggles.
#[tauri::command]
pub fn set_overlay_audio_preference(
    window: tauri::WebviewWindow,
    app: AppHandle,
    key: String,
    enabled: bool,
) -> Result<(), String> {
    require_window_label(window.label(), &["overlay"])?;
    if key != "recordMic" && key != "recordSystemAudio" {
        return Err("Recording overlay cannot modify this setting".into());
    }
    if enabled && !cfg!(windows) {
        return Err("Audio recording is not supported on Linux".into());
    }
    let _preferences_guard = lock(&RECORD_PREFERENCES_LOCK);
    let store = recording_preference_snapshot(&app)?;
    let stored_format = store.get("recordFormat").and_then(|v| v.as_str());
    let format = record_preferences::normalize_record_format(stored_format);
    if enabled && !record_preferences::record_audio_allowed(format) {
        return Err("GIF recordings cannot enable audio".into());
    }
    persist_recording_updates(&app, &[(&key, serde_json::json!(enabled))])
}

/// Capture je "u letu" — sprječava da drugi pritisak hotkeya krene prije nego prvi
/// završi. Bez ovoga se overlay zna repozicionirati usred učitavanja framea.
static CAPTURE_BUSY: AtomicBool = AtomicBool::new(false);
static CAPTURE_TOKEN: AtomicI64 = AtomicI64::new(1);

/// Način rada overlaya: obična snimka zaslona ili odabir područja za snimanje videa.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CaptureMode {
    Shot,
    Record,
}

impl CaptureMode {
    fn as_str(&self) -> &'static str {
        match self {
            CaptureMode::Shot => "shot",
            CaptureMode::Record => "record",
        }
    }
}

// ──────────────────────────────── putanje ────────────────────────────────

/// Folder galerije. Poštuje `saveFolder` iz Settingsa kad je apsolutna putanja,
/// inače Slike/Snapvere.
pub(crate) fn gallery_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(custom) = configured_folder(app) {
        return Ok(custom);
    }
    let base = app.path().picture_dir().map_err(estr)?;
    Ok(base.join("Snapvere"))
}

fn screenshot_cursor_enabled(app: &AppHandle) -> bool {
    cfg!(windows)
        && app
            .store("settings.json")
            .ok()
            .and_then(|store| store.get("screenshotCursor"))
            .and_then(|value| value.as_bool())
            .unwrap_or(false)
}

#[tauri::command]
pub fn get_screenshot_cursor(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<Option<bool>, String> {
    require_window_label(window.label(), &["home"])?;
    if !cfg!(windows) {
        return Ok(None);
    }
    let store = app.store("settings.json").map_err(estr)?;
    Ok(Some(
        store
            .get("screenshotCursor")
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
    ))
}

#[tauri::command]
pub fn set_screenshot_cursor(
    window: tauri::WebviewWindow,
    app: AppHandle,
    enabled: bool,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    if !cfg!(windows) {
        return Err("Screenshot cursor inclusion is unavailable on this platform".into());
    }
    let store = app.store("settings.json").map_err(estr)?;
    let previous = store.get("screenshotCursor");
    store.set("screenshotCursor", enabled);
    if let Err(error) = store.save() {
        if let Some(value) = previous {
            store.set("screenshotCursor", value);
        } else {
            store.delete("screenshotCursor");
        }
        return Err(estr(error));
    }
    Ok(())
}

/// Read only the effective destination used by capture persistence, without
/// exposing arbitrary settings keys, creating directories or changing preferences.
#[tauri::command]
pub fn get_capture_destination(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<String, String> {
    require_window_label(window.label(), &["home"])?;
    Ok(gallery_dir(&app)?.to_string_lossy().into_owned())
}

/// Pročitaj korisnički odabran folder iz store-a. Sve greške → None (fallback).
fn configured_folder(app: &AppHandle) -> Option<PathBuf> {
    let store = app.store("settings.json").ok()?;
    let value = store.get("saveFolder")?;
    let s = value.as_str()?.trim().to_string();
    if s.is_empty() {
        return None;
    }
    let p = PathBuf::from(s);
    // Default vrijednost iz UI-ja ("Pictures/Snapvere") je relativna — nju ignoriramo.
    p.is_absolute().then_some(p)
}

fn thumbs_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().app_data_dir().map_err(estr)?;
    Ok(base.join("thumbnails"))
}

// ──────────────────────────── interni helperi ────────────────────────────

/// Create new media exclusively; never overwrite existing captures.
/// Remove the newly created file if an interrupted write leaves partial bytes.
fn write_new_capture(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(estr)?;
    // A successful write() only places data in operating-system buffers.
    // Flush the complete new image before creating its SQLite gallery row.
    // If the filesystem refuses to persist it (e.g. full disk), remove only
    // the file created exclusively above, leaving existing media untouched.
    let result = file.write_all(bytes).and_then(|_| file.sync_all());
    if let Err(error) = result {
        drop(file);
        if let Err(cleanup) = fs::remove_file(path) {
            log(&format!(
                "incomplete capture cleanup {}: {cleanup}",
                path.display()
            ));
        }
        return Err(format!("Could not persist capture: {error}"));
    }
    Ok(())
}

/// Spremi sliku u galeriju (datoteka + thumbnail + DB zapis) i vrati zapis.
fn save_to_gallery(
    app: &AppHandle,
    state: &State<AppState>,
    img: &image::RgbaImage,
    source: CaptureSource,
    format: ImageFormat,
    quality: u8,
) -> Result<Screenshot, String> {
    let bytes = capture::encode(img, format, quality).map_err(estr)?;
    save_encoded_to_gallery(app, state, img, source, format.ext(), &bytes)
}

/// Shared registration for encoded captures and explicitly imported originals.
fn save_encoded_to_gallery(
    app: &AppHandle,
    state: &State<AppState>,
    img: &image::RgbaImage,
    source: CaptureSource,
    extension: &str,
    bytes: &[u8],
) -> Result<Screenshot, String> {
    let dir = gallery_dir(app)?;
    fs::create_dir_all(&dir).map_err(estr)?;

    let id = Uuid::new_v4().to_string();
    let (name, path) = crate::media_journal::reserve_media_path(&lock(&state.db), &dir, extension)?;
    let mut shot = Screenshot {
        id,
        file_path: path.to_string_lossy().into_owned(),
        thumb_path: None,
        name,
        format: extension.to_owned(),
        width: img.width(),
        height: img.height(),
        size_bytes: bytes.len() as u64,
        source: source.as_str().to_string(),
        created_at: crate::clock::unix_millis(),
        is_uploaded: false,
        tags: Vec::new(),
    };

    let write_path = crate::media_journal::capture_write_path(&shot)?;
    let digest = crate::media_journal::digest_bytes(bytes);
    lock(&state.db)
        .begin_media_intent(&shot, &digest)
        .map_err(estr)?;
    if let Err(error) = write_new_capture(&write_path, bytes) {
        if let Err(cleanup) = lock(&state.db).cancel_media_intent(&shot.id) {
            log(&format!("Media intent cleanup failed: {cleanup}"));
        }
        return Err(error);
    }
    crate::media_journal::publish_capture(&shot, &digest)?;
    let (_file, actual) = crate::media_journal::digest_file(&path, shot.size_bytes)?;
    if actual != digest {
        return Err("Persisted capture integrity mismatch; original retained".into());
    }
    shot.thumb_path = write_thumbnail(app, &shot.id, img);
    commit_gallery_registration(
        &shot,
        || lock(&state.db).finish_media_intent(&shot),
        || notify_gallery_registration(app, &shot),
    )?;
    Ok(shot)
}

/// Registration is complete only after SQLite accepts the row. A failed
/// index write must not destroy an already persisted user media file.
fn commit_gallery_registration(
    shot: &Screenshot,
    insert: impl FnOnce() -> anyhow::Result<()>,
    on_commit: impl FnOnce(),
) -> Result<(), String> {
    if let Err(error) = insert() {
        // Thumbnails are disposable; the original is not.
        if let Some(thumb) = &shot.thumb_path {
            if let Err(cleanup) = fs::remove_file(thumb) {
                log(&format!("orphan thumbnail cleanup {thumb}: {cleanup}"));
            }
        }
        return Err(format!(
            "Could not index media: {error}. Original file retained at {}",
            shot.file_path
        ));
    }
    on_commit();
    Ok(())
}

fn notify_gallery_registration(app: &AppHandle, shot: &Screenshot) {
    allow_media_dirs(app, std::slice::from_ref(shot));
    // All capture, editor, clipboard and recording paths use this notification
    // after the database write, regardless of which window initiated them.
    if let Err(error) = app.emit("snapvere:shot-saved", shot) {
        log(&format!("Gallery notification failed: {error}"));
    }
}

/// Upiši u galeriju datoteku koja je VEĆ na disku (snimka videa). Thumbnail se
/// generira iz prvog framea koji je snimatelj sačuvao.
pub(crate) fn journal_finalized_recording(
    app: &AppHandle,
    path: &Path,
    operation_id: &str,
    width: u32,
    height: u32,
    ext: &str,
) -> Result<Screenshot, String> {
    // Refuse zero-byte / truncated outputs and symlinks masquerading as
    // recordings; no database entry should point to an invalid or redirected
    // file. The user's original file is not deleted by this validation.
    let staged = crate::media_journal::recording_write_path(path, operation_id)?;
    let metadata = fs::symlink_metadata(&staged).map_err(estr)?;
    if metadata.file_type().is_symlink() || !metadata.is_file() || metadata.len() < 12 {
        return Err("The recording file is missing, truncated, or not a regular file".into());
    }
    let size_bytes = metadata.len();
    let path_text = path.to_string_lossy().into_owned();
    let state = app.state::<AppState>();
    if let Some(existing) = lock(&state.db).media_by_path(&path_text).map_err(estr)? {
        if existing.size_bytes != size_bytes {
            return Err("Registered recording size changed".into());
        }
        return Ok(existing);
    }
    let (file, digest) = crate::media_journal::digest_file(&staged, size_bytes)?;
    // Release the verification handle before the native no-replace rename.
    drop(file);
    let id = Uuid::parse_str(operation_id).map_err(estr)?.to_string();
    // Novi naziv je rezerviran prije pokretanja enkodera. Za stare
    // nezavršene snimke zadrži izvorni naziv radi kompatibilnosti dnevnika.
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Snapvere");
    let name = stem
        .rsplit_once(" - ")
        .map(|(prefix, _)| prefix)
        .filter(|prefix| {
            prefix.strip_prefix("Snapvere_").is_some_and(|number| {
                !number.is_empty() && number.bytes().all(|byte| byte.is_ascii_digit())
            })
        })
        .unwrap_or(stem)
        .to_owned();

    let shot = Screenshot {
        id,
        file_path: path_text,
        thumb_path: None,
        name,
        format: ext.to_string(),
        width,
        height,
        size_bytes,
        source: CaptureSource::Recording.as_str().to_string(),
        created_at: crate::clock::unix_millis(),
        is_uploaded: false,
        tags: Vec::new(),
    };

    {
        let db = lock(&state.db);
        if let Some(existing) = db.media_by_path(&shot.file_path).map_err(estr)? {
            if existing.size_bytes != size_bytes {
                return Err("Registered recording size changed".into());
            }
            return Ok(existing);
        }
        db.finalize_recording(&shot, &digest).map_err(estr)?;
    }
    crate::media_journal::publish_capture(&shot, &digest)?;
    Ok(shot)
}

pub(crate) fn register_media(
    app: &AppHandle,
    path: &Path,
    operation_id: &str,
    width: u32,
    height: u32,
    ext: &str,
    thumb: Option<&image::RgbaImage>,
) -> Result<Screenshot, String> {
    let id = Uuid::parse_str(operation_id).map_err(estr)?.to_string();
    let state = app.state::<AppState>();
    let (mut shot, digest) = {
        let db = lock(&state.db);
        if let Some(existing) = db.get(&id).map_err(estr)? {
            return Ok(existing);
        }
        db.pending_media_by_id(&id)
            .map_err(estr)?
            .ok_or("Finalized recording journal is missing")?
    };
    if shot.id != id
        || shot.file_path != path.to_string_lossy()
        || shot.width != width
        || shot.height != height
        || shot.format != ext
        || shot.source != CaptureSource::Recording.as_str()
    {
        return Err("Recording journal metadata mismatch".into());
    }
    let (_file, actual) = crate::media_journal::digest_file(path, shot.size_bytes)?;
    if actual != digest {
        return Err("Finalized recording integrity mismatch".into());
    }
    shot.thumb_path = thumb.and_then(|img| write_thumbnail(app, &shot.id, img));
    commit_gallery_registration(
        &shot,
        || lock(&state.db).finish_media_intent(&shot),
        || notify_gallery_registration(app, &shot),
    )?;
    Ok(shot)
}

/// Thumbnail (WebP, max 480px). Neuspjeh nije fatalan — galerija onda pokaže original.
fn write_thumbnail(app: &AppHandle, id: &str, img: &image::RgbaImage) -> Option<String> {
    let tdir = thumbs_dir(app).ok()?;
    fs::create_dir_all(&tdir).ok()?;
    let thumb = capture::thumbnail(img, capture::GALLERY_THUMBNAIL_MAX_DIM);
    let bytes = capture::encode(&thumb, ImageFormat::Webp, 80).ok()?;
    let path = tdir.join(format!("{id}.webp"));
    // Minijatura je izvedeni sadržaj. Ne prepisuj postojeću datoteku,
    // uključujući simboličku poveznicu na tuđi sadržaj.
    write_new_capture(&path, &bytes).ok()?;
    Some(path.to_string_lossy().into_owned())
}

fn copy_rgba_to_clipboard(app: &AppHandle, img: &image::RgbaImage) -> Result<(), String> {
    let image = tauri::image::Image::new(img.as_raw(), img.width(), img.height());
    app.clipboard().write_image(&image).map_err(estr)
}

/// On Linux, ask the windowing backend for the real desktop pointer position.
/// Returning (0,0) unconditionally would capture the wrong monitor on X11
/// setups where the primary screen is left of or below (0,0).
#[cfg(not(windows))]
fn checked_cursor_position(x: f64, y: f64) -> Option<(i32, i32)> {
    let (x, y) = (x.round(), y.round());
    let valid = |value: f64| {
        value.is_finite() && (f64::from(i32::MIN)..=f64::from(i32::MAX)).contains(&value)
    };
    (valid(x) && valid(y)).then_some((x as i32, y as i32))
}

#[cfg(all(test, not(windows)))]
#[test]
fn linux_cursor_rejects_nonfinite_and_out_of_range_positions() {
    assert_eq!(checked_cursor_position(-1900.2, 89.6), Some((-1900, 90)));
    assert_eq!(checked_cursor_position(f64::NAN, 0.0), None);
    assert_eq!(checked_cursor_position(f64::INFINITY, 0.0), None);
    assert_eq!(checked_cursor_position(2147483648.0, 0.0), None);
}

/// Physical desktop cursor point. If Wayland denies a global pointer query,
/// capture the primary monitor instead of assuming the desktop origin is (0,0).
fn cursor_pos(app: &AppHandle) -> (i32, i32) {
    #[cfg(windows)]
    {
        let _ = app;
        use windows::Win32::Foundation::POINT;
        use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let mut p = POINT::default();
        if unsafe { GetCursorPos(&mut p) }.is_ok() {
            return (p.x, p.y);
        }
    }
    #[cfg(not(windows))]
    {
        if let Ok(position) = app.cursor_position() {
            if let Some(point) = checked_cursor_position(position.x, position.y) {
                return point;
            }
        }
        if let Ok(monitors) = capture::list_monitors() {
            if let Some(primary) = monitors
                .iter()
                .find(|m| m.is_primary)
                .or_else(|| monitors.first())
            {
                let center = |origin: i32, extent: u32| {
                    (i64::from(origin) + i64::from(extent) / 2)
                        .clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32
                };
                return (
                    center(primary.x, primary.width),
                    center(primary.y, primary.height),
                );
            }
        }
    }
    (0, 0)
}

/// Izuzmi prozor iz SVAKOG snimanja/capture-a ekrana (Windows 10 2004+).
///
/// Bez ovoga bi HUD s tajmerom i sam overlay završili u snimci cijelog monitora —
#[cfg(windows)]
fn exclude_from_capture(win: &tauri::WebviewWindow) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE,
    };
    let Ok(handle) = win.hwnd() else { return };
    // Tauri vraća HWND iz svoje verzije `windows` cratea; oba su newtype nad *mut c_void.
    let hwnd = HWND(handle.0 as _);
    if unsafe { SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE) }.is_err() {
        log("WDA_EXCLUDEFROMCAPTURE nije podržan na ovoj verziji Windowsa");
    }
}

#[cfg(not(windows))]
fn exclude_from_capture(_win: &tauri::WebviewWindow) {}

/// DWM "cloak": prozor je za sustav i WebView2 normalno prikazan (Chromium crta),
/// ali ga DWM ne komponira na ekran.
///
/// Overlay se između dva capture-a samo sakrije, a pri ponovnom `show()` DWM
/// 3-4 framea pokazuje ZADNJU sliku koju je prozor imao — stari frozen frame (često
/// s drugog monitora), crninu ili, ovisno o driveru, šarene smetnje. Zato se overlay
/// prikazuje cloakan i otkriva tek kad Chromium iscrta novi frame (`reveal_overlay`).
#[cfg(windows)]
fn set_cloaked(win: &tauri::WebviewWindow, cloaked: bool) -> Result<(), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_CLOAK};
    let handle = win.hwnd().map_err(estr)?;
    let hwnd = HWND(handle.0 as _);
    let value: i32 = cloaked.into(); // Win32 BOOL
    unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_CLOAK,
            &value as *const i32 as *const _,
            std::mem::size_of::<i32>() as u32,
        )
    }
    .map_err(|error| format!("Capture window visibility: {error}"))
}

#[cfg(not(windows))]
fn set_cloaked(_win: &tauri::WebviewWindow, _cloaked: bool) -> Result<(), String> {
    Ok(())
}

/// Digni prozor na vrh topmost sloja BEZ aktivacije.
///
/// Oba prozora snimanja su always-on-top; među takvima pobjeđuje zadnji aktivirani.
/// Čim sloj za crtanje dobije fokus, digne se IZNAD HUD-a — i ako regija pokriva dno
/// ekrana, svaki klik na "Stop" postane potez olovkom. Tauri `set_always_on_top`
/// ne pomaže (flag je već postavljen, pa ne zove SetWindowPos).
#[cfg(windows)]
pub fn raise_topmost(win: &tauri::WebviewWindow) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    };
    let Ok(handle) = win.hwnd() else { return };
    let hwnd = HWND(handle.0 as _);
    let _ = unsafe {
        SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        )
    };
}

#[cfg(not(windows))]
pub fn raise_topmost(win: &tauri::WebviewWindow) {
    let _ = win.set_always_on_top(true);
}

/// HUD mora ostati klikabilan što god se dogodilo sa slojem za crtanje.
pub fn raise_hud(app: &AppHandle) {
    if let Some(hud) = app.get_webview_window("recbar") {
        if hud.is_visible().unwrap_or(false) {
            raise_topmost(&hud);
        }
    }
}

/// Sakrij (ne zatvaraj!) overlay — ostaje "topao" za sljedeći capture.
fn hide_overlays(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("overlay") {
        let _ = win.hide();
    }
}

/// Pred-kreiraj JEDAN skriveni overlay prozor ("overlay") ako ne postoji.
/// Webview se učita unaprijed → prikaz na hotkey je instant; pozicioniramo ga po monitoru pri capture-u.
///
/// Prozor je transparentan: u shot modu CSS ga čini crnim i preko njega ide zamrznuti
/// frame (ništa se ne mijenja), a u record modu propušta živi desktop pa odabir
/// područja ne treba nikakav screenshot.
pub fn ensure_overlay(app: &AppHandle) -> Result<(), String> {
    if app.get_webview_window("overlay").is_some() {
        return Ok(());
    }
    let win =
        WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("index.html#overlay".into()))
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .transparent(true)
            .visible(false)
            .build()
            .map_err(estr)?;
    exclude_from_capture(&win);
    Ok(())
}

/// Set recording-overlay input shape without requiring a realized GDK surface.
/// GTK stores the widget-level region and applies it upon realization, including
/// after hide/unrealize. Tao 0.37.3 unwraps a missing GDK window for click-through.
#[cfg(target_os = "linux")]
fn set_record_overlay_click_through(
    win: &tauri::WebviewWindow,
    ignore: bool,
) -> Result<(), String> {
    fn apply(win: &tauri::WebviewWindow, ignore: bool) -> Result<(), String> {
        use gtk::prelude::WidgetExt;
        let widget = win.gtk_window().map_err(estr)?;
        if ignore {
            let empty = gtk::cairo::Region::create();
            widget.input_shape_combine_region(Some(&empty));
        } else {
            widget.input_shape_combine_region(None);
        }
        Ok(())
    }

    if gtk::is_initialized_main_thread() {
        return apply(win, ignore);
    }

    // Recording startup runs on a blocking worker; GTK must run on its UI thread.
    // Wait for the shape to be installed before presenting the overlay.
    let (sender, receiver) = std::sync::mpsc::sync_channel(1);
    let native = win.clone();
    win.run_on_main_thread(move || {
        let _ = sender.send(apply(&native, ignore));
    })
    .map_err(estr)?;
    receiver.recv().map_err(estr)?
}

#[cfg(not(target_os = "linux"))]
fn set_record_overlay_click_through(
    win: &tauri::WebviewWindow,
    ignore: bool,
) -> Result<(), String> {
    win.set_ignore_cursor_events(ignore).map_err(estr)
}

/// Pred-kreiraj HUD i sloj za crtanje (skrivene). Stvaranje WebView2 prozora traje
/// ~0.5 s po prozoru — kad bi se radilo tek na klik "Record", snimanje bi već teklo
/// sekundu prije nego korisnik vidi ikakvu kontrolu.
pub fn ensure_rec_windows(app: &AppHandle) -> Result<(), String> {
    if app.get_webview_window("recbar").is_none() {
        let win =
            WebviewWindowBuilder::new(app, "recbar", WebviewUrl::App("index.html#recbar".into()))
                .title("Snapvere — Recording")
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .shadow(false)
                .transparent(true)
                // WS_EX_NOACTIVATE: gumbi rade na klik, ali tipkovnica NIKAD ne prelazi na
                // HUD — inače Enter/brojke pritisnute "u svojoj aplikaciji" završe ovdje.
                .focusable(false)
                .inner_size(REC_HUD_W as f64, REC_HUD_H as f64)
                .visible(false)
                .build()
                .map_err(estr)?;
        exclude_from_capture(&win);
    }
    if app.get_webview_window("recdraw").is_none() {
        let win =
            WebviewWindowBuilder::new(app, "recdraw", WebviewUrl::App("index.html#recdraw".into()))
                .title("Snapvere — Draw")
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .shadow(false)
                .transparent(true)
                .focused(false)
                .visible(false)
                .build()
                .map_err(estr)?;
        set_record_overlay_click_through(&win, true)?;
    }
    if app.get_webview_window("recframe").is_none() {
        // Okvir snimanja: cijeli monitor, zatamni sve OKO snimanog područja i nacrta rub.
        // Izuzet je iz capture-a (dim ne smije završiti u videu) i propušta sve klikove.
        let win = WebviewWindowBuilder::new(
            app,
            "recframe",
            WebviewUrl::App("index.html#recframe".into()),
        )
        .title("Snapvere — Frame")
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .transparent(true)
        .focusable(false)
        .visible(false)
        .build()
        .map_err(estr)?;
        set_record_overlay_click_through(&win, true)?;
        exclude_from_capture(&win);
    }
    Ok(())
}

/// Traka nosi tajmer, alate za crtanje i kontrole snimanja.
/// Širina je zbroj svih gumba (10 alata + boja/undo/clear + pauza/stop/odbaci + info):
/// preuska traka tiho odreže desne gumbe — flex djeca su `shrink-0`.
const REC_HUD_W: u32 = 820;
const REC_HUD_H: u32 = 58;
// A palette/error cannot render above a 58px native HWND. Expand the
// transparent HUD only while a popup is open, preserving its screen bottom.
const REC_HUD_POPUP_H: u32 = 216;

fn rec_hud_height(expanded: bool) -> u32 {
    if expanded {
        REC_HUD_POPUP_H
    } else {
        REC_HUD_H
    }
}

// Serialize editor launch requests. Do not close a live editor behind the
// user's back: its unsaved annotation history belongs to that window.
static EDITOR_LAUNCH_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn open_editor_workspace(app: &AppHandle, shot: &Screenshot) -> Result<(), String> {
    let session = editor_source::begin(app, shot)?;
    let result = (|| {
        app.asset_protocol_scope()
            .allow_file(Path::new(&shot.file_path))
            .map_err(|e| format!("Cannot authorize screenshot for editor: {e}"))?;
        show_home_native(app.clone())?;
        // Home also reads the pending native session on mount. An event sent
        // before the WebView listener exists cannot lose the editor request.
        app.emit_to("home", "snapvere:open-editor", ())
            .map_err(estr)
    })();
    if result.is_err() {
        editor_source::revoke(&session);
    }
    result
}

pub use editor_source::EditorRequest;

pub(crate) fn editor_session_active() -> bool {
    editor_source::active()
}

/// Reopen an existing registered PNG in the shared Home editor. This is
/// necessary for recovering projects after a normal exit or app restart.
#[tauri::command]
pub async fn open_gallery_editor(
    app: AppHandle,
    window: tauri::WebviewWindow,
    id: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        let _launch_guard = lock(&EDITOR_LAUNCH_LOCK);
        if editor_source::active() {
            return Err("Close the current image editor before editing another capture".into());
        }
        let state = app.state::<AppState>();
        let shot = lock(&state.db)
            .get(&id)
            .map_err(estr)?
            .ok_or("Media unavailable")?;
        open_editor_workspace(&app, &shot)
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub fn current_editor_request(
    window: tauri::WebviewWindow,
) -> Result<Option<EditorRequest>, String> {
    require_window_label(window.label(), &["home"])?;
    Ok(editor_source::request())
}

#[tauri::command]
pub async fn close_editor_session(
    window: tauri::WebviewWindow,
    session: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || editor_source::close(&session))
        .await
        .map_err(estr)?
}

// ──────────────────────────────── komande ────────────────────────────────

#[tauri::command]
pub fn list_monitors(window: tauri::WebviewWindow) -> Result<Vec<MonitorInfo>, String> {
    require_window_label(window.label(), &["home", "settings", "overlay"])?;
    logging::guard("list_monitors", || capture::list_monitors().map_err(estr))
}

#[derive(serde::Serialize, Clone)]
struct CapturePayload {
    token: i64,
    id: u32,
    mode: &'static str,
    /// Fizička pozicija/veličina monitora — overlay ih šalje natrag pri pokretanju snimanja.
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

/// Pokreni odabir područja. Vraća ODMAH — pravi capture ide na radnu dretvu, a
/// overlay se javi kad je frame spreman (`snapvere:capture`).
#[tauri::command]
pub fn begin_region_capture(
    window: tauri::WebviewWindow,
    app: AppHandle,
    mode: Option<CaptureMode>,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    let mode = mode.unwrap_or(CaptureMode::Shot);
    if mode == CaptureMode::Record
        && (record::is_active(&app) || CAPTURE_BUSY.load(Ordering::Acquire))
    {
        return Err("A recording or capture is already in progress.".into());
    }
    dispatch_region_capture(&app, mode);
    Ok(())
}

/// Zajednička ulazna točka za hotkey, tray i frontend.
pub fn dispatch_region_capture(app: &AppHandle, mode: CaptureMode) {
    if record::is_active(app) || lock(&app.state::<AppState>().frozen).recording_start_in_progress()
    {
        let _ = app.emit("snapvere:toast", "A recording is already in progress.");
        return;
    }
    if lock(&app.state::<AppState>().frozen).screenshot_finish_in_progress() {
        return;
    }
    // Drugi pritisak dok je overlay već gore = odustani. Prije je ponovno hvatao
    // ekran (uključujući sam overlay) — beskorisno i sporo.
    if let Some(win) = app.get_webview_window("overlay") {
        if win.is_visible().unwrap_or(false) {
            let state = app.state::<AppState>();
            let mut frozen = lock(&state.frozen);
            if frozen.recording_start_in_progress() || frozen.screenshot_finish_in_progress() {
                return;
            }
            frozen.clear();
            drop(frozen);
            let _ = win.hide();
            return;
        }
    }
    // compare_exchange umjesto load+store: dva brza pritiska hotkeya inače prođu oba.
    if CAPTURE_BUSY
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }

    let failure_app = app.clone();
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("snapvere-capture".into())
        .spawn(move || {
            // PrintScreen can fire while the gallery is the foreground window.
            // Hide it before taking the frozen desktop frame, just as the
            // gallery Capture button does. Otherwise Snapvere captures itself.
            let home_was_visible = app
                .get_webview_window("home")
                .and_then(|home| home.is_visible().ok())
                .unwrap_or(false);
            if home_was_visible {
                if let Some(home) = app.get_webview_window("home") {
                    if let Err(error) = home.hide() {
                        log(&format!("could not hide gallery for PrintScreen: {error}"));
                    }
                }
                std::thread::sleep(std::time::Duration::from_millis(180));
            }
            let result = logging::guard("region capture", || region_capture_blocking(&app, mode));
            if let Err(e) = result {
                // An OS capture failure should not leave the product silently
                // hidden in the tray, especially during the first PrintScreen.
                if let Err(restore_error) = show_home_native(app.clone()) {
                    log(&format!(
                        "could not restore gallery after failed capture: {restore_error}"
                    ));
                }
                log(&format!("Capture failed locally: {e}"));
                if mode == CaptureMode::Record {
                    let _ = app.emit("snapvere:recording-error", &e);
                } else {
                    let _ = app.emit("snapvere:toast", capture_failure_toast(&e));
                }
            }
            CAPTURE_BUSY.store(false, Ordering::SeqCst);
        });

    if spawned.is_err() {
        CAPTURE_BUSY.store(false, Ordering::SeqCst);
        log("ne mogu pokrenuti capture dretvu");
        if mode == CaptureMode::Record {
            let _ = failure_app.emit(
                "snapvere:recording-error",
                "Could not start capture worker.",
            );
        }
    }
}

/// Capture the monitor under the cursor directly into memory.
/// Never write a transient frozen.png to disk or depend on asset:// grants:
/// the overlay receives the pixels over a scoped Tauri IPC command.
fn region_capture_blocking(app: &AppHandle, mode: CaptureMode) -> Result<(), String> {
    let (cx, cy) = cursor_pos(app);
    let t = std::time::Instant::now();
    let token = CAPTURE_TOKEN.fetch_add(1, Ordering::Relaxed);

    // Recording uses a transparent overlay and the live desktop.
    // Screenshots retain only a memory image until the selection is finished.
    let info = if mode == CaptureMode::Record {
        let info = capture::monitor_at(cx, cy).map_err(estr)?;
        lock(&app.state::<AppState>().frozen).begin_recording_setup(token);
        info
    } else {
        let (info, img) =
            capture::capture_at(cx, cy, screenshot_cursor_enabled(app)).map_err(estr)?;
        let state = app.state::<AppState>();
        let mut frozen = lock(&state.frozen);
        frozen.begin(token);
        frozen.frames.insert(info.id, img);
        info
    };

    // If the WebView cannot receive the frame, report the error; do not
    // silently leave frozen pixels in memory or show an unusable overlay.
    let present = (|| -> Result<(), String> {
        ensure_overlay(app)?;
        let win = app
            .get_webview_window("overlay")
            .ok_or_else(|| "Overlay window unavailable".to_string())?;
        set_cloaked(&win, true)?;
        #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
        let geometry = if mode == CaptureMode::Record && record::wayland::active() {
            let output = record::wayland::output_for_monitor(&info.name)?;
            let monitor = win
                .available_monitors()
                .map_err(estr)?
                .into_iter()
                .find(|m| m.name().map(|name| name.as_str()) == Some(output.name.as_str()))
                .ok_or("Native overlay monitor does not match the selected output")?;
            if (monitor.size().width, monitor.size().height) != output.physical {
                return Err("Native overlay size does not match the selected output".into());
            }
            (
                monitor.position().x,
                monitor.position().y,
                output.physical.0,
                output.physical.1,
            )
        } else {
            (info.x, info.y, info.width, info.height)
        };
        #[cfg(not(all(target_os = "linux", feature = "linux-native-media")))]
        let geometry = (info.x, info.y, info.width, info.height);
        win.set_position(PhysicalPosition::new(geometry.0, geometry.1))
            .map_err(estr)?;
        win.set_size(PhysicalSize::new(geometry.2, geometry.3))
            .map_err(estr)?;
        win.emit(
            "snapvere:capture",
            CapturePayload {
                token,
                id: info.id,
                mode: mode.as_str(),
                x: geometry.0,
                y: geometry.1,
                width: geometry.2,
                height: geometry.3,
            },
        )
        .map_err(estr)
    })();
    if let Err(error) = present {
        hide_overlays(app);
        lock(&app.state::<AppState>().frozen).clear();
        return Err(error);
    }
    // An event emitted to a WebView is not proof that its listener ran.
    // Keep the existing capture worker alive for a bounded, token-scoped
    // acknowledgement so a missing renderer cannot silently hide the app.
    if mode == CaptureMode::Record {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(8);
        let state = app.state::<AppState>();
        loop {
            let expired = {
                let mut frozen = lock(&state.frozen);
                if !frozen.awaiting_recording_reveal(token) {
                    break;
                }
                std::time::Instant::now() >= deadline && frozen.expire_recording_reveal(token)
            };
            if expired {
                hide_overlays(app);
                return Err("Recording setup did not become visible. Please try again.".into());
            }
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
    }
    log(&format!(
        "capture {}x{} za {:?}, mode {}",
        info.width,
        info.height,
        t.elapsed(),
        mode.as_str()
    ));
    Ok(())
}

/// Otkrij overlay koji je frontend prikazao cloakan (vidi `set_cloaked`).
#[tauri::command]
pub fn reveal_overlay(
    window: tauri::WebviewWindow,
    app: AppHandle,
    state: State<AppState>,
    token: i64,
) -> Result<(), String> {
    require_window_label(window.label(), &["overlay"])?;
    if !lock(&state.frozen).is_current(token) {
        return Err("Capture session expired".into());
    }
    let win = app
        .get_webview_window("overlay")
        .ok_or("Capture overlay is unavailable")?;
    if !win.is_visible().map_err(estr)? {
        return Err("Capture overlay is not visible".into());
    }
    set_cloaked(&win, false)?;
    if !lock(&state.frozen).acknowledge_reveal(token) {
        return Err("Capture session expired".into());
    }
    Ok(())
}

/// Vrati zamrznuti frame monitora kao PNG data-URL (za prikaz u overlayu).
#[tauri::command]
pub fn get_frozen_frame(
    window: tauri::WebviewWindow,
    state: State<AppState>,
    monitor_id: u32,
    token: i64,
) -> Result<String, String> {
    require_window_label(window.label(), &["overlay"])?;
    let frozen = lock(&state.frozen);
    let frame = frozen
        .frame(monitor_id, token)
        .ok_or_else(|| format!("No frozen frame for monitor {monitor_id}"))?;
    capture::to_png_data_url(frame).map_err(estr)
}

/// Vrati zamrznuti frame kao SIROVE RGBA bajtove (header: width,height kao u32 LE, pa pikseli).
/// Binarni IPC bez PNG/base64 → overlay se pojavi gotovo instantno (ključno za brzinu).
#[tauri::command]
pub fn get_frozen_rgba(
    window: tauri::WebviewWindow,
    state: State<AppState>,
    monitor_id: u32,
    token: i64,
) -> Result<Response, String> {
    require_window_label(window.label(), &["overlay"])?;
    let frozen = lock(&state.frozen);
    // Never expose pixels from a different monitor on an identity mismatch.
    let Some(frame) = frozen.frame(monitor_id, token) else {
        return Ok(Response::new(Vec::new()));
    };
    Ok(Response::new(frame_to_rgba_packet(frame)))
}

/// Završi capture regije odabranom akcijom. Vraća zapis ako je nešto spremljeno.
#[tauri::command]
pub async fn finish_region_capture(
    window: tauri::WebviewWindow,
    app: AppHandle,
    region: Region,
    action: CaptureAction,
    format: ImageFormat,
    quality: u8,
    token: i64,
) -> Result<Option<Screenshot>, String> {
    require_window_label(window.label(), &["overlay"])?;
    tauri::async_runtime::spawn_blocking(move || {
        if !window.is_visible().map_err(estr)? {
            return Err("Screenshot selection is not visible.".into());
        }
        let state = app.state::<AppState>();
        let claim = crate::state::ScreenshotFinishClaim::acquire(&state.frozen, token)?;
        let cropped = {
            let frozen = lock(&state.frozen);
            let frame = frozen
                .frame(region.monitor_id, token)
                .ok_or("Capture session expired")?;
            // Selection must match exact physical pixels. Do not silently
            // clamp a stale or malformed rectangle into a different crop.
            if region.x < 0
                || region.y < 0
                || region.width == 0
                || region.height == 0
                || i64::from(region.x) + i64::from(region.width) > i64::from(frame.width())
                || i64::from(region.y) + i64::from(region.height) > i64::from(frame.height())
            {
                return Err("Invalid physical screenshot selection".into());
            }
            capture::crop(frame, &region).map_err(estr)?
        };

        // Preserve the frozen frame on I/O failure for a retry. The overlay
        // closes only the matching session after successful save or copy.
        let result = match action {
            CaptureAction::Copy => {
                copy_rgba_to_clipboard(&app, &cropped)?;
                Ok(None)
            }
            CaptureAction::Save => save_to_gallery(
                &app,
                &state,
                &cropped,
                CaptureSource::Region,
                format,
                quality,
            )
            .map(Some),
            CaptureAction::Edit => {
                let _launch_guard = lock(&EDITOR_LAUNCH_LOCK);
                if editor_source::active() {
                    return Err(
                        "Close the current image editor before editing another capture".into(),
                    );
                }
                let shot = save_to_gallery(
                    &app,
                    &state,
                    &cropped,
                    CaptureSource::Region,
                    ImageFormat::Png,
                    100,
                )?;
                // A successfully registered capture must not be replayed if opening
                // the separate editor workspace fails.
                claim.complete();
                open_editor_workspace(&app, &shot)?;
                Ok(Some(shot))
            }
        };
        if result.is_ok() {
            claim.complete();
        }
        result
    })
    .await
    .map_err(|error| format!("Capture task: {error}"))?
}

/// Odustani od capture-a: sakrij overlay, oslobodi frozen frameove.
#[tauri::command]
pub fn cancel_capture(
    window: tauri::WebviewWindow,
    app: AppHandle,
    state: State<AppState>,
    token: i64,
) -> Result<(), String> {
    require_window_label(window.label(), &["overlay"])?;
    let recording_setup = {
        let mut frozen = lock(&state.frozen);
        if !frozen.is_current(token) {
            return Ok(());
        }
        if frozen.recording_start_in_progress() {
            return Err("Recording initialization is in progress.".into());
        }
        if frozen.screenshot_finish_in_progress() {
            return Err("Screenshot finalization is in progress.".into());
        }
        let recording_setup = frozen.is_recording_setup(token);
        frozen.clear();
        recording_setup
    };
    hide_overlays(&app);
    if recording_setup {
        show_home_native(app)?;
    }
    Ok(())
}

/// Capture cijelog primarnog ekrana → spremi u galeriju.
#[tauri::command]
pub async fn capture_fullscreen(
    window: tauri::WebviewWindow,
    app: AppHandle,
    format: ImageFormat,
    quality: u8,
    monitor_id: Option<u32>,
    all_monitor_ids: Option<Vec<u32>>,
    expected_monitors: Vec<MonitorInfo>,
) -> Result<Screenshot, String> {
    require_window_label(window.label(), &["home"])?;
    if !valid_fullscreen_selection(monitor_id, all_monitor_ids.as_deref(), &expected_monitors) {
        return Err("Invalid display selection".into());
    }
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        logging::guard("capture_fullscreen", || {
            let img = match (monitor_id, all_monitor_ids) {
                (Some(_), None) => capture::capture_monitor(
                    &expected_monitors[0],
                    screenshot_cursor_enabled(&handle),
                ),
                (None, Some(_)) => {
                    capture::capture_all(&expected_monitors, screenshot_cursor_enabled(&handle))
                }
                _ => return Err("Invalid display selection".into()),
            }
            .map_err(estr)?;
            let state = handle.state::<AppState>();
            save_to_gallery(
                &handle,
                &state,
                &img,
                CaptureSource::Fullscreen,
                format,
                quality,
            )
        })
    })
    .await
    .map_err(|e| format!("capture task: {e}"))?
}

#[tauri::command]
pub async fn capture_desktop_region(
    window: tauri::WebviewWindow,
    app: AppHandle,
    format: ImageFormat,
    quality: u8,
    expected_monitors: Vec<MonitorInfo>,
    region: capture::DesktopRegion,
) -> Result<Screenshot, String> {
    require_window_label(window.label(), &["home"])?;
    if window.is_visible().map_err(estr)? {
        return Err("Hide the capture controls before capturing a region".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        logging::guard("capture_desktop_region", || {
            let image = capture::capture_desktop_region(
                &expected_monitors,
                region,
                screenshot_cursor_enabled(&app),
            )
            .map_err(estr)?;
            let state = app.state::<AppState>();
            save_to_gallery(&app, &state, &image, CaptureSource::Region, format, quality)
        })
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub async fn list_capture_windows(
    window: tauri::WebviewWindow,
) -> Result<Vec<capture::WindowSnapshot>, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(|| capture::list_capture_windows().map_err(estr))
        .await
        .map_err(estr)?
}

#[tauri::command]
pub async fn capture_window(
    window: tauri::WebviewWindow,
    app: AppHandle,
    expected: Option<capture::WindowSnapshot>,
    format: ImageFormat,
    quality: u8,
) -> Result<Screenshot, String> {
    require_window_label(window.label(), &["home"])?;
    if window.is_visible().map_err(estr)? {
        return Err("Hide the capture controls before capturing a window".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        logging::guard("capture_window", || {
            let image = capture::capture_window(expected.as_ref()).map_err(estr)?;
            let state = app.state::<AppState>();
            save_to_gallery(&app, &state, &image, CaptureSource::Window, format, quality)
        })
    })
    .await
    .map_err(estr)?
}

/// Tray put za full-screen capture — na radnoj dretvi, bez blokiranja menija.
pub fn dispatch_capture_fullscreen(app: &AppHandle) {
    // Tray captures run without a webview: read the same persisted settings
    // that Home and the annotation editor use before starting the worker.
    let (format, quality) = match app.store("settings.json") {
        Ok(store) => {
            let chosen_format = store.get("format");
            let format = match chosen_format.as_ref().and_then(|v| v.as_str()) {
                Some("jpg") => ImageFormat::Jpg,
                Some("webp") => ImageFormat::Webp,
                _ => ImageFormat::Png,
            };
            let quality = store
                .get("quality")
                .and_then(|v| v.as_u64())
                .map(|q| q.clamp(1, 100) as u8)
                .unwrap_or(92);
            (format, quality)
        }
        Err(_) => (ImageFormat::Png, 92),
    };
    let app = app.clone();
    let _ = std::thread::Builder::new()
        .name("snapvere-capture-full".into())
        .spawn(move || {
            let res = logging::guard("capture_fullscreen", || {
                let img =
                    capture::capture_primary(screenshot_cursor_enabled(&app)).map_err(estr)?;
                let state = app.state::<AppState>();
                save_to_gallery(
                    &app,
                    &state,
                    &img,
                    CaptureSource::Fullscreen,
                    format,
                    quality,
                )
            });
            match res {
                Ok(_) => {}
                Err(e) => {
                    log(&format!("Capture failed locally: {e}"));
                    let _ = app.emit("snapvere:toast", capture_failure_toast(&e));
                }
            }
        });
}

/// Store a bounded local project snapshot; no filesystem paths accepted.
#[tauri::command]
pub async fn store_editor_project(
    window: tauri::WebviewWindow,
    app: AppHandle,
    source: String,
    session: String,
    recovery: bool,
    payload: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        editor_source::with_authorized_source(&app, &session, |dimensions, id, digest| {
            editor_source::validate_project_dimensions(&payload, dimensions)?;
            let state = app.state::<AppState>();
            let result =
                lock(&state.db).store_bound_editor_project(&source, recovery, &payload, id, digest);
            result.map_err(estr)
        })
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub async fn load_editor_project(
    window: tauri::WebviewWindow,
    app: AppHandle,
    source: String,
    session: String,
    recovery: bool,
    previous: bool,
) -> Result<Option<String>, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        editor_source::with_authorized_source(&app, &session, |dimensions, id, digest| {
            let state = app.state::<AppState>();
            let result =
                lock(&state.db).load_bound_editor_project(&source, recovery, previous, id, digest);
            let payload = result.map_err(estr)?;
            if let Some(ref payload) = payload {
                editor_source::validate_project_dimensions(payload, dimensions)?;
            }
            Ok(payload)
        })
    })
    .await
    .map_err(estr)?
}

/// Export editable project history using an explicit native destination picker.
#[tauri::command]
pub async fn export_editor_project(
    window: tauri::WebviewWindow,
    app: AppHandle,
    source: String,
    session: String,
    payload: String,
) -> Result<bool, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        let dimensions = editor_source::authorize(&app, &session)?;
        editor_source::validate_project_dimensions(&payload, dimensions)?;
        project_file::export(&app, &window, &source, &payload, &session)
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub async fn import_editor_project(
    window: tauri::WebviewWindow,
    app: AppHandle,
    source: String,
    session: String,
) -> Result<Option<String>, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        editor_source::authorize(&app, &session)?;
        project_file::import(&app, &window, &source, &session)
    })
    .await
    .map_err(estr)?
}

/// Spremi sliku iz editora (base64 PNG s canvasa) u galeriju.
#[tauri::command]
pub fn save_edited_image(
    window: tauri::WebviewWindow,
    app: AppHandle,
    state: State<AppState>,
    base64_png: String,
    format: ImageFormat,
    quality: u8,
    session: Option<String>,
) -> Result<Screenshot, String> {
    require_window_label(window.label(), &["overlay", "home"])?;
    let save = || {
        let img = decode_editor_png(&base64_png)?;
        save_to_gallery(&app, &state, &img, CaptureSource::Region, format, quality)
    };
    if window.label() == "home" {
        editor_source::with_authorized(&app, session.as_deref().unwrap_or(""), |_| save())
    } else {
        save()
    }
}

/// Save As uses a *native* picker owned by the Rust backend. A renderer cannot
/// submit an arbitrary filesystem path through IPC. Only the editor window can
/// request an export; cancellation is a normal, non-error outcome.
#[tauri::command]
pub async fn save_image_as(
    app: AppHandle,
    window: tauri::WebviewWindow,
    base64_png: String,
    format: ImageFormat,
    quality: u8,
    session: Option<String>,
) -> Result<bool, String> {
    image_export::validate_export_origin(window.label())?;
    let from_home = window.label() == "home";
    let dialog_guard = image_export::SaveAsGuard::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        // Keeps the global picker slot occupied until this background task exits.
        let _dialog_guard = dialog_guard;
        use tauri_plugin_dialog::DialogExt;
        let token = session.as_deref().unwrap_or("");
        if from_home {
            editor_source::authorize(&app, token)?;
        }

        let selected = app
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Save Snapvere image")
            .set_file_name(format!("Snapvere image.{}", format.ext()))
            .add_filter("PNG image", &["png"])
            .add_filter("JPEG image", &["jpg", "jpeg"])
            .add_filter("WebP image", &["webp"])
            .blocking_save_file();
        let Some(selected) = selected else {
            return Ok(false);
        };
        let selected = selected.into_path().map_err(estr)?;
        let selected_format = image_export::format_from_export_path(&selected)?;
        let target = validate_export_path(&selected.to_string_lossy(), selected_format)?;
        let save = || {
            let img = decode_editor_png(&base64_png)?;
            let out = capture::encode(&img, selected_format, quality).map_err(estr)?;

            // A Save As target may be the original or another user's existing file.
            pro_batch::publish_exclusively(&target, |writer| writer.write_all(&out).map_err(estr))?;
            Ok(true)
        };
        if from_home {
            editor_source::with_authorized(&app, token, |_| save())
        } else {
            save()
        }
    })
    .await
    .map_err(|e| format!("Save As task failed: {e}"))?
}

/// Kopiraj base64 PNG (iz editora) u clipboard.
#[tauri::command]
pub fn copy_base64_to_clipboard(
    window: tauri::WebviewWindow,
    app: AppHandle,
    base64_png: String,
    session: Option<String>,
) -> Result<(), String> {
    require_window_label(window.label(), &["overlay", "home"])?;
    let copy = || {
        let img = decode_editor_png(&base64_png)?;
        copy_rgba_to_clipboard(&app, &img)
    };
    if window.label() == "home" {
        editor_source::with_authorized(&app, session.as_deref().unwrap_or(""), |_| copy())
    } else {
        copy()
    }
}

/// Import an image copied in the SNAPVERE browser editor (or any PNG-capable
/// local app) using an explicit Home button. Nothing monitors the clipboard
/// in the background. The native clipboard call runs off the UI thread.
#[tauri::command]
pub async fn import_clipboard_image(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<Screenshot, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        let clipboard_manager = app.clipboard();
        let clipboard = clipboard_manager
            .read_image()
            .map_err(|e| format!("Clipboard does not contain a readable image: {e}"))?;
        let width = clipboard.width();
        let height = clipboard.height();
        if !valid_clipboard_image(width, height, clipboard.rgba().len()) {
            return Err(
                "Clipboard image is empty, corrupt or exceeds the 28-million-pixel safety limit"
                    .into(),
            );
        }
        let rgba = image::RgbaImage::from_raw(width, height, clipboard.rgba().to_vec())
            .ok_or("Could not decode clipboard RGBA image")?;
        let state = app.state::<AppState>();
        save_to_gallery(
            &app,
            &state,
            &rgba,
            CaptureSource::Clipboard,
            ImageFormat::Png,
            100,
        )
    })
    .await
    .map_err(|e| format!("Clipboard import worker failed: {e}"))?
}

/// Import an explicitly selected local image without re-encoding its bytes.
#[tauri::command]
pub async fn import_local_image(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<Option<Screenshot>, String> {
    require_window_label(window.label(), &["home"])?;
    let guard = image_export::SaveAsGuard::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        media_import::pick_image(&app, &window)
    })
    .await
    .map_err(estr)?
}

/// Trusted OS-originated drop; no renderer command accepts arbitrary import paths.
pub(crate) fn native_media_hover(app: &AppHandle, entering: bool) {
    media_drag::hover(app, entering);
}

pub(crate) fn native_media_drop(app: &AppHandle, paths: Vec<PathBuf>) {
    media_drag::import_drop(app, paths);
}

/// Copy registered media into another application through the OS drag protocol.
#[tauri::command]
pub async fn drag_gallery_media(
    window: tauri::WebviewWindow,
    app: AppHandle,
    ids: Vec<String>,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    pro_batch::validate_ids(&ids)?;
    media_drag::start(app, window, ids).await
}

// ─────────────────────────── snimanje ekrana ───────────────────────────

/// Pokreni snimanje. `region` je u koordinatama monitora (fizički px); bez njega
/// snima se cijeli monitor pod mišem.
/// Async jer `record::start` čeka da radna dretva otvori DXGI + Media Foundation.
/// Na glavnoj dretvi bi to zamrznulo UI na par stotina milisekundi.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn start_recording(
    window: tauri::WebviewWindow,
    app: AppHandle,
    token: i64,
    region: Option<Region>,
    monitor_id: Option<u32>,
    options: Option<RecordOptions>,
    logical_selection: Option<crate::models::LogicalRecordingSelection>,
    cursor_zoom: Option<bool>,
) -> Result<RecordStatus, String> {
    require_window_label(window.label(), &["overlay"])?;
    tauri::async_runtime::spawn_blocking(move || {
        if !window.is_visible().map_err(estr)? {
            return Err("Recording setup is not visible.".into());
        }
        let state = app.state::<AppState>();
        let _claim = crate::state::RecordingSetupClaim::acquire(&state.frozen, token)?;
        let configuration = session_configuration(&app, options)?;
        let result = start_recording_inner(
            &app,
            region,
            monitor_id,
            configuration,
            logical_selection,
            cursor_zoom.unwrap_or(false),
        );
        if let Err(error) = &result {
            log(&format!("Recording start failed: {error}"));
        }
        result
    })
    .await
    .map_err(|e| format!("start_recording task: {e}"))?
}

fn start_recording_inner(
    app: &AppHandle,
    region: Option<Region>,
    monitor_id: Option<u32>,
    configuration: record::SessionConfiguration,
    logical_selection: Option<crate::models::LogicalRecordingSelection>,
    cursor_zoom: bool,
) -> Result<RecordStatus, String> {
    let target = resolve_target(app, region, monitor_id)?;
    #[cfg(not(all(target_os = "linux", feature = "linux-native-media")))]
    let _ = logical_selection;
    #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
    let (target, portal) = if record::wayland::active() {
        let monitor = capture::list_monitors()
            .map_err(estr)?
            .into_iter()
            .find(|m| m.id == target.monitor_id)
            .ok_or("Selected monitor disappeared")?;
        let output = record::wayland::output_for_monitor(&monitor.name)?;
        let mut target = record::wayland::map_target(target, &output, logical_selection)?;
        if region.is_some() {
            let overlay = app
                .get_webview_window("overlay")
                .ok_or("Recording selection window is unavailable")?;
            let monitor = overlay
                .current_monitor()
                .map_err(estr)?
                .ok_or("Recording selection monitor is unavailable")?;
            let origin = overlay.inner_position().map_err(estr)?;
            let size = overlay.inner_size().map_err(estr)?;
            if monitor.name().map(|name| name.as_str()) != Some(output.name.as_str())
                || (origin.x, origin.y) != (monitor.position().x, monitor.position().y)
                || (size.width, size.height) != output.physical
                || (monitor.size().width, monitor.size().height) != output.physical
                || overlay.scale_factor().map_err(estr)? != monitor.scale_factor()
            {
                return Err(
                    "Wayland selection window does not match the authorized monitor".into(),
                );
            }
            let scale = monitor.scale_factor();
            if !scale.is_finite()
                || scale <= 0.0
                || (f64::from(output.logical.0) * scale - f64::from(output.physical.0)).abs() > 1.0
                || (f64::from(output.logical.1) * scale - f64::from(output.physical.1)).abs() > 1.0
            {
                return Err("Wayland selection scale does not match the physical stream".into());
            }
            target.monitor_x = monitor.position().x;
            target.monitor_y = monitor.position().y;
        }
        (target, Some(output))
    } else {
        (target, None)
    };
    #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
    let portal_capture = portal.is_some();
    let (ox, oy, ow, oh) = record::crop_rect(&target)?;

    // Overlay se sklanja TEK nakon uspješnog starta — ako DXGI ili enkoder padnu,
    // korisnik grešku vidi u overlayu koji je još pred njim. Overlay je ionako
    // izuzet iz capture-a (`exclude_from_capture`), pa ne može upasti u snimku.
    let status = record::start(
        app,
        target,
        configuration,
        cursor_zoom,
        #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
        portal,
    )?;
    if !record::is_active(app) {
        return Err("Recording ended during startup".into());
    }
    hide_overlays(app);
    lock(&app.state::<AppState>().frozen).clear();

    // Wayland global window placement and annotation/redaction alignment
    // are not yet verified. Keep those surfaces closed in portal recordings.
    #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
    if portal_capture {
        let _ = app.emit(
            "snapvere:toast",
            "Recording started. Press the recording shortcut again to stop.",
        );
        return Ok(status);
    }

    // Okvir ide prvi (najniže), pa sloj za crtanje, pa HUD — HUD mora ostati na vrhu.
    if let Err(e) = show_rec_frame(app, &target, (ox, oy, ow, oh)) {
        log(&format!(
            "okvir snimanja se nije otvorio: {e} — snimanje ipak radi"
        ));
    }
    if let Err(e) = show_rec_draw(app, &target, (ox, oy, ow, oh)) {
        log(&format!(
            "sloj za crtanje se nije otvorio: {e} — snimanje ipak radi"
        ));
    }

    // Never leave an invisible recording running without a usable stop control.
    // Stop normally to preserve any accepted frames and recovery journal.
    if let Err(e) = show_rec_hud(app, &target) {
        let mut message = format!("Recording controls could not open: {e}");
        if let Some(session_id) = status.session_id.as_deref() {
            if let Err(error) = record::stop_for_session(app, session_id) {
                message.push_str(&format!("; stop request failed: {error}"));
            }
        }
        let _ = show_home_native(app.clone());
        let _ = app.emit("snapvere:recording-error", &message);
        return Err(message);
    }
    Ok(status)
}

/// Hotkey put: ako se snima — stani; inače otvori odabir područja u record modu.
pub fn dispatch_quick_record(app: &AppHandle) {
    let app = app.clone();
    let _ = std::thread::Builder::new()
        .name("snapvere-rec-start".into())
        .spawn(move || {
            if let Some(age) = record::age(&app) {
                // Isti hotkey je i "stop" — ali drugi pritisak unutar 1.5 s od starta je
                // gotovo uvijek nestrpljivo ponavljanje, ne namjera. Ignoriraj ga.
                if age < std::time::Duration::from_millis(1500) {
                    log("hotkey: snimanje je tek krenulo, ignoriram stop");
                    return;
                }
                let _ = record::stop(&app);
                return;
            }
            dispatch_region_capture(&app, CaptureMode::Record);
        });
}

/// Tray put: odmah snimaj cijeli monitor pod mišem, bez odabira područja.
pub fn dispatch_record_fullscreen(app: &AppHandle) {
    let app = app.clone();
    let _ = std::thread::Builder::new()
        .name("snapvere-rec-full".into())
        .spawn(move || {
            if record::is_active(&app) {
                let _ = record::stop(&app);
                return;
            }
            let configuration = match session_configuration(&app, None) {
                Ok(options) => options,
                Err(error) => {
                    let _ = show_home_native(app.clone());
                    let _ = app.emit("snapvere:recording-error", &error);
                    log(&format!("dispatch_record_fullscreen: {error}"));
                    return;
                }
            };
            if let Err(e) = start_recording_inner(&app, None, None, configuration, None, false) {
                let _ = show_home_native(app.clone());
                let _ = app.emit("snapvere:recording-error", &e);
                log(&format!("dispatch_record_fullscreen: {e}"));
            }
        });
}

#[tauri::command]
pub fn stop_recording(
    window: tauri::WebviewWindow,
    app: AppHandle,
    session_id: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["recbar"])?;
    record::stop_for_session(&app, &session_id)
}

#[tauri::command]
pub fn cancel_recording(
    window: tauri::WebviewWindow,
    app: AppHandle,
    session_id: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["recbar"])?;
    record::cancel(&app, &session_id)
}

#[tauri::command]
pub fn pause_recording(
    window: tauri::WebviewWindow,
    app: AppHandle,
    paused: bool,
    session_id: String,
) -> Result<RecordStatus, String> {
    if paused {
        require_window_label(window.label(), &["recbar", "recdraw"])?;
    } else {
        require_window_label(window.label(), &["recbar"])?;
    }
    record::set_paused_for_session(&app, paused, &session_id)
}

#[tauri::command]
pub fn recording_status(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<RecordStatus, String> {
    require_window_label(window.label(), &["recbar", "recdraw"])?;
    Ok(record::status(&app))
}

/// Ordinary crop-local editor, shown only after portal recording is paused.
pub(crate) fn show_crop_preview(app: &AppHandle) -> Result<(), String> {
    let win = if let Some(win) = app.get_webview_window("recpreview") {
        win
    } else {
        WebviewWindowBuilder::new(
            app,
            "recpreview",
            WebviewUrl::App("index.html#recpreview".into()),
        )
        .title("Snapvere — Recording")
        .inner_size(980.0, 680.0)
        .min_inner_size(400.0, 300.0)
        .visible(false)
        .build()
        .map_err(estr)?
    };
    win.emit("snapvere:preview-refresh", ()).map_err(estr)?;
    win.show().map_err(estr)?;
    win.set_focus().map_err(estr)
}

#[tauri::command]
pub fn get_crop_preview(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<record::preview::Snapshot, String> {
    require_window_label(window.label(), &["recpreview"])?;
    record::crop_preview(&app)
}

#[tauri::command]
pub fn get_crop_preview_packet(
    window: tauri::WebviewWindow,
    app: AppHandle,
    session: String,
    after: u64,
) -> Result<Response, String> {
    require_window_label(window.label(), &["recpreview"])?;
    Ok(Response::new(record::crop_preview_packet(
        &app, &session, after,
    )?))
}

#[tauri::command]
pub fn acknowledge_crop_preview(
    window: tauri::WebviewWindow,
    app: AppHandle,
    session: String,
    frame_id: u64,
) -> Result<u64, String> {
    require_window_label(window.label(), &["recpreview"])?;
    record::acknowledge_crop_preview(&app, &session, frame_id)
}

#[tauri::command]
pub fn resume_crop_preview(
    window: tauri::WebviewWindow,
    app: AppHandle,
    session: String,
    marks: Vec<record::preview::Mark>,
    history_delta: i32,
) -> Result<RecordStatus, String> {
    require_window_label(window.label(), &["recpreview"])?;
    record::resume_crop_preview(&app, &session, marks, history_delta)
}

/// Resize only the recording HUD, only to reviewed fixed dimensions.
/// Position and size are physical pixels to respect per-monitor DPI, and
/// the bottom edge stays anchored while the toolbar/popup height changes.
#[tauri::command]
pub fn set_rec_hud_expanded(window: tauri::WebviewWindow, expanded: bool) -> Result<(), String> {
    require_window_label(window.label(), &["recbar"])?;
    let current = window.inner_size().map_err(estr)?;
    let scale = window.scale_factor().map_err(estr)?;
    let target = (f64::from(rec_hud_height(expanded)) * scale)
        .round()
        .max(1.0) as u32;
    if current.height == target {
        return Ok(());
    }
    let position = window.outer_position().map_err(estr)?;
    let new_y = i64::from(position.y) + i64::from(current.height) - i64::from(target);
    let new_y = new_y.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32;
    window
        .set_position(PhysicalPosition::new(position.x, new_y))
        .map_err(estr)?;
    window
        .set_size(PhysicalSize::new(current.width, target))
        .map_err(estr)?;
    Ok(())
}

/// Snimano područje za okvir — prozor ga povuče pri učitavanju ako je event već prošao.
#[tauri::command]
pub fn rec_frame_rect(
    window: tauri::WebviewWindow,
    state: State<AppState>,
) -> Result<Option<RecFrameRect>, String> {
    require_window_label(window.label(), &["recframe"])?;
    Ok(*lock(&state.rec_frame))
}

/// Propuštaj klikove kroz sloj za crtanje (true = sloj hvata miš).
#[tauri::command]
pub fn set_draw_interactive(
    window: tauri::WebviewWindow,
    app: AppHandle,
    interactive: bool,
) -> Result<(), String> {
    require_window_label(window.label(), &["recdraw"])?;
    let Some(win) = app.get_webview_window("recdraw") else {
        return Ok(());
    };
    set_record_overlay_click_through(&win, !interactive)?;
    if interactive {
        let _ = win.set_focus();
    }
    // Fokus na sloj ga digne iznad HUD-a — vrati HUD na vrh.
    raise_hud(&app);
    Ok(())
}

/// Postavi redact područja koja Rust pikselizira u svakom frameu.
#[tauri::command]
pub fn set_blur_regions(
    window: tauri::WebviewWindow,
    app: AppHandle,
    session_id: String,
    rects: Vec<PixelRect>,
    viewport_width: u32,
    viewport_height: u32,
) -> Result<u64, String> {
    require_window_label(window.label(), &["recdraw"])?;
    let size = window.inner_size().map_err(estr)?;
    let scale = window.scale_factor().map_err(estr)?;
    record::set_blur_regions(
        &app,
        &session_id,
        rects,
        (viewport_width, viewport_height),
        (size.width, size.height),
        scale,
    )
}

/// Close the completed recording's HUD and overlays, never a newer session.
#[tauri::command]
pub fn close_rec_hud(
    window: tauri::WebviewWindow,
    app: AppHandle,
    session_id: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["recbar"])?;
    record::with_terminal_hud_session(&app, &session_id, || {
        for label in ["recbar", "recdraw", "recframe"] {
            if let Some(win) = app.get_webview_window(label) {
                let _ = win.hide();
            }
        }
        *lock(&app.state::<AppState>().rec_frame) = None;
        if let Some(win) = app.get_webview_window("recdraw") {
            if let Err(error) = set_record_overlay_click_through(&win, true) {
                log(&format!("Recording overlay input reset failed: {error}"));
            }
        }
    })
}

// ──────────────────────────────── galerija ────────────────────────────────

/// Migrate the previous WebView collection catalog once, without deleting it.
#[tauri::command]
pub fn load_smart_collections(
    window: tauri::WebviewWindow,
    app: AppHandle,
    legacy: Vec<crate::models::SmartCollection>,
) -> Result<Vec<crate::models::SmartCollection>, String> {
    require_window_label(window.label(), &["home"])?;
    let state = app.state::<AppState>();
    let result = lock(&state.db)
        .import_smart_collections(&legacy)
        .map_err(estr)?;
    Ok(result)
}

#[tauri::command]
pub fn save_smart_collection(
    window: tauri::WebviewWindow,
    app: AppHandle,
    collection: crate::models::SmartCollection,
) -> Result<Vec<crate::models::SmartCollection>, String> {
    require_window_label(window.label(), &["home"])?;
    let state = app.state::<AppState>();
    let result = lock(&state.db)
        .save_smart_collection(&collection)
        .map_err(estr)?;
    Ok(result)
}

#[tauri::command]
pub fn remove_smart_collection(
    window: tauri::WebviewWindow,
    app: AppHandle,
    name: String,
) -> Result<Vec<crate::models::SmartCollection>, String> {
    require_window_label(window.label(), &["home"])?;
    let state = app.state::<AppState>();
    let result = lock(&state.db)
        .remove_smart_collection(&name)
        .map_err(estr)?;
    Ok(result)
}

/// Native collection catalog and membership operations never mutate media files.
#[tauri::command]
pub fn list_manual_collections(
    window: tauri::WebviewWindow,
    state: State<AppState>,
) -> Result<Vec<crate::models::ManualCollection>, String> {
    require_window_label(window.label(), &["home"])?;
    lock(&state.db).list_manual_collections().map_err(estr)
}

#[tauri::command]
pub fn create_manual_collection(
    window: tauri::WebviewWindow,
    state: State<AppState>,
    name: String,
) -> Result<crate::models::ManualCollection, String> {
    require_window_label(window.label(), &["home"])?;
    lock(&state.db)
        .create_manual_collection(name.trim())
        .map_err(estr)
}

#[tauri::command]
pub fn remove_manual_collection(
    window: tauri::WebviewWindow,
    state: State<AppState>,
    id: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    lock(&state.db).remove_manual_collection(&id).map_err(estr)
}

#[tauri::command]
pub fn change_manual_collection_members(
    window: tauri::WebviewWindow,
    state: State<AppState>,
    id: String,
    ids: Vec<String>,
    add: bool,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    lock(&state.db)
        .change_manual_members(&id, &ids, add)
        .map_err(estr)
}

/// Home can reconcile a missed event without fetching the entire gallery.
#[tauri::command]
pub async fn get_gallery_revision(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<String, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let revision = lock(&state.db).gallery_revision().map_err(estr)?;
        // A decimal string avoids precision loss at the JavaScript boundary.
        Ok(revision.to_string())
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub fn list_screenshots(
    window: tauri::WebviewWindow,
    app: AppHandle,
    limit: Option<u32>,
    offset: Option<u32>,
    kind: Option<String>,
    cursor: Option<GalleryCursor>,
    order: Option<String>,
) -> Result<Vec<Screenshot>, String> {
    require_window_label(window.label(), &["home"])?;
    let order = order.as_deref().unwrap_or("newest");
    let cursor = cursor
        .as_ref()
        .map(|cursor| cursor.validated(order))
        .transpose()?;
    let state = app.state::<AppState>();
    let items = lock(&state.db)
        .gallery_page_sorted(
            "",
            kind.as_deref().unwrap_or("all"),
            limit.unwrap_or(200),
            offset.unwrap_or(0),
            cursor,
            order,
        )
        .map_err(estr)?;
    allow_media_dirs(&app, &items);
    Ok(items)
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn search_screenshots(
    window: tauri::WebviewWindow,
    app: AppHandle,
    query: String,
    limit: Option<u32>,
    offset: Option<u32>,
    kind: Option<String>,
    cursor: Option<GalleryCursor>,
    order: Option<String>,
) -> Result<Vec<Screenshot>, String> {
    require_window_label(window.label(), &["home"])?;
    let order = order.as_deref().unwrap_or("newest");
    let cursor = cursor
        .as_ref()
        .map(|cursor| cursor.validated(order))
        .transpose()?;
    let state = app.state::<AppState>();
    let items = lock(&state.db)
        .gallery_page_sorted(
            query.trim(),
            kind.as_deref().unwrap_or("all"),
            limit.unwrap_or(120),
            offset.unwrap_or(0),
            cursor,
            order,
        )
        .map_err(estr)?;
    allow_media_dirs(&app, &items);
    Ok(items)
}

/// Native preimenovanje registriranog medija; korisnik daje samo naziv.
#[tauri::command]
pub async fn rename_gallery_media(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
    name: String,
) -> Result<Screenshot, String> {
    require_window_label(window.label(), &["home"])?;
    if id.is_empty() || id.len() > 128 {
        return Err("Invalid gallery media id".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(any(windows, target_os = "linux"))]
        {
            let _guard = image_export::SaveAsGuard::acquire()?;
            let state = app.state::<AppState>();
            let shot =
                crate::media_journal::rename_media(&lock(&state.db), &id, &name).map_err(estr)?;
            allow_media_dirs(&app, std::slice::from_ref(&shot));
            Ok(shot)
        }
        #[cfg(not(any(windows, target_os = "linux")))]
        {
            let _ = (app, id, name);
            Err("Native rename is unsupported on this platform".into())
        }
    })
    .await
    .map_err(estr)?
}

/// Odaberi odredište kroz native picker; ne prihvaćaj putanju iz renderera.
#[tauri::command]
pub async fn move_gallery_media(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<Option<Screenshot>, String> {
    require_window_label(window.label(), &["home"])?;
    if id.is_empty() || id.len() > 128 {
        return Err("Invalid gallery media id".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(any(windows, target_os = "linux"))]
        {
            use tauri_plugin_dialog::DialogExt;
            let _guard = image_export::SaveAsGuard::acquire()?;
            let selected = app
                .dialog()
                .file()
                .set_parent(&window)
                .set_title("Snapvere")
                .blocking_pick_folder();
            let Some(selected) = selected else {
                return Ok(None);
            };
            let folder = selected.into_path().map_err(estr)?;
            let state = app.state::<AppState>();
            let shot =
                crate::media_journal::move_media(&lock(&state.db), &id, &folder).map_err(estr)?;
            allow_media_dirs(&app, std::slice::from_ref(&shot));
            Ok(Some(shot))
        }
        #[cfg(not(any(windows, target_os = "linux")))]
        {
            let _ = (app, id, window);
            Err("Native move is unsupported on this platform".into())
        }
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub fn ocr_available(window: tauri::WebviewWindow) -> Result<bool, String> {
    require_window_label(window.label(), &["home"])?;
    Ok(ocr::available())
}

#[tauri::command]
pub async fn ocr_models(window: tauri::WebviewWindow) -> Result<Vec<String>, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(ocr::models)
        .await
        .map_err(estr)?
}

#[tauri::command]
pub async fn export_ocr_text(
    window: tauri::WebviewWindow,
    app: AppHandle,
    text: String,
) -> Result<bool, String> {
    require_window_label(window.label(), &["home"])?;
    if text.len() > 256 * 1024 {
        return Err("OCR text exceeds export limit".into());
    }
    let guard = image_export::SaveAsGuard::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        use tauri_plugin_dialog::DialogExt;
        let selected = app
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Export Snapvere OCR text")
            .set_file_name("Snapvere OCR.txt")
            .add_filter("Text file", &["txt"])
            .blocking_save_file();
        let Some(selected) = selected else {
            return Ok(false);
        };
        let path = selected.into_path().map_err(estr)?;
        ocr::validate_text_export_path(&path)?;
        pro_batch::publish_exclusively(&path, |writer| {
            writer.write_all(text.as_bytes()).map_err(estr)
        })?;
        Ok(true)
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub async fn recognize_gallery_ocr(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
    language: String,
    region: Option<ocr::OcrRegion>,
    persist: bool,
    operation_id: String,
) -> Result<crate::models::OcrResult, String> {
    require_window_label(window.label(), &["home"])?;
    let ticket = batch_control::begin(&operation_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        ocr::recognize(&app, &id, &language, region, persist, &ticket)
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub async fn read_gallery_ocr(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<Option<crate::models::OcrResult>, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || ocr::read(&app, &id))
        .await
        .map_err(estr)?
}

#[tauri::command]
pub fn clear_gallery_ocr(
    window: tauri::WebviewWindow,
    state: State<AppState>,
    id: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    let _guard = image_export::SaveAsGuard::acquire()?;
    lock(&state.db).clear_ocr(&id).map_err(estr)
}

#[tauri::command]
pub fn copy_ocr_text(
    window: tauri::WebviewWindow,
    app: AppHandle,
    text: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    if text.len() > 256 * 1024 {
        return Err("OCR text exceeds clipboard limit".into());
    }
    app.clipboard().write_text(text).map_err(estr)
}

/// Izračunaj SHA-256 iz verificirane lokalne datoteke, bez slanja sadržaja.
#[tauri::command]
pub async fn verify_gallery_media(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<String, String> {
    require_window_label(window.label(), &["home"])?;
    if id.is_empty() || id.len() > 128 {
        return Err("Invalid gallery media id".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = image_export::SaveAsGuard::acquire()?;
        let state = app.state::<AppState>();
        let shot = {
            let db = lock(&state.db);
            if db.has_pending_rename(&id).map_err(estr)?
                || db.pending_delete(&id).map_err(estr)?.is_some()
            {
                return Err("Media operation pending".into());
            }
            db.get(&id).map_err(estr)?.ok_or("Media unavailable")?
        };
        if shot.size_bytes == 0 || shot.size_bytes > 16 * 1024 * 1024 * 1024 {
            return Err("Media exceeds verification limit".into());
        }
        let (_, digest) =
            crate::media_journal::digest_file(Path::new(&shot.file_path), shot.size_bytes)?;
        lock(&state.db)
            .check_media_digest(&id, &digest)
            .map_err(estr)?;
        Ok(digest)
    })
    .await
    .map_err(estr)?
}

/// Index one bounded page of the local library, without changing original files.
#[tauri::command]
pub async fn index_media_library(
    window: tauri::WebviewWindow,
    app: AppHandle,
    cursor: Option<crate::models::MediaIndexCursor>,
) -> Result<crate::models::MediaIndexPage, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || media_index::scan(&app, cursor))
        .await
        .map_err(estr)?
}

/// Compare actual file bytes against same-size gallery candidates off the UI thread.
#[tauri::command]
pub async fn find_exact_media_duplicates(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
    cursor: Option<crate::models::DuplicateScanCursor>,
) -> Result<crate::models::DuplicateReport, String> {
    require_window_label(window.label(), &["home"])?;
    if id.is_empty() || id.len() > 128 {
        return Err("Invalid gallery media id".into());
    }
    tauri::async_runtime::spawn_blocking(move || media_duplicates::find(&app, &id, cursor))
        .await
        .map_err(estr)?
}

/// Compare decoded still-image content using a bounded local similarity scan.
#[tauri::command]
pub async fn find_similar_media(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
    cursor: Option<crate::models::DuplicateScanCursor>,
) -> Result<crate::models::DuplicateReport, String> {
    require_window_label(window.label(), &["home"])?;
    if id.is_empty() || id.len() > 128 {
        return Err("Invalid gallery media id".into());
    }
    tauri::async_runtime::spawn_blocking(move || visual_similarity::find(&app, &id, cursor))
        .await
        .map_err(estr)?
}

/// Stvori novu verificiranu kopiju s vlastitim rednim brojem i dnevnikom.
#[tauri::command]
pub async fn duplicate_gallery_media(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<Screenshot, String> {
    require_window_label(window.label(), &["home"])?;
    if id.is_empty() || id.len() > 128 {
        return Err("Invalid gallery media id".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = image_export::SaveAsGuard::acquire()?;
        media_copy::duplicate_one(&app, &id)
    })
    .await
    .map_err(estr)?
}

/// Combine two explicitly selected, overlapping lossless screenshots.
#[tauri::command]
pub async fn join_scroll_captures(
    window: tauri::WebviewWindow,
    app: AppHandle,
    top_id: String,
    bottom_id: String,
) -> Result<Screenshot, String> {
    require_window_label(window.label(), &["home"])?;
    if top_id.is_empty()
        || bottom_id.is_empty()
        || top_id.len() > 128
        || bottom_id.len() > 128
        || top_id == bottom_id
    {
        return Err("Select two distinct gallery captures".into());
    }
    tauri::async_runtime::spawn_blocking(move || scroll_stitch::join(&app, &top_id, &bottom_id))
        .await
        .map_err(estr)?
}

/// Duplicate each selected registered file using the same durable journal as a single copy.
#[tauri::command]
pub async fn duplicate_gallery_batch(
    window: tauri::WebviewWindow,
    app: AppHandle,
    ids: Vec<String>,
    operation_id: String,
) -> Result<crate::models::BatchExportReport, String> {
    require_window_label(window.label(), &["home"])?;
    pro_batch::validate_ids(&ids)?;
    let ticket = batch_control::begin(&operation_id)?;
    tauri::async_runtime::spawn_blocking(move || media_copy::duplicate_batch(&app, &ids, &ticket))
        .await
        .map_err(estr)?
}

/// Move selected media to a single native-picker destination using per-file recovery journals.
#[tauri::command]
pub async fn move_gallery_batch(
    window: tauri::WebviewWindow,
    app: AppHandle,
    ids: Vec<String>,
    operation_id: String,
) -> Result<crate::models::BatchExportReport, String> {
    require_window_label(window.label(), &["home"])?;
    pro_batch::validate_ids(&ids)?;
    let ticket = batch_control::begin(&operation_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        media_copy::move_batch(&app, &window, &ids, &ticket)
    })
    .await
    .map_err(estr)?
}

/// Delete only the confirmed selection, preserving the per-media recovery protocol.
#[tauri::command]
pub async fn delete_gallery_batch(
    window: tauri::WebviewWindow,
    app: AppHandle,
    ids: Vec<String>,
    operation_id: String,
) -> Result<crate::models::BatchExportReport, String> {
    require_window_label(window.label(), &["home"])?;
    pro_batch::validate_ids(&ids)?;
    let ticket = batch_control::begin(&operation_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        media_copy::delete_batch(&app, &window, &ids, &ticket)
    })
    .await
    .map_err(estr)?
}

/// Inspect durable batch evidence from previous sessions without replaying it.
#[tauri::command]
pub async fn list_file_batch_history(
    window: tauri::WebviewWindow,
    app: AppHandle,
    after: String,
) -> Result<crate::models::FileBatchHistoryPage, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let result = lock(&state.db).file_batch_history(&after).map_err(estr)?;
        Ok(result)
    })
    .await
    .map_err(estr)?
}

/// Close only never-started items of a saved batch. No media is touched.
#[tauri::command]
pub async fn skip_pending_file_batch(
    window: tauri::WebviewWindow,
    app: AppHandle,
    operation_id: String,
) -> Result<usize, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        // The ticket rejects malformed IDs and serialises this action with
        // live native batches. Hold it until the journal update commits.
        let _ticket = batch_control::begin(&operation_id)?;
        let state = app.state::<AppState>();
        let changed = lock(&state.db)
            .skip_pending_file_batch_items(&operation_id)
            .map_err(estr)?;
        Ok(changed)
    })
    .await
    .map_err(estr)?
}

/// Request a stop between completed per-file transactions.
#[tauri::command]
pub fn cancel_gallery_batch(
    window: tauri::WebviewWindow,
    operation_id: String,
) -> Result<bool, String> {
    require_window_label(window.label(), &["home"])?;
    batch_control::cancel(&operation_id)
}

/// Obnovi ograničenu WebP minijaturu registrirane slike, GIF-a ili podržanog MP4-a.
#[tauri::command]
pub async fn recover_gallery_preview(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<String, String> {
    require_window_label(window.label(), &["home"])?;
    if id.is_empty() || id.len() > 128 {
        return Err("Invalid gallery media id".into());
    }
    tauri::async_runtime::spawn_blocking(move || gallery_helpers::recover_preview(&app, &id))
        .await
        .map_err(estr)?
}

/// Otvori datoteku u zadanom programu sustava (Photos, Media Player…).
#[tauri::command]
pub fn open_media(window: tauri::WebviewWindow, app: AppHandle, id: String) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    let (path, _verified_file) = media_path(&app, &id)?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(estr)
}

/// Pokaži datoteku u Exploreru (označenu).
#[tauri::command]
pub fn reveal_media(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    let (path, _verified_file) = media_path(&app, &id)?;
    app.opener().reveal_item_in_dir(&path).map_err(estr)
}

/// Copy only a gallery-registered media path, never an arbitrary UI-supplied path.
#[tauri::command]
pub fn copy_media_path(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    let (path, _verified_file) = media_path(&app, &id)?;
    app.clipboard()
        .write_text(path.to_string_lossy().into_owned())
        .map_err(estr)
}

/// Kopiraj sliku iz galerije u clipboard. Dekodiranje velikog PNG-a traje — ne na
/// glavnoj dretvi.
#[tauri::command]
pub async fn copy_media_image(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        let (_path, file) = media_path(&app, &id)?;
        let img = decode_copy_image_file(file)?;
        copy_rgba_to_clipboard(&app, &img)
    })
    .await
    .map_err(|e| format!("copy task: {e}"))?
}

/// Export a selected interval of a supported registered GIF to a new file.
#[tauri::command]
pub async fn trim_gallery_gif(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
    start_cs: u32,
    end_cs: u32,
    operation_id: String,
) -> Result<bool, String> {
    require_window_label(window.label(), &["home"])?;
    if id.is_empty() || id.len() > 128 {
        return Err("Invalid media id".into());
    }
    let ticket = batch_control::begin(&operation_id)?;
    let guard = image_export::SaveAsGuard::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        gif_trim::export(&app, &window, &id, start_cs, end_cs, &ticket)
    })
    .await
    .map_err(estr)?
}

// Source hashing is bounded and runs off the UI thread. No raw path accepted.
fn video_review_source(app: &AppHandle, id: &str, stream_token: &str) -> Result<String, String> {
    if id.is_empty() || id.len() > 128 || stream_token.len() != 36 {
        return Err("Invalid video review session".into());
    }
    let state = app.state::<AppState>();
    let shot = lock(&state.db)
        .get(id)
        .map_err(estr)?
        .ok_or("Media unavailable")?;
    if shot.format != "mp4" || shot.size_bytes == 0 || shot.size_bytes > 16 * 1024 * 1024 * 1024 {
        return Err("Unsupported video review source".into());
    }
    let (_, file) = media_path(app, id)?;
    let (_, digest) =
        crate::media_journal::digest_opened_file(file, shot.size_bytes, shot.size_bytes)?;
    lock(&state.db)
        .check_media_digest(id, &digest)
        .map_err(estr)?;
    crate::streaming::video::verify_review_source(stream_token, id, &digest)?;
    Ok(digest)
}

#[tauri::command]
pub async fn store_video_review(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
    stream_token: String,
    review: crate::db::video_reviews::VideoReview,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = image_export::SaveAsGuard::acquire()?;
        let digest = video_review_source(&app, &id, &stream_token)?;
        let state = app.state::<AppState>();
        let result = lock(&state.db).store_video_review(&id, &digest, review);
        result.map_err(estr)
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub async fn load_video_review(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
    stream_token: String,
    previous: Option<bool>,
) -> Result<Option<crate::db::video_reviews::VideoReview>, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = image_export::SaveAsGuard::acquire()?;
        let digest = video_review_source(&app, &id, &stream_token)?;
        let state = app.state::<AppState>();
        let result =
            lock(&state.db).load_video_review_revision(&id, &digest, previous.unwrap_or(false));
        result.map_err(estr)
    })
    .await
    .map_err(estr)?
}

/// Edit a local non-destructive timeline bound to the active MP4 source.
#[tauri::command]
pub async fn edit_video_timeline(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
    stream_token: String,
    action: crate::db::video_timeline::TimelineAction,
) -> Result<Option<crate::db::video_timeline::TimelineSnapshot>, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = image_export::SaveAsGuard::acquire()?;
        let digest = video_review_source(&app, &id, &stream_token)?;
        let state = app.state::<AppState>();
        let result = lock(&state.db).edit_video_timeline(&id, &digest, action);
        result.map_err(estr)
    })
    .await
    .map_err(estr)?
}

/// Issue a short-lived native stream capability for a registered MP4.
#[tauri::command]
pub async fn open_video_stream(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<String, String> {
    require_window_label(window.label(), &["home"])?;
    if id.is_empty() || id.len() > 128 {
        return Err("Invalid media id".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let shot = lock(&state.db)
            .get(&id)
            .map_err(estr)?
            .ok_or("Media unavailable")?;
        if shot.format != "mp4" {
            return Err("Only MP4 can be streamed".into());
        }
        let (_, file) = media_path(&app, &id)?;
        crate::streaming::video::open(file, shot.size_bytes, &id)
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub async fn read_buffered_video(
    window: tauri::WebviewWindow,
    token: String,
) -> Result<Response, String> {
    require_window_label(window.label(), &["home"])?;
    if token.len() != 36 {
        return Err("Invalid video stream".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        crate::streaming::video::buffered_playback(&token).map(Response::new)
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub fn close_video_stream(window: tauri::WebviewWindow, token: String) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    crate::streaming::video::close(&token);
    Ok(())
}

/// Read only a registered gallery item, never a caller-provided filesystem path.
#[tauri::command]
pub async fn begin_share_media(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<gallery_helpers::ShareSessionInfo, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        // Hold the local media operation guard, not the database mutex,
        // during the native consent dialog. Bind consent to the same handle.
        let _guard = image_export::SaveAsGuard::acquire()?;
        let state = app.state::<AppState>();
        let shot = lock(&state.db)
            .get(&id)
            .map_err(estr)?
            .ok_or("This capture is no longer in the gallery")?;
        let path = PathBuf::from(&shot.file_path);
        let source = gallery_helpers::ShareSource::open(&path, shot.size_bytes)?;
        let language = get_app_language(window.clone(), app.clone())?;
        let labels = crate::tray_locale::sharing_labels(&language);
        let name: String = shot
            .name
            .chars()
            .filter(|ch| {
                !ch.is_control()
                    && !matches!(*ch, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
            })
            .take(200)
            .collect();
        let message = format!(
            "\"{name}\" — {:.2} MiB\n\n{}",
            shot.size_bytes as f64 / 1048576.0,
            labels[1]
        );
        let confirmed = crate::native_consent::confirm(
            &app, &window, labels[0], &message, labels[2], labels[3],
        )?;
        if !confirmed {
            return Err("Share cancelled".into());
        }
        let current = lock(&state.db)
            .get(&id)
            .map_err(estr)?
            .ok_or("This capture is no longer in the gallery")?;
        if current.file_path != shot.file_path
            || current.size_bytes != shot.size_bytes
            || current.format != shot.format
        {
            return Err("Gallery item changed during confirmation".into());
        }
        let info = gallery_helpers::begin_confirmed_share(path, source)?;
        let integrity = lock(&state.db).check_media_digest(&id, &info.sha256);
        if let Err(error) = integrity {
            gallery_helpers::close_confirmed_share(&info.token);
            return Err(estr(error));
        }
        Ok(info)
    })
    .await
    .map_err(estr)?
}

/// Only a native-confirmed, expiring session can release a verified block.
#[tauri::command]
pub async fn read_share_chunk(
    window: tauri::WebviewWindow,
    token: String,
    offset: u64,
) -> Result<Response, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        gallery_helpers::read_confirmed_chunk(&token, offset).map(Response::new)
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub fn close_share_media(window: tauri::WebviewWindow, token: String) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    gallery_helpers::close_confirmed_share(&token);
    Ok(())
}

/// Wrap a user-selected passphrase for this user and vault scope.
#[tauri::command]
pub async fn protect_vault_passphrase(
    window: tauri::WebviewWindow,
    scope: String,
    passphrase: String,
) -> Result<String, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        crate::credential_vault::protect(&scope, passphrase)
    })
    .await
    .map_err(estr)?
}

/// Retrieval requires native consent even when a renderer possesses the blob.
#[tauri::command]
pub async fn unprotect_vault_passphrase(
    window: tauri::WebviewWindow,
    app: AppHandle,
    scope: String,
    wrapped: String,
) -> Result<String, String> {
    require_window_label(window.label(), &["home"])?;
    if !cfg!(windows) {
        return Err("System credential protection unavailable".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let language = get_app_language(window.clone(), app.clone())?;
        let labels = crate::tray_locale::vault_unlock_labels(&language);
        let confirmed = crate::native_consent::confirm(
            &app, &window, labels[0], labels[1], labels[2], labels[3],
        )?;
        if !confirmed {
            return Err("Vault unlock cancelled".into());
        }
        crate::credential_vault::unprotect(&scope, &wrapped)
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub async fn delete_screenshot(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<bool, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        // Serialize with Save As and native batch export, without holding a
        // database lock while the user decides.
        let _guard = image_export::SaveAsGuard::acquire()?;
        let state = app.state::<AppState>();
        let shot = lock(&state.db)
            .get(&id)
            .map_err(estr)?
            .ok_or("This capture is no longer in the gallery")?;
        let language = get_app_language(window.clone(), app.clone())?;
        let labels = crate::tray_locale::deletion_labels(&language);
        #[cfg(target_os = "linux")]
        let warning = crate::tray_locale::quarantine_warning(&language);
        #[cfg(not(target_os = "linux"))]
        let warning = labels[2];
        let title = if shot.source == "recording" || shot.format == "mp4" {
            labels[0]
        } else {
            labels[1]
        };
        let name: String = shot
            .name
            .chars()
            .filter(|ch| {
                !ch.is_control()
                    && !matches!(*ch, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
            })
            .take(200)
            .collect();
        let message = format!("\"{name}\" — {warning}");
        let confirmed =
            crate::native_consent::confirm(&app, &window, title, &message, labels[3], labels[4])?;
        if !confirmed {
            return Ok(false);
        }
        let mut db = lock(&state.db);
        let current = db
            .get(&id)
            .map_err(estr)?
            .ok_or("This capture is no longer in the gallery")?;
        if current.file_path != shot.file_path || current.thumb_path != shot.thumb_path {
            return Err("Gallery item changed during confirmation".into());
        }
        crate::gallery_delete::delete(&mut db, &id).map_err(estr)?;
        Ok(true)
    })
    .await
    .map_err(estr)?
}

/// List retained cross-volume originals independently of current gallery rows.
#[tauri::command]
pub fn list_move_recovery(
    window: tauri::WebviewWindow,
    app: AppHandle,
    after: String,
) -> Result<Vec<crate::models::RetainedMove>, String> {
    require_window_label(window.label(), &["home"])?;
    if !after.is_empty() && !media_recovery::valid_token(&after) {
        return Err("Invalid recovery cursor".into());
    }
    let state = app.state::<AppState>();
    let result = lock(&state.db).retained_move_page(&after).map_err(estr)?;
    Ok(result)
}

/// Copy a verified retained source into a user-selected folder.
#[tauri::command]
pub async fn export_move_recovery(
    window: tauri::WebviewWindow,
    app: AppHandle,
    token: String,
) -> Result<bool, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || media_recovery::export(&app, &window, &token))
        .await
        .map_err(estr)?
}

/// Restore the latest removed capture only after native user confirmation.
#[tauri::command]
pub async fn restore_latest_quarantined_capture(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<bool, String> {
    require_window_label(window.label(), &["home"])?;
    #[cfg(target_os = "linux")]
    {
        tauri::async_runtime::spawn_blocking(move || {
            let _guard = image_export::SaveAsGuard::acquire()?;
            let state = app.state::<AppState>();
            let Some((id, name)) = lock(&state.db).latest_quarantine().map_err(estr)? else {
                return Ok(false);
            };
            let language = get_app_language(window.clone(), app.clone())?;
            let title = crate::tray_locale::quarantine_restore_title(&language);
            let name: String = name
                .chars()
                .filter(|ch| {
                    !ch.is_control()
                        && !matches!(*ch, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
                })
                .take(200)
                .collect();
            let accept = crate::tray_locale::quarantine_restore_action(&language);
            let cancel = crate::tray_locale::deletion_labels(&language)[4];
            let confirmed =
                crate::native_consent::confirm(&app, &window, title, &name, accept, cancel)?;
            if !confirmed {
                return Ok(false);
            }
            crate::gallery_delete::restore_quarantined(&mut lock(&state.db), &id).map_err(estr)?;
            Ok(true)
        })
        .await
        .map_err(estr)?
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        Err("Quarantine restoration is available on Linux only".into())
    }
}

/// Dodaj ili ukloni omiljeni medij bez mijenjanja datoteke.
#[tauri::command]
pub fn set_media_favorite(
    window: tauri::WebviewWindow,
    state: State<AppState>,
    id: String,
    favorite: bool,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    if id.is_empty() || id.len() > 128 {
        return Err("Invalid gallery media id".into());
    }
    lock(&state.db).set_favorite(&id, favorite).map_err(estr)
}

/// Change metadata for a bounded set of registered IDs in one transaction.
#[tauri::command]
pub fn change_batch_media_tag(
    window: tauri::WebviewWindow,
    state: State<AppState>,
    ids: Vec<String>,
    tag: String,
    add: bool,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    lock(&state.db)
        .change_batch_tag(&ids, tag.trim(), add)
        .map_err(estr)
}

/// Export selected registered gallery items to a folder chosen in the OS
/// picker. Available in every build; the native picker and window boundary remain mandatory.
#[tauri::command]
pub async fn pro_export_batch(
    app: AppHandle,
    window: tauri::WebviewWindow,
    ids: Vec<String>,
    preset: String,
    operation_id: String,
) -> Result<crate::models::BatchExportReport, String> {
    require_window_label(window.label(), &["home"])?;
    pro_batch::export(app, window, ids, preset, operation_id).await
}

/// Otvori glavni prozor / galeriju (tray, hotkey, single-instance).
/// Na zatvaranje (X) prozor se SAMO sakrije (vidi `on_window_event` u lib.rs),
/// pa ga ovdje obično samo prikažemo. Sigurnosna mreža: ako je "home" ipak
/// nestao (npr. stari build koji ga je uništavao na X), ponovo ga kreiramo —
/// galerija se tako UVIJEK može otvoriti.
/// Native startup, tray and capture recovery do not originate from a WebView.
pub(crate) fn show_home_native(app: AppHandle) -> Result<(), String> {
    let win = if let Some(win) = app.get_webview_window("home") {
        win
    } else {
        WebviewWindowBuilder::new(&app, "home", WebviewUrl::App("index.html".into()))
            .title("Snapvere")
            .inner_size(1120.0, 740.0)
            .min_inner_size(640.0, 480.0)
            .center()
            .visible(false)
            .build()
            .map_err(estr)?
    };
    let _ = win.unminimize();
    if let Err(error) = fit_home_to_monitor(&win) {
        log(&format!("Home monitor adjustment: {error}"));
    }
    win.show().map_err(estr)?;
    win.set_focus().map_err(estr)
}

/// Compute a physical client size and outer position without mixing DPI units.
/// The frame is excluded from the available client area, including taskbars.
fn fit_window_axis(
    origin: i32,
    extent: u32,
    position: i32,
    client: u32,
    frame: u32,
    minimum: u32,
) -> (i32, u32, u32) {
    let available = extent.saturating_sub(frame).max(1);
    let minimum = minimum.clamp(1, available);
    let client = client.clamp(minimum, available);
    let end = i64::from(origin) + i64::from(extent.saturating_sub(client.saturating_add(frame)));
    let position = i64::from(position).clamp(i64::from(origin), end);
    (
        position.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32,
        client,
        minimum,
    )
}

pub(crate) fn fit_home_to_monitor(win: &tauri::WebviewWindow) -> Result<(), String> {
    if win.is_fullscreen().map_err(estr)?
        || win.is_maximized().map_err(estr)?
        || win.is_minimized().map_err(estr)?
    {
        return Ok(());
    }
    let Some(monitor) = win
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| win.primary_monitor().ok().flatten())
    else {
        return Ok(());
    };
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    if area.size.width == 0 || area.size.height == 0 || !scale.is_finite() || scale <= 0.0 {
        return Ok(());
    }
    let inner = win.inner_size().map_err(estr)?;
    let outer = win.outer_size().map_err(estr)?;
    let position = win.outer_position().ok();
    let x = fit_window_axis(
        area.position.x,
        area.size.width,
        position.as_ref().map_or(area.position.x, |p| p.x),
        inner.width,
        outer.width.saturating_sub(inner.width),
        (640.0 * scale).ceil() as u32,
    );
    let y = fit_window_axis(
        area.position.y,
        area.size.height,
        position.as_ref().map_or(area.position.y, |p| p.y),
        inner.height,
        outer.height.saturating_sub(inner.height),
        (480.0 * scale).ceil() as u32,
    );
    win.set_min_size(Some(PhysicalSize::new(x.2, y.2)))
        .map_err(estr)?;
    if (inner.width, inner.height) != (x.1, y.1) {
        win.set_size(PhysicalSize::new(x.1, y.1)).map_err(estr)?;
    }
    if position.is_some_and(|p| (p.x, p.y) != (x.0, y.0)) {
        // Wayland compositors may control placement themselves.
        win.set_position(PhysicalPosition::new(x.0, y.0))
            .map_err(estr)?;
    }
    Ok(())
}

#[cfg(test)]
#[test]
fn home_geometry_clamps_to_physical_work_area_without_resetting_valid_sizes() {
    // Negative desktop coordinates and a taskbar-reduced monitor.
    assert_eq!(
        fit_window_axis(-1920, 1920, -2500, 1700, 16, 960),
        (-1920, 1700, 960)
    );
    assert_eq!(fit_window_axis(0, 900, 200, 1200, 40, 960), (0, 860, 860));
    assert_eq!(fit_window_axis(20, 1000, 60, 700, 16, 640), (60, 700, 640));
    assert_eq!(fit_window_axis(0, 1080, 900, 500, 40, 480), (540, 500, 480));
}

// A tray request survives a Home WebView that is still starting.
static SETTINGS_REQUESTED: AtomicBool = AtomicBool::new(false);

pub fn open_settings(app: &AppHandle) -> Result<(), String> {
    SETTINGS_REQUESTED.store(true, Ordering::Release);
    show_home_native(app.clone())?;
    app.emit_to("home", "snapvere:open-settings", ())
        .map_err(estr)
}

#[tauri::command]
pub fn take_settings_request(window: tauri::WebviewWindow) -> Result<bool, String> {
    require_window_label(window.label(), &["home"])?;
    // Preserve native requests until the editor has successfully committed
    // its recovery state and released its source session.
    if editor_session_active() {
        return Ok(false);
    }
    Ok(SETTINGS_REQUESTED.swap(false, Ordering::AcqRel))
}

#[tauri::command]
pub fn get_startup_preference(
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<bool, String> {
    require_window_label(window.label(), &["home"])?;
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch().is_enabled().map_err(estr)
}

#[tauri::command]
pub fn set_startup_preference(
    window: tauri::WebviewWindow,
    app: AppHandle,
    enabled: bool,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    use tauri_plugin_autostart::ManagerExt;
    let store = app.store("settings.json").map_err(estr)?;
    let launcher = app.autolaunch();
    let previous = launcher.is_enabled().map_err(estr)?;
    let saved = store.get("autostart");
    if enabled {
        launcher.enable().map_err(estr)?;
    } else {
        launcher.disable().map_err(estr)?;
    }
    store.set("autostart", enabled);
    if let Err(error) = store.save() {
        if let Some(value) = saved {
            store.set("autostart", value);
        } else {
            store.delete("autostart");
        }
        let rollback = if previous {
            launcher.enable()
        } else {
            launcher.disable()
        };
        rollback.map_err(estr)?;
        return Err(estr(error));
    }
    Ok(())
}

#[tauri::command]
pub fn open_settings_resource(
    window: tauri::WebviewWindow,
    app: AppHandle,
    resource: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    let url = match resource.as_str() {
        "website" => "https://snapvere.com/",
        "license" => "https://snapvere.com/license/",
        "download" => "https://snapvere.com/download/tauri/",
        "log" => {
            if let Some(path) = logging::log_path() {
                app.opener()
                    .open_path(path.to_string_lossy(), None::<&str>)
                    .map_err(estr)?;
            }
            return Ok(());
        }
        _ => return Err("Unknown settings resource".into()),
    };
    app.opener().open_url(url, None::<&str>).map_err(estr)
}

/// Putanja do log datoteke — Settings → About nudi "Open log".
#[tauri::command]
pub fn log_file_path(window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    require_window_label(window.label(), &["settings"])?;
    Ok(logging::log_path().map(|p| p.to_string_lossy().into_owned()))
}

/// Native tray and authorized Settings may open only the configured capture folder.
pub(crate) fn show_capture_folder(app: &AppHandle) -> Result<(), String> {
    let dir = gallery_dir(app)?;
    fs::create_dir_all(&dir).map_err(estr)?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(estr)
}

#[tauri::command]
pub fn open_capture_folder(window: tauri::WebviewWindow, app: AppHandle) -> Result<(), String> {
    require_window_label(window.label(), &["home", "settings"])?;
    show_capture_folder(&app)
}

/// Read-only native Linux release check. No arbitrary network or file access.
#[tauri::command]
pub async fn check_linux_full_update(
    window: tauri::WebviewWindow,
) -> Result<Option<String>, String> {
    require_window_label(window.label(), &["home", "settings"])?;
    #[cfg(target_os = "linux")]
    {
        tauri::async_runtime::spawn_blocking(crate::update_download::check_linux_full_update)
            .await
            .map_err(estr)?
    }
    #[cfg(not(target_os = "linux"))]
    Err("Linux update check unavailable".into())
}

/// Save an explicitly selected update package without executing it.
#[tauri::command]
pub async fn begin_update_download(
    window: tauri::WebviewWindow,
    app: AppHandle,
    catalog: String,
    version: String,
    name: String,
    size: u64,
    sha256: String,
) -> Result<Option<String>, String> {
    require_window_label(window.label(), &["home", "settings"])?;
    if !installed_update_eligible(&app) {
        return Err("Installed update package unavailable".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let admission =
            crate::update_download::validate_catalog(&catalog, &version, &name, size, &sha256)?;
        if admission.is_installer() {
            #[cfg(windows)]
            return crate::update_download::begin_installer(
                &app.path().app_data_dir().map_err(estr)?,
                admission,
            )
            .map(Some);
            #[cfg(not(windows))]
            return Err("Windows installer update unavailable".into());
        }
        use tauri_plugin_dialog::DialogExt;

        let _guard = image_export::SaveAsGuard::acquire()?;
        let selected = app
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Snapvere")
            .set_file_name(name.clone())
            .blocking_save_file();
        let Some(selected) = selected else {
            return Ok(None);
        };
        let path = selected.into_path().map_err(estr)?;
        crate::update_download::begin(&path, admission).map(Some)
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub async fn write_update_download(
    window: tauri::WebviewWindow,
    token: String,
    offset: u64,
    block: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home", "settings"])?;
    tauri::async_runtime::spawn_blocking(move || {
        crate::update_download::write(&token, offset, &block)
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub async fn finish_update_download(
    window: tauri::WebviewWindow,
    token: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home", "settings"])?;
    tauri::async_runtime::spawn_blocking(move || crate::update_download::finish(&token))
        .await
        .map_err(estr)?
}

#[tauri::command]
pub fn abort_update_download(window: tauri::WebviewWindow, token: String) -> Result<(), String> {
    require_window_label(window.label(), &["home", "settings"])?;
    crate::update_download::abort(&token)
}

/// Launch only a previously authenticated and hash-verified native installer.
/// The renderer supplies an opaque session token, never a path or arguments.
#[tauri::command]
pub async fn install_update(
    window: tauri::WebviewWindow,
    app: AppHandle,
    token: String,
) -> Result<bool, String> {
    require_window_label(window.label(), &["home", "settings"])?;
    #[cfg(not(windows))]
    {
        let _ = (app, token);
        Err("Windows installer update unavailable".into())
    }
    #[cfg(windows)]
    {
        if !installed_update_eligible(&app) {
            return Err("Installed update package unavailable".into());
        }
        tauri::async_runtime::spawn_blocking(move || {
            let _guard = image_export::SaveAsGuard::acquire()?;
            let _batch = batch_control::begin(&uuid::Uuid::new_v4().to_string())?;
            let idle = || {
                !record::is_active(&app)
                    && !record::is_starting()
                    && !CAPTURE_BUSY.load(Ordering::Acquire)
                    && !lock(&app.state::<AppState>().frozen).recording_start_in_progress()
                    && !editor_source::active()
                    && !["overlay"].iter().any(|label| {
                        app.get_webview_window(label)
                            .is_some_and(|win| win.is_visible().unwrap_or(true))
                    })
            };
            if !idle() {
                return Err("Finish recording, capture and editing before updating".into());
            }
            let version = crate::update_download::installer_version(&token)?;
            let language = get_app_language(window.clone(), app.clone())?;
            let labels = crate::tray_locale::update_install_labels(&language);
            let title = format!("{} {}", labels[0], version);
            if !crate::native_consent::confirm(
                &app, &window, &title, labels[1], labels[2], labels[3],
            )? {
                return Ok(false);
            }
            if !idle() {
                return Err("Finish recording, capture and editing before updating".into());
            }
            crate::update_download::launch_installer(&token)?;
            // The updater waits for the existing process to exit and never kills it.
            // Tauri's existing shutdown guard remains authoritative for recordings.
            app.exit(0);
            Ok(true)
        })
        .await
        .map_err(estr)?
    }
}

/** Open Snapvere's data directory, without arbitrary filesystem IPC access. */
#[tauri::command]
pub fn open_data_folder(window: tauri::WebviewWindow, app: AppHandle) -> Result<(), String> {
    require_window_label(window.label(), &["home", "settings"])?;
    let dir = app.path().app_data_dir().map_err(estr)?;
    fs::create_dir_all(&dir).map_err(estr)?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(estr)
}

#[cfg(test)]
mod export_safety_tests {
    use super::*;

    fn header(width: u32, height: u32) -> Vec<u8> {
        let mut bytes = vec![0; 24];
        bytes[..8].copy_from_slice(b"\x89PNG\r\n\x1a\n");
        bytes[12..16].copy_from_slice(b"IHDR");
        bytes[16..20].copy_from_slice(&width.to_be_bytes());
        bytes[20..24].copy_from_slice(&height.to_be_bytes());
        bytes
    }

    #[test]
    fn clipboard_limits_guard_against_decode_memory_exhaustion() {
        assert!(can_copy_image(123_456, 3840, 2160));
        assert!(!can_copy_image(123_456, 0, 2160));
        assert!(!can_copy_image(123_456, 100_000, 100_000));
        assert!(!can_copy_image(MAX_CLIPBOARD_FILE_BYTES + 1, 100, 100));
    }

    #[test]
    fn reject_malformed_and_oversized_editor_png() {
        assert!(validate_editor_png_header(b"not a png").is_err());
        assert!(validate_editor_png_header(&header(0, 100)).is_err());
        assert!(validate_editor_png_header(&header(60_000, 60_000)).is_err());
        assert!(validate_editor_png_header(&header(3840, 2160)).is_ok());
        assert!(decode_editor_png("invalid base64").is_err());
    }

    #[test]
    fn save_as_requires_matching_extension_and_absolute_path() {
        let base = std::env::temp_dir();
        let jpg = base.join("capture.JPEG");
        let exe = base.join("capture.exe");
        assert!(validate_export_path(&jpg.to_string_lossy(), ImageFormat::Jpg).is_ok());
        assert!(validate_export_path(&jpg.to_string_lossy(), ImageFormat::Png).is_err());
        assert!(validate_export_path(&exe.to_string_lossy(), ImageFormat::Png).is_err());
        assert!(validate_export_path("capture.png", ImageFormat::Png).is_err());
    }

    #[test]
    fn capture_is_persisted_before_it_is_listed_in_gallery() {
        let path = std::env::temp_dir().join(format!("snapvere-durable-{}.png", Uuid::new_v4()));
        let bytes = b"Snapvere exclusive persistence regression";
        write_new_capture(&path, bytes).expect("durable write");
        assert_eq!(fs::read(&path).expect("read persisted capture"), bytes);
        assert!(write_new_capture(&path, b"other bytes").is_err());
        assert_eq!(fs::read(&path).expect("read unchanged capture"), bytes);
        fs::remove_file(&path).expect("cleanup");
    }

    #[test]
    fn failed_gallery_registration_preserves_media_without_notifying() {
        let path = std::env::temp_dir().join(format!("snapvere-unindexed-{}.png", Uuid::new_v4()));
        let img = image::RgbaImage::from_pixel(2, 2, image::Rgba([1, 2, 3, 255]));
        let bytes = capture::encode(&img, ImageFormat::Png, 100).expect("encode capture");
        write_new_capture(&path, &bytes).expect("persist capture");
        let shot = Screenshot {
            id: Uuid::new_v4().to_string(),
            file_path: path.to_string_lossy().into_owned(),
            thumb_path: None,
            name: "Test capture".into(),
            format: "png".into(),
            width: 2,
            height: 2,
            size_bytes: bytes.len() as u64,
            source: CaptureSource::Region.as_str().to_string(),
            created_at: 0,
            is_uploaded: false,
            tags: Vec::new(),
        };
        let notified = std::cell::Cell::new(false);
        let result = commit_gallery_registration(
            &shot,
            || anyhow::bail!("injected indexing failure"),
            || notified.set(true),
        );
        assert!(result.is_err());
        assert!(!notified.get());
        assert_eq!(fs::read(&path).expect("retained capture"), bytes);
        commit_gallery_registration(&shot, || Ok(()), || notified.set(true))
            .expect("successful registration");
        assert!(notified.get());
        fs::remove_file(&path).expect("cleanup");
    }

    #[test]
    fn exclusive_capture_write_never_overwrites_existing_media() {
        let path = std::env::temp_dir().join(format!("snapvere-test-{}.png", Uuid::new_v4()));
        write_new_capture(&path, b"original").expect("create new capture");
        assert!(write_new_capture(&path, b"replacement").is_err());
        assert_eq!(fs::read(&path).expect("read"), b"original");
        fs::remove_file(&path).expect("cleanup");
    }
}

#[cfg(test)]
mod ipc_origin_tests {
    use super::require_window_label;

    #[test]
    fn privileged_commands_reject_unrelated_windows() {
        assert!(require_window_label("recbar", &["recbar"]).is_ok());
        assert!(require_window_label("home", &["home"]).is_ok());
        assert!(require_window_label("overlay", &["overlay"]).is_ok());
        assert!(require_window_label("settings", &["home"]).is_err());
        assert!(require_window_label("recdraw", &["recbar"]).is_err());
        assert!(require_window_label("recframe", &["recdraw"]).is_err());
        for window in [
            "home", "settings", "editor", "recbar", "recdraw", "recframe",
        ] {
            assert!(
                require_window_label(window, &["overlay"]).is_err(),
                "Sensitive frozen-frame IPC must reject {window}"
            );
        }
        assert!(require_window_label("overlay", &["overlay"]).is_ok());
        assert!(require_window_label("home", &["settings"]).is_err());
        assert!(require_window_label("home", &["home", "settings"]).is_ok());
        assert!(require_window_label("settings", &["home", "settings"]).is_ok());
        assert!(require_window_label("overlay", &["home", "settings"]).is_err());
        assert!(require_window_label("overlay", &["home"]).is_err());
    }
}

#[cfg(test)]
mod rec_hud_geometry_tests {
    use super::{rec_hud_height, REC_HUD_H, REC_HUD_POPUP_H};

    #[test]
    fn popups_expand_but_normal_recording_uses_compact_window() {
        assert_eq!(rec_hud_height(false), REC_HUD_H);
        assert_eq!(rec_hud_height(true), REC_HUD_POPUP_H);
        assert!(rec_hud_height(true) >= rec_hud_height(false) + 128);
    }
}
