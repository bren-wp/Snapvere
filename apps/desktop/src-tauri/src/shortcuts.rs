// Snapvere by Brendigo
//! Globalni hotkeys (registracija + rebind).
//!
//! Dvije akcije: snimka zaslona i snimanje ekrana. Plugin nema "ukloni jedan
//! shortcut" koji bi bio siguran uz rebind, pa pri svakoj promjeni odjednom
//! ponovno registriramo oba — stanje držimo ovdje.
//!
//! NAPOMENA o "Fn+…": Fn je hardverski modifikator na samoj tipkovnici. Windows
//! nikad ne vidi "Fn+R" — vidi samo tipku koju kombinacija proizvede (npr. Fn+P
//! šalje PrintScreen). Zato se hotkey za snimanje veže na pravu kombinaciju
//! (default Ctrl+Shift+R) koja se u Settingsima može promijeniti.

use std::sync::Mutex;

use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::commands::{self, CaptureMode};
use crate::logging::log;

/// Preferirani hotkeyi za capture regije, redom. PrintScreen često zauzme Windows
/// Snipping Tool ili drugi screenshot alat — tada padamo na prvi slobodni fallback.
pub const DEFAULT_HOTKEYS: &[&str] = &[
    "PrintScreen",
    "CmdOrCtrl+Shift+1",
    "CmdOrCtrl+Shift+S",
    "Alt+Shift+S",
];

/// Preferirani hotkeyi za snimanje ekrana. `CmdOrCtrl+Shift+5` je namjerno u listi —
/// isti prst-memory kao macOS Cmd+Shift+5.
pub const DEFAULT_RECORD_HOTKEYS: &[&str] = &[
    "CmdOrCtrl+Shift+R",
    "CmdOrCtrl+Shift+5",
    "Alt+Shift+R",
    "CmdOrCtrl+Alt+R",
];

/// Trenutno aktivni akceleratori (capture, record). `None` = nijedan nije prošao.
static ACTIVE: Mutex<(Option<String>, Option<String>)> = Mutex::new((None, None));

/// Hotkey koji je korisnik spremio u Settings (store `settings.json`), ako postoji i
/// ako ga sustav dopušta. Bez ovoga bi se svaki restart vratio na default kombinaciju.
fn stored_hotkey(app: &AppHandle, key: &str) -> Option<String> {
    use tauri_plugin_store::StoreExt;
    let store = app.store("settings.json").ok()?;
    let accel = store.get(key)?.as_str()?.trim().to_string();
    if accel.is_empty() {
        return None;
    }
    if is_free(app, &accel) {
        Some(accel)
    } else {
        log(&format!(
            "hotkey '{accel}' iz postavki nije dostupan — koristim default"
        ));
        None
    }
}

/// Registriraj korisnikove hotkeye iz postavki, a ako ih nema (ili su zauzeti) prve
/// slobodne defaulte. Vraća (capture, record) za log.
pub fn register_defaults(app: &AppHandle) -> (Option<String>, Option<String>) {
    let capture = stored_hotkey(app, "hotkey").or_else(|| {
        DEFAULT_HOTKEYS
            .iter()
            .find(|hk| is_free(app, hk))
            .map(|s| s.to_string())
    });
    let record = stored_hotkey(app, "recordHotkey")
        .filter(|hk| validate_pair(capture.as_deref(), Some(hk.as_str())).is_ok())
        .or_else(|| {
            DEFAULT_RECORD_HOTKEYS
                .iter()
                .find(|hk| {
                    validate_pair(capture.as_deref(), Some(**hk)).is_ok() && is_free(app, hk)
                })
                .map(|s| s.to_string())
        });

    if let Err(e) = apply(app, capture, record) {
        log(&format!("hotkeys: {e}"));
    }
    // Never show a guessed PrintScreen binding if Windows reserved it or
    // registration failed between the availability probe and final bind.
    current()
}

/// Probna registracija: je li kombinacija slobodna u sustavu.
fn is_free(app: &AppHandle, accel: &str) -> bool {
    let gs = app.global_shortcut();
    match gs.register(accel) {
        Ok(()) => {
            let _ = gs.unregister(accel);
            true
        }
        Err(_) => false,
    }
}

/// Only one registration sequence may touch the shared global shortcut registry.
/// Updates arrive from two different Settings controls and must be serialized.
static REBIND: Mutex<()> = Mutex::new(());

