// Snapvere by Brendigo
//! Native, bounded download sink. Never installs or executes a package.
use base64::{engine::general_purpose::STANDARD, Engine};
use sha2::{Digest, Sha256};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tempfile::NamedTempFile;
use uuid::Uuid;

const MAX_SIZE: u64 = 512 * 1024 * 1024;
const BLOCK: usize = 65536;
const IDLE: Duration = Duration::from_secs(120);
static ACTIVE: Mutex<Option<Download>> = Mutex::new(None);

fn expected_name() -> Option<&'static str> {
    match (std::env::consts::OS, cfg!(feature = "pro")) {
        ("windows", false) => Some("Snapvere-Update.exe"),
        ("windows", true) => Some("Snapvere-Pro-Update.exe"),
        ("linux", false) => Some("Snapvere-Linux-Update.svpatch"),
        ("linux", true) => Some("Snapvere-Pro-Linux-Update.svpatch"),
        _ => None,
    }
}

pub fn validate(name: &str, size: u64, digest: &str) -> Result<(), String> {
    if expected_name() != Some(name)
        || !(1..=MAX_SIZE).contains(&size)
        || digest.len() != 64
        || !digest
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return Err("Invalid update package".into());
    }
    Ok(())
}

struct Download {
    token: String,
    target: PathBuf,
    file: NamedTempFile,
    size: u64,
    digest: String,
    written: u64,
    updated: Instant,
}

impl Download {
    fn new(target: &Path, name: &str, size: u64, digest: &str) -> Result<Self, String> {
        validate(name, size, digest)?;
        if target.file_name().and_then(|v| v.to_str()) != Some(name) {
            return Err("Keep the official package filename".into());
        }
        let parent = target.parent().ok_or("Invalid destination")?;
        let parent = parent.canonicalize().map_err(|e| e.to_string())?;
        let target = parent.join(name);
        match target.symlink_metadata() {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            _ => return Err("Update destination already exists".into()),
        }
        let file = NamedTempFile::new_in(&parent).map_err(|e| e.to_string())?;
        Ok(Self {
            token: Uuid::new_v4().to_string(),
            target,
            file,
            size,
            digest: digest.to_owned(),
            written: 0,
            updated: Instant::now(),
        })
    }

    fn write(&mut self, offset: u64, encoded: &str) -> Result<(), String> {
        if offset != self.written || encoded.is_empty() || encoded.len() > BLOCK.div_ceil(3) * 4 {
            return Err("Invalid update block".into());
        }
        let bytes = STANDARD
            .decode(encoded)
            .map_err(|_| "Invalid update block")?;
        if bytes.is_empty() || bytes.len() > BLOCK || bytes.len() as u64 > self.size - self.written
        {
            return Err("Invalid update length".into());
        }
        self.file.write_all(&bytes).map_err(|e| e.to_string())?;
        self.written += bytes.len() as u64;
        self.updated = Instant::now();
        Ok(())
    }

    fn finish(mut self) -> Result<(), String> {
        if self.written != self.size {
            return Err("Incomplete update".into());
        }
        self.file.as_file().sync_all().map_err(|e| e.to_string())?;
        self.file
            .seek(SeekFrom::Start(0))
            .map_err(|e| e.to_string())?;
        let mut digest = Sha256::new();
        let mut block = [0u8; BLOCK];
        let mut total = 0u64;
        loop {
            let count = self.file.read(&mut block).map_err(|e| e.to_string())?;
            if count == 0 {
                break;
            }
            total += count as u64;
            if total > self.size {
                return Err("Oversized update".into());
            }
            digest.update(&block[..count]);
        }
        if total != self.size || format!("{:x}", digest.finalize()) != self.digest {
            return Err("Update digest mismatch".into());
        }
        self.file
            .persist_noclobber(&self.target)
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

pub fn begin(target: &Path, name: &str, size: u64, digest: &str) -> Result<String, String> {
    let mut slot = ACTIVE.lock().map_err(|_| "Update session unavailable")?;
    if slot.as_ref().is_some_and(|s| s.updated.elapsed() <= IDLE) {
        return Err("Another update download is active".into());
    }
    *slot = None;
    let download = Download::new(target, name, size, digest)?;
    let token = download.token.clone();
    *slot = Some(download);
    Ok(token)
}

pub fn write(token: &str, offset: u64, encoded: &str) -> Result<(), String> {
    let mut slot = ACTIVE.lock().map_err(|_| "Update session unavailable")?;
    let session = slot.as_mut().ok_or("No update download")?;
    if session.token != token {
        return Err("Invalid update session".into());
    }
    if session.updated.elapsed() > IDLE {
        *slot = None;
        return Err("Update session expired".into());
    }
    if let Err(error) = session.write(offset, encoded) {
        *slot = None;
        return Err(error);
    }
    Ok(())
}

pub fn finish(token: &str) -> Result<(), String> {
    let mut slot = ACTIVE.lock().map_err(|_| "Update session unavailable")?;
    let session = slot.as_ref().ok_or("No update download")?;
    if session.token != token {
        return Err("Invalid update session".into());
    }
    if session.updated.elapsed() > IDLE {
        *slot = None;
        return Err("Update session expired".into());
    }
    slot.take().ok_or("No update download")?.finish()
}

pub fn abort(token: &str) -> Result<(), String> {
    let mut slot = ACTIVE.lock().map_err(|_| "Update session unavailable")?;
    if slot.as_ref().is_some_and(|s| s.token == token) {
        *slot = None;
    }
    Ok(())
}

#[cfg(all(test, any(windows, target_os = "linux")))]
mod tests {
    use super::*;

    #[test]
    fn exact_verified_package_is_published_without_overwrite() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let name = expected_name().ok_or("Missing package name")?;
        let target = dir.path().join(name);
        let bytes = b"fixture only";
        let digest = format!("{:x}", Sha256::digest(bytes));
        let mut download = Download::new(&target, name, bytes.len() as u64, &digest)?;
        download.write(0, &STANDARD.encode(bytes))?;
        download.finish()?;
        assert_eq!(std::fs::read(&target).map_err(|e| e.to_string())?, bytes);
        assert!(Download::new(&target, name, bytes.len() as u64, &digest).is_err());
        Ok(())
    }

    #[test]
    fn wrong_hash_and_incomplete_packages_never_publish() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let name = expected_name().ok_or("Missing package name")?;
        let target = dir.path().join(name);
        let mut bad = Download::new(&target, name, 3, &"a".repeat(64))?;
        assert!(bad.write(1, "YWJj").is_err());
        bad.write(0, "YWJj")?;
        assert!(bad.finish().is_err());
        assert!(!target.exists());
        let incomplete = Download::new(&target, name, 3, &"a".repeat(64))?;
        assert!(incomplete.finish().is_err());
        assert!(!target.exists());
        Ok(())
    }
}
