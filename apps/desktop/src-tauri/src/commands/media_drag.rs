// Snapvere by Brendigo
//! Native, copy-only media drag transport. Incoming paths originate in OS events.

use super::*;
use std::collections::HashSet;

const MAX_DROP: usize = 32;
static DRAG_ACTIVE: AtomicBool = AtomicBool::new(false);

#[derive(Clone, serde::Serialize)]
struct DropReport {
    imported: usize,
    rejected: usize,
}

struct DragGuard;

impl DragGuard {
    fn acquire() -> Result<Self, String> {
        DRAG_ACTIVE
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Relaxed)
            .map(|_| Self)
            .map_err(|_| "Another drag is active".into())
    }
}

impl Drop for DragGuard {
    fn drop(&mut self) {
        DRAG_ACTIVE.store(false, Ordering::Release);
    }
}

fn report(app: &AppHandle, imported: usize, rejected: usize) {
    let _ = app.emit_to(
        "home",
        "snapvere:drop-result",
        DropReport { imported, rejected },
    );
}

fn drop_candidates(paths: Vec<PathBuf>) -> Vec<PathBuf> {
    if paths.len() > MAX_DROP {
        return Vec::new();
    }
    let mut seen = HashSet::new();
    paths
        .into_iter()
        .filter(|path| path.is_absolute() && seen.insert(path.clone()))
        .collect()
}

pub(super) fn hover(app: &AppHandle, entering: bool) {
    let visible = entering && !DRAG_ACTIVE.load(Ordering::Acquire);
    let _ = app.emit_to("home", "snapvere:drop-hover", visible);
}

pub(super) fn import_drop(app: &AppHandle, paths: Vec<PathBuf>) {
    if paths.is_empty() || DRAG_ACTIVE.load(Ordering::Acquire) {
        return;
    }
    let total = paths.len();
    let paths = drop_candidates(paths);
    if paths.is_empty() {
        report(app, 0, total);
        return;
    }
    let Ok(guard) = image_export::SaveAsGuard::acquire() else {
        report(app, 0, total);
        return;
    };
    let app = app.clone();
    let _ = app.emit_to("home", "snapvere:drop-busy", true);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        let mut imported = 0;
        for path in paths {
            if media_import::import_path(&app, &path).is_ok() {
                imported += 1;
            }
        }
        let _ = app.emit_to("home", "snapvere:drop-busy", false);
        report(&app, imported, total - imported);
    });
}

pub(super) async fn start(
    app: AppHandle,
    window: tauri::WebviewWindow,
    ids: Vec<String>,
) -> Result<(), String> {
    let guard = DragGuard::acquire()?;
    let operation = image_export::SaveAsGuard::acquire()?;
    // Only registered IDs can be resolved. Keep their verified read handles
    // alive throughout the native drag, never accept paths from JavaScript.
    let items = tauri::async_runtime::spawn_blocking(move || {
        ids.iter()
            .map(|id| gallery_helpers::media_path(&app, id))
            .collect::<Result<Vec<_>, String>>()
    })
    .await
    .map_err(estr)??;
    let (sender, receiver) = std::sync::mpsc::sync_channel(1);
    let native_window = window.clone();
    window
        .run_on_main_thread(move || {
            let result = platform_drag(&native_window, items, guard, operation);
            let _ = sender.send(result);
        })
        .map_err(estr)?;
    tauri::async_runtime::spawn_blocking(move || receiver.recv().map_err(estr)?)
        .await
        .map_err(estr)?
}

