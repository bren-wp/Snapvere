#!/usr/bin/env python3
# Snapvere by Brendigo
"""Fail CI if the unified distribution loses tools, native security or release assets.

Source-level policy only: not a substitute for executable signature,
filesystem sandbox, Fedora QA, or paid-license/hosted-backend validation.
"""
import json
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
read = lambda p: (root / p).read_text(encoding="utf-8")
config = json.loads(read("apps/desktop/src-tauri/tauri.conf.json"))
assert config["productName"] == "Snapvere"
assert config["identifier"] == "com.brendigo.snapvere"
assert not (root / "apps/desktop/src-tauri/tauri.pro.conf.json").exists()
assert not re.search(r"(?m)^pro\s*=", read("apps/desktop/src-tauri/Cargo.toml")), "Retired edition build flag remains"
# Catch retired Cargo feature references in all native sources, not only
# the media modules that previously gated studio functionality.
for source_path in (root / "apps/desktop/src-tauri").rglob("*.rs"):
    if "target" in source_path.relative_to(root / "apps/desktop/src-tauri").parts:
        continue
    source = source_path.read_text(encoding="utf-8")
    assert not re.search(r'\bfeature\s*=\s*"pro"', source), (
        f"Retired Pro feature in {source_path.relative_to(root)}"
    )
commands = read("apps/desktop/src-tauri/src/commands.rs")
native = read("apps/desktop/src-tauri/src/commands/pro_batch.rs")
lib = read("apps/desktop/src-tauri/src/lib.rs")
assert 'mod pro_batch;' in commands
assert '#[cfg(feature = "pro")]\nmod pro_batch;' not in commands
assert 'Batch export is available in Snapvere Pro' not in commands
# The unified export command must authorize the home window before forwarding
# the persistent operation identity to the native picker and export journal.
export_command = commands.split("pub async fn pro_export_batch(", 1)[1].split("\n}\n", 1)[0]
assert re.search(r"operation_id:\s*String", export_command)
assert re.search(
    r'require_window_label\(window\.label\(\),\s*&\["home"\]\)\?;\s*'
    r'pro_batch::export\(app,\s*window,\s*ids,\s*preset,\s*operation_id\)\.await',
    export_command,
), "Batch export must retain its home-window authorization and operation identity"
export_native = native.split("pub(super) async fn export(", 1)[1].split("\n}\n", 1)[0]
for guard in ("validate_ids(&ids)?", "batch_control::begin(&operation)?",
              "blocking_pick_folder()", "PinnedDirectory::open(&selected_path)?",
              ".begin_export_batch(&operation,", ".start_export_item(&operation,",
              ".reserve_export_result(", ".record_export_stage(&operation,",
              ".finish_export_item(&operation,", ".skip_pending_file_batch_items(&operation)"):
    assert guard in export_native, f"Missing native export lifecycle guard: {guard}"
for first, second in (
    ("validate_ids(&ids)?", "blocking_pick_folder()"),
    ("blocking_pick_folder()", "PinnedDirectory::open(&selected_path)?"),
    ("PinnedDirectory::open(&selected_path)?", ".begin_export_batch(&operation,"),
    (".begin_export_batch(&operation,", ".start_export_item(&operation,"),
    (".start_export_item(&operation,", ".reserve_export_result("),
    (".reserve_export_result(", ".record_export_stage(&operation,"),
    (".record_export_stage(&operation,", ".finish_export_item(&operation,"),
):
    assert export_native.index(first) < export_native.index(second), f"Invalid native export ordering: {first}"
assert 'commands::pro_export_batch' in lib
for required in ("blocking_pick_folder()", "persist_noclobber(destination)", "sync_all()",
                 "validate_ids", "MAX_BATCH: usize = 100",
                 "PinnedDirectory::open", "open_bounded_source", "tempfile_in(parent)",
                 "OFlags::TMPFILE", "AtFlags::SYMLINK_FOLLOW", "linkat("):
    assert required in native, f"Missing secure Pro batch export guard: {required}"
shared_media = read("apps/desktop/src-tauri/src/pinned_directory.rs")
clipboard = read("apps/desktop/src-tauri/src/commands/gallery_helpers.rs")
for required in ("symlink_metadata", "metadata.nlink() != 1", "info.nNumberOfLinks != 1",
                 "O_NOFOLLOW", "O_NONBLOCK", "GetFileInformationByHandle", "PinnedDirectory::open"):
    assert required in shared_media, f"Missing shared source guard: {required}"