/// Reject callbacks from a partial registration, an uncommitted rebind or
/// a failed cleanup. Never wait for REBIND on the native event thread.
fn confirmed_binding(
    registry: &Mutex<()>,
    active: &Mutex<Bindings>,
    capture: bool,
    expected: &str,
) -> bool {
    let Ok(_guard) = registry.try_lock() else {
        return false;
    };
    let Ok(pair) = active.lock() else {
        return false;
    };
    let binding = if capture { &pair.0 } else { &pair.1 };
    binding.as_deref() == Some(expected)
}

/// Register both handlers, or return the first error without claiming success.
fn register_pair(
    app: &AppHandle,
    capture: Option<&str>,
    record: Option<&str>,
) -> Result<(), String> {
    let gs = app.global_shortcut();
    if let Some(accel) = capture {
        let expected = accel.to_owned();
        gs.on_shortcut(accel, move |app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed
                && confirmed_binding(&REBIND, &ACTIVE, true, &expected)
            {
                commands::dispatch_region_capture(app, CaptureMode::Shot);
            }
        })
        .map_err(|e| format!("capture '{accel}': {e}"))?;
    }
    if let Some(accel) = record {
        let expected = accel.to_owned();
        gs.on_shortcut(accel, move |app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed
                && confirmed_binding(&REBIND, &ACTIVE, false, &expected)
            {
                commands::dispatch_quick_record(app);
            }
        })
        .map_err(|e| format!("record '{accel}': {e}"))?;
    }
    Ok(())
}

/// Use the same parser and native identity as the registration plugin. Reject
/// malformed or equivalent bindings before unregistering the working shortcuts.
fn validate_pair(capture: Option<&str>, record: Option<&str>) -> Result<(), String> {
    let parse = |value: &str| {
        value
            .parse::<Shortcut>()
            .map_err(|error| format!("Invalid shortcut '{value}': {error}"))
    };
    let capture = capture.map(parse).transpose()?;
    let record = record.map(parse).transpose()?;
    if let (Some(a), Some(b)) = (capture, record) {
        if a.id() == b.id() {
            return Err("Capture and recording cannot share the same hotkey".into());
        }
    }
    Ok(())
}

type Bindings = (Option<String>, Option<String>);

/// Only a confirmed registry operation may publish an active pair.
fn publish_active(pair: Bindings) {
    if let Ok(mut active) = ACTIVE.lock() {
        *active = pair;
    }
}

/// Clear a partial registration before restoring the last known pair.
/// Never claim restoration if cleanup or native registration fails.
fn restore_pair(
    previous: &Bindings,
    mut clear: impl FnMut() -> Result<(), String>,
    mut register: impl FnMut(Option<&str>, Option<&str>) -> Result<(), String>,
) -> Result<(), String> {
    clear().map_err(|error| format!("Could not clear partial shortcuts: {error}"))?;
    if let Err(error) = register(previous.0.as_deref(), previous.1.as_deref()) {
        return match clear() {
            Ok(()) => Err(error),
            Err(cleanup) => Err(format!("{error}. Cleanup failed: {cleanup}")),
        };
    }
    Ok(())
}

/// Run with REBIND locked. A failed registration restores the previously
/// working bindings instead of leaving the user without any global hotkeys.
fn apply_unlocked(
    app: &AppHandle,
    capture: Option<String>,
    record: Option<String>,
) -> Result<(), String> {
    let capture = capture.filter(|v| !v.trim().is_empty());
    let record = record.filter(|v| !v.trim().is_empty());
    validate_pair(capture.as_deref(), record.as_deref())?;
    let previous = current();
    let gs = app.global_shortcut();
    let clear = || gs.unregister_all().map_err(|error| error.to_string());
    if let Err(error) = clear() {
        publish_active((None, None));
        return Err(format!("Could not clear old shortcuts: {error}"));
    }

    match register_pair(app, capture.as_deref(), record.as_deref()) {
        Ok(()) => {
            publish_active((capture, record));
            Ok(())
        }
        Err(error) => {
            match restore_pair(&previous, clear, |capture, record| {
                register_pair(app, capture, record)
            }) {
                Ok(()) => {
                    publish_active(previous);
                    Err(format!("{error}. Previous shortcuts restored."))
                }
                Err(rollback) => {
                    publish_active((None, None));
                    Err(format!(
                        "{error}. Previous shortcuts could not be restored: {rollback}"
                    ))
                }
            }
        }
    }
}

