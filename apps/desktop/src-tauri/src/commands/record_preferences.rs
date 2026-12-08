//! Snapvere by Brendigo — persisted recording preference normalization.

use crate::models::{RecordFormat, RecordOptions};
use crate::record;
use tauri::AppHandle;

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

/// Preserve the user's explicit duration, including zero (manual stop).
/// Clamp only at the existing RecordOptions u32 representation boundary.
fn normalize_record_duration(raw: u64) -> u32 {
    u32::try_from(raw).unwrap_or(u32::MAX)
}

#[cfg(test)]
#[test]
fn persisted_duration_preserves_long_recordings_and_manual_stop() {
    for seconds in [0_u32, 2, 30, 1800, 7200, 8 * 3600, 24 * 3600, u32::MAX] {
        assert_eq!(normalize_record_duration(u64::from(seconds)), seconds);
    }
    assert_eq!(normalize_record_duration(u64::MAX), u32::MAX);
}

/// Share the persisted format policy across the tray and overlay IPC.
/// Linux must never inherit unsupported MP4 preferences from Windows.
pub(super) fn normalize_record_format(raw: Option<&str>) -> RecordFormat {
    if cfg!(windows) && raw != Some("gif") {
        RecordFormat::Mp4
    } else {
        RecordFormat::Gif
    }
}

pub(super) fn record_audio_allowed(format: RecordFormat) -> bool {
    cfg!(windows) && matches!(format, RecordFormat::Mp4)
}

#[cfg(test)]
#[test]
fn persisted_format_and_audio_follow_the_native_platform() {
    for raw in [None, Some("mp4"), Some("unknown"), Some("")] {
        let format = normalize_record_format(raw);
        assert!(matches!(format, RecordFormat::Mp4) == cfg!(windows));
        assert_eq!(record_audio_allowed(format), cfg!(windows));
    }
    assert!(matches!(
        normalize_record_format(Some("gif")),
        RecordFormat::Gif
    ));
    assert!(!record_audio_allowed(RecordFormat::Gif));
    assert_eq!(record_audio_allowed(RecordFormat::Mp4), cfg!(windows));
}

/// Read one committed snapshot. Corrupt persistence must not start a recording
/// with silently substituted audio or format preferences.
pub(super) fn session_configuration(
    app: &AppHandle,
    options: Option<RecordOptions>,
) -> Result<record::SessionConfiguration, String> {
    let _preferences_guard = super::lock(&super::RECORD_PREFERENCES_LOCK);
    let store = super::recording_preference_snapshot(app)?;
    Ok(record::SessionConfiguration {
        options: options.unwrap_or_else(|| options_from_snapshot(&store)),
        destination: super::recording_destination(app, &store)?,
        audio_gains: audio_gains_from_snapshot(&store),
    })
}

fn audio_gains_from_snapshot(store: &serde_json::Map<String, serde_json::Value>) -> [u32; 2] {
    ["proMicGain", "proSystemGain"].map(|key| match store.get(key).and_then(|v| v.as_u64()) {
        Some(value @ 0..=200) => value as u32,
        _ => 100,
    })
}

fn options_from_snapshot(store: &serde_json::Map<String, serde_json::Value>) -> RecordOptions {
    let mut o = RecordOptions::default();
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
        o.max_seconds = normalize_record_duration(v);
    }
    if let Some(v) = store.get("recordMic").and_then(|v| v.as_bool()) {
        o.mic = v;
    }
    if let Some(v) = store.get("recordSystemAudio").and_then(|v| v.as_bool()) {
        o.system_audio = v;
    }
    let stored_format = store.get("recordFormat");
    o.format = normalize_record_format(stored_format.and_then(|v| v.as_str()));
    normalize_record_audio_preferences(&mut o);
    o
}

#[cfg(test)]
#[test]
fn session_snapshot_keeps_options_and_gains_from_the_same_revision() {
    let mut saved = serde_json::json!({
        "recordFormat": "gif",
        "recordFps": 24,
        "recordQuality": 80,
        "proMicGain": 0,
        "proSystemGain": 200
    });
    let old = saved.as_object().unwrap().clone();
    saved["recordFps"] = serde_json::json!(50);
    saved["proMicGain"] = serde_json::json!(100);
    saved["proSystemGain"] = serde_json::json!(201);
    assert_eq!(options_from_snapshot(&old).fps, 24);
    assert_eq!(audio_gains_from_snapshot(&old), [0, 200]);
    let new = saved.as_object().unwrap();
    assert_eq!(options_from_snapshot(new).fps, 50);
    assert_eq!(audio_gains_from_snapshot(new), [100, 100]);
}

// Persisted audio preferences are MP4-specific. A temporary GIF selection
// must neither silently capture sound nor prevent GIF recording altogether.
fn normalize_record_audio_preferences(options: &mut RecordOptions) {
    if !record_audio_allowed(options.format) {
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
    assert_eq!(opts.mic, cfg!(windows));
}
