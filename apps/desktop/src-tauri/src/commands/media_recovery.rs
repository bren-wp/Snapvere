// Snapvere by Brendigo
//! Non-destructive export from the retained cross-volume recovery catalog.

use super::*;
use tauri_plugin_dialog::DialogExt;

pub(super) fn valid_token(token: &str) -> bool {
    uuid::Uuid::parse_str(token).is_ok_and(|value| value.to_string() == token)
}

fn original_name<'a>(
    token: &str,
    original: &'a Path,
    recovery: &Path,
) -> Result<&'a std::ffi::OsStr, String> {
    if !valid_token(token)
        || !original.is_absolute()
        || !recovery.is_absolute()
        || recovery != original.with_file_name(format!(".snapvere-move-{token}.rollback"))
    {
        return Err("Invalid recovery record".into());
    }
    let name = original.file_name().ok_or("Missing original filename")?;
    let extension = original
        .extension()
        .and_then(|value| value.to_str())
        .ok_or("Missing media extension")?;
    if !matches!(
        extension.to_ascii_lowercase().as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "mp4"
    ) {
        return Err("Unsupported media format".into());
    }
    Ok(name)
}

fn copy_recovery(
    source: &Path,
    destination: &Path,
    identity: &str,
    digest: &str,
) -> Result<(), String> {
    let (mut file, size) = crate::pinned_directory::open_bounded_source(source, u64::MAX)?;
    if crate::pinned_directory::file_identity(&file)? != identity {
        return Err("Recovery file identity changed".into());
    }
    pro_batch::publish_exclusively(destination, |writer| {
        crate::streaming::copy_exact(&mut file, writer, size, digest).map_err(estr)
    })
}

pub(super) fn export(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
    token: &str,
) -> Result<bool, String> {
    if !valid_token(token) {
        return Err("Invalid recovery token".into());
    }
    let _guard = image_export::SaveAsGuard::acquire()?;
    let state = app.state::<AppState>();
    let (original, recovery, digest, identity) = lock(&state.db)
        .retained_move_source(token)
        .map_err(estr)?;
    let source = Path::new(&recovery);
    let name = original_name(token, Path::new(&original), source)?;
    let selected = app
        .dialog()
        .file()
        .set_parent(window)
        .set_title("Snapvere")
        .blocking_pick_folder();
    let Some(selected) = selected else {
        return Ok(false);
    };
    let folder = selected.into_path().map_err(estr)?;
    let pinned = crate::pinned_directory::PinnedDirectory::open(&folder)?;
    copy_recovery(source, &pinned.path.join(name), &identity, &digest)?;
    pinned.sync_entries()?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retained_export_validates_identity_digest_and_never_overwrites() {
        let root = tempfile::tempdir().unwrap();
        let directory = root.path().canonicalize().unwrap();
        let token = Uuid::new_v4().to_string();
        let original = directory.join("capture.png");
        let source = directory.join(format!(".snapvere-move-{token}.rollback"));
        let target = directory.join("export.png");
        assert_eq!(
            original_name(&token, &original, &source).unwrap(),
            "capture.png"
        );
        assert!(original_name(&token, &original, &target).is_err());
        let bytes = b"original recovery data";
        fs::write(&source, bytes).unwrap();
        let (file, _) = crate::pinned_directory::open_bounded_source(&source, 1024).unwrap();
        let identity = crate::pinned_directory::file_identity(&file).unwrap();
        drop(file);
        let digest = crate::media_journal::digest_bytes(bytes);
        copy_recovery(&source, &target, &identity, &digest).unwrap();
        assert_eq!(fs::read(&target).unwrap(), bytes);
        assert!(copy_recovery(&source, &target, &identity, &digest).is_err());
        let invalid = directory.join("invalid.png");
        assert!(copy_recovery(&source, &invalid, &identity, &"0".repeat(64)).is_err());
        assert!(!invalid.exists());
        assert_eq!(fs::read(&source).unwrap(), bytes);
    }
}
