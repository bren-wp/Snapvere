//! Snapvere by Brendigo — persisted recording preference normalization.

use crate::models::{RecordFormat, RecordOptions};
use crate::record;
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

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
pub(super) fn record_options(app: &AppHandle) -> RecordOptions {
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
