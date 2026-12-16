#!/usr/bin/env python3
# Snapvere by Brendigo
"""Enforce the explicit per-window Tauri plugin permission boundary."""
import json
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1] / "apps/desktop/src-tauri/capabilities"

def read(name):
    data = json.loads((root / name).read_text(encoding="utf-8"))
    # Scoped permission objects are not hashable; compare identifiers to
    # reject duplicate grants regardless of representation.
    identifiers = [p if isinstance(p, str) else p["identifier"] for p in data["permissions"]]
    assert len(identifiers) == len(set(identifiers)), name
    return data

shared = read("default.json")
home = read("home-privileged.json")
settings = read("settings-privileged.json")
preview = read("recording-preview.json")
assert preview["windows"] == ["recpreview"], "Recording preview permission scope changed"
assert set(preview["permissions"]) == {"core:default", "core:event:default"}, (
    "Recording preview received additional capabilities"
)

expected = {"home", "overlay", "editor", "settings", "recbar", "recdraw", "recframe", "overlay-*"}
assert set(shared["windows"]) == expected, "Shared window set changed; review new WebView security"
assert not any(p.startswith("store:") for p in shared["permissions"]), "Shared WebViews may alter global settings"
capture = read("capture-readonly.json")
assert set(capture["windows"]) == {"home", "overlay", "overlay-*", "editor"}
assert not capture["permissions"], "Capture windows must not get store write permissions"
assert home["windows"] == ["home"], "Home capability leaked into another window"
assert settings["windows"] == ["settings"], "Settings capability leaked into another window"

elevated = {
    "core:webview:allow-create-webview-window",
    "dialog:default",
    "dialog:allow-open",
    "dialog:allow-save",
    "dialog:allow-ask",
    "opener:default",
    "opener:allow-open-url",
    "autostart:default",
    "global-shortcut:default",
    "clipboard-manager:default",
}
assert not (set(shared["permissions"]) & elevated), "Privileged plugin grant found on all WebViews"
assert home["permissions"] == [], "Home must not grant hosted payment URLs"
assert set(settings["permissions"]) == {
    "autostart:default", "opener:default", "dialog:allow-open",
    "store:allow-load", "store:allow-get-store", "store:allow-get",
    "store:allow-set", "store:allow-save"
}, "Settings permissions expanded without review"

for name in ("home-privileged.json", "settings-privileged.json"):
    assert "*" not in "".join(read(name)["windows"]), f"Wildcard privileged capability: {name}"

print("Tauri capability boundary OK: unprivileged capture, Settings-only store writes, native destructive confirmation")

