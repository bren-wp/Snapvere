//! Snapvere by Brendigo — desktop IPC commands and capture services.
//! Frontend ih zove preko `invoke()` (vidi `src/lib/ipc.ts`).
//!
//! Pravilo dretvi: NIŠTA što dira ekran (xcap, DXGI, enkoder) ne smije se izvoditi
//! na glavnoj dretvi ni u callbacku globalnog hotkeya. Sinkrone Tauri komande rade
//! na glavnoj dretvi, a hotkey callback na dretvi listenera — grafički capture na
//! bilo kojoj od njih zna blokirati petlju poruka ili paničariti u tuđem FFI kodu,
//! što je uz `panic = "abort"` značilo trenutni nestanak aplikacije.

mod batch_control;
mod cloud_copy;
mod gallery_helpers;
mod image_export;
mod media_copy;
mod media_drag;
mod media_duplicates;
mod media_import;
mod media_index;
mod media_recovery;
mod ocr;
mod pro_batch;
mod record_windows;
mod visual_similarity;

use record_windows::{resolve_target, show_rec_draw, show_rec_frame, show_rec_hud};

use gallery_helpers::{allow_media_dirs, decode_copy_image_file, media_path};
#[cfg(test)]
use gallery_helpers::{can_copy_image, MAX_CLIPBOARD_FILE_BYTES};

#[cfg(test)]
use image_export::validate_editor_png_header;
use image_export::{decode_editor_png, validate_export_path, MAX_EDITOR_PIXELS};

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};

use base64::Engine;
use chrono::Utc;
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

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformCapabilities {
    os: &'static str,
    mp4: bool,
    microphone: bool,
    system_audio: bool,
    cursor_in_recordings: bool,
    linux_audio_picker: bool,
    installed_update_eligible: bool,
}

/// Native platform contract; a shared React UI must not promise unsupported
/// Linux recorder features while the Windows encoder remains Media Foundation.
fn platform_capabilities() -> PlatformCapabilities {
    PlatformCapabilities {
        os: if cfg!(windows) { "windows" } else { "linux" },
        mp4: cfg!(windows),
        microphone: cfg!(windows),
        system_audio: cfg!(windows),
        cursor_in_recordings: cfg!(windows),
        linux_audio_picker: cfg!(all(target_os = "linux", feature = "linux-native-media")),
        installed_update_eligible: false,
    }
}

#[tauri::command]
pub fn get_platform_capabilities(
    window: tauri::WebviewWindow,
) -> Result<PlatformCapabilities, String> {
    require_window_label(window.label(), &["home", "settings", "overlay"])?;
    let mut capabilities = platform_capabilities();
    capabilities.installed_update_eligible = installed_update_eligible(window.app_handle());
    Ok(capabilities)
}

/// The installer includes a resource marker; standalone EXEs do not.
/// Linux AppImages are explicitly excluded even though they contain resources.
/// This is distribution classification, not authentication of an updater.
fn installed_update_eligible(app: &AppHandle) -> bool {
    if !cfg!(any(windows, target_os = "linux")) {
        return false;
    }
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };
    #[cfg(windows)]
    if !exe
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.eq_ignore_ascii_case("snapvere.exe"))
    {
        return false;
    }
    #[cfg(target_os = "linux")]
    if std::env::var_os("APPIMAGE").is_some()
        || std::env::var_os("APPDIR").is_some()
        || !matches!(
            exe.to_str(),
            Some("/usr/bin/snapvere" | "/usr/bin/snapvere-pro")
        )
    {
        return false;
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    let _ = exe;
    let Ok(resources) = app.path().resource_dir() else {
        return false;
    };
    let marker = resources.join("update-install.marker");
    let Ok(metadata) = fs::symlink_metadata(&marker) else {
        return false;
    };
    metadata.is_file()
        && !metadata.file_type().is_symlink()
        && metadata.len() == 22
        && fs::read(marker).is_ok_and(|bytes| bytes == b"snapvere-installed-v1\n")
}

