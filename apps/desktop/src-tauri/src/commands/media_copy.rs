// Snapvere by Brendigo
//! Shared streaming, journal-backed copy operation for single and batch duplication.

use super::*;

pub(super) fn duplicate_one(app: &AppHandle, id: &str) -> Result<Screenshot, String> {
    use std::io::{Read, Seek, SeekFrom};
    let state = app.state::<AppState>();
    let original = {
        let db = lock(&state.db);
        if db.has_pending_rename(id).map_err(estr)?
            || db.pending_delete(id).map_err(estr)?.is_some()
        {
            return Err("Media operation pending".into());
        }
        db.get(id).map_err(estr)?.ok_or("Media unavailable")?
    };
    if original.size_bytes == 0 || original.size_bytes > 16 * 1024 * 1024 * 1024 {
        return Err("Media exceeds duplication limit".into());
    }
    let source = Path::new(&original.file_path);
    let extension = match original.format.as_str() {
        "jpeg" => "jpg",
        ext @ ("png" | "jpg" | "webp" | "gif" | "mp4") => ext,
        _ => return Err("Unsupported media format".into()),
    };
    let dir = gallery_dir(app)?;
    fs::create_dir_all(&dir).map_err(estr)?;
    let (name, destination) =
        crate::media_journal::reserve_media_path(&lock(&state.db), &dir, extension)?;
    let mut copy = original.clone();
    copy.id = Uuid::new_v4().to_string();
    copy.name = name;
    copy.format = extension.to_owned();
    copy.file_path = destination
        .to_str()
        .ok_or("Invalid destination path")?
        .to_owned();
    copy.thumb_path = None;
    copy.created_at = Utc::now().timestamp_millis();
    copy.is_uploaded = false;
    copy.tags.clear();
    let (mut reader, digest) = crate::media_journal::digest_file(source, original.size_bytes)?;
    lock(&state.db)
        .check_media_digest(id, &digest)
        .map_err(estr)?;
    reader.seek(SeekFrom::Start(0)).map_err(estr)?;
    let staged = if copy.source == CaptureSource::Recording.as_str() {
        crate::media_journal::recording_write_path(&destination, &copy.id)?
    } else {
        crate::media_journal::capture_write_path(&copy)?
    };
    lock(&state.db)
        .begin_media_intent(&copy, &digest)
        .map_err(estr)?;
    let mut writer = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&staged)
        .map_err(estr)?;
    let copied =
        std::io::copy(&mut (&mut reader).take(copy.size_bytes), &mut writer).map_err(estr)?;
    if copied != copy.size_bytes || reader.read(&mut [0_u8; 1]).map_err(estr)? != 0 {
        return Err("Media changed during duplication".into());
    }
    writer.sync_all().map_err(estr)?;
    drop(writer);
    drop(reader);
    crate::media_journal::publish_capture(&copy, &digest)?;
    commit_gallery_registration(
        &copy,
        || lock(&state.db).finish_media_intent(&copy),
        || notify_gallery_registration(app, &copy),
    )?;
    Ok(copy)
}

pub(super) fn duplicate_batch(
    app: &AppHandle,
    ids: &[String],
) -> Result<crate::models::BatchExportReport, String> {
    pro_batch::validate_ids(ids)?;
    let _guard = image_export::SaveAsGuard::acquire()?;
    let inputs = ids.iter().map(|id| (id.clone(), id.as_str()));
    let items = pro_batch::export_results(inputs, |id| duplicate_one(app, id).map(|_| ()));
    Ok(crate::models::BatchExportReport {
        cancelled: false,
        items,
    })
}

pub(super) fn move_batch(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
    ids: &[String],
) -> Result<crate::models::BatchExportReport, String> {
    pro_batch::validate_ids(ids)?;
    #[cfg(any(windows, target_os = "linux"))]
    {
        use tauri_plugin_dialog::DialogExt;

        let _guard = image_export::SaveAsGuard::acquire()?;
        let selected = app
            .dialog()
            .file()
            .set_parent(window)
            .set_title("Snapvere")
            .blocking_pick_folder();
        let Some(selected) = selected else {
            return Ok(crate::models::BatchExportReport {
                cancelled: true,
                items: Vec::new(),
            });
        };
        let folder = selected.into_path().map_err(estr)?;
        let state = app.state::<AppState>();
        let inputs = ids.iter().map(|id| (id.clone(), id.as_str()));
        let items = pro_batch::export_results(inputs, |id| {
            let shot =
                crate::media_journal::move_media(&lock(&state.db), id, &folder).map_err(estr)?;
            allow_media_dirs(app, std::slice::from_ref(&shot));
            Ok(())
        });
        Ok(crate::models::BatchExportReport {
            cancelled: false,
            items,
        })
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = (app, window);
        Err("Native move is unsupported on this platform".into())
    }
}