# Plugin grants do not restrict application-defined commands. Those need
# explicit Rust-side caller checks, especially for frozen screens and gallery.
native_root = root.parent / "src"
commands = "\n".join((native_root / name).read_text(encoding="utf-8") for name in ("commands.rs", "shortcuts.rs"))
registry = (native_root / "lib.rs").read_text(encoding="utf-8")
handler_block = re.search(r"tauri::generate_handler!\[([\s\S]*?)\]", registry)
assert handler_block, "Missing native IPC registry"
registered = set(re.findall(r"(?:commands|shortcuts)::([a-z][a-z0-9_]*)", handler_block.group(1)))
protected_ipc = {
    "get_app_language": ["home", "settings", "overlay", "editor", "recbar", "recdraw", "recframe", "recpreview"],
    "get_platform_capabilities": ["home", "settings", "overlay"],
    "list_linux_audio_devices": ["home", "settings"],
    "select_linux_audio_devices": ["home", "settings"],
    "set_app_language": ["home", "settings"],
    "get_media_name_template": ["home", "settings"],
    "set_media_name_template": ["home", "settings"],
    "get_capture_preferences": ["home", "overlay", "editor"],
    "get_capture_recording_settings": ["home"],
    "take_settings_request": ["home"],
    "open_gallery_editor": ["home"],
    "current_editor_request": ["home"],
    "close_editor_session": ["home"],
    "get_startup_preference": ["home"],
    "set_startup_preference": ["home"],
    "open_settings_resource": ["home"],
    "set_capture_recording_setting": ["home"],
    "choose_capture_destination": ["home"],
    "get_recording_profiles": ["home", "settings"],
    "save_recording_profile_slot": ["home", "settings"],
    "rename_recording_profile_slot": ["home", "settings"],
    "duplicate_recording_profile_slot": ["home", "settings"],
    "apply_recording_profile": ["home", "settings"],
    "set_startup_recording_profile": ["home", "settings"],
    "apply_saved_recording_profile": ["home", "settings"],
    "set_recording_profile_destination": ["home", "settings"],
    "get_capture_destination": ["home"],
    "get_screenshot_cursor": ["home"],
    "set_screenshot_cursor": ["home"],
    "get_overlay_recording_preferences": ["overlay"],
    "set_overlay_audio_preference": ["overlay"],
    "list_monitors": ["home", "settings", "overlay"],
    "save_image_as": ["home", "overlay"],
    "copy_base64_to_clipboard": ["overlay", "home"],
    "pro_export_batch": ["home"],
    "update_hotkey": ["home", "settings"],
    "update_record_hotkey": ["home", "settings"],
    "active_hotkeys": ["home", "settings"],
    "reveal_overlay": ["overlay"],
    "get_frozen_frame": ["overlay"],
    "get_frozen_rgba": ["overlay"],
    "finish_region_capture": ["overlay"],
    "cancel_capture": ["overlay"],
    "start_recording": ["overlay"],
    "stop_recording": ["recbar"],
    "cancel_recording": ["recbar"],
    "pause_recording": ["recbar", "recdraw"],
    "recording_status": ["recbar", "recdraw"],
    "get_crop_preview": ["recpreview"],
    "get_crop_preview_packet": ["recpreview"],
    "acknowledge_crop_preview": ["recpreview"],
    "resume_crop_preview": ["recpreview"],
    "rec_frame_rect": ["recframe"],
    "set_draw_interactive": ["recdraw"],
    "set_blur_regions": ["recdraw"],
    "close_rec_hud": ["recbar"],
    "set_rec_hud_expanded": ["recbar"],
    "begin_region_capture": ["home"],
    "capture_fullscreen": ["home"],
    "capture_desktop_region": ["home"],
    "list_capture_windows": ["home"],
    "capture_window": ["home"],
    "import_clipboard_image": ["home"],
    "import_local_image": ["home"],
    "drag_gallery_media": ["home"],
    "save_edited_image": ["overlay", "home"],
    "store_editor_project": ["home"],
    "load_editor_project": ["home"],
    "store_video_review": ["home"],
    "load_video_review": ["home"],
    "edit_video_timeline": ["home"],
    "export_editor_project": ["home"],
    "import_editor_project": ["home"],
    "load_smart_collections": ["home"],
    "save_smart_collection": ["home"],
    "remove_smart_collection": ["home"],
    "list_manual_collections": ["home"],
    "create_manual_collection": ["home"],
    "remove_manual_collection": ["home"],
    "change_manual_collection_members": ["home"],
    "get_gallery_revision": ["home"],
    "list_screenshots": ["home"],
    "search_screenshots": ["home"],
    "recover_gallery_preview": ["home"],
    "rename_gallery_media": ["home"],
    "move_gallery_media": ["home"],
    "verify_gallery_media": ["home"],
    "ocr_available": ["home"],
    "ocr_models": ["home"],
    "export_ocr_text": ["home"],
    "recognize_gallery_ocr": ["home"],
    "read_gallery_ocr": ["home"],
    "clear_gallery_ocr": ["home"],
    "copy_ocr_text": ["home"],
    "index_media_library": ["home"],
    "find_exact_media_duplicates": ["home"],
    "find_similar_media": ["home"],
    "duplicate_gallery_media": ["home"],
    "join_scroll_captures": ["home"],
    "duplicate_gallery_batch": ["home"],
    "move_gallery_batch": ["home"],
    "delete_gallery_batch": ["home"],
    "cancel_gallery_batch": ["home"],
    "list_file_batch_history": ["home"],
    "skip_pending_file_batch": ["home"],
    "delete_screenshot": ["home"],
    "restore_latest_quarantined_capture": ["home"],
    "list_move_recovery": ["home"],
    "export_move_recovery": ["home"],
    "set_media_favorite": ["home"],
    "change_batch_media_tag": ["home"],
    "open_media": ["home"],
    "reveal_media": ["home"],
    "copy_media_path": ["home"],
    "trim_gallery_gif": ["home"],
    "open_video_stream": ["home"],
    "close_video_stream": ["home"],
    "read_buffered_video": ["home"],
    "begin_share_media": ["home"],
    "read_share_chunk": ["home"],
    "close_share_media": ["home"],
    "protect_vault_passphrase": ["home"],
    "unprotect_vault_passphrase": ["home"],
    "copy_media_image": ["home"],
    "log_file_path": ["settings"],
    "open_capture_folder": ["home", "settings"],
    "open_data_folder": ["home", "settings"],
    "check_linux_full_update": ["home", "settings"],
    "begin_update_download": ["home", "settings"],
    "write_update_download": ["home", "settings"],
    "finish_update_download": ["home", "settings"],
    "abort_update_download": ["home", "settings"],
    "install_update": ["home", "settings"],
}
assert registered == set(protected_ipc), (
    f"IPC authorization matrix drift: missing={registered - set(protected_ipc)}, "
    f"stale={set(protected_ipc) - registered}"
)
for name, allowed in protected_ipc.items():
    match = re.search(
        rf"#\[tauri::command\]\s+pub\s+(?:async\s+)?fn\s+{name}\s*\(",
        commands,
    )
    assert match is not None, f"Missing protected IPC function: {name}"
    body = commands.index("{", match.end())
    signature = commands[match.end():body]
    assert "window: tauri::WebviewWindow" in signature, f"Missing caller identity in {name}"
    first_statements = commands[body + 1:body + 300]
    if name == "save_image_as":
        assert first_statements.lstrip().startswith("image_export::validate_export_origin(window.label())?;")
        export_source = (native_root / "commands" / "image_export.rs").read_text(encoding="utf-8")
        assert 'matches!(label, "home" | "overlay")' in export_source
        assert allowed == ["home", "overlay"]
        continue
    guard = re.search(
        r'require_window_label\(\s*window\.label\(\),\s*&\[([^\]]+)\],?\s*\)\?;',
        first_statements,
    )
    assert guard is not None, f"Unprotected IPC function: {name}"
    actual = re.findall(r'"([^"]+)"', guard.group(1))
    assert actual == allowed, f"Incorrect origin permissions for {name}: {actual}"
    if name == "pause_recording":
        assert re.search(
            r'if paused\s*\{\s*require_window_label\(window\.label\(\), &\["recbar", "recdraw"\]\)\?;\s*\}\s*else\s*\{\s*require_window_label\(window\.label\(\), &\["recbar"\]\)\?;',
            first_statements,
        ), "Only recbar may resume through the generic pause command"

