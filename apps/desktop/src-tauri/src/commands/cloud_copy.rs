// Snapvere by Brendigo
//! Explicit, short-lived, non-destructive Cloud copy authorization.
use super::*;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri_plugin_dialog::DialogExt;

const TTL: Duration = Duration::from_secs(3600);
const MAX_ITEMS: usize = 20;
const MAX_BYTES: u64 = 2 * 1024 * 1024 * 1024;
static SESSION: Mutex<Option<Session>> = Mutex::new(None);
static AUTHORITY_EPOCH: AtomicU64 = AtomicU64::new(0);

struct Session {
    token: String,
    expires: Instant,
    allowed: HashMap<String, String>,
    share_token: Option<String>,
    download_token: Option<String>,
    directory: crate::pinned_directory::PinnedDirectory,
}

fn approved<'a>(session: &'a Session, token: &str) -> Result<&'a Session, String> {
    if session.token != token || session.expires <= Instant::now() {
        return Err("Cloud copy authorization expired".into());
    }
    Ok(session)
}

pub(super) fn start(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
    ids: Vec<String>,
    epoch: u64,
) -> Result<Option<String>, String> {
    if authority_epoch() != epoch {
        return Err("Cloud authorization ended before confirmation".into());
    }
    if ids.len() > MAX_ITEMS {
        return Err("Cloud selection exceeds limit".into());
    }
    if !ids.is_empty() {
        pro_batch::validate_ids(&ids)?;
    }
    let _guard = image_export::SaveAsGuard::acquire()?;
    let state = app.state::<AppState>();
    let mut allowed = HashMap::new();
    let mut names = Vec::new();
    let mut total = 0_u64;
    for id in ids {
        let shot = lock(&state.db)
            .get(&id)
            .map_err(estr)?
            .ok_or("Media unavailable")?;
        if shot.size_bytes == 0
            || !matches!(
                shot.format.as_str(),
                "png" | "jpg" | "jpeg" | "gif" | "webp" | "mp4"
            )
        {
            return Err("Unsupported Cloud media".into());
        }
        total = total
            .checked_add(shot.size_bytes)
            .ok_or("Cloud size limit")?;
        if total > MAX_BYTES {
            return Err("Cloud selection exceeds size limit".into());
        }
        let (path, _) = gallery_helpers::media_path(app, &id)?;
        let (_, digest) = crate::media_journal::digest_file(&path, shot.size_bytes)?;
        lock(&state.db)
            .check_media_digest(&id, &digest)
            .map_err(estr)?;
        allowed.insert(id, digest);
        let name: String = shot
            .name
            .chars()
            .filter(|ch| {
                !ch.is_control()
                    && !matches!(*ch, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
            })
            .take(80)
            .collect();
        names.push(name);
    }
    if authority_epoch() != epoch {
        return Err("Cloud authorization ended before confirmation".into());
    }
    let selected = app
        .dialog()
        .file()
        .set_parent(window)
        .set_title("Snapvere Cloud")
        .blocking_pick_folder();
    let Some(selected) = selected else {
        return Ok(None);
    };
    if authority_epoch() != epoch {
        return Err("Cloud authorization ended during confirmation".into());
    }
    let folder = selected.into_path().map_err(estr)?;
    let directory = crate::pinned_directory::PinnedDirectory::open(&folder)?;
    let language = get_app_language(window.clone(), app.clone())?;
    let labels = crate::tray_locale::cloud_copy_labels(&language);
    let message = format!(
        "{}\n\n{}\n{:.2} MiB\n\n{}",
        labels[1],
        names.join("\n"),
        total as f64 / 1048576.0,
        folder.display()
    );
    if !crate::native_consent::confirm(app, window, labels[0], &message, labels[2], labels[3])? {
        return Ok(None);
    }
    let token = Uuid::new_v4().to_string();
    let mut slot = lock(&SESSION);
    if AUTHORITY_EPOCH.load(Ordering::Acquire) != epoch {
        return Err("Cloud authorization ended during confirmation".into());
    }
    if let Some(previous) = slot.take() {
        revoke(previous);
    }
    *slot = Some(Session {
        token: token.clone(),
        expires: Instant::now() + TTL,
        allowed,
        share_token: None,
        download_token: None,
        directory,
    });
    Ok(Some(token))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudCopyUpload {
    pub token: String,
    pub size: u64,
    pub sha256: String,
    pub name: String,
}

pub(super) fn upload(app: &AppHandle, session: &str, id: &str) -> Result<CloudCopyUpload, String> {
    let _guard = image_export::SaveAsGuard::acquire()?;
    let (expected, epoch) = {
        let slot = lock(&SESSION);
        let expected = approved(
            slot.as_ref()
                .ok_or("Cloud copy authorization unavailable")?,
            session,
        )?
        .allowed
        .get(id)
        .cloned()
        .ok_or("Media was not approved")?;
        (expected, authority_epoch())
    };
    let state = app.state::<AppState>();
    let shot = lock(&state.db)
        .get(id)
        .map_err(estr)?
        .ok_or("Media unavailable")?;
    let (path, _) = gallery_helpers::media_path(app, id)?;
    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .filter(|value| {
            !value.is_empty()
                && value.len() <= 240
                && !value.contains(['/', '\\'])
                && !value.chars().any(char::is_control)
        })
        .map(str::to_owned)
        .ok_or("Unsupported Cloud media filename")?;
    let source = gallery_helpers::ShareSource::open(&path, shot.size_bytes)?;
    let info = gallery_helpers::begin_confirmed_share(path, source, Some(epoch))?;
    let valid =
        info.sha256 == expected && lock(&state.db).check_media_digest(id, &info.sha256).is_ok();
    let mut slot = lock(&SESSION);
    if !valid
        || authority_epoch() != epoch
        || slot
            .as_ref()
            .is_none_or(|value| approved(value, session).is_err())
    {
        gallery_helpers::close_confirmed_share(&info.token);
        return Err("Approved media changed or authorization ended".into());
    }
    if let Some(value) = slot.as_mut() {
        value.share_token = Some(info.token.clone());
    }
    Ok(CloudCopyUpload {
        token: info.token,
        size: info.size,
        sha256: info.sha256,
        name,
    })
}

pub(super) fn download(
    session: &str,
    id: &str,
    format: &str,
    size: u64,
    sha256: &str,
) -> Result<Option<String>, String> {
    let name = crate::update_download::cloud_name(id, format, size, sha256)?;
    let mut slot = lock(&SESSION);
    let value = slot
        .as_mut()
        .ok_or("Cloud copy authorization unavailable")?;
    approved(value, session)?;
    let current = value.directory.duplicate()?;
    let path = current.path.join(&name);
    match path.symlink_metadata() {
        Ok(_) => {
            let (file, actual) = crate::pinned_directory::open_pinned_child(
                &current,
                std::ffi::OsStr::new(&name),
                size,
                false,
            )?;
            let (_, digest) = crate::media_journal::digest_opened_file(file, actual, size)?;
            if digest != sha256 {
                return Err("Cloud copy conflicts with existing file".into());
            }
            Ok(None)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            let token = crate::update_download::cloud_begin(current, id, format, size, sha256)?;
            value.download_token = Some(token.clone());
            Ok(Some(token))
        }
        Err(error) => Err(estr(error)),
    }
}

// Serialize child operations with expiry checks, session replacement and
// revocation. A stop cannot leave an unguarded gap before a child operation.
// Once stop returns, no old child handle remains usable. An operation that
// acquired this lock before stop may finish first.
pub(super) fn with_transfer<T>(
    token: &str,
    operation: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    with_transfer_in(&SESSION, token, operation)
}

fn with_transfer_in<T>(
    sessions: &Mutex<Option<Session>>,
    token: &str,
    operation: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    let slot = lock(sessions);
    if let Some(value) = slot.as_ref() {
        let scoped = value.share_token.as_deref() == Some(token)
            || value.download_token.as_deref() == Some(token);
        if scoped && value.expires <= Instant::now() {
            return Err("Cloud copy authorization expired".into());
        }
    }
    let result = operation();
    drop(slot);
    result
}

fn revoke(value: Session) {
    if let Some(token) = value.share_token {
        gallery_helpers::close_confirmed_share(&token);
    }
    if let Some(token) = value.download_token {
        let _ = crate::update_download::cloud_abort(&token);
    }
}

// Invalidate pending native consent and all child handles together. This
// only removes authority; it never creates or broadens a Cloud permission.
pub(super) fn revoke_all() {
    let mut slot = lock(&SESSION);
    AUTHORITY_EPOCH.fetch_add(1, Ordering::AcqRel);
    if let Some(previous) = slot.take() {
        revoke(previous);
    }
    // Standalone Cloud uploads need not belong to a copy session either.
    gallery_helpers::revoke_cloud_share();
    // The standalone Cloud download shares the same native sink but need
    // not have a Cloud copy session. Revoke it under the same lock order.
    crate::update_download::cloud_abort_all();
}

pub(super) fn authority_epoch() -> u64 {
    AUTHORITY_EPOCH.load(Ordering::Acquire)
}

pub(super) fn with_authority_epoch<T>(
    epoch: u64,
    operation: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    with_authority_epoch_in(&SESSION, &AUTHORITY_EPOCH, epoch, operation)
}

fn with_authority_epoch_in<T>(
    sessions: &Mutex<Option<Session>>,
    authority: &AtomicU64,
    epoch: u64,
    operation: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    // Lock order: Cloud session -> Cloud sink. A revoked picker can never
    // publish a sink after logout, even if its native dialog was still open.
    let _slot = lock(sessions);
    if authority.load(Ordering::Acquire) != epoch {
        return Err("Cloud authorization ended during confirmation".into());
    }
    operation()
}

pub(super) fn stop(token: &str) {
    let mut slot = lock(&SESSION);
    if slot.as_ref().is_some_and(|value| value.token == token) {
        if let Some(previous) = slot.take() {
            revoke(previous);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pending_picker_cannot_publish_after_native_authority_changes() {
        let sessions = Mutex::new(None);
        let epoch = AtomicU64::new(1);
        assert_eq!(
            with_authority_epoch_in(&sessions, &epoch, 1, || Ok(42)),
            Ok(42)
        );
        epoch.fetch_add(1, Ordering::AcqRel);
        assert!(with_authority_epoch_in::<()>(&sessions, &epoch, 1, || {
            panic!("Revoked picker must not execute")
        })
        .is_err());
        assert_eq!(
            with_authority_epoch_in(&sessions, &epoch, 2, || Ok(43)),
            Ok(43)
        );
    }

    #[test]
    fn expired_or_wrong_copy_capability_is_rejected() {
        let root = tempfile::tempdir().unwrap();
        let directory =
            crate::pinned_directory::PinnedDirectory::open(&root.path().canonicalize().unwrap())
                .unwrap();
        let mut session = Session {
            token: "approved".into(),
            expires: Instant::now() + TTL,
            allowed: HashMap::new(),
            share_token: None,
            download_token: None,
            directory,
        };
        assert!(approved(&session, "approved").is_ok());
        assert!(approved(&session, "other").is_err());
        session.expires = Instant::now();
        assert!(approved(&session, "approved").is_err());
    }

    #[test]
    fn child_operation_holds_session_lock_and_rejects_expired_scope() {
        let root = tempfile::tempdir().unwrap();
        let directory =
            crate::pinned_directory::PinnedDirectory::open(&root.path().canonicalize().unwrap())
                .unwrap();
        let sessions = Mutex::new(Some(Session {
            token: "approved".into(),
            expires: Instant::now() + TTL,
            allowed: HashMap::new(),
            share_token: Some("share".into()),
            download_token: Some("download".into()),
            directory,
        }));
        assert_eq!(
            with_transfer_in(&sessions, "share", || {
                assert!(sessions.try_lock().is_err());
                Ok(7)
            }),
            Ok(7)
        );
        lock(&sessions).as_mut().unwrap().expires = Instant::now();
        for token in ["share", "download"] {
            assert!(with_transfer_in::<()>(&sessions, token, || {
                panic!("expired child operation must not execute");
            })
            .is_err());
        }
        // Independent, manually approved transfer handles still rely on
        // their own native token and expiry checks.
        assert_eq!(with_transfer_in(&sessions, "manual", || Ok(9)), Ok(9));
    }
}