assert "open_bounded_source(path, MAX_CLIPBOARD_FILE_BYTES)" in clipboard
assert "file.read_exact(&mut bytes)" in clipboard and "reader.limits(limits)" in clipboard
assert "validate_copy_image" not in commands
copy_command = commands.split("pub async fn copy_media_image(", 1)[1].split("\n}\n", 1)[0]
assert "let (_path, file) = media_path(&app, &id)?" in copy_command
assert "decode_copy_image_file(file)?" in copy_command
assert "decode_copy_image(&path)" not in copy_command
assert "pub(super) fn decode_copy_image_file(file: fs::File)" in clipboard
assert "read_image_source(file, expected)?" in clipboard
for forbidden in ("reqwest::", "TcpStream::", "HttpClient::", "std::net::",
                  "ftp::", "WebSocket::"):
    assert forbidden not in native, f"Unexpected network API in Pro local export: {forbidden}"
quality = read(".github/workflows/quality.yml")
release = read(".github/workflows/release.yml")
for name, source in (("quality", quality), ("release", release)):
    assert "Snapvere-Pro-" not in source, f"{name}: separate Pro packages remain"
    assert "--config src-tauri/tauri.pro.conf.json" not in source
    assert "Snapvere-Setup.msi" not in source and "nsis,msi" not in source, f"{name}: retired MSI packaging remains"
    for artifact in (
        "Snapvere-Portable.exe", "Snapvere-Setup.exe", "Snapvere-Update.exe",
        "Snapvere-Linux-amd64.deb", "Snapvere-Linux-x86_64.AppImage",
    ):
        assert artifact in source, f"{name}: missing {artifact}"
assert "draft: true" in release and "prerelease: true" in release
assert 'gh api --method PATCH "repos/$repo/releases/$releaseId" -F draft=false -F prerelease=false' in release
assert 'repos/$repo/releases?per_page=100' in release, "Draft release must be queried by authorized list"
assert '$verified.tag_name -ne $tag' in release, "Verify identity after publication"
assert "SHA256SUMS.txt" in release and "SHA256SUMS-Linux.txt" in release
assert "Snapvere-update-stable.json" in release
assert "Snapvere-Pro-update-stable.json" not in release, "No unaudited Pro update feed"
assert "Snapvere-build-provenance.json" in release
windows_config = json.loads(read("apps/desktop/src-tauri/tauri.windows.conf.json"))
assert windows_config["bundle"]["targets"] == ["nsis"], "Windows bundles must exclude MSI"
assert "wix" not in config["bundle"].get("windows", {}), "Retired WiX settings remain"
# Studio tools must remain real workflows in the unified app.
pro_profiles = read("apps/desktop/src/lib/proProfiles.ts")
pro_selection = read("apps/desktop/src/lib/proSelection.ts")
pro_frame = read("apps/desktop/src/components/WindowFrame.tsx")
pro_home = read("apps/desktop/src/windows/Home.tsx")
pro_settings = read("apps/desktop/src/windows/Settings.tsx")
for preset in ("tutorial", "presentation", "compact", "webinar", "smooth", "archive", "social", "detailedGif"):
    assert f'"{preset}"' in pro_profiles, f"Missing professional preset: {preset}"
assert "length: 6" in pro_profiles, "Pro must retain six local custom profiles"
for action in ("all", "images", "videos", "recent", "tagged", "invert", "week", "large", "untagged"):
    assert f'"{action}"' in pro_selection, f"Missing Pro smart selection: {action}"
assert "PRO_BATCH_LIMIT = 100" in pro_selection
assert "IS_PRO" not in pro_frame and "snapvere-pro-edition-mark" not in pro_frame, "All windows must use the shared brand"
assert 'openSettings("recording")' in pro_home, "Pro recording profiles shortcut must open the real settings tab"
assert 'snapvere:settings-tab' in pro_settings, "Pro settings must honor tab navigation"
assert "selectProBatch" in pro_home, "Pro smart selection must be accessible"
for feature in ("summarizeProSelection", "retainLoadedProSelection", "proExportLock.current"):
    assert feature in pro_home, f"Missing Pro batch workspace safeguard: {feature}"