print(f"Rust IPC origin boundary OK: {len(protected_ipc)} sensitive commands")

# Destructive IPC owns confirmation rather than trusting a renderer boolean.
delete_source = commands.split("pub async fn delete_screenshot(", 1)[1].split("#[tauri::command]", 1)[0]
assert "crate::native_consent::confirm(" in delete_source and "if !confirmed" in delete_source
assert delete_source.index("if !confirmed") < delete_source.index("crate::gallery_delete::delete(")
batch_delete_source = (native_root / "commands" / "media_copy.rs").read_text(encoding="utf-8").split("pub(super) fn delete_batch(", 1)[1]
# Batch deletion must use its linked journal entry, after trusted native
# consent and a fresh comparison against the confirmed media snapshot.
batch_delete_checks = (
    "crate::native_consent::confirm(",
    "if !confirmed {",
    "return Ok(batch_control::cancelled());",
    'batch_control::run(ids, ticket, &state.db, "delete", |id|',
    "let current = db.get(id)",
    "current.file_path != snapshot.file_path",
    "current.thumb_path != snapshot.thumb_path",
    "current.size_bytes != snapshot.size_bytes",
    "current.name != snapshot.name",
    'return Err("Gallery item changed during confirmation".into());',
    "crate::gallery_delete::delete_with_batch(&mut db, id, Some(ticket.id()))",
)
# The function also has an early cancellation before consent; search for
# the refusal return specifically after the native confirmation guard.
cursor = 0
for check in batch_delete_checks:
    position = batch_delete_source.find(check, cursor)
    assert position >= 0, f"Missing or out-of-order batch deletion boundary: {check}"
    cursor = position + len(check)
