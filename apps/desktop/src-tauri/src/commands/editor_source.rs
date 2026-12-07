// Snapvere by Brendigo
//! Native authority for the registered original associated with an editor launch.
use super::*;

const MAX_SOURCE_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Clone)]
struct EditorSource {
    token: String,
    id: String,
    path: PathBuf,
    size: u64,
    digest: String,
}

static SESSION: std::sync::Mutex<Option<EditorSource>> = std::sync::Mutex::new(None);

fn matching_session(slot: &Option<EditorSource>, token: &str) -> Result<EditorSource, String> {
    slot.as_ref()
        .filter(|source| source.token == token)
        .cloned()
        .ok_or_else(|| "Editor source session unavailable".to_string())
}

fn registered_digest(
    app: &AppHandle,
    id: &str,
    expected_path: &Path,
    expected_size: u64,
) -> Result<String, String> {
    if expected_size == 0 || expected_size > MAX_SOURCE_BYTES {
        return Err("Editor source exceeds supported size".into());
    }
    let (path, file) = media_path(app, id)?;
    if path != expected_path {
        return Err("Editor source path changed".into());
    }
    let (_, digest) =
        crate::media_journal::digest_opened_file(file, expected_size, MAX_SOURCE_BYTES)?;
    let state = app.state::<AppState>();
    lock(&state.db)
        .check_media_digest(id, &digest)
        .map_err(estr)?;
    Ok(digest)
}

pub(super) fn begin(app: &AppHandle, shot: &Screenshot) -> Result<String, String> {
    if shot.format != "png" {
        return Err("Unsupported editor source".into());
    }
    let path = PathBuf::from(&shot.file_path);
    let digest = registered_digest(app, &shot.id, &path, shot.size_bytes)?;
    let token = Uuid::new_v4().simple().to_string();
    *lock(&SESSION) = Some(EditorSource {
        token: token.clone(),
        id: shot.id.clone(),
        path,
        size: shot.size_bytes,
        digest,
    });
    Ok(token)
}

pub(super) fn revoke(token: &str) {
    let mut slot = lock(&SESSION);
    if slot.as_ref().is_some_and(|source| source.token == token) {
        *slot = None;
    }
}

pub(super) fn authorize(app: &AppHandle, token: &str) -> Result<(), String> {
    // Do not hold the session lock while reading the source or querying SQLite.
    let source = matching_session(&lock(&SESSION), token)?;
    let digest = registered_digest(app, &source.id, &source.path, source.size)?;
    if source.digest != digest {
        return Err("Editor source content changed".into());
    }
    matching_session(&lock(&SESSION), token)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn editor_tokens_cannot_select_another_source_session() {
        let source = EditorSource {
            token: "current-token".into(),
            id: "capture".into(),
            path: PathBuf::from("capture.png"),
            size: 42,
            digest: "a".repeat(64),
        };
        let slot = Some(source);
        assert!(matching_session(&None, "current-token").is_err());
        assert!(matching_session(&slot, "").is_err());
        assert!(matching_session(&slot, "old-token").is_err());
        assert_eq!(
            matching_session(&slot, "current-token").unwrap().id,
            "capture"
        );
    }
}
