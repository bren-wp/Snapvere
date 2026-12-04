// Snapvere by Brendigo
//! Explicit bounded full-library indexing over registered original files.

use super::*;
use crate::models::{MediaIndexCursor, MediaIndexPage};
use std::sync::Mutex;

// A continuation is valid only for the next page actually issued by this
// process. A restarted scan invalidates an abandoned continuation.
struct ScanProgress {
    cursor: MediaIndexCursor,
    total: u64,
    processed: u64,
}

static NEXT_PAGE: Mutex<Option<ScanProgress>> = Mutex::new(None);

fn begin_page(
    expected: &mut Option<ScanProgress>,
    cursor: Option<&MediaIndexCursor>,
    revision: &str,
    count: impl FnOnce() -> Result<u64, String>,
) -> Result<ScanProgress, String> {
    let Some(cursor) = cursor else {
        *expected = None;
        return Ok(ScanProgress {
            cursor: MediaIndexCursor {
                after_id: String::new(),
                revision: revision.to_owned(),
                scan_id: Uuid::new_v4().to_string(),
            },
            total: count()?,
            processed: 0,
        });
    };
    if cursor.revision != revision
        || !expected
            .as_ref()
            .is_some_and(|progress| &progress.cursor == cursor)
    {
        return Err("Invalid or outdated index continuation; restart indexing".into());
    }
    expected
        .take()
        .ok_or("Index continuation unavailable".into())
}

const MAX_FILE_BYTES: u64 = 16 * 1024 * 1024 * 1024;

fn observe(state: &AppState, shot: &Screenshot) -> Result<(String, bool, bool), String> {
    if shot.size_bytes == 0 || shot.size_bytes > MAX_FILE_BYTES {
        return Err("Media exceeds indexing limit".into());
    }
    {
        let db = lock(&state.db);
        if db.has_pending_rename(&shot.id).map_err(estr)?
            || db.pending_delete(&shot.id).map_err(estr)?.is_some()
        {
            return Err("Media operation pending".into());
        }
    }
    let still = shot.source != "recording"
        && matches!(shot.format.as_str(), "png" | "jpg" | "jpeg" | "webp");
    if still && shot.size_bytes <= visual_similarity::MAX_IMAGE_BYTES {
        if let Ok(digest) = visual_similarity::index_image(state, shot) {
            return Ok((digest, true, false));
        }
    }
    let (_, digest) =
        crate::media_journal::digest_file(Path::new(&shot.file_path), shot.size_bytes)?;
    lock(&state.db)
        .check_media_digest(&shot.id, &digest)
        .map_err(estr)?;
    Ok((digest, false, still))
}

pub(super) fn scan(
    app: &AppHandle,
    cursor: Option<MediaIndexCursor>,
) -> Result<MediaIndexPage, String> {
    let _guard = image_export::SaveAsGuard::acquire()?;
    let mut expected = NEXT_PAGE.lock().map_err(estr)?;
    let state = app.state::<AppState>();
    let (mut progress, items) = {
        let db = lock(&state.db);
        let revision = db.gallery_revision().map_err(estr)?.to_string();
        let progress = begin_page(&mut expected, cursor.as_ref(), &revision, || {
            db.index_total().map_err(estr)
        })?;
        let items = db.index_page(&progress.cursor.after_id).map_err(estr)?;
        (progress, items)
    };
    let mut result = MediaIndexPage {
        total: progress.total,
        processed: progress.processed,
        observed: 0,
        visual: 0,
        visual_unavailable: 0,
        unavailable: 0,
        candidate_groups: None,
        candidate_files: None,
        next: None,
    };
    let mut remaining = MAX_FILE_BYTES;
    let mut after = None;
    for shot in items {
        // Small image decode may fall back to streaming; budget for both reads.
        let cost = shot.size_bytes.saturating_mul(
            if shot.size_bytes <= visual_similarity::MAX_IMAGE_BYTES {
                2
            } else {
                1
            },
        );
        if cost > remaining && shot.size_bytes <= MAX_FILE_BYTES {
            break;
        }
        remaining = remaining.saturating_sub(cost);
        match observe(&state, &shot) {
            Ok((digest, visual, visual_unavailable)) => {
                lock(&state.db)
                    .store_observed_digest(&shot.id, &digest)
                    .map_err(estr)?;
                result.observed += 1;
                result.visual += u64::from(visual);
                result.visual_unavailable += u64::from(visual_unavailable);
            }
            Err(_) => {
                lock(&state.db).forget_observation(&shot.id).map_err(estr)?;
                result.unavailable += 1;
            }
        }
        result.processed += 1;
        after = Some(shot.id);
    }
    let db = lock(&state.db);
    if db.gallery_revision().map_err(estr)?.to_string() != progress.cursor.revision {
        return Err("Gallery changed; restart indexing".into());
    }
    if result.processed > progress.total {
        return Err("Invalid index progress; restart indexing".into());
    }
    if result.processed < progress.total {
        progress.cursor.after_id = after.ok_or("Index made no progress")?;
        progress.processed = result.processed;
        result.next = Some(progress.cursor.clone());
        *expected = Some(progress);
    } else {
        let (groups, files) = db.observed_duplicate_groups().map_err(estr)?;
        result.candidate_groups = Some(groups);
        result.candidate_files = Some(files);
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn continuation_cannot_skip_replay_or_cross_gallery_revisions() {
        let mut expected = None;
        let mut first = begin_page(&mut expected, None, "5", || Ok(70)).unwrap();
        assert_eq!(first.total, 70);
        assert_eq!(first.processed, 0);
        first.cursor.after_id = "first".into();
        first.processed = 32;
        let cursor = first.cursor.clone();
        let mut wrong = cursor.clone();
        wrong.after_id = "last".into();
        let no_count = || panic!("Continuation must not recount the library");
        assert!(begin_page(&mut expected, Some(&cursor), "5", no_count).is_err());
        expected = Some(first);
        assert!(begin_page(&mut expected, Some(&wrong), "5", no_count).is_err());
        assert!(begin_page(&mut expected, Some(&cursor), "6", no_count).is_err());
        let next = begin_page(&mut expected, Some(&cursor), "5", no_count).unwrap();
        assert_eq!(next.processed, 32);
        assert_eq!(next.total, 70);
        assert!(begin_page(&mut expected, Some(&cursor), "5", no_count).is_err());

        let mut restarted = begin_page(&mut expected, None, "5", || Ok(70)).unwrap();
        assert_ne!(restarted.cursor.scan_id, cursor.scan_id);
        restarted.cursor.after_id = cursor.after_id.clone();
        restarted.processed = 32;
        let new_cursor = restarted.cursor.clone();
        expected = Some(restarted);
        assert!(begin_page(&mut expected, Some(&cursor), "5", no_count).is_err());
        assert!(begin_page(&mut expected, Some(&new_cursor), "5", no_count).is_ok());
    }
}
