// Snapvere by Brendigo
//! Native authority for the registered original associated with an editor launch.
use super::*;
use std::io::{Read, Seek, SeekFrom};

const MAX_SOURCE_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Clone)]
struct EditorSource {
    token: String,
    id: String,
    path: PathBuf,
    size: u64,
    digest: String,
    dimensions: (u32, u32),
    project_source: Option<String>,
}

static SESSION: std::sync::Mutex<Option<EditorSource>> = std::sync::Mutex::new(None);

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorRequest {
    path_b64: String,
    session: String,
    project_source: Option<String>,
}

pub(super) fn active() -> bool {
    // A busy authorization is an active editor, not permission to exit.
    // Avoid blocking the UI thread on an in-flight native publication.
    SESSION.try_lock().map_or(true, |slot| slot.is_some())
}

pub(super) fn request() -> Option<EditorRequest> {
    use base64::Engine;
    lock(&SESSION).as_ref().map(|source| EditorRequest {
        path_b64: base64::engine::general_purpose::STANDARD
            .encode(source.path.to_string_lossy().as_bytes()),
        session: source.token.clone(),
        project_source: source.project_source.clone(),
    })
}

pub(super) fn close(token: &str) -> Result<(), String> {
    let mut slot = lock(&SESSION);
    matching_session(&slot, token)?;
    *slot = None;
    Ok(())
}

fn matching_session(slot: &Option<EditorSource>, token: &str) -> Result<EditorSource, String> {
    slot.as_ref()
        .filter(|source| source.token == token)
        .cloned()
        .ok_or_else(|| "Editor source session unavailable".to_string())
}

fn registered_identity(
    app: &AppHandle,
    id: &str,
    expected_path: &Path,
    expected_size: u64,
) -> Result<(String, (u32, u32)), String> {
    if expected_size == 0 || expected_size > MAX_SOURCE_BYTES {
        return Err("Editor source exceeds supported size".into());
    }
    let (path, mut file) = media_path(app, id)?;
    if path != expected_path {
        return Err("Editor source path changed".into());
    }
    let stamp = crate::media_source::SourceStamp::capture(&file, expected_size).map_err(estr)?;
    let mut header = [0_u8; 24];
    file.read_exact(&mut header).map_err(estr)?;
    let dimensions = png_dimensions(&header)?;
    file.seek(SeekFrom::Start(0)).map_err(estr)?;
    let (file, digest) =
        crate::media_journal::digest_opened_file(file, expected_size, expected_size)?;
    stamp.verify(&file).map_err(estr)?;
    let state = app.state::<AppState>();
    lock(&state.db)
        .check_media_digest(id, &digest)
        .map_err(estr)?;
    Ok((digest, dimensions))
}

fn png_dimensions(header: &[u8]) -> Result<(u32, u32), String> {
    image_export::validate_editor_png_header(header)?;
    Ok((
        u32::from_be_bytes(header[16..20].try_into().map_err(estr)?),
        u32::from_be_bytes(header[20..24].try_into().map_err(estr)?),
    ))
}

pub(super) fn validate_project_dimensions(
    payload: &str,
    dimensions: (u32, u32),
) -> Result<(), String> {
    if payload.len() > crate::db::editor_projects::MAX_BYTES {
        return Err("Project exceeds storage limit".into());
    }
    let value: serde_json::Value = serde_json::from_str(payload).map_err(estr)?;
    if value["width"].as_u64() != Some(u64::from(dimensions.0))
        || value["height"].as_u64() != Some(u64::from(dimensions.1))
    {
        return Err("Project dimensions differ from registered source".into());
    }
    Ok(())
}

pub(super) fn begin(app: &AppHandle, shot: &Screenshot) -> Result<String, String> {
    if shot.format != "png" {
        return Err("Unsupported editor source".into());
    }
    let path = PathBuf::from(&shot.file_path);
    let (digest, dimensions) = registered_identity(app, &shot.id, &path, shot.size_bytes)?;
    let state = app.state::<AppState>();
    let project_source = lock(&state.db)
        .unique_bound_editor_source(&shot.id, &digest)
        .map_err(estr)?;
    let token = Uuid::new_v4().simple().to_string();
    let mut slot = lock(&SESSION);
    if slot.is_some() {
        return Err("Close the current image editor before editing another capture".into());
    }
    *slot = Some(EditorSource {
        token: token.clone(),
        id: shot.id.clone(),
        path,
        size: shot.size_bytes,
        digest,
        dimensions,
        project_source,
    });
    Ok(token)
}

pub(super) fn revoke(token: &str) {
    let mut slot = lock(&SESSION);
    if slot.as_ref().is_some_and(|source| source.token == token) {
        *slot = None;
    }
}

pub(super) fn with_authorized<T>(
    app: &AppHandle,
    token: &str,
    operation: impl FnOnce((u32, u32)) -> Result<T, String>,
) -> Result<T, String> {
    with_authorized_source(app, token, |dimensions, _, _| operation(dimensions))
}

pub(super) fn with_authorized_source<T>(
    app: &AppHandle,
    token: &str,
    operation: impl FnOnce((u32, u32), &str, &str) -> Result<T, String>,
) -> Result<T, String> {
    let source = matching_session(&lock(&SESSION), token)?;
    let (digest, dimensions) = registered_identity(app, &source.id, &source.path, source.size)?;
    if source.digest != digest || source.dimensions != dimensions {
        return Err("Editor source content changed".into());
    }
    // Serialize the short publication/read boundary against session replacement.
    // Never call a native picker while holding this lock.
    let slot = lock(&SESSION);
    matching_session(&slot, token)?;
    let result = operation(dimensions, &source.id, &source.digest);
    drop(slot);
    result
}

pub(super) fn authorize(app: &AppHandle, token: &str) -> Result<(u32, u32), String> {
    with_authorized(app, token, Ok)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_source_dimensions_reject_mismatched_projects() {
        let mut header = [0_u8; 24];
        header[..8].copy_from_slice(b"\x89PNG\r\n\x1a\n");
        header[12..16].copy_from_slice(b"IHDR");
        header[16..20].copy_from_slice(&100_u32.to_be_bytes());
        header[20..24].copy_from_slice(&50_u32.to_be_bytes());
        let dimensions = png_dimensions(&header).unwrap();
        assert_eq!(dimensions, (100, 50));
        assert!(validate_project_dimensions(r#"{"width":100,"height":50}"#, dimensions).is_ok());
        assert!(validate_project_dimensions(r#"{"width":50,"height":100}"#, dimensions).is_err());
        assert!(validate_project_dimensions(r#"{"width":100}"#, dimensions).is_err());
        assert!(validate_project_dimensions("invalid", dimensions).is_err());
        header[16..20].copy_from_slice(&32769_u32.to_be_bytes());
        assert!(png_dimensions(&header).is_err());
        assert!(png_dimensions(&header[..20]).is_err());
    }

    #[test]
    fn editor_tokens_cannot_select_another_source_session() {
        let source = EditorSource {
            token: "current-token".into(),
            id: "capture".into(),
            path: PathBuf::from("capture.png"),
            size: 42,
            digest: "a".repeat(64),
            dimensions: (100, 50),
            project_source: None,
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
