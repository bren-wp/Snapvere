// Snapvere by Brendigo
//! Native confirmation is independent of renderer decisions.
//! Windows uses a custom branded Win32 modal; Linux uses the OS dialog.

use tauri::{AppHandle, WebviewWindow};

#[cfg(windows)]
pub(crate) fn confirm(
    app: &AppHandle,
    window: &WebviewWindow,
    title: &str,
    message: &str,
    accept: &str,
    cancel: &str,
) -> Result<bool, String> {
    use std::ffi::c_void;
    use std::sync::Mutex;
    use tauri_plugin_store::StoreExt;
    use windows::core::HSTRING;

    static CONSENT: Mutex<()> = Mutex::new(());
    let _guard = CONSENT
        .try_lock()
        .map_err(|_| "Another confirmation is already open")?;
    let parent = window.hwnd().map_err(|error| error.to_string())?;
    let dark = app
        .store("settings.json")
        .ok()
        .and_then(|store| store.get("theme"))
        .and_then(|value| value.as_str().map(|theme| theme != "light"))
        .unwrap_or(true);
    let caption = HSTRING::from(format!("Snapvere by Brendigo — {title}"));
    let heading = HSTRING::from(title);
    let body = HSTRING::from(message.replace("\r\n", "\n").replace('\n', "\r\n"));
    let yes = HSTRING::from(accept);
    let no = HSTRING::from(cancel);

    extern "C" {
        fn snapvere_confirm(
            parent: *mut c_void,
            caption: *const u16,
            title: *const u16,
            message: *const u16,
            accept: *const u16,
            cancel: *const u16,
            dark: i32,
        ) -> i32;
    }

    // SAFETY: HWND belongs to the validated Tauri owner. All UTF-16 strings
    // outlive the synchronous Win32 modal. No renderer callback can approve.
    let result = unsafe {
        snapvere_confirm(
            parent.0,
            caption.as_ptr(),
            heading.as_ptr(),
            body.as_ptr(),
            yes.as_ptr(),
            no.as_ptr(),
            i32::from(dark),
        )
    };
    match result {
        0 | 1 => Ok(result == 1),
        _ => Err("Native Snapvere confirmation could not open".into()),
    }
}

#[cfg(target_os = "linux")]
pub(crate) fn confirm(
    app: &AppHandle,
    window: &WebviewWindow,
    title: &str,
    message: &str,
    accept: &str,
    cancel: &str,
) -> Result<bool, String> {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

    Ok(app
        .dialog()
        .message(message)
        .title(format!("Snapvere by Brendigo — {title}"))
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            accept.to_owned(),
            cancel.to_owned(),
        ))
        .parent(window)
        .blocking_show())
}
