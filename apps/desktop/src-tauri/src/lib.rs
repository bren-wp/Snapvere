//! Snapvere by Brendigo — Tauri 2 desktop core.
//! Initializes the native capture services, notification-area icon and command boundary.

#[cfg(not(any(windows, target_os = "linux")))]
compile_error!("Snapvere supports Windows and Linux only.");

pub mod backup_manifest;
pub mod backup_stream;
mod capture;
mod clock;
mod commands;
mod credential_vault;
mod db;
mod gallery_delete;
mod logging;
mod media_journal;
mod media_source;
mod models;
mod native_consent;
mod pinned_directory;
mod record;
mod recovery_lock;
mod shortcuts;
mod shutdown;
mod startup;
mod state;
mod streaming;
mod tray;
mod tray_locale;
mod update_download;

use tauri::Manager;

use db::Db;
use logging::log;
use state::AppState;

pub fn run() {
    // Panic hook prije svega ostalog — inače prvi panic prođe bez traga.
    logging::install_panic_hook();

    // Neki WebView2/GPU driveri ruše borderless overlay webview (exit 0xC..., "Edge se pojavi").
    // Isključi GPU akceleraciju u WebView2 → stabilno na svim mašinama.
    // Diagnostic flags may expose WebView2's remote debugger. Only use them in
    // debug builds; production captures must never inherit such endpoints.
    #[cfg(windows)]
    let webview_args = if cfg!(debug_assertions) {
        match std::env::var("SNAPVERE_WEBVIEW_ARGS") {
            Ok(extra) if !extra.trim().is_empty() => format!("--disable-gpu {}", extra.trim()),
            _ => "--disable-gpu".to_owned(),
        }
    } else {
        "--disable-gpu".to_owned()
    };
    #[cfg(windows)]
    std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", webview_args);

    let app = tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("snapvere-media", |ctx, request, responder| {
            let home = ctx.webview_label() == "home";
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(streaming::video::respond(home, &request));
            });
        })
        // Keep login startup silent even if an instance is already running.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if startup::is_background_start(args) {
                log("Single-instance background launch ignored");
                return;
            }
            // Single-instance delivery can run on a D-Bus/runtime worker.
            // Window creation and monitor/focus operations belong to the UI thread.
            let handle = app.clone();
            if let Err(error) = app.run_on_main_thread(move || {
                match commands::show_home_native(handle) {
                    Ok(()) => log("Single-instance activation completed"),
                    Err(error) => log(&format!("Single-instance activation failed: {error}")),
                }
            }) {
                log(&format!("Single-instance activation dispatch failed: {error}"));
            }
        }))
        // ── ostali plugini ───────────────────────────────────────
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .args([startup::BACKGROUND_START_ARG])
                .build(),
        )
        // ── setup: log, baza, tray, hotkeyi ──────────────────────
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            logging::init(&data_dir);

            // Acquire before opening SQLite or running any migration/recovery.
            let recovery_lock = match recovery_lock::RecoveryLock::acquire(&data_dir) {
                Ok(guard) => guard,
                Err(error) => {
                    let warning =
                        format!("Snapvere cannot acquire exclusive gallery access: {error}");
                    log(&warning);
                    #[cfg(windows)]
                    show_database_error(&warning);
                    return Err(warning.into());
                }
            };

            // Never silently replace a persistent gallery with a volatile DB:
            // it could make recordings and tags appear saved until next launch.
            let db_path = data_dir.join("snapvere.db");
            let db = match Db::open(&db_path) {
                Ok(db) => db,
                Err(e) => {
                    let warning = format!(
                        "SNAPVERE cannot open its local gallery database:\n{}\n\nError: {e}\n\nYour existing database and captures were not deleted. The application will not start with a temporary replacement. Close other Snapvere processes, check folder permissions and storage, or restore a trusted backup before restarting.",
                        db_path.display()
                    );
                    log(&warning);
                    #[cfg(windows)]
                    show_database_error(&warning);
                    return Err(e.to_string().into());
                }
            };
            commands::initialize_recording_preferences(app.handle(), &db)?;
            if let Err(error) = commands::apply_startup_recording_profile(&db) {
                // Invalid or future profiles must never overwrite active preferences.
                log(&format!("Startup recording profile not applied: {error}"));
            }
            app.manage(AppState::new(db, recovery_lock));
            // A resident process must have a working tray icon before startup is enabled.
            tray::build_tray(app.handle()).map_err(|error| {
                log(&format!("tray initialization failed: {error}"));
                error
            })?;
            // Existing explicit startup opt-outs remain authoritative.
            startup::sync_autostart(app.handle());

            let (capture_hk, record_hk) = shortcuts::register_defaults(app.handle());
            log(&format!(
                "hotkeyi — capture: {}, snimanje: {}",
                capture_hk.as_deref().unwrap_or("<nijedan slobodan>"),
                record_hk.as_deref().unwrap_or("<nijedan slobodan>")
            ));

            // Pred-kreiraj (skrivene) overlay, HUD i sloj za crtanje da capture i
            // snimanje budu instant — stvaranje WebView2 prozora traje ~0.5 s po komadu.
            if let Err(e) = commands::ensure_overlay(app.handle()) {
                log(&format!("pred-kreiranje overlaya: {e}"));
            }
            match commands::ensure_rec_windows(app.handle()) {
                Ok(()) => log("Recording overlay input shapes initialized"),
                Err(error) => log(&format!("pred-kreiranje prozora snimanja: {error}")),
            }
            record::warm_up();

            // Manual .exe launch opens Snapvere. When Windows starts Snapvere
            // at login it remains in the tray; its registered global
            // PrintScreen shortcut opens the native capture overlay on demand.
            if !startup::is_background_start(std::env::args().skip(1)) {
                if let Err(error) = commands::show_home_native(app.handle().clone()) {
                    log(&format!("cannot show Snapvere on launch: {error}"));
                    return Err(error.into());
                }
            }

            Ok(())
        })
        // ── komande dostupne frontendu ───────────────────────────
        .invoke_handler(tauri::generate_handler![
            commands::get_app_language,
            commands::get_platform_capabilities,
            commands::list_linux_audio_devices,
            commands::select_linux_audio_devices,
            commands::set_app_language,
            commands::get_media_name_template,
            commands::set_media_name_template,
            commands::get_capture_preferences,
            commands::get_capture_recording_settings,
            commands::take_settings_request,
            commands::open_gallery_editor,
            commands::current_editor_request,
            commands::close_editor_session,
            commands::get_startup_preference,
            commands::set_startup_preference,
            commands::open_settings_resource,
            commands::set_capture_recording_setting,
            commands::choose_capture_destination,
            commands::get_recording_profiles,
            commands::set_startup_recording_profile,
            commands::save_recording_profile_slot,
            commands::rename_recording_profile_slot,
            commands::duplicate_recording_profile_slot,
            commands::apply_recording_profile,
            commands::apply_saved_recording_profile,
            commands::set_recording_profile_destination,
            commands::get_capture_destination,
            commands::get_screenshot_cursor,
            commands::set_screenshot_cursor,
            commands::get_overlay_recording_preferences,
            commands::set_overlay_audio_preference,
            commands::list_monitors,
            commands::begin_region_capture,
            commands::reveal_overlay,
            commands::get_frozen_frame,
            commands::get_frozen_rgba,
            commands::finish_region_capture,
            commands::cancel_capture,
            commands::capture_fullscreen,
            commands::capture_desktop_region,
            commands::list_capture_windows,
            commands::capture_window,
            commands::store_editor_project,
            commands::load_editor_project,
            commands::export_editor_project,
            commands::import_editor_project,
            commands::save_edited_image,
            commands::save_image_as,
            commands::copy_base64_to_clipboard,
            commands::import_clipboard_image,
            commands::import_local_image,
            commands::drag_gallery_media,
            commands::start_recording,
            commands::stop_recording,
            commands::cancel_recording,
            commands::pause_recording,
            commands::recording_status,
            commands::set_draw_interactive,
            commands::set_blur_regions,
            commands::close_rec_hud,
            commands::set_rec_hud_expanded,
            commands::rec_frame_rect,
            commands::get_crop_preview,
            commands::get_crop_preview_packet,
            commands::acknowledge_crop_preview,
            commands::resume_crop_preview,
            commands::load_smart_collections,
            commands::save_smart_collection,
            commands::remove_smart_collection,
            commands::list_manual_collections,
            commands::create_manual_collection,
            commands::remove_manual_collection,
            commands::change_manual_collection_members,
            commands::get_gallery_revision,
            commands::list_screenshots,
            commands::search_screenshots,
            commands::recover_gallery_preview,
            commands::rename_gallery_media,
            commands::move_gallery_media,
            commands::verify_gallery_media,
            commands::ocr_available,
            commands::ocr_models,
            commands::export_ocr_text,
            commands::recognize_gallery_ocr,
            commands::read_gallery_ocr,
            commands::clear_gallery_ocr,
            commands::copy_ocr_text,
            commands::index_media_library,
            commands::find_exact_media_duplicates,
            commands::find_similar_media,
            commands::duplicate_gallery_media,
            commands::join_scroll_captures,
            commands::duplicate_gallery_batch,
            commands::move_gallery_batch,
            commands::delete_gallery_batch,
            commands::cancel_gallery_batch,
            commands::list_file_batch_history,
            commands::skip_pending_file_batch,
            commands::delete_screenshot,
            commands::restore_latest_quarantined_capture,
            commands::list_move_recovery,
            commands::export_move_recovery,
            commands::set_media_favorite,
            commands::change_batch_media_tag,
            commands::open_media,
            commands::reveal_media,
            commands::copy_media_image,
            commands::copy_media_path,
            commands::trim_gallery_gif,
            commands::store_video_review,
            commands::load_video_review,
            commands::edit_video_timeline,
            commands::open_video_stream,
            commands::close_video_stream,
            commands::read_buffered_video,
            commands::begin_share_media,
            commands::read_share_chunk,
            commands::close_share_media,
            commands::protect_vault_passphrase,
            commands::unprotect_vault_passphrase,
            commands::pro_export_batch,
            commands::log_file_path,
            commands::open_capture_folder,
            commands::open_data_folder,
            commands::check_linux_full_update,
            commands::begin_update_download,
            commands::write_update_download,
            commands::finish_update_download,
            commands::abort_update_download,
            commands::install_update,
            shortcuts::update_hotkey,
            shortcuts::update_record_hotkey,
            shortcuts::active_hotkeys,
        ])
        // ── window lifecycle: X na glavnom prozoru SAKRIJE (tray app), ne uništi ──
        // Bez ovoga Tauri uništi "home" pri zatvaranju, pa ga show_home_native (tray klik,
        // hotkey, single-instance) više ne može vratiti. Pravi izlaz = tray "Quit".
        .on_webview_event(|webview, event| {
            if webview.label() != "home" {
                return;
            }
            if let tauri::WebviewEvent::DragDrop(event) = event {
                match event {
                    tauri::DragDropEvent::Enter { .. } => {
                        commands::native_media_hover(webview.app_handle(), true);
                    }
                    tauri::DragDropEvent::Leave => {
                        commands::native_media_hover(webview.app_handle(), false);
                    }
                    tauri::DragDropEvent::Drop { paths, .. } => {
                        commands::native_media_hover(webview.app_handle(), false);
                        commands::native_media_drop(webview.app_handle(), paths.clone());
                    }
                    _ => {}
                }
            }
        })
        .on_window_event(|window, event| {
            if window.label() == "home"
                && matches!(
                    event,
                    tauri::WindowEvent::ScaleFactorChanged { .. }
                        | tauri::WindowEvent::Focused(true)
                )
            {
                let app = window.app_handle().clone();
                // Recheck the work area on focus: monitor disconnect or resume
                // can leave the window outside the desktop without a DPI change.
                // Defer until the platform has applied its suggested size.
                let handle = app.clone();
                let _ = app.run_on_main_thread(move || {
                    if let Some(home) = handle.get_webview_window("home") {
                        if let Err(error) = commands::fit_home_to_monitor(&home) {
                            log(&format!("Home monitor adjustment: {error}"));
                        }
                    }
                });
            }
            // Klik na sloj za crtanje ga aktivira i digne iznad HUD-a → HUD odmah natrag na vrh,
            // inače "Stop" ispod njega postane nedostupan (i svaki klik crta).
            if let tauri::WindowEvent::Focused(true) = event {
                if window.label() == "recdraw" {
                    commands::raise_hud(window.app_handle());
                }
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                match window.label() {
                    "home" => {
                        let _ = window.hide();
                        api.prevent_close();
                    }
                    // UI snimanja se ne zatvara ručno — X bi ostavio snimanje bez kontrola.
                    "recbar" | "recdraw" | "recframe" => {
                        api.prevent_close();
                    }
                    _ => {}
                }
            }
        })
        .build(tauri::generate_context!());

    match app {
        Ok(app) => app.run(|app_handle, event| {
            if matches!(event, tauri::RunEvent::Ready) {
                log("Native event loop ready");
                // Setup has completed, including the persistent gallery and tray.
                // Only now record native startup evidence for a successful update.
                #[cfg(windows)]
                if let Ok(update_root) = app_handle.path().app_data_dir() {
                    let app = app_handle.clone();
                    tauri::async_runtime::spawn_blocking(move || {
                        let installed = commands::installed_update_eligible(&app);
                        update_download::reconcile_handoffs(&update_root, installed);
                    });
                }
            }
            if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
                // `code: None` = zatvoren zadnji prozor. Snapvere je tray aplikacija i
                // mora preživjeti — bez ovoga se proces ugasi i hotkey prestane raditi.
                if code.is_none() {
                    api.prevent_exit();
                    return;
                }
                // An editor session must be closed explicitly so its recovery
                // snapshot is committed before the process exits.
                if commands::editor_session_active() {
                    api.prevent_exit();
                    log("Exit deferred: close the image editor to preserve the project");
                    let _ = commands::show_home_native(app_handle.clone());
                    return;
                }
                // Finalization stays off the UI thread. Never discard an unfinished recording.
                if !shutdown::allow_exit(app_handle) {
                    api.prevent_exit();
                    return;
                }
                log("Snapvere exited");
            }
        }),
        Err(e) => {
            log(&format!("FATALNO: aplikacija se nije pokrenula — {e}"));
            eprintln!("[snapvere] greška pri pokretanju aplikacije: {e}");
        }
    }
}

// Show the failure before the primary Tauri window is available.
#[cfg(windows)]
fn show_database_error(message: &str) {
    use windows::core::PCWSTR;
    use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};

    let body: Vec<u16> = message.encode_utf16().chain(std::iter::once(0)).collect();
    let title: Vec<u16> = "SNAPVERE — Gallery unavailable"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    // SAFETY: The buffers are live, NUL-terminated UTF-16 strings for the
    // duration of the synchronous Windows call; no owner window exists yet.
    unsafe {
        let _ = MessageBoxW(
            None,
            PCWSTR(body.as_ptr()),
            PCWSTR(title.as_ptr()),
            MB_OK | MB_ICONERROR,
        );
    }
}
