// Snapvere by Brendigo
//! Explicit bounded full-library indexing over registered original files.

use super::*;
use crate::models::{MediaIndexCursor, MediaIndexPage};
use std::sync::Mutex;

// A continuation is valid only for the next page actually issued by this
// process. A restarted scan invalidates an abandoned continuation.
static NEXT_PAGE: Mutex<Option<(String, String)>> = Mutex::new(None);

fn begin_page(
    expected: &mut Option<(String, String)>,
    cursor: Option<&MediaIndexCursor>,
    revision: &str,
) -> Result<String, String> {
    let Some(cursor) = cursor else {
        *expected = None;
        return Ok(String::new());
    };
    if cursor.revision != revision
        || !expected
            .as_ref()
            .is_some_and(|(issued_revision, issued_id)| {
                issued_revision == revision && issued_id == &cursor.after_id
            })
    {
        return Err("Invalid or outdated index continuation; restart indexing".into());
    }
    *expected = None;
    Ok(cursor.after_id.clone())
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
    let (revision, total, processed, items) = {
        let db = lock(&state.db);
        let revision = db.gallery_revision().map_err(estr)?.to_string();
        let after = begin_page(&mut expected, cursor.as_ref(), &revision)?;
        let (total, processed, items) = db.index_page(&after).map_err(estr)?;
        (revision, total, processed, items)
    };
    let mut result = MediaIndexPage {
        total,
        processed,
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
    if db.gallery_revision().map_err(estr)?.to_string() != revision {
        return Err("Gallery changed; restart indexing".into());
    }
    if result.processed < total {
        let after_id = after.ok_or("Index made no progress")?;
        *expected = Some((revision.clone(), after_id.clone()));
        result.next = Some(MediaIndexCursor { after_id, revision });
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
        let mut cursor = MediaIndexCursor {
            after_id: "last".into(),
            revision: "5".into(),
        };
        assert!(begin_page(&mut expected, Some(&cursor), "5").is_err());
        assert_eq!(begin_page(&mut expected, None, "5").unwrap(), "");
        expected = Some(("5".into(), "first".into()));
        assert!(begin_page(&mut expected, Some(&cursor), "5").is_err());
        cursor.after_id = "first".into();
        assert!(begin_page(&mut expected, Some(&cursor), "6").is_err());
        assert_eq!(
            begin_page(&mut expected, Some(&cursor), "5").unwrap(),
            "first"
        );
        assert!(begin_page(&mut expected, Some(&cursor), "5").is_err());
        expected = Some(("5".into(), "first".into()));
        assert_eq!(begin_page(&mut expected, None, "5").unwrap(), "");
        assert!(begin_page(&mut expected, Some(&cursor), "5").is_err());
    }
}
