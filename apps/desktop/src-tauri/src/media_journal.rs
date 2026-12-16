// Snapvere by Brendigo
//! Recover only explicitly journaled, byte-verified media. Never scan or delete
//! arbitrary user files. Missing or changed files remain pending for a later launch.

use std::fs::File;
use std::io::Read;
use std::path::Path;

use sha2::{Digest, Sha256};

use crate::db::Db;
use crate::models::Screenshot;

pub(crate) mod cross_volume;

pub(crate) fn digest_bytes(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

pub(crate) fn digest_file(path: &Path, expected: u64) -> Result<(File, String), String> {
    let (file, size) = crate::pinned_directory::open_bounded_source(path, expected)?;
    digest_opened_file(file, size, expected)
}

pub(crate) fn digest_opened_file(
    mut file: File,
    size: u64,
    expected: u64,
) -> Result<(File, String), String> {
    if size != expected {
        return Err("Media size differs from journal".into());
    }
    let stamp = crate::media_source::SourceStamp::capture(&file, expected)
        .map_err(|error| error.to_string())?;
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
    if file.read(&mut buffer[..1]).map_err(|e| e.to_string())? != 0 {
        return Err("Media changed during verification".into());
    }
    stamp.verify(&file).map_err(|error| error.to_string())?;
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
                // Check the journal's exact size before moving any staged bytes.
                let (file, size) =
                    crate::pinned_directory::open_bounded_source(&staged, shot.size_bytes)?;
                if size != shot.size_bytes {
                    return Err("Staged media size differs from journal; original retained".into());
                }
                drop(file);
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
    // Detect database ownership conflicts before publishing a staging file.
    // The final registration transaction still repeats its identity checks.
    if let Some(existing) = db.get(id)? {
        anyhow::ensure!(
            existing.file_path == shot.file_path
                && existing.size_bytes == shot.size_bytes
                && existing.format == shot.format,
            "Conflicting registered media identity"
        );
        db.check_media_digest(id, digest)?;
    }
    anyhow::ensure!(
        !db.media_path_owned_by_other(&shot.file_path, id)?,
        "Media destination belongs to another gallery item"
    );
    publish_capture(&shot, digest).map_err(anyhow::Error::msg)?;
    let (_file, actual) = digest_file(path, shot.size_bytes).map_err(anyhow::Error::msg)?;
    anyhow::ensure!(actual == digest, "Media digest differs from journal");
    // A thumbnail is optional; the journal only attests to the original.
    shot.thumb_path = None;
    db.finish_media_intent(&shot)
}

/// Ograniči naziv na jedan prijenosni naziv datoteke bez ekstenzije.
#[cfg(any(windows, target_os = "linux"))]
pub(crate) fn validate_media_name(name: &str) -> Result<&str, String> {
    let name = name.trim();
    let reserved = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    let device = matches!(reserved.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || reserved.starts_with("COM")
            && reserved.len() == 4
            && reserved.as_bytes()[3].is_ascii_digit()
        || reserved.starts_with("LPT")
            && reserved.len() == 4
            && reserved.as_bytes()[3].is_ascii_digit();
    if name.is_empty()
        || name.len() > 160
        || name.starts_with('.')
        || name.ends_with('.')
        || name
            .chars()
            .any(|ch| ch.is_control() || "<>:\"/\\|?*".contains(ch))
        || device
    {
        return Err("Invalid media filename".into());
    }
    Ok(name)
}

#[cfg(any(windows, target_os = "linux"))]
pub(crate) struct RenameIntent {
    pub id: String,
    pub source: String,
    pub destination: String,
    pub name: String,
    pub digest: String,
    pub identity: String,
}

#[cfg(any(windows, target_os = "linux"))]
fn verify_rename_file(path: &Path, job: &RenameIntent, size: u64) -> anyhow::Result<()> {
    let (file, digest) = digest_file(path, size).map_err(anyhow::Error::msg)?;
    let identity = crate::pinned_directory::file_identity(&file).map_err(anyhow::Error::msg)?;
    anyhow::ensure!(
        digest == job.digest && identity == job.identity,
        "Rename identity differs"
    );
    Ok(())
}

#[cfg(any(windows, target_os = "linux"))]
fn rename_exists(path: &Path) -> anyhow::Result<bool> {
    match std::fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.into()),
    }
}

#[cfg(any(windows, target_os = "linux"))]
pub(crate) fn rename_media(db: &Db, id: &str, name: &str) -> anyhow::Result<Screenshot> {
    let name = validate_media_name(name).map_err(anyhow::Error::msg)?;
    let shot = db
        .get(id)?
        .ok_or_else(|| anyhow::anyhow!("Media unavailable"))?;
    anyhow::ensure!(
        !db.has_pending_rename(id)? && db.pending_delete(id)?.is_none(),
        "Media operation pending"
    );
    let source = Path::new(&shot.file_path);
    let extension = source
        .extension()
        .and_then(|ext| ext.to_str())
        .ok_or_else(|| anyhow::anyhow!("Missing media extension"))?;
    anyhow::ensure!(
        matches!(
            extension.to_ascii_lowercase().as_str(),
            "png" | "jpg" | "jpeg" | "gif" | "webp" | "mp4"
        ),
        "Unsupported media extension"
    );
    let destination = source.with_file_name(format!("{name}.{extension}"));
    relocate_media(db, &shot, name, &destination, None)
}