/// (Re)register both shortcuts, preserving the previous set on failure.
pub fn apply(
    app: &AppHandle,
    capture: Option<String>,
    record: Option<String>,
) -> Result<(), String> {
    let _guard = REBIND
        .lock()
        .map_err(|_| "Shortcut registry is unavailable".to_string())?;
    apply_unlocked(app, capture, record)
}

fn current() -> (Option<String>, Option<String>) {
    ACTIVE.lock().map(|g| g.clone()).unwrap_or((None, None))
}

// Run while REBIND is held: if persistence fails, restore the previous native pair.
fn persist_home_binding(
    app: &AppHandle,
    key: &str,
    accelerator: &str,
    previous: (Option<String>, Option<String>),
) -> Result<(), String> {
    use tauri_plugin_store::StoreExt;
    let result = (|| {
        let store = app
            .store("settings.json")
            .map_err(|error| error.to_string())?;
        let saved = store.get(key);
        store.set(key, accelerator);
        if let Err(error) = store.save() {
            if let Some(value) = saved {
                store.set(key, value);
            } else {
                store.delete(key);
            }
            return Err(error.to_string());
        }
        Ok(())
    })();
    if let Err(error) = result {
        // Do not reapply the unsaved new pair if restoring the old pair fails.
        let gs = app.global_shortcut();
        match restore_pair(
            &previous,
            || gs.unregister_all().map_err(|err| err.to_string()),
            |capture, record| register_pair(app, capture, record),
        ) {
            Ok(()) => {
                publish_active(previous);
                return Err(error);
            }
            Err(rollback) => {
                publish_active((None, None));
                return Err(format!(
                    "{error}. Previous shortcuts could not be restored: {rollback}"
                ));
            }
        }
    }
    Ok(())
}

/// Update screenshot hotkey without racing a recording hotkey update.
#[tauri::command]
pub fn update_hotkey(
    window: tauri::WebviewWindow,
    app: AppHandle,
    accelerator: String,
) -> Result<(), String> {
    commands::require_window_label(window.label(), &["home", "settings"])?;
    if accelerator.trim().is_empty() {
        return Err("Capture hotkey cannot be empty".into());
    }
    let _guard = REBIND
        .lock()
        .map_err(|_| "Shortcut registry is unavailable".to_string())?;
    let previous = current();
    apply_unlocked(&app, Some(accelerator.clone()), previous.1.clone())?;
    if window.label() == "home" {
        persist_home_binding(&app, "hotkey", &accelerator, previous)?;
    }
    Ok(())
}

/// Update recording hotkey without racing a screenshot hotkey update.
#[tauri::command]
pub fn update_record_hotkey(
    window: tauri::WebviewWindow,
    app: AppHandle,
    accelerator: String,
) -> Result<(), String> {
    commands::require_window_label(window.label(), &["home", "settings"])?;
    if accelerator.trim().is_empty() {
        return Err("Recording hotkey cannot be empty".into());
    }
    let _guard = REBIND
        .lock()
        .map_err(|_| "Shortcut registry is unavailable".to_string())?;
    let previous = current();
    apply_unlocked(&app, previous.0.clone(), Some(accelerator.clone()))?;
    if window.label() == "home" {
        persist_home_binding(&app, "recordHotkey", &accelerator, previous)?;
    }
    Ok(())
}

#[cfg(test)]
mod shortcut_validation_tests {
    use super::{confirmed_binding, restore_pair, validate_pair, DEFAULT_HOTKEYS};
    use std::sync::Mutex;

    #[test]
    fn callbacks_ignore_pending_rebind_and_stale_bindings() {
        let registry = Mutex::new(());
        let active = Mutex::new((Some("PrintScreen".into()), Some("Ctrl+Shift+R".into())));
        assert!(confirmed_binding(&registry, &active, true, "PrintScreen"));
        assert!(confirmed_binding(&registry, &active, false, "Ctrl+Shift+R"));
        assert!(!confirmed_binding(&registry, &active, false, "PrintScreen"));
        let pending = registry.lock().unwrap();
        assert!(!confirmed_binding(&registry, &active, true, "PrintScreen"));
        *active.lock().unwrap() = (Some("Ctrl+F9".into()), None);
        assert!(!confirmed_binding(&registry, &active, true, "Ctrl+F9"));
        drop(pending);
        assert!(!confirmed_binding(&registry, &active, true, "PrintScreen"));
        assert!(confirmed_binding(&registry, &active, true, "Ctrl+F9"));
        assert!(!confirmed_binding(
            &registry,
            &active,
            false,
            "Ctrl+Shift+R"
        ));
        *active.lock().unwrap() = (None, None);
        assert!(!confirmed_binding(&registry, &active, true, "Ctrl+F9"));
    }