assert batch_delete_source.count("crate::gallery_delete::delete_with_batch(") == 1
assert "crate::gallery_delete::delete(" not in batch_delete_source
assert re.search(r"if !confirmed\s*\{\s*return Ok\(batch_control::cancelled\(\)\);\s*\}", batch_delete_source)
gallery_delete_source = (native_root / "gallery_delete.rs").read_text(encoding="utf-8")
linked_delete = gallery_delete_source.split("pub(crate) fn delete_with_batch(", 1)[1].split("/// Explicit recovery", 1)[0]
assert linked_delete.index("db.check_media_digest(id, digest)?;") < linked_delete.index("db.prepare_delete_with_batch(&job, operation)?;") < linked_delete.index("stage_files(&job)")
assert "dialog:allow-ask" not in home["permissions"]

# Sharing original gallery bytes also requires trusted native confirmation.
share_source = commands.split("pub async fn begin_share_media(", 1)[1].split("#[tauri::command]", 1)[0]
assert "crate::native_consent::confirm(" in share_source and "if !confirmed" in share_source
assert share_source.index("if !confirmed") < share_source.index("gallery_helpers::begin_confirmed_share(")
assert "ShareSource::open(&path, shot.size_bytes)" in share_source

# GIF export accepts registered media IDs, owns the native picker and never
# overwrites a destination. Keep the command's origin check in the matrix above.
gif_source = (native_root / "commands" / "gif_trim.rs").read_text(encoding="utf-8")
assert "media_path(app, id)?" in gif_source
assert ".set_parent(window)" in gif_source and ".blocking_save_file()" in gif_source
assert "pro_batch::publish_exclusively(&destination" in gif_source
assert gif_source.index(".blocking_save_file()") < gif_source.index("pro_batch::publish_exclusively(&destination")
assert "stamp.verify(&source)" in gif_source

# OS-protected passphrases may only be recovered after native consent.
vault_source = commands.split("pub async fn unprotect_vault_passphrase(", 1)[1].split("#[tauri::command]", 1)[0]
assert "crate::native_consent::confirm(" in vault_source and "if !confirmed" in vault_source
assert vault_source.index("if !confirmed") < vault_source.index("crate::credential_vault::unprotect(")

