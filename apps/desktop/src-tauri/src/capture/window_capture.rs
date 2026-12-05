// Snapvere by Brendigo
//! Explicit native window capture. No fallback to a monitor or another window.
use anyhow::{anyhow, ensure, Result};
use image::RgbaImage;
use xcap::Window;

const MAX_PIXELS: u64 = 28_000_000;
const MAX_WINDOWS: usize = 256;

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WindowSnapshot {
    id: u32,
    pid: u32,
    title: String,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

fn supported() -> bool {
    if cfg!(windows) {
        return true;
    }
    cfg!(target_os = "linux")
        && std::env::var_os("DISPLAY").is_some()
        && std::env::var_os("WAYLAND_DISPLAY").is_none()
        && std::env::var("XDG_SESSION_TYPE").is_ok_and(|value| value == "x11")
}

fn safe_size(width: u32, height: u32) -> bool {
    let pixels = u64::from(width) * u64::from(height);
    pixels > 0 && pixels <= MAX_PIXELS
}

fn snapshot(window: &Window) -> Result<WindowSnapshot> {
    let pid = window.pid()?;
    ensure!(
        pid != 0 && pid != std::process::id() && !window.is_minimized()?,
        "Window is unavailable for capture"
    );
    let (width, height) = (window.width()?, window.height()?);
    ensure!(safe_size(width, height), "Window exceeds capture bounds");
    let title = window.title()?;
    ensure!(
        !title.trim().is_empty() && title.len() <= 4096,
        "Window title is unavailable"
    );
    Ok(WindowSnapshot {
        id: window.id()?,
        pid,
        title,
        x: window.x()?,
        y: window.y()?,
        width,
        height,
    })
}

pub(crate) fn list_capture_windows() -> Result<Vec<WindowSnapshot>> {
    ensure!(supported(), "Window capture is unavailable in this session");
    Ok(Window::all()?
        .iter()
        .filter_map(|window| snapshot(window).ok())
        .take(MAX_WINDOWS)
        .collect())
}

fn same_window(expected: &WindowSnapshot, actual: &WindowSnapshot) -> Result<()> {
    ensure!(
        expected == actual && safe_size(actual.width, actual.height),
        "Selected window changed; select it again"
    );
    Ok(())
}

pub(crate) fn capture_window(expected: Option<&WindowSnapshot>) -> Result<RgbaImage> {
    ensure!(supported(), "Window capture is unavailable in this session");
    let windows = Window::all()?;
    let (window, selected) = windows
        .into_iter()
        .find_map(|window| {
            let selected = snapshot(&window).ok()?;
            let matches = match expected {
                Some(expected) => same_window(expected, &selected).is_ok(),
                None => window.is_focused().ok() == Some(true),
            };
            matches.then_some((window, selected))
        })
        .ok_or_else(|| anyhow!("Selected window is no longer available"))?;
    same_window(&selected, &snapshot(&window)?)?;
    if expected.is_none() {
        ensure!(window.is_focused()?, "Active window changed");
    }
    let image = window.capture_image()?;
    let actual = Window::all()?
        .iter()
        .filter_map(|window| snapshot(window).ok())
        .find(|candidate| candidate.id == selected.id)
        .ok_or_else(|| anyhow!("Selected window disappeared during capture"))?;
    same_window(&selected, &actual)?;
    ensure!(
        image.dimensions() == (selected.width, selected.height),
        "Captured pixels do not match window dimensions"
    );
    Ok(image)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_snapshot_rejects_replaced_resized_or_moved_window() {
        let expected = WindowSnapshot {
            id: 1,
            pid: 2,
            title: "Test window".into(),
            x: -100,
            y: 0,
            width: 800,
            height: 600,
        };
        assert!(same_window(&expected, &expected).is_ok());
        let mut changed = expected.clone();
        changed.pid = 3;
        assert!(same_window(&expected, &changed).is_err());
        let mut changed = expected.clone();
        changed.width = 801;
        assert!(same_window(&expected, &changed).is_err());
        let mut changed = expected.clone();
        changed.x = 0;
        assert!(same_window(&expected, &changed).is_err());
        let mut changed = expected.clone();
        changed.title = "Another window".into();
        assert!(same_window(&expected, &changed).is_err());
    }

    #[test]
    fn window_capture_bounds_reject_corrupt_dimensions() {
        assert!(safe_size(3840, 2160));
        assert!(!safe_size(0, 1080));
        assert!(!safe_size(u32::MAX, u32::MAX));
        assert!(!safe_size(10_000, 10_000));
    }
}