#[cfg(windows)]
fn platform_drag(
    window: &tauri::WebviewWindow,
    items: Vec<(PathBuf, fs::File)>,
    _guard: DragGuard,
    _operation: image_export::SaveAsGuard,
) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::System::Com::{CoTaskMemFree, IDataObject};
    use windows::Win32::System::Ole::{
        IDropSource, OleInitialize, OleUninitialize, DROPEFFECT_COPY,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
    use windows::Win32::UI::Shell::Common::ITEMIDLIST;
    use windows::Win32::UI::Shell::{
        BHID_DataObject, ILCreateFromPathW, SHCreateShellItemArrayFromIDLists, SHDoDragDrop,
    };
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

    struct Ole;
    impl Drop for Ole {
        fn drop(&mut self) {
            unsafe { OleUninitialize() };
        }
    }
    struct Pidl(*mut ITEMIDLIST);
    impl Drop for Pidl {
        fn drop(&mut self) {
            unsafe { CoTaskMemFree(Some(self.0.cast())) };
        }
    }
    let hwnd = window.hwnd().map_err(estr)?;
    unsafe {
        if GetForegroundWindow() != hwnd || GetAsyncKeyState(i32::from(VK_LBUTTON.0)) >= 0 {
            return Err("Drag gesture ended".into());
        }
        OleInitialize(None).map_err(estr)?;
        let _ole = Ole;
        let mut ids = Vec::with_capacity(items.len());
        for (path, _) in &items {
            let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
            let pidl = ILCreateFromPathW(PCWSTR(wide.as_ptr()));
            if pidl.is_null() {
                return Err("Shell cannot resolve media".into());
            }
            ids.push(Pidl(pidl));
        }
        let pointers: Vec<*const ITEMIDLIST> = ids.iter().map(|pidl| pidl.0.cast_const()).collect();
        let array = SHCreateShellItemArrayFromIDLists(&pointers).map_err(estr)?;
        let data: IDataObject = array.BindToHandler(None, &BHID_DataObject).map_err(estr)?;
        SHDoDragDrop(Some(hwnd), &data, None::<&IDropSource>, DROPEFFECT_COPY).map_err(estr)?;
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn platform_drag(
    window: &tauri::WebviewWindow,
    items: Vec<(PathBuf, fs::File)>,
    guard: DragGuard,
    operation: image_export::SaveAsGuard,
) -> Result<(), String> {
    use gtk::gio::prelude::FileExt;
    use gtk::prelude::*;
    use std::cell::RefCell;
    use std::rc::Rc;

    let native = window.gtk_window().map_err(estr)?;
    let surface = native.window().ok_or("Native window unavailable")?;
    let seat = surface
        .display()
        .default_seat()
        .ok_or("Pointer unavailable")?;
    let pointer = seat.pointer().ok_or("Pointer unavailable")?;
    let (_, x, y, mask) = surface.device_position(&pointer);
    if !native.is_active() || !mask.contains(gtk::gdk::ModifierType::BUTTON1_MASK) {
        return Err("Drag gesture ended".into());
    }
    let uris: Vec<String> = items
        .iter()
        .map(|(path, _)| gtk::gio::File::for_path(path).uri().to_string())
        .collect();
    let handles = Rc::new(RefCell::new(None));
    let handles_end = Rc::clone(&handles);
    let get = native.connect_drag_data_get(move |_, _, data, _, _| {
        // Keep the registered handles and operation locks alive until drag end.
        let _keep_alive = (&items, &guard, &operation);
        let refs: Vec<&str> = uris.iter().map(String::as_str).collect();
        let _ = data.set_uris(&refs);
    });
    let end = native.connect_drag_end(move |widget, _| {
        if let Some((get, end)) = handles_end.borrow_mut().take() {
            widget.disconnect(get);
            widget.disconnect(end);
        }
    });
    *handles.borrow_mut() = Some((get, end));
    let targets = gtk::TargetList::new(&[gtk::TargetEntry::new(
        "text/uri-list",
        gtk::TargetFlags::empty(),
        0,
    )]);
    if native
        .drag_begin_with_coordinates(&targets, gtk::gdk::DragAction::COPY, 1, None, x, y)
        .is_none()
    {
        if let Some((get, end)) = handles.borrow_mut().take() {
            native.disconnect(get);
            native.disconnect(end);
        }
        return Err("Native drag could not start".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_drop_deduplicates_absolute_paths_and_limits_selection() {
        let directory = tempfile::tempdir().unwrap();
        let one = directory.path().join("one.png");
        let two = directory.path().join("two.jpg");
        assert_eq!(
            drop_candidates(vec![
                one.clone(),
                PathBuf::from("relative.png"),
                one.clone(),
                two.clone(),
            ]),
            vec![one.clone(), two]
        );
        assert!(drop_candidates(vec![one; MAX_DROP + 1]).is_empty());
    }
}