for required in ("BatchPreset", "MAX_IMAGE_PIXELS", "MAX_IMAGE_BYTES", "transform_exclusively", "SaveAsGuard::acquire", "still_format"):
    assert required in native, f"Missing Pro image export safeguard: {required}"
for preset in ("original", "png", "png1280", "png1920", "png3840", "webp", "webp1280", "webp1920"):
    assert f'"{preset}"' in native and f'value="{preset}"' in pro_home, f"Missing export preset: {preset}"
saved_workspaces = read("apps/desktop/src/lib/proSavedWorkspaces.ts")
for feature in ("saveExportProfile", "deleteExportProfile"):
    assert feature in saved_workspaces and feature in pro_home, f"Missing saved export profile capability: {feature}"
# Smart collections moved from WebView persistence to native transactional SQLite.
# Retain the legacy reader for migration, require all replacement IPC handlers
# and verify that the actual Home workspace invokes those replacements.
assert "readCollections()" in pro_home
smart_catalog = read("apps/desktop/src-tauri/src/db/collections.rs")
ipc_source = read("apps/desktop/src/lib/ipc.ts")
assert 'invoke<BatchExportReport>("pro_export_batch", { ids, preset, operationId })' in ipc_source
assert "ipc.proExportBatch([...proSelected], proExportPreset, operationId)" in pro_home
for frontend_call, command, db_method in (
    ("loadSmartCollections", "load_smart_collections", "import_smart_collections"),
    ("saveSmartCollection", "save_smart_collection", "save_smart_collection"),
    ("removeSmartCollection", "remove_smart_collection", "remove_smart_collection"),
):
    assert f"ipc.{frontend_call}(" in pro_home
    assert f'"{command}"' in ipc_source and f"commands::{command}" in lib
    assert f".{db_method}(" in commands and f"fn {db_method}(" in smart_catalog
assert "unchecked_transaction()" in smart_catalog and "tx.commit()?" in smart_catalog
assert "collection_migration" in smart_catalog
manual_catalog = read("apps/desktop/src-tauri/src/db/manual_collections.rs")
manual_panel = read("apps/desktop/src/components/home/ManualCollections.tsx")
assert "<ManualCollections" in pro_home
for frontend_call, command in (
    ("listManualCollections", "list_manual_collections"),
    ("createManualCollection", "create_manual_collection"),
    ("removeManualCollection", "remove_manual_collection"),
    ("changeManualCollectionMembers", "change_manual_collection_members"),
):
    assert f"ipc.{frontend_call}(" in manual_panel
    assert f'"{command}"' in ipc_source and f"commands::{command}" in lib
assert "manual_collection_members" in manual_catalog
assert "unchecked_transaction()" in manual_catalog and "tx.commit()?" in manual_catalog
assert "ipc.changeBatchMediaTag(" in pro_home and "commands::change_batch_media_tag" in lib
assert "SAVED_LIMIT = 12" in saved_workspaces
assert "BatchImageScratch" in native and "try_reserve_exact" in native
assert "tests/proSavedWorkspaces.test.mjs" in read("apps/desktop/package.json")
assert "tests/latestPreviewRequest.test.mjs" in read("apps/desktop/package.json")
frontend = read("apps/desktop/src/lib/edition.ts")
assert 'export const APP_NAME = "Snapvere";' in frontend
assert "VITE_SNAPVERE_EDITION" not in frontend
assert "IS_PRO" not in frontend
assert "export const STUDIO_ENABLED = true;" in frontend
for source in (pro_home, pro_settings, read("apps/desktop/src/components/viewer/VideoStage.tsx")):
    assert "STUDIO_ENABLED" in source and "IS_PRO" not in source, "Tools must not depend on legacy edition"
assert '#[cfg(feature = "pro")]' not in read("apps/desktop/src-tauri/src/record/audio.rs")
assert '#[cfg(feature = "pro")]' not in read("apps/desktop/src-tauri/src/record/worker.rs")
assert '#[cfg(feature = "pro")]' not in read("apps/desktop/src-tauri/src/record/linux_audio.rs")
print("Unified distribution verified: native security, explicit local export, five packages, draft-first release")
