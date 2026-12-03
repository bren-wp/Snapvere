// Snapvere by Brendigo
//! Read-only exact duplicate scan over actual, bounded local media bytes.
use super::*;
use crate::models::{DuplicateMatch, DuplicateReport, DuplicateScanCursor};

const MAX_SCAN_BYTES: u64 = 16 * 1024 * 1024 * 1024;

pub(super) fn find(
    app: &AppHandle,
    id: &str,
    cursor: Option<DuplicateScanCursor>,
) -> Result<DuplicateReport, String> {
    let _guard = image_export::SaveAsGuard::acquire()?;
    let state = app.state::<AppState>();
    let revision = lock(&state.db)
        .gallery_revision()
        .map_err(estr)?
        .to_string();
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
    let offset = scan_offset(cursor.as_ref(), &revision, &digest)?;
    let (candidates, items) = {
        let db = lock(&state.db);
        db.check_media_digest(id, &digest).map_err(estr)?;
        db.duplicate_candidates(id, original.size_bytes, &digest, offset)
            .map_err(estr)?
    };
    let mut report = DuplicateReport {
        candidates,
        checked: 0,
        unavailable: 0,
        matches: Vec::new(),
        offset,
        next: None,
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
    finish_page(&state, &revision, &digest, report)
}

pub(super) fn scan_offset(
    cursor: Option<&DuplicateScanCursor>,
    revision: &str,
    digest: &str,
) -> Result<u32, String> {
    match cursor {
        None => Ok(0),
        Some(cursor)
            if cursor.offset > 0
                && cursor.revision == revision
                && cursor.reference_digest == digest =>
        {
            Ok(cursor.offset)
        }
        Some(_) => Err("Media or gallery changed; restart comparison".into()),
    }
}

pub(super) fn finish_page(
    state: &AppState,
    revision: &str,
    digest: &str,
    mut report: DuplicateReport,
) -> Result<DuplicateReport, String> {
    let current = lock(&state.db).gallery_revision().map_err(estr)?;
    if current.to_string() != revision {
        return Err("Gallery changed; restart comparison".into());
    }
    let processed = report.checked + report.unavailable;
    let end = u64::from(report.offset) + processed;
    if processed > 0 && end < report.candidates {
        report.next = Some(DuplicateScanCursor {
            offset: u32::try_from(end).map_err(estr)?,
            revision: revision.to_owned(),
            reference_digest: digest.to_owned(),
        });
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn continuation_rejects_changed_reference_or_gallery() {
        let cursor = DuplicateScanCursor {
            offset: 32,
            revision: "10".into(),
            reference_digest: "digest".into(),
        };
        assert_eq!(scan_offset(Some(&cursor), "10", "digest").unwrap(), 32);
        assert!(scan_offset(Some(&cursor), "11", "digest").is_err());
        assert!(scan_offset(Some(&cursor), "10", "changed").is_err());
        assert_eq!(scan_offset(None, "11", "changed").unwrap(), 0);
    }
}
