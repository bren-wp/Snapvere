// Snapvere by Brendigo
//! Read-only exact duplicate scan over actual, bounded local media bytes.
use super::*;
use crate::models::{DuplicateMatch, DuplicateReport};

const MAX_SCAN_BYTES: u64 = 16 * 1024 * 1024 * 1024;

pub(super) fn find(app: &AppHandle, id: &str) -> Result<DuplicateReport, String> {
    let _guard = image_export::SaveAsGuard::acquire()?;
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
    if original.size_bytes == 0 || original.size_bytes > MAX_SCAN_BYTES {
        return Err("Media exceeds verification limit".into());
    }
    let (_, digest) =
        crate::media_journal::digest_file(Path::new(&original.file_path), original.size_bytes)?;
    let (candidates, items) = {
        let db = lock(&state.db);
        db.check_media_digest(id, &digest).map_err(estr)?;
        db.duplicate_candidates(id, original.size_bytes, &digest)
            .map_err(estr)?
    };
    let mut report = DuplicateReport {
        candidates,
        checked: 0,
        unavailable: 0,
        matches: Vec::new(),
    };
    let mut remaining = MAX_SCAN_BYTES;
    for item in items {
        if item.size_bytes > remaining {
            break;
        }
        remaining -= item.size_bytes;
        {
            let db = lock(&state.db);
            if db.has_pending_rename(&item.id).map_err(estr)?
                || db.pending_delete(&item.id).map_err(estr)?.is_some()
            {
                report.unavailable += 1;
                continue;
            }
        }
        let Ok((_, actual)) =
            crate::media_journal::digest_file(Path::new(&item.file_path), item.size_bytes)
        else {
            report.unavailable += 1;
            continue;
        };
        if lock(&state.db)
            .check_media_digest(&item.id, &actual)
            .is_err()
        {
            report.unavailable += 1;
            continue;
        }
        report.checked += 1;
        if actual == digest {
            report.matches.push(DuplicateMatch {
                id: item.id,
                name: item.name,
            });
        }
    }
    Ok(report)
}
