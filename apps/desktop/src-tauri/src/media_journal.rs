// Snapvere by Brendigo
//! Recover only explicitly journaled, byte-verified media. Never scan or delete
//! arbitrary user files. Missing or changed files remain pending for a later launch.

use std::fs::File;
use std::io::Read;
use std::path::Path;

use sha2::{Digest, Sha256};

use crate::db::Db;
use crate::models::Screenshot;

pub(crate) fn digest_bytes(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

pub(crate) fn digest_file(path: &Path, expected: u64) -> Result<(File, String), String> {
    let (mut file, size) = crate::pinned_directory::open_bounded_source(path, expected)?;
    if size != expected {
        return Err("Media size differs from journal".into());
    }
    let mut hasher = Sha256::new();
    let mut buffer = [0_u8; 64 * 1024];
    let mut remaining = expected;
    while remaining > 0 {
        let length = remaining.min(buffer.len() as u64) as usize;
        let count = file
            .read(&mut buffer[..length])
            .map_err(|e| e.to_string())?;
        if count == 0 {
            return Err("Media truncated during verification".into());
        }
        hasher.update(&buffer[..count]);
        remaining -= count as u64;
    }
    if file.read(&mut buffer[..1]).map_err(|e| e.to_string())? != 0
        || file.metadata().map_err(|e| e.to_string())?.len() != expected
    {
        return Err("Media changed during verification".into());
    }
    Ok((file, format!("{:x}", hasher.finalize())))
}

/// Rezerviraj fizički naziv bez prepisivanja postojećih datoteka.
pub(crate) fn reserve_media_path(
    db: &Db,
    dir: &Path,
    ext: &str,
) -> Result<(String, std::path::PathBuf), String> {
    if !dir.is_absolute() || !matches!(ext, "png" | "jpg" | "webp" | "mp4" | "gif") {
        return Err("Invalid media destination".into());
    }
    for _ in 0..1024 {
        let name = db.reserve_media_name().map_err(|error| error.to_string())?;
        let mut occupied = false;
        for extension in ["png", "jpg", "jpeg", "webp", "mp4", "gif"] {
            match std::fs::symlink_metadata(dir.join(format!("{name}.{extension}"))) {
                Ok(_) => occupied = true,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(error.to_string()),
            }
        }
        if !occupied {
            let path = dir.join(format!("{name}.{ext}"));
            return Ok((name, path));
        }
    }
    Err("Too many existing media names; choose another capture folder".into())
}

/// Interni identitet više ne ovisi o vidljivom nazivu datoteke.
pub(crate) fn recording_write_path(
    path: &Path,
    operation_id: &str,
) -> Result<std::path::PathBuf, String> {
    let id = uuid::Uuid::parse_str(operation_id).map_err(|error| error.to_string())?;
    // Legacy dnevnik ima UUID u nazivu: odbij nepodudarni identitet.
    if let Some((_, suffix)) = path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .and_then(|stem| stem.rsplit_once(" - "))
    {
        if uuid::Uuid::parse_str(suffix).ok() != Some(id) {
            return Err("Recording journal identity mismatch".into());
        }
    }
    #[cfg(any(target_os = "linux", windows))]
    {
        let ext = path.extension().and_then(|ext| ext.to_str());
        let ext = match ext {
            Some(ext @ ("mp4" | "gif")) => ext,
            _ => return Err("Invalid recording extension".into()),
        };
        let parent = path.parent().ok_or("Missing recording directory")?;
        if !path.is_absolute() {
            return Err("Invalid recording path".into());
        }
        Ok(parent.join(format!(".snapvere-recording-{id}.{ext}")))
    }
    #[cfg(not(any(target_os = "linux", windows)))]
    Ok(path.to_path_buf())
}

/// Deterministic sibling staging names allow recovery after a process crash.
pub(crate) fn capture_write_path(shot: &Screenshot) -> Result<std::path::PathBuf, String> {
    let path = Path::new(&shot.file_path);
    #[cfg(any(target_os = "linux", windows))]
    {
        if uuid::Uuid::parse_str(&shot.id).is_err() || !path.is_absolute() {
            return Err("Invalid capture staging identity".into());
        }
        let parent = path.parent().ok_or("Missing capture directory")?;
        Ok(parent.join(format!(".snapvere-capture-{}.pending", shot.id)))
    }
    #[cfg(not(any(target_os = "linux", windows)))]
    Ok(path.to_path_buf())
}

pub(crate) fn publish_capture(shot: &Screenshot, digest: &str) -> Result<(), String> {
    let path = Path::new(&shot.file_path);
    #[cfg(any(target_os = "linux", windows))]
    {
        let staged = if shot.source == crate::models::CaptureSource::Recording.as_str() {
            recording_write_path(path, &shot.id)?
        } else {
            capture_write_path(shot)?
        };
        match std::fs::symlink_metadata(path) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                crate::gallery_delete::publish_verified_sibling(&staged, path, digest)
                    .map_err(|error| error.to_string())?;
            }
            Err(error) => return Err(error.to_string()),
            Ok(_) => {}
        }
    }
    let (_file, actual) = digest_file(path, shot.size_bytes)?;
    if actual != digest {
        return Err("Persisted capture integrity mismatch; original retained".into());
    }
    Ok(())
}

pub(crate) fn recover(db: &Db) -> anyhow::Result<()> {
    let mut after = String::new();
    loop {
        let page = db.pending_media_after(&after)?;
        if page.is_empty() {
            return Ok(());
        }
        for (id, snapshot, digest) in page {
            after.clone_from(&id);
            if let Err(error) = recover_one(db, &id, &snapshot, &digest) {
                crate::logging::log(&format!("Media intent {id} retained: {error}"));
            }
        }
    }
}

fn recover_one(db: &Db, id: &str, snapshot: &str, digest: &str) -> anyhow::Result<()> {
    let mut shot: Screenshot = serde_json::from_str(snapshot)?;
    anyhow::ensure!(
        shot.id == id && uuid::Uuid::parse_str(id).is_ok() && !shot.is_uploaded,
        "Invalid media journal identity"
    );
    let path = Path::new(&shot.file_path);
    anyhow::ensure!(
        path.is_absolute()
            && !path
                .components()
                .any(|part| matches!(part, std::path::Component::ParentDir)),
        "Invalid media journal path"
    );
    publish_capture(&shot, digest).map_err(anyhow::Error::msg)?;
    let (_file, actual) = digest_file(path, shot.size_bytes).map_err(anyhow::Error::msg)?;
    anyhow::ensure!(actual == digest, "Media digest differs from journal");
    // A thumbnail is optional; the journal only attests to the original.
    shot.thumb_path = None;
    db.finish_media_intent(&shot)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recording_staging_identity_is_independent_of_visible_name() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let id = uuid::Uuid::new_v4();
        let path = root.join("Snapvere_7.mp4");
        let staged = recording_write_path(&path, &id.simple().to_string()).unwrap();
        #[cfg(any(target_os = "linux", windows))]
        assert_eq!(staged, root.join(format!(".snapvere-recording-{id}.mp4")));
        #[cfg(not(any(target_os = "linux", windows)))]
        assert_eq!(staged, path);
        let legacy = root.join(format!("Snapvere recording - {id}.gif"));
        assert!(recording_write_path(&legacy, &id.to_string()).is_ok());
        assert!(recording_write_path(&legacy, &uuid::Uuid::new_v4().to_string()).is_err());
    }

    #[test]
    fn digest_bytes_matches_standard_sha256() {
        assert_eq!(
            digest_bytes(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
}
