// Snapvere by Brendigo
//! Native potvrde ne prihvaćaju odluku iz webviewa. Windows koristi
//! originalnu ikonu ugrađenu u izvršnu datoteku; Linux zadržava sistemski dijalog.

use tauri::{AppHandle, WebviewWindow};

#[cfg(windows)]
pub(crate) fn confirm(
    _app: &AppHandle,
    window: &WebviewWindow,
    title: &str,
    message: &str,
    accept: &str,
    cancel: &str,
) -> Result<bool, String> {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::Foundation::{HINSTANCE, HWND};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::Controls::{
        TaskDialogIndirect, TASKDIALOGCONFIG, TASKDIALOGCONFIG_0, TASKDIALOG_BUTTON,
        TDF_ALLOW_DIALOG_CANCELLATION, TDF_POSITION_RELATIVE_TO_WINDOW, TDF_USE_HICON_MAIN,
    };
    use windows::Win32::UI::WindowsAndMessaging::LoadIconW;

    const ACCEPT_BUTTON: i32 = 1001;
    const CANCEL_BUTTON: i32 = 1002;
    // Identifikator ikone koju tauri-build ugrađuje u Windows izvršnu datoteku.
    const APP_ICON: usize = 32512;

    let parent = window.hwnd().map_err(|error| error.to_string())?;
    let caption = HSTRING::from(format!("Snapvere by Brendigo — {title}"));
    let footer = HSTRING::from("Snapvere by Brendigo");
    let heading = HSTRING::from(title);
    let body = HSTRING::from(message);
    let yes = HSTRING::from(accept);
    let no = HSTRING::from(cancel);
    let buttons = [
        TASKDIALOG_BUTTON {
            nButtonID: ACCEPT_BUTTON,
            pszButtonText: PCWSTR(yes.as_ptr()),
        },
        TASKDIALOG_BUTTON {
            nButtonID: CANCEL_BUTTON,
            pszButtonText: PCWSTR(no.as_ptr()),
        },
    ];

    // SAFETY: HWND pripada postojećem Snapvere prozoru. Svi UTF-16 nizovi
    // i niz gumba žive do povratka sinkronog native poziva. Ikona je
    // dijeljeni resurs procesa i ne smije se ručno osloboditi.
    unsafe {
        let module = GetModuleHandleW(PCWSTR::null()).map_err(|error| error.to_string())?;
        let icon = LoadIconW(Some(HINSTANCE(module.0)), PCWSTR(APP_ICON as *const u16))
            .map_err(|error| error.to_string())?;
        let config = TASKDIALOGCONFIG {
            cbSize: std::mem::size_of::<TASKDIALOGCONFIG>() as u32,
            hwndParent: HWND(parent.0),
            dwFlags: TDF_ALLOW_DIALOG_CANCELLATION
                | TDF_POSITION_RELATIVE_TO_WINDOW
                | TDF_USE_HICON_MAIN,
            pszWindowTitle: PCWSTR(caption.as_ptr()),
            Anonymous1: TASKDIALOGCONFIG_0 { hMainIcon: icon },
            pszMainInstruction: PCWSTR(heading.as_ptr()),
            pszContent: PCWSTR(body.as_ptr()),
            pszFooter: PCWSTR(footer.as_ptr()),
            cButtons: buttons.len() as u32,
            pButtons: buttons.as_ptr(),
            nDefaultButton: CANCEL_BUTTON,
            ..Default::default()
        };
        let mut selected = CANCEL_BUTTON;
        TaskDialogIndirect(&config, Some(&mut selected), None, None)
            .map_err(|error| error.to_string())?;
        // Escape, zatvaranje, nepoznati rezultat i greške nisu pristanak.
        Ok(selected == ACCEPT_BUTTON)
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
