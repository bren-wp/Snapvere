#!/usr/bin/env python3
# Snapvere by Brendigo
"""No regressions to the screenshot overlay or product identity in tracked sources."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OVERLAY = (ROOT / "apps/desktop/src/windows/Overlay.tsx").read_text(encoding="utf-8")
BACKEND = (ROOT / "apps/desktop/src-tauri/src/commands.rs").read_text(encoding="utf-8")
IPC = (ROOT / "apps/desktop/src/lib/ipc.ts").read_text(encoding="utf-8")
TRAY = (ROOT / "apps/desktop/src-tauri/src/tray.rs").read_text(encoding="utf-8")
TRAY_CLICK = TRAY.split("fn on_tray_event(", 1)[1].split("#[cfg(test)]", 1)[0]
assert "MouseButton::Left" in TRAY_CLICK and "MouseButtonState::Up" in TRAY_CLICK
assert "commands::dispatch_region_capture(tray.app_handle(), CaptureMode::Shot)" in TRAY_CLICK, \
    "Left tray click must invoke the same native region capture dispatcher as Print Screen"
assert "show_home_native" not in TRAY_CLICK, "Left tray click must not open the main window"
assert ".show_menu_on_left_click(false)" in TRAY, "Left click must not open the tray menu"

assert "getFrozenRgba" in OVERLAY, "Overlay must request real in-memory framebuffer"
assert "getFrozenFrame" in OVERLAY, "The memory PNG fallback must stay available"
assert "putImageData" in OVERLAY and "new ImageData" in OVERLAY
assert "await ipc.cancelCapture(token)" in OVERLAY, "Failed frame must cancel capture"
assert "Unable to display the desktop capture" in OVERLAY
assert "convertFileSrc" not in OVERLAY, "Do not load the frozen desktop through asset://"
assert 'dir.join("frozen.png")' not in BACKEND and "fs::write(&path, &png)" not in BACKEND, \
    "Frozen screenshot must not be persisted to disk"
assert "get_frozen_rgba" in BACKEND and "get_frozen_frame" in BACKEND
assert "frozen.frame(monitor_id, token)" in BACKEND, "Frozen reads must bind to the capture session"
assert "ipc.finishRegionCapture(" in OVERLAY, "Unannotated region exports must use the native crop"
assert "invoke<ArrayBuffer>" in IPC and "get_frozen_rgba" in IPC

# Build names at runtime so the verification script does not itself contain
# forbidden legacy product names in the tracked source.
legacy_terms = ("rv" + "geshot", "not" + "brec")
folders = ("apps", "branding", "services", "deploy", "docs", "tools", ".github")
text_exts = (".rs", ".ts", ".tsx", ".js", ".css", ".json", ".md", ".html",
             ".yml", ".yaml", ".xml", ".toml", ".svg", ".py", ".txt")
checked = 0
for root in folders:
    for path in (ROOT / root).rglob("*"):
        if not path.is_file() or path.suffix.lower() not in text_exts:
            continue
        if any(x in path.parts for x in ("node_modules", "target", ".git", "dist")):
            continue
        name = path.relative_to(ROOT).as_posix().lower()
        data = path.read_text(encoding="utf-8", errors="replace").lower()
        for legacy in legacy_terms:
            assert legacy not in name, f"Legacy brand in file path: {name}"
            assert legacy not in data, f"Legacy brand in source: {name}"
        checked += 1

print(f"Snapvere screenshot transfer and brand audit passed for {checked} source files.")
