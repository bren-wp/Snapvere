// Snapvere by Brendigo
//! Shared streaming, journal-backed copy operation for single and batch duplication.

use super::*;

pub(super) fn duplicate_one(app: &AppHandle, id: &str) -> Result<Screenshot, String> {
    duplicate_with_batch(app, id, None)
}

fn duplicate_with_batch(
    app: &AppHandle,
    id: &str,
    operation: Option<&str>,
) -> Result<Screenshot, String> {
    use std::io::{Seek, SeekFrom};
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
    copy.created_at = crate::clock::unix_millis();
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
    {
        let db = lock(&state.db);
        if let Some(operation) = operation {
            db.begin_batch_duplicate_intent(operation, id, &copy, &digest)
                .map_err(estr)?;
        } else {
            db.begin_media_intent(&copy, &digest).map_err(estr)?;
        }
    }
    let mut writer = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&staged)
        .map_err(estr)?;
    crate::streaming::copy_exact(&mut reader, &mut writer, copy.size_bytes, &digest)
        .map_err(estr)?;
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
    ticket: &batch_control::Ticket,
) -> Result<crate::models::BatchExportReport, String> {
    let _guard = image_export::SaveAsGuard::acquire()?;
    let state = app.state::<AppState>();
    batch_control::run(ids, ticket, &state.db, "duplicate", |id| {
        duplicate_with_batch(app, id, Some(ticket.id())).map(|_| ())
    })
}

pub(super) fn move_batch(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
    ids: &[String],
    ticket: &batch_control::Ticket,
) -> Result<crate::models::BatchExportReport, String> {
    #[cfg(any(windows, target_os = "linux"))]
    {
        use tauri_plugin_dialog::DialogExt;

        let _guard = image_export::SaveAsGuard::acquire()?;
        if ticket.stopped() {
            return Ok(batch_control::cancelled());
        }
        let selected = app
            .dialog()
            .file()
            .set_parent(window)
            .set_title("Snapvere")
            .blocking_pick_folder();
        let Some(selected) = selected else {
            return Ok(batch_control::cancelled());
        };
        let folder = selected.into_path().map_err(estr)?;
        let state = app.state::<AppState>();
        batch_control::run(ids, ticket, &state.db, "move", |id| {
            let shot = crate::media_journal::move_media_with_batch(
                &lock(&state.db),
                id,
                &folder,
                Some(ticket.id()),
            )
            .map_err(estr)?;
            allow_media_dirs(app, std::slice::from_ref(&shot));
            Ok(())
        })
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = (app, window, ids, ticket);
        Err("Native move is unsupported on this platform".into())
    }
}

pub(super) fn delete_batch(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
    ids: &[String],
    ticket: &batch_control::Ticket,
) -> Result<crate::models::BatchExportReport, String> {
    let _guard = image_export::SaveAsGuard::acquire()?;
    if ticket.stopped() {
        return Ok(batch_control::cancelled());
    }
    let state = app.state::<AppState>();
    let snapshots = {
        let db = lock(&state.db);
        ids.iter()
            .map(|id| db.get(id).map_err(estr)?.ok_or("Media unavailable".into()))
            .collect::<Result<Vec<_>, String>>()?
    };
    let language = get_app_language(window.clone(), app.clone())?;
    let labels = crate::tray_locale::deletion_labels(&language);
    let (title, warning) = crate::tray_locale::batch_deletion_labels(&language);
    let names = snapshots
        .iter()
        .take(8)
        .map(|shot| {
            shot.name
                .chars()
                .filter(|ch| {
                    !ch.is_control()
                        && !matches!(*ch, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
                })
                .take(100)
                .collect::<String>()
        })
        .collect::<Vec<_>>()
        .join("\n");
    let message = format!("{} · {}\n\n{}\n\n{}", title, ids.len(), names, warning);
    let confirmed =
        crate::native_consent::confirm(app, window, title, &message, labels[3], labels[4])?;
    if !confirmed {
        return Ok(batch_control::cancelled());
    }
    batch_control::run(ids, ticket, &state.db, "delete", |id| {
        let snapshot = snapshots
            .iter()
            .find(|shot| shot.id == id)
            .ok_or("Media unavailable")?;
        let mut db = lock(&state.db);
        let current = db.get(id).map_err(estr)?.ok_or("Media unavailable")?;
        if current.file_path != snapshot.file_path
            || current.thumb_path != snapshot.thumb_path
            || current.size_bytes != snapshot.size_bytes
            || current.name != snapshot.name
        {
            return Err("Gallery item changed during confirmation".into());
        }
        crate::gallery_delete::delete_with_batch(&mut db, id, Some(ticket.id())).map_err(estr)
    })
}