#[cfg(any(windows, target_os = "linux"))]
pub(crate) fn move_media(db: &Db, id: &str, folder: &Path) -> anyhow::Result<Screenshot> {
    move_media_with_batch(db, id, folder, None)
}

pub(crate) fn move_media_with_batch(
    db: &Db,
    id: &str,
    folder: &Path,
    operation: Option<&str>,
) -> anyhow::Result<Screenshot> {
    let shot = db
        .get(id)?
        .ok_or_else(|| anyhow::anyhow!("Media unavailable"))?;
    anyhow::ensure!(folder.is_absolute(), "Invalid destination directory");
    let source = Path::new(&shot.file_path);
    let filename = source
        .file_name()
        .ok_or_else(|| anyhow::anyhow!("Missing filename"))?;
    let destination = folder.join(filename);
    relocate_media(db, &shot, &shot.name, &destination, operation)
}

#[cfg(any(windows, target_os = "linux"))]
fn relocate_media(
    db: &Db,
    shot: &Screenshot,
    name: &str,
    destination: &Path,
    operation: Option<&str>,
) -> anyhow::Result<Screenshot> {
    let id = &shot.id;
    let source = Path::new(&shot.file_path);
    anyhow::ensure!(
        !db.has_pending_rename(id)? && db.pending_delete(id)?.is_none(),
        "Media operation pending"
    );
    if source == destination {
        return Ok(shot.clone());
    }
    anyhow::ensure!(!rename_exists(destination)?, "Destination already exists");
    let (file, digest) = digest_file(source, shot.size_bytes).map_err(anyhow::Error::msg)?;
    db.check_media_digest(id, &digest)?;
    let identity = crate::pinned_directory::file_identity(&file).map_err(anyhow::Error::msg)?;
    drop(file);
    let job = RenameIntent {
        id: id.clone(),
        source: shot.file_path.clone(),
        destination: destination
            .to_str()
            .ok_or_else(|| anyhow::anyhow!("Invalid destination path"))?
            .to_owned(),
        name: name.to_owned(),
        digest,
        identity,
    };
    if cross_volume::different_volume(source, destination, &job.identity)? {
        cross_volume::start(db, &job, shot.size_bytes, operation)?;
        return db
            .get(id)?
            .ok_or_else(|| anyhow::anyhow!("Moved media unavailable"));
    }
    db.begin_rename(&job, operation)?;
    if let Err(error) =
        crate::gallery_delete::relocate_verified(source, destination, &job.digest, &job.identity)
    {
        // Ako je izvor i dalje verificiran, sigurno odustani. U suprotnom
        // trajni zapis ostaje za oporavak; ne briši nijednu datoteku.
        if verify_rename_file(source, &job, shot.size_bytes).is_ok() {
            db.finish_rename(&job, false)?;
        }
        return Err(error);
    }
    verify_rename_file(destination, &job, shot.size_bytes)?;
    db.finish_rename(&job, true)?;
    db.get(id)?
        .ok_or_else(|| anyhow::anyhow!("Renamed media unavailable"))
}

#[cfg(any(windows, target_os = "linux"))]
pub(crate) fn recover_renames(db: &Db) -> anyhow::Result<()> {
    let mut after = String::new();
    loop {
        let jobs = db.rename_jobs_after(&after)?;
        if jobs.is_empty() {
            return Ok(());
        }
        for job in jobs {
            after.clone_from(&job.id);
            let result = (|| -> anyhow::Result<()> {
                let shot = db
                    .get(&job.id)?
                    .ok_or_else(|| anyhow::anyhow!("Media unavailable"))?;
                let source = Path::new(&job.source);
                let destination = Path::new(&job.destination);
                let valid_destination = if source.parent() == destination.parent() {
                    let name = validate_media_name(&job.name).map_err(anyhow::Error::msg)?;
                    let extension = source
                        .extension()
                        .and_then(|ext| ext.to_str())
                        .ok_or_else(|| anyhow::anyhow!("Missing media extension"))?;
                    destination == source.with_file_name(format!("{name}.{extension}"))
                } else {
                    source.file_name().is_some()
                        && source.file_name() == destination.file_name()
                        && shot.name == job.name
                };
                anyhow::ensure!(
                    shot.file_path == job.source
                        && source.is_absolute()
                        && destination.is_absolute()
                        && valid_destination
                        && source != destination,
                    "Invalid relocation intent"
                );
                if let Some(record) = db.cross_move(&job.id)? {
                    return cross_volume::resume(db, &job, shot.size_bytes, &record);
                }
                if rename_exists(source)? {
                    // Ako izvor još postoji s istim identitetom, odustani od namjere.
                    // Nikada ne briši drugu datoteku koja se pojavila na odredištu.
                    verify_rename_file(source, &job, shot.size_bytes)?;
                    db.finish_rename(&job, false)
                } else {
                    verify_rename_file(destination, &job, shot.size_bytes)?;
                    db.finish_rename(&job, true)
                }
            })();
            if let Err(error) = result {
                crate::logging::log(&format!("Rename intent {} retained: {error}", job.id));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(any(windows, target_os = "linux"))]
    #[test]
    fn rename_rejects_traversal_and_device_names() {
        for name in [
            "", "../other", "a/b", "a\\b", "CON", "LPT1", "NUL.txt", ".hidden", "file.", "a\nb",
        ] {
            assert!(validate_media_name(name).is_err(), "{name}");
        }
        assert_eq!(validate_media_name(" Project 1 ").unwrap(), "Project 1");
    }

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