# The common native implementation must remain outside the renderer.
native_consent = (root.parent / "src/native_consent.rs").read_text(encoding="utf-8")
native_dialog = (root.parent / "native/windows_consent.c").read_text(encoding="utf-8")
assert "DialogBoxIndirectParamW(" in native_dialog and "MAKEINTRESOURCEW(APP_ICON)" in native_dialog
assert "SendMessageW(dialog, DM_SETDEFID, IDCANCEL, 0);" in native_dialog
assert "SetFocus(c->no);" in native_dialog
assert "LOWORD(w) == ACCEPT_BUTTON && HIWORD(w) == BN_CLICKED" in native_dialog
assert "(HWND)l == c->yes && GetFocus() == c->yes" in native_dialog
assert native_dialog.count("EndDialog(dialog,1);") == 1
assert "case WM_CLOSE:" in native_dialog and "EndDialog(dialog,0);" in native_dialog
assert "0 | 1 => Ok(result == 1)" in native_consent
assert ".try_lock()" in native_consent
assert ".blocking_show()" in native_consent
restore_source = commands.split("pub async fn restore_latest_quarantined_capture(", 1)[1].split("#[tauri::command]", 1)[0]
assert restore_source.index("crate::native_consent::confirm(") < restore_source.index("if !confirmed") < restore_source.index("crate::gallery_delete::restore_quarantined(")

# Drop paths originate only in the native WebView event; drag-out is ID-based.
drag_source = (native_root / "commands" / "media_drag.rs").read_text(encoding="utf-8")
assert "WebviewEvent::DragDrop" in registry and "commands::native_media_drop(" in registry
assert 'webview.label() != "home"' in registry
assert "media_import::import_path(" in drag_source and "gallery_helpers::media_path(" in drag_source
assert "DROPEFFECT_COPY" in drag_source and "DragAction::COPY" in drag_source

assert 'ctx.webview_label() == "home"' in registry
assert 'register_asynchronous_uri_scheme_protocol("snapvere-media"' in registry

# Integrated editor uses Home only with a native source session. No additional
# WebView permission or editor window is required.
assert 'WebviewWindowBuilder::new(app, "editor"' not in commands
assert 'editor_source::active()' in commands
for name in ("save_edited_image", "copy_base64_to_clipboard", "save_image_as", "export_editor_project", "import_editor_project"):
    body = commands.split("fn " + name + "(", 1)[1].split("#[tauri::command]", 1)[0]
    assert "editor_source::with_authorized(" in body or "editor_source::authorize(" in body, name

# Persistent snapshots must use the stronger native media binding, not merely
# an authorized session or renderer-supplied source key.
for name, operation in (
    ("store_editor_project", "store_bound_editor_project(&source, recovery, &payload, id, digest)"),
    ("load_editor_project", "load_bound_editor_project(&source, recovery, previous, id, digest)"),
):
    body = commands.split("fn " + name + "(", 1)[1].split("#[tauri::command]", 1)[0]
    authorization = "editor_source::with_authorized_source(&app, &session, |dimensions, id, digest|"
    assert authorization in body and operation in body, name
    assert body.index(authorization) < body.index(operation), name
    assert "editor_source::validate_project_dimensions(" in body, name

# Both authorization APIs share the same validated, locked native boundary.
source_authority = (native_root / "commands" / "editor_source.rs").read_text(encoding="utf-8")
wrapper = source_authority.split("fn with_authorized<T>(", 1)[1].split("pub(super) fn with_authorized_source", 1)[0]
assert "with_authorized_source(app, token, |dimensions, _, _| operation(dimensions))" in wrapper
bound = source_authority.split("fn with_authorized_source<T>(", 1)[1].split("pub(super) fn authorize(", 1)[0]
ordered_checks = (
    "matching_session(&lock(&SESSION), token)?",
    "registered_identity(app, &source.id, &source.path, source.size)?",
    "if source.digest != digest || source.dimensions != dimensions",
    "let slot = lock(&SESSION);",
    "matching_session(&slot, token)?",
    "operation(dimensions, &source.id, &source.digest)",
    "drop(slot);",
)
assert all(check in bound for check in ordered_checks)
assert [bound.index(check) for check in ordered_checks] == sorted(bound.index(check) for check in ordered_checks)

assert 'if commands::editor_session_active()' in registry
assert 'open_editor_workspace(&app, &shot)' in commands.split('fn open_gallery_editor(', 1)[1].split('#[tauri::command]', 1)[0]