    #[test]
    fn rollback_restores_exact_previous_pair_after_cleanup() {
        let previous = (Some("PrintScreen".into()), Some("Ctrl+Shift+R".into()));
        let calls = std::cell::RefCell::new(Vec::new());
        restore_pair(
            &previous,
            || {
                calls.borrow_mut().push("clear");
                Ok(())
            },
            |capture, record| {
                assert_eq!(capture, Some("PrintScreen"));
                assert_eq!(record, Some("Ctrl+Shift+R"));
                calls.borrow_mut().push("register");
                Ok(())
            },
        )
        .unwrap();
        assert_eq!(*calls.borrow(), ["clear", "register"]);
    }

    #[test]
    fn rollback_never_claims_success_after_failed_cleanup() {
        let previous = (Some("PrintScreen".into()), None);
        let error = restore_pair(
            &previous,
            || Err("registry busy".into()),
            |_, _| panic!("registration must not run after failed cleanup"),
        )
        .unwrap_err();
        assert!(error.contains("registry busy"));
    }

    #[test]
    fn failed_restore_reports_failed_final_cleanup() {
        let previous = (Some("PrintScreen".into()), None);
        let mut clears = 0;
        let error = restore_pair(
            &previous,
            || {
                clears += 1;
                if clears == 1 {
                    Ok(())
                } else {
                    Err("cleanup failed".into())
                }
            },
            |_, _| Err("binding reserved".into()),
        )
        .unwrap_err();
        assert_eq!(clears, 2);
        assert!(error.contains("binding reserved"));
        assert!(error.contains("cleanup failed"));
    }

    #[test]
    fn print_screen_is_first_choice_for_screenshot_shortcut() {
        assert_eq!(DEFAULT_HOTKEYS.first().copied(), Some("PrintScreen"));
        assert!(
            DEFAULT_HOTKEYS.len() >= 2,
            "Windows may reserve PrintScreen"
        );
        assert!(DEFAULT_HOTKEYS
            .iter()
            .skip(1)
            .all(|key| *key != "PrintScreen"));
    }

    #[test]
    fn independent_capture_and_record_keys_are_allowed() {
        assert!(validate_pair(Some("PrintScreen"), Some("Ctrl+Shift+R")).is_ok());
    }

    #[test]
    fn the_same_shortcut_cannot_be_assigned_twice() {
        assert!(validate_pair(Some("Ctrl+Shift+R"), Some("ctrl+shift+r")).is_err());
    }

    #[test]
    fn native_aliases_and_modifier_order_cannot_bypass_duplicate_validation() {
        assert!(validate_pair(Some("Ctrl+Shift+R"), Some("Shift+Control+R")).is_err());
        #[cfg(not(target_os = "macos"))]
        assert!(validate_pair(Some("CmdOrCtrl+Shift+R"), Some("Ctrl+Shift+R")).is_err());
    }

    #[test]
    fn invalid_single_shortcut_is_rejected_before_registration() {
        assert!(validate_pair(Some("Ctrl+NotARealKey"), None).is_err());
        assert!(validate_pair(None, Some("Ctrl+Shift")).is_err());
        assert!(validate_pair(None, None).is_ok());
    }

    #[test]
    fn absent_shortcut_does_not_conflict_with_registered_shortcut() {
        assert!(validate_pair(None, Some("Ctrl+Shift+R")).is_ok());
    }
}

/// Frontend command: trenutno aktivni hotkeyi (Settings ih prikazuje kao stvarno stanje).
#[tauri::command]
pub fn active_hotkeys(
    window: tauri::WebviewWindow,
) -> Result<(Option<String>, Option<String>), String> {
    commands::require_window_label(window.label(), &["home", "settings"])?;
    let _guard = REBIND
        .try_lock()
        .map_err(|_| "Shortcut registry is changing or unavailable".to_string())?;
    Ok(current())
}