/// Device discovery is available only in the explicitly enabled native Linux build.
#[tauri::command]
pub async fn list_linux_audio_devices(
    window: tauri::WebviewWindow,
) -> Result<Option<crate::models::LinuxAudioSnapshot>, String> {
    require_window_label(window.label(), &["settings"])?;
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
    require_window_label(window.label(), &["settings"])?;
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

#[cfg(test)]
#[test]
fn native_capabilities_never_advertise_missing_linux_features() {
    let capabilities = platform_capabilities();
    assert_eq!(capabilities.mp4, cfg!(windows));
    assert_eq!(capabilities.microphone, cfg!(windows));
    assert_eq!(capabilities.system_audio, cfg!(windows));
    assert_eq!(capabilities.cursor_in_recordings, cfg!(windows));
    assert_eq!(
        capabilities.linux_audio_picker,
        cfg!(all(target_os = "linux", feature = "linux-native-media"))
    );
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
    require_window_label(window.label(), &["settings"])?;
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
    require_window_label(window.label(), &["settings"])?;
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
    require_window_label(window.label(), &["settings"])?;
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
    let store = app.store("settings.json").map_err(estr)?;
    let get_flag = |key| {
        store
            .get(key)
            .and_then(|value| value.as_bool())
            .unwrap_or(false)
    };
    let record_format = match store
        .get("recordFormat")
        .and_then(|value| value.as_str().map(str::to_owned))
        .as_deref()
    {
        Some("gif") => RecordFormat::Gif,
        _ => RecordFormat::Mp4,
    };
    let record_format = if cfg!(windows) {
        record_format
    } else {
        RecordFormat::Gif
    };
    let supports_audio = cfg!(windows) && matches!(record_format, RecordFormat::Mp4);
    Ok(OverlayRecordingPreferences {
        record_mic: supports_audio && get_flag("recordMic"),
        record_system_audio: supports_audio && get_flag("recordSystemAudio"),
        record_format,
    })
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
    let store = app.store("settings.json").map_err(estr)?;
    if enabled
        && store
            .get("recordFormat")
            .and_then(|v| v.as_str().map(str::to_owned))
            .as_deref()
            == Some("gif")
    {
        return Err("GIF recordings cannot enable audio".into());
    }
    store.set(key, enabled);
    store.save().map_err(estr)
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
        created_at: Utc::now().timestamp_millis(),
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
        created_at: Utc::now().timestamp_millis(),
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
    let thumb = capture::thumbnail(img, 480);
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
        let _ = win.set_ignore_cursor_events(true);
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
        let _ = win.set_ignore_cursor_events(true);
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

fn open_editor_window(app: &AppHandle, file_path: &str) -> Result<(), String> {
    // Newly saved gallery images may not have been listed yet, so their
    // file:// asset URLs would otherwise be blocked in the editor WebView.
    // Permit the exact saved file, never an arbitrary directory.
    let image = Path::new(file_path);
    let (_verified_file, _) = crate::pinned_directory::open_bounded_source(image, u64::MAX)?;
    app.asset_protocol_scope()
        .allow_file(image)
        .map_err(|e| format!("Cannot authorize screenshot for editor: {e}"))?;
    // Putanju proslijedimo base64-encoded u hashu (izbjegava probleme s razmacima/\).
    let enc = base64::engine::general_purpose::STANDARD.encode(file_path);
    let url = format!("index.html#editor?p={enc}");
    if let Some(existing) = app.get_webview_window("editor") {
        let _ = existing.close();
    }
    WebviewWindowBuilder::new(app, "editor", WebviewUrl::App(url.into()))
        .title("Snapvere — Editor")
        .inner_size(1120.0, 760.0)
        .min_inner_size(800.0, 560.0)
        .center()
        .build()
        .map_err(estr)?;
    Ok(())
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
    // Drugi pritisak dok je overlay već gore = odustani. Prije je ponovno hvatao
    // ekran (uključujući sam overlay) — beskorisno i sporo.
    if let Some(win) = app.get_webview_window("overlay") {
        if win.is_visible().unwrap_or(false) {
            let state = app.state::<AppState>();
            let mut frozen = lock(&state.frozen);
            if frozen.recording_start_in_progress() {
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
        let (info, img) = capture::capture_at(cx, cy).map_err(estr)?;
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

/// Binary response format: 8 bytes of little-endian width and height, then
/// exactly width * height * 4 bytes of RGBA pixels. Never transmit file paths.
fn frame_to_rgba_packet(frame: &image::RgbaImage) -> Vec<u8> {
    let raw = frame.as_raw();
    let mut out = Vec::with_capacity(8 + raw.len());
    out.extend_from_slice(&frame.width().to_le_bytes());
    out.extend_from_slice(&frame.height().to_le_bytes());
    out.extend_from_slice(raw);
    out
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
        let state = app.state::<AppState>();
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
        match action {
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
                let shot = save_to_gallery(
                    &app,
                    &state,
                    &cropped,
                    CaptureSource::Region,
                    ImageFormat::Png,
                    100,
                )?;
                open_editor_window(&app, &shot.file_path)?;
                Ok(Some(shot))
            }
        }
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
                (Some(_), None) => capture::capture_monitor(&expected_monitors[0]),
                (None, Some(_)) => capture::capture_all(&expected_monitors),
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

// Bind the renderer's explicit selection to the observed physical geometry.
// The tray has its own primary-display path and never enters this command.
fn valid_fullscreen_selection(
    monitor_id: Option<u32>,
    all_monitor_ids: Option<&[u32]>,
    expected: &[MonitorInfo],
) -> bool {
    if expected.is_empty() || expected.len() > 16 {
        return false;
    }
    match (monitor_id, all_monitor_ids) {
        (Some(id), None) => expected.len() == 1 && expected[0].id == id,
        (None, Some(ids)) => {
            if ids.len() != expected.len() || ids.len() < 2 {
                return false;
            }
            let mut ids = ids.to_vec();
            ids.sort_unstable();
            let mut snapshot: Vec<_> = expected.iter().map(|monitor| monitor.id).collect();
            snapshot.sort_unstable();
            ids == snapshot && !ids.windows(2).any(|pair| pair[0] == pair[1])
        }
        _ => false,
    }
}

#[cfg(test)]
#[test]
fn fullscreen_requires_an_exact_unique_monitor_snapshot() {
    let display = |id| MonitorInfo {
        id,
        name: "Display".into(),
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        scale: 1.0,
        is_primary: id == 1,
    };
    assert!(valid_fullscreen_selection(Some(1), None, &[display(1)]));
    assert!(!valid_fullscreen_selection(Some(1), None, &[display(2)]));
    assert!(!valid_fullscreen_selection(Some(1), None, &[]));
    assert!(valid_fullscreen_selection(
        None,
        Some(&[2, 1]),
        &[display(1), display(2)]
    ));
    assert!(!valid_fullscreen_selection(
        None,
        Some(&[1, 1]),
        &[display(1), display(1)]
    ));
    assert!(!valid_fullscreen_selection(
        None,
        Some(&[1, 2]),
        &[display(1), display(3)]
    ));
    assert!(!valid_fullscreen_selection(None, None, &[display(1)]));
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
                let img = capture::capture_primary().map_err(estr)?;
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

/// Spremi sliku iz editora (base64 PNG s canvasa) u galeriju.
#[tauri::command]
pub fn save_edited_image(
    window: tauri::WebviewWindow,
    app: AppHandle,
    state: State<AppState>,
    base64_png: String,
    format: ImageFormat,
    quality: u8,
) -> Result<Screenshot, String> {
    require_window_label(window.label(), &["overlay", "editor"])?;
    let img = decode_editor_png(&base64_png)?;
    save_to_gallery(&app, &state, &img, CaptureSource::Region, format, quality)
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
) -> Result<bool, String> {
    image_export::validate_export_origin(window.label())?;
    let dialog_guard = image_export::SaveAsGuard::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        // Keeps the global picker slot occupied until this background task exits.
        let _dialog_guard = dialog_guard;
        use tauri_plugin_dialog::DialogExt;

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
        let img = decode_editor_png(&base64_png)?;
        let out = capture::encode(&img, selected_format, quality).map_err(estr)?;

        // A Save As target may be the original or another user's existing file.
        // Publish only a new file, using the same no-clobber primitive as batch export.
        pro_batch::publish_exclusively(&target, |writer| writer.write_all(&out).map_err(estr))?;
        Ok(true)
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
) -> Result<(), String> {
    require_window_label(window.label(), &["overlay", "editor"])?;
    let img = decode_editor_png(&base64_png)?;
    copy_rgba_to_clipboard(&app, &img)
}

/// Clipboard imports are explicitly initiated from Home; malicious or
/// accidental giant clipboard images are rejected before allocating a second
/// RGBA buffer or attempting PNG encoding for the gallery.
fn valid_clipboard_image(width: u32, height: u32, len: usize) -> bool {
    let pixels = u64::from(width) * u64::from(height);
    pixels > 0
        && pixels <= 28_000_000
        && pixels.checked_mul(4).and_then(|n| usize::try_from(n).ok()) == Some(len)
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
        let opts = options.unwrap_or_else(|| record_options(&app));
        let result = start_recording_inner(
            &app,
            region,
            monitor_id,
            opts,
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
    opts: RecordOptions,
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
        opts,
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

/// Clamp before narrowing: a corrupt u64 setting must never wrap to a
/// misleading small frame rate on Windows or Linux.
fn normalize_record_fps(raw: u64) -> u32 {
    raw.clamp(5, u64::from(record::MAX_MP4_FPS)) as u32
}

#[cfg(test)]
#[test]
fn extreme_persisted_fps_never_wraps() {
    assert_eq!(normalize_record_fps(0), 5);
    assert_eq!(normalize_record_fps(24), 24);
    assert_eq!(normalize_record_fps(60), 60);
    assert_eq!(normalize_record_fps(240), 240);
    assert_eq!(normalize_record_fps(480), 480);
    assert_eq!(normalize_record_fps(u64::MAX), 480);
}

/// Opcije snimanja iz Settings store-a; svaka greška → razumni default.
fn record_options(app: &AppHandle) -> RecordOptions {
    let mut o = RecordOptions::default();
    let Ok(store) = app.store("settings.json") else {
        return o;
    };
    if let Some(v) = store.get("recordFps").and_then(|v| v.as_u64()) {
        o.fps = normalize_record_fps(v);
    }
    if let Some(v) = store.get("recordQuality").and_then(|v| v.as_u64()) {
        o.quality = v.clamp(1, 100) as u8;
    }
    if let Some(v) = store.get("recordCursor").and_then(|v| v.as_bool()) {
        o.capture_cursor = v;
    }
    if let Some(v) = store.get("recordMaxSeconds").and_then(|v| v.as_u64()) {
        o.max_seconds = v.min(4 * 3600) as u32;
    }
    if let Some(v) = store.get("recordMic").and_then(|v| v.as_bool()) {
        o.mic = v;
    }
    if let Some(v) = store.get("recordSystemAudio").and_then(|v| v.as_bool()) {
        o.system_audio = v;
    }
    if let Some(v) = store
        .get("recordFormat")
        .and_then(|v| v.as_str().map(str::to_owned))
    {
        o.format = match v.as_str() {
            "gif" => crate::models::RecordFormat::Gif,
            _ => crate::models::RecordFormat::default(),
        };
    }
    if !cfg!(windows) {
        // A Windows-formatted settings.json must not cause Linux tray
        // recording to attempt its unsupported MP4 audio pipeline.
        o.format = RecordFormat::Gif;
    }
    normalize_record_audio_preferences(&mut o);
    o
}

// Persisted audio preferences are MP4-specific. A temporary GIF selection
// must neither silently capture sound nor prevent GIF recording altogether.
fn normalize_record_audio_preferences(options: &mut RecordOptions) {
    if matches!(options.format, RecordFormat::Gif) {
        options.mic = false;
        options.system_audio = false;
    }
}

#[cfg(test)]
#[test]
fn stored_mp4_audio_choices_do_not_break_gif_recording() {
    let mut opts = RecordOptions {
        format: RecordFormat::Gif,
        mic: true,
        system_audio: true,
        ..RecordOptions::default()
    };
    normalize_record_audio_preferences(&mut opts);
    assert!(!opts.mic && !opts.system_audio);
    opts.format = RecordFormat::Mp4;
    opts.mic = true;
    normalize_record_audio_preferences(&mut opts);
    assert!(opts.mic);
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
            let opts = record_options(&app);
            if let Err(e) = start_recording_inner(&app, None, None, opts, None, false) {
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
    win.set_ignore_cursor_events(!interactive).map_err(estr)?;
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
            let _ = win.set_ignore_cursor_events(true);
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

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalleryCursor {
    created_at: i64,
    id: String,
    size_bytes: Option<i64>,
}

impl GalleryCursor {
    fn validated(&self, order: &str) -> Result<(i64, &str), String> {
        if self.id.is_empty() || self.id.len() > 128 {
            return Err("Invalid gallery cursor".into());
        }
        let value = match order {
            "newest" | "oldest" => self.created_at,
            "largest" | "smallest" => self
                .size_bytes
                .filter(|size| *size >= 0)
                .ok_or("Invalid gallery size cursor")?,
            _ => return Err("Invalid gallery order".into()),
        };
        Ok((value, &self.id))
    }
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
) -> Result<String, String> {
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
) -> Result<Option<String>, String> {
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
        crate::streaming::video::open(file, shot.size_bytes)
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
    cloud: Option<bool>,
) -> Result<gallery_helpers::ShareSessionInfo, String> {
    require_window_label(window.label(), &["home"])?;
    let cloud = cloud.unwrap_or(false);
    let epoch = cloud.then(cloud_copy::authority_epoch);
    tauri::async_runtime::spawn_blocking(move || {
        // Hold the local media operation guard, not the database mutex,
        // during the native consent dialog. Bind consent to the same handle.
        let _guard = image_export::SaveAsGuard::acquire()?;
        let state = app.state::<AppState>();
        let shot = lock(&state.db)
            .get(&id)
            .map_err(estr)?
            .ok_or("This capture is no longer in the gallery")?;
        if cloud && shot.size_bytes > 2 * 1024 * 1024 * 1024 {
            return Err("Cloud media size limit".into());
        }
        let path = PathBuf::from(&shot.file_path);
        let source = gallery_helpers::ShareSource::open(&path, shot.size_bytes)?;
        let language = get_app_language(window.clone(), app.clone())?;
        let labels = if cloud {
            crate::tray_locale::cloud_sharing_labels(&language)
        } else {
            crate::tray_locale::sharing_labels(&language)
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
        let info = gallery_helpers::begin_confirmed_share(path, source, epoch)?;
        let integrity = lock(&state.db).check_media_digest(&id, &info.sha256);
        if let Err(error) = integrity {
            gallery_helpers::close_confirmed_share(&info.token);
            return Err(estr(error));
        }
        if let Some(epoch) = epoch {
            cloud_copy::with_authority_epoch(epoch, || Ok(info))
        } else {
            Ok(info)
        }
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
        cloud_copy::with_transfer(&token, || {
            gallery_helpers::read_confirmed_chunk(&token, offset).map(Response::new)
        })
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

/// Query the system Cloud credential provider without revealing a credential.
#[tauri::command]
pub async fn cloud_session_vault_available(window: tauri::WebviewWindow) -> Result<bool, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(crate::credential_vault::cloud_session_available)
        .await
        .map_err(estr)
}

/// Remove only an application-owned Linux Secret Service record.
#[tauri::command]
pub async fn forget_cloud_vault_record(
    window: tauri::WebviewWindow,
    wrapped: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        crate::credential_vault::forget_cloud_session(&wrapped)
    })
    .await
    .map_err(estr)?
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
    if !cfg!(windows) && !(cfg!(target_os = "linux") && scope == "cloud-session") {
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

#[tauri::command]
pub fn add_tag(
    window: tauri::WebviewWindow,
    state: State<AppState>,
    id: String,
    tag: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    lock(&state.db).add_tag(&id, tag.trim()).map_err(estr)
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
) -> Result<crate::models::BatchExportReport, String> {
    require_window_label(window.label(), &["home"])?;
    pro_batch::export(app, window, ids, preset).await
}

/// Otvori glavni prozor / galeriju (tray, hotkey, single-instance).
/// Na zatvaranje (X) prozor se SAMO sakrije (vidi `on_window_event` u lib.rs),
/// pa ga ovdje obično samo prikažemo. Sigurnosna mreža: ako je "home" ipak
/// nestao (npr. stari build koji ga je uništavao na X), ponovo ga kreiramo —
/// galerija se tako UVIJEK može otvoriti.
#[tauri::command]
pub fn show_home(window: tauri::WebviewWindow, app: AppHandle) -> Result<(), String> {
    require_window_label(window.label(), &["home", "settings"])?;
    show_home_native(app)
}

/// Native startup, tray and capture recovery do not originate from a WebView.
pub(crate) fn show_home_native(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("home") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, "home", WebviewUrl::App("index.html".into()))
        .title("Snapvere")
        .inner_size(1120.0, 740.0)
        .min_inner_size(880.0, 560.0)
        .center()
        .build()
        .map_err(estr)?;
    Ok(())
}

/// Otvori Settings prozor (tray i Home ga dijele).
pub fn open_settings(app: &AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("settings") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(
        app,
        "settings",
        WebviewUrl::App("index.html#settings".into()),
    )
    .title("Snapvere — Settings")
    .inner_size(880.0, 680.0)
    .center()
    .build()
    .map_err(estr)?;
    Ok(())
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

/// Authorize only the selected originals and a native-picker copy destination.
#[tauri::command]
pub async fn begin_cloud_copy_session(
    window: tauri::WebviewWindow,
    app: AppHandle,
    ids: Vec<String>,
) -> Result<Option<String>, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || cloud_copy::start(&app, &window, ids))
        .await
        .map_err(estr)?
}

#[tauri::command]
pub async fn begin_cloud_copy_upload(
    window: tauri::WebviewWindow,
    app: AppHandle,
    session: String,
    id: String,
) -> Result<cloud_copy::CloudCopyUpload, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || cloud_copy::upload(&app, &session, &id))
        .await
        .map_err(estr)?
}

#[tauri::command]
pub async fn begin_cloud_copy_download(
    window: tauri::WebviewWindow,
    session: String,
    id: String,
    format: String,
    size: u64,
    sha256: String,
) -> Result<Option<String>, String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        cloud_copy::download(&session, &id, &format, size, &sha256)
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub fn revoke_cloud_copy_authority(window: tauri::WebviewWindow) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    cloud_copy::revoke_all();
    Ok(())
}

#[tauri::command]
pub fn stop_cloud_copy_session(
    window: tauri::WebviewWindow,
    session: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    cloud_copy::stop(&session);
    Ok(())
}

/// Export a selected Cloud original through a native folder picker.
#[tauri::command]
pub async fn begin_cloud_download(
    window: tauri::WebviewWindow,
    app: AppHandle,
    id: String,
    format: String,
    size: u64,
    sha256: String,
) -> Result<Option<String>, String> {
    require_window_label(window.label(), &["home"])?;
    crate::update_download::cloud_name(&id, &format, size, &sha256)?;
    let epoch = cloud_copy::authority_epoch();
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let _guard = image_export::SaveAsGuard::acquire()?;
        let selected = app
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Snapvere Cloud")
            .blocking_pick_folder();
        let Some(selected) = selected else {
            return Ok(None);
        };
        let folder = selected.into_path().map_err(estr)?;
        let pinned = crate::pinned_directory::PinnedDirectory::open(&folder)?;
        cloud_copy::with_authority_epoch(epoch, || {
            crate::update_download::cloud_begin(pinned, &id, &format, size, &sha256).map(Some)
        })
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub async fn write_cloud_download(
    window: tauri::WebviewWindow,
    token: String,
    offset: u64,
    block: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        cloud_copy::with_transfer(&token, || {
            crate::update_download::cloud_write(&token, offset, &block)
        })
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub async fn finish_cloud_download(
    window: tauri::WebviewWindow,
    token: String,
) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    tauri::async_runtime::spawn_blocking(move || {
        cloud_copy::with_transfer(&token, || crate::update_download::cloud_finish(&token))
    })
    .await
    .map_err(estr)?
}

#[tauri::command]
pub fn abort_cloud_download(window: tauri::WebviewWindow, token: String) -> Result<(), String> {
    require_window_label(window.label(), &["home"])?;
    crate::update_download::cloud_abort(&token)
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
    require_window_label(window.label(), &["settings"])?;
    if !installed_update_eligible(&app) {
        return Err("Installed update package unavailable".into());
    }
    let installer =
        crate::update_download::validate_catalog(&catalog, &version, &name, size, &sha256)?;
    tauri::async_runtime::spawn_blocking(move || {
        if installer {
            #[cfg(windows)]
            return crate::update_download::begin_installer(
                &app.path().app_data_dir().map_err(estr)?,
                &version,
                size,
                &sha256,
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
        crate::update_download::begin(&path, &name, size, &sha256).map(Some)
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
    require_window_label(window.label(), &["settings"])?;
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
    require_window_label(window.label(), &["settings"])?;
    tauri::async_runtime::spawn_blocking(move || crate::update_download::finish(&token))
        .await
        .map_err(estr)?
}

#[tauri::command]
pub fn abort_update_download(window: tauri::WebviewWindow, token: String) -> Result<(), String> {
    require_window_label(window.label(), &["settings"])?;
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
    require_window_label(window.label(), &["settings"])?;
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
                    && !["overlay", "editor"].iter().any(|label| {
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
    require_window_label(window.label(), &["settings"])?;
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
mod frozen_capture_transport_tests {
    use super::frame_to_rgba_packet;
    use image::{Rgba, RgbaImage};

    #[test]
    fn rgba_packet_keeps_dimensions_and_pixel_colors() {
        let mut image = RgbaImage::new(2, 1);
        image.put_pixel(0, 0, Rgba([9, 191, 217, 255]));
        image.put_pixel(1, 0, Rgba([232, 42, 87, 255]));
        let packet = frame_to_rgba_packet(&image);
        assert_eq!(&packet[..4], &2u32.to_le_bytes());
        assert_eq!(&packet[4..8], &1u32.to_le_bytes());
        assert_eq!(&packet[8..], &[9, 191, 217, 255, 232, 42, 87, 255]);
        assert_eq!(packet.len(), 8 + 2 * 4);
    }

    #[test]
    fn rgba_packet_empty_image_has_only_header() {
        let packet = frame_to_rgba_packet(&RgbaImage::new(0, 0));
        assert_eq!(packet, vec![0u8; 8]);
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

#[cfg(test)]
mod browser_clipboard_import_tests {
    use super::valid_clipboard_image;

    #[test]
    fn permits_normal_screenshots_and_bounded_browser_pages() {
        assert!(valid_clipboard_image(1920, 1080, 1920 * 1080 * 4));
        assert!(valid_clipboard_image(3000, 9000, 3000 * 9000 * 4));
    }

    #[test]
    fn rejects_empty_corrupted_and_potentially_exhaustive_rgba() {
        assert!(!valid_clipboard_image(0, 600, 0));
        assert!(!valid_clipboard_image(100, 100, 4));
        assert!(!valid_clipboard_image(100, 100, 100 * 100 * 3));
        assert!(!valid_clipboard_image(5000, 10000, 5000 * 10000 * 4));
        assert!(!valid_clipboard_image(u32::MAX, u32::MAX, usize::MAX));
    }
}
