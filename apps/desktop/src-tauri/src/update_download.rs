// Snapvere by Brendigo
//! Native, bounded download sink and authenticated installer handoff.
use crate::pinned_directory::PinnedDirectory;
use base64::{engine::general_purpose::STANDARD, Engine};
use sha2::{Digest, Sha256};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tempfile::NamedTempFile;
use uuid::Uuid;

#[cfg(windows)]
mod handoff;

#[cfg(windows)]
pub(crate) fn reconcile_handoffs(root: &Path, installed: bool) {
    handoff::reconcile(root, env!("CARGO_PKG_VERSION"), installed);
}

const MAX_SIZE: u64 = 512 * 1024 * 1024;
const BLOCK: usize = 65536;
const IDLE: Duration = Duration::from_secs(120);
const DISK_HEADROOM: u64 = 64 * 1024 * 1024;

fn check_capacity(available: u64, remaining: u64) -> Result<(), String> {
    if available < remaining.saturating_add(DISK_HEADROOM) {
        return Err("Insufficient disk space for verified download".into());
    }
    Ok(())
}
static ACTIVE: Mutex<Option<Download>> = Mutex::new(None);

#[cfg(windows)]
struct InstallerStage {
    token: String,
    directory: tempfile::TempDir,
    version: String,
    size: u64,
    digest: String,
    ready_at: Instant,
}

#[cfg(windows)]
struct ReadyInstaller {
    // Drop the pinned handles before TempDir attempts recursive cleanup.
    directory: PinnedDirectory,
    stage: InstallerStage,
}

#[cfg(windows)]
static READY_INSTALLER: Mutex<Option<ReadyInstaller>> = Mutex::new(None);
#[cfg(windows)]
const INSTALLER_TTL: Duration = Duration::from_secs(30 * 60);

fn expected_name() -> Option<&'static str> {
    match std::env::consts::OS {
        "windows" => Some("Snapvere-Update.exe"),
        "linux" => Some("Snapvere-Linux-Update.svpatch"),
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

// The renderer cannot supply the trusted key, installed version or edition.
// These public values are provisioned independently at native build time.
fn catalog_der(key: &str) -> Result<Vec<u8>, String> {
    if key.len() != 64
        || !key
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return Err("Invalid native update key".into());
    }
    let mut der = vec![
        0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
    ];
    for index in (0..64).step_by(2) {
        der.push(u8::from_str_radix(&key[index..index + 2], 16).map_err(|e| e.to_string())?);
    }
    Ok(der)
}

/// Only successful native signature and package admission can construct this value.
/// Keep the fields private so other modules cannot synthesize a trusted installer.
pub(crate) struct AuthenticatedUpdate {
    #[cfg(windows)]
    version: String,
    name: String,
    size: u64,
    digest: String,
    installer: bool,
}

impl AuthenticatedUpdate {
    pub(crate) fn is_installer(&self) -> bool {
        self.installer
    }
}

struct CatalogTrust<'a> {
    key: &'a str,
    pin: &'a str,
    installed_version: &'a str,
}

fn admit_catalog(
    catalog: &str,
    trust: CatalogTrust<'_>,
    version: &str,
    name: &str,
    size: u64,
    digest: &str,
) -> Result<AuthenticatedUpdate, String> {
    validate(name, size, digest)?;
    let target = match std::env::consts::OS {
        "windows" => "windows-free",
        "linux" => "linux-free",
        _ => return Err("Unsupported update target".into()),
    };
    let selection = snapvere_native_update_auth::authenticate_catalog(
        catalog.as_bytes(),
        &catalog_der(trust.key)?,
        trust.pin,
        target,
        trust.installed_version,
    )
    .map_err(|error| error.to_string())?;
    if selection.version != version
        || selection.package.name != name
        || selection.package.size != size
        || selection.package.sha256 != digest
    {
        return Err("Update request differs from signed native catalog".into());
    }
    Ok(AuthenticatedUpdate {
        #[cfg(windows)]
        version: selection.version,
        name: selection.package.name,
        size: selection.package.size,
        digest: selection.package.sha256,
        installer: selection.package.kind == "installer",
    })
}

#[cfg(windows)]
fn validate_full_installer(
    catalog: &str,
    version: &str,
    name: &str,
    size: u64,
    digest: &str,
) -> Result<AuthenticatedUpdate, String> {
    unsafe extern "C" {
        fn snapvere_fetch_release(buffer: *mut u8, capacity: u32) -> u32;
    }
    validate(name, size, digest)?;
    let mut metadata = vec![0_u8; 131072];
    // The C adapter owns the fixed HTTPS origin and writes only into this buffer.
    let length = unsafe { snapvere_fetch_release(metadata.as_mut_ptr(), 131072) } as usize;
    if length == 0 || length >= metadata.len() {
        return Err("Independent release verification unavailable".into());
    }
    let selection = snapvere_native_update_auth::verify_full_release(
        catalog.as_bytes(),
        &metadata[..length],
        "windows-nsis-upgrade",
        env!("CARGO_PKG_VERSION"),
    )
    .map_err(|error| error.to_string())?;
    if selection.version != version
        || selection.name != name
        || selection.size != size
        || selection.sha256 != digest
    {
        return Err("Update request differs from the independently verified release".into());
    }
    Ok(AuthenticatedUpdate {
        version: selection.version,
        name: selection.name,
        size: selection.size,
        digest: selection.sha256,
        installer: true,
    })
}

// Linux distribution classification is intentionally conservative. A resource
// marker or environment variable alone does not establish package ownership.
#[cfg(target_os = "linux")]
fn linux_deb_owner(exe: &Path, info: &Path) -> bool {
    let package = match exe.to_str() {
        Some("/usr/bin/snapvere") => "snapvere",
        Some("/usr/bin/snapvere-pro") => "snapvere-pro",
        _ => return false,
    };
    for name in [format!("{package}.list"), format!("{package}:amd64.list")] {
        let path = info.join(name);
        let Ok((file, size)) = crate::pinned_directory::open_bounded_source(&path, 256 * 1024)
        else {
            continue;
        };
        let mut bytes = Vec::new();
        if file.take(size + 1).read_to_end(&mut bytes).is_ok()
            && bytes.len() as u64 == size
            && std::str::from_utf8(&bytes)
                .is_ok_and(|text| text.lines().any(|line| Some(line) == exe.to_str()))
        {
            return true;
        }
    }
    false
}

#[cfg(target_os = "linux")]
fn linux_distribution(
    exe: &Path,
    image: Option<&Path>,
    appdir: Option<&Path>,
    dpkg_info: &Path,
) -> Option<&'static str> {
    match (image, appdir) {
        (Some(image), Some(appdir)) => {
            if image.is_absolute()
                && appdir.is_absolute()
                && appdir != Path::new("/")
                && exe.starts_with(appdir)
                && exe != appdir
                && std::fs::metadata(image).is_ok_and(|metadata| metadata.is_file())
            {
                Some("linux-appimage-x86_64")
            } else {
                None
            }
        }
        (None, None) if linux_deb_owner(exe, dpkg_info) => Some("linux-deb-amd64"),
        _ => None,
    }
}

/// Read-only classification, not authentication or authorization to install.
#[cfg(target_os = "linux")]
pub(crate) fn linux_full_distribution() -> Option<&'static str> {
    let exe = std::env::current_exe().ok()?;
    let image = std::env::var_os("APPIMAGE").map(PathBuf::from);
    let appdir = std::env::var_os("APPDIR").map(PathBuf::from);
    linux_distribution(
        &exe,
        image.as_deref(),
        appdir.as_deref(),
        Path::new("/var/lib/dpkg/info"),
    )
}

/// Linux uses a fixed native HTTPS origin for each of the independent inputs.
/// No bytes, URL, version or destination are supplied by the renderer.
#[cfg(target_os = "linux")]
pub(crate) fn check_linux_full_update() -> Result<Option<String>, String> {
    unsafe extern "C" {
        fn snapvere_linux_release_metadata(source: u32, buffer: *mut u8, capacity: u32) -> u32;
    }
    static CHECK: Mutex<()> = Mutex::new(());
    let _guard = CHECK
        .try_lock()
        .map_err(|_| "Another Linux update check is active")?;
    fn fetch(source: u32, capacity: u32) -> Result<Vec<u8>, String> {
        let mut bytes = vec![0_u8; capacity as usize];
        // The native adapter owns fixed URLs and respects the buffer bound.
        let length =
            unsafe { snapvere_linux_release_metadata(source, bytes.as_mut_ptr(), capacity) }
                as usize;
        if length == 0 || length > bytes.len() {
            return Err("Independent Linux release metadata unavailable".into());
        }
        bytes.truncate(length);
        Ok(bytes)
    }
    // Do not contact the release origins for an unsupported installation.
    let distribution = linux_full_distribution().ok_or("Unsupported Linux installation")?;
    let web = fetch(0, 8192)?;
    let official = fetch(1, 131072)?;
    // Read-only candidate selection, never an activation authorization.
    snapvere_native_update_auth::verify_full_release_status(
        &web,
        &official,
        distribution,
        env!("CARGO_PKG_VERSION"),
    )
    .map(|selection| selection.map(|item| item.version))
    .map_err(|error| error.to_string())
}

pub(crate) fn validate_catalog(
    catalog: &str,
    version: &str,
    name: &str,
    size: u64,
    digest: &str,
) -> Result<AuthenticatedUpdate, String> {
    if catalog.len() > 8192 {
        return Err("Oversized update catalog".into());
    }
    #[cfg(windows)]
    if serde_json::from_str::<serde_json::Value>(catalog)
        .is_ok_and(|value| value["product"] == "snapvere-full-release-v1")
    {
        return validate_full_installer(catalog, version, name, size, digest);
    }
    let key = option_env!("SNAPVERE_UPDATE_PUBLIC_KEY_HEX")
        .ok_or("Native update public key not configured")?;
    let pin = option_env!("SNAPVERE_UPDATE_KEY_PIN")
        .ok_or("Native update trust anchor not configured")?;
    admit_catalog(
        catalog,
        CatalogTrust {
            key,
            pin,
            installed_version: env!("CARGO_PKG_VERSION"),
        },
        version,
        name,
        size,
        digest,
    )
}

struct Download {
    token: String,
    target: PathBuf,
    file: NamedTempFile,
    size: u64,
    digest: String,
    written: u64,
    updated: Instant,
    // Keep the approved directory alive until the temporary file is dropped.
    directory: PinnedDirectory,
    #[cfg(windows)]
    installer: Option<InstallerStage>,
}

impl Download {
    fn new(target: &Path, name: &str, size: u64, digest: &str) -> Result<Self, String> {
        validate(name, size, digest)?;
        Self::new_validated(target, name, size, digest)
    }

    fn new_validated(target: &Path, name: &str, size: u64, digest: &str) -> Result<Self, String> {
        if target.file_name().and_then(|v| v.to_str()) != Some(name) {
            return Err("Keep the official package filename".into());
        }
        let parent = target.parent().ok_or("Invalid destination")?;
        let directory = PinnedDirectory::open(parent)?;
        Self::new_pinned(directory, name, size, digest)
    }

    fn new_pinned(
        directory: PinnedDirectory,
        name: &str,
        size: u64,
        digest: &str,
    ) -> Result<Self, String> {
        if Path::new(name).file_name().and_then(|v| v.to_str()) != Some(name) {
            return Err("Invalid download filename".into());
        }
        let target = directory.path.join(name);
        match target.symlink_metadata() {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            _ => return Err("Update destination already exists".into()),
        }
        check_capacity(directory.available_bytes()?, size)?;
        let file = NamedTempFile::new_in(&directory.path).map_err(|e| e.to_string())?;
        Ok(Self {
            token: Uuid::new_v4().to_string(),
            target,
            file,
            size,
            digest: digest.to_owned(),
            written: 0,
            updated: Instant::now(),
            directory,
            #[cfg(windows)]
            installer: None,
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
        // Periodic recheck keeps the syscall overhead bounded while still
        // detecting other writers consuming the initial capacity estimate.
        if self.written / (8 * 1024 * 1024)
            != (self.written + bytes.len() as u64) / (8 * 1024 * 1024)
        {
            check_capacity(self.directory.available_bytes()?, self.size - self.written)?;
        }
        self.file.write_all(&bytes).map_err(|e| e.to_string())?;
        self.written += bytes.len() as u64;
        self.updated = Instant::now();
        Ok(())
    }

    fn finish(mut self) -> Result<PinnedDirectory, String> {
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
        self.directory.sync_entries()?;
        Ok(self.directory)
    }
}

pub(crate) fn begin(target: &Path, admission: AuthenticatedUpdate) -> Result<String, String> {
    if admission.is_installer() {
        return Err("Installer requires private native staging".into());
    }
    begin_in(&ACTIVE, || {
        Download::new(target, &admission.name, admission.size, &admission.digest)
    })
}

#[cfg(windows)]
pub(crate) fn begin_installer(
    root: &Path,
    admission: AuthenticatedUpdate,
) -> Result<String, String> {
    if !admission.is_installer() || admission.name != "Snapvere-Update.exe" {
        return Err("Independently verified installer admission required".into());
    }
    let AuthenticatedUpdate {
        version,
        size,
        digest,
        ..
    } = admission;
    begin_in(&ACTIVE, || {
        let directory = tempfile::Builder::new()
            .prefix("snapvere-update-")
            .tempdir_in(root)
            .map_err(|error| error.to_string())?;
        let path = directory.path().join("Snapvere-Update.exe");
        let mut download = Download::new(&path, "Snapvere-Update.exe", size, &digest)?;
        download.installer = Some(InstallerStage {
            token: download.token.clone(),
            directory,
            version,
            size,
            digest,
            ready_at: Instant::now(),
        });
        *READY_INSTALLER
            .lock()
            .map_err(|_| "Update staging unavailable")? = None;
        Ok(download)
    })
}

#[cfg(windows)]
pub fn installer_version(token: &str) -> Result<String, String> {
    let ready = READY_INSTALLER
        .lock()
        .map_err(|_| "Update staging unavailable")?;
    let stage = ready
        .as_ref()
        .map(|ready| &ready.stage)
        .filter(|stage| stage.token == token && stage.ready_at.elapsed() <= INSTALLER_TTL)
        .ok_or("Verified installer is unavailable")?;
    Ok(stage.version.clone())
}

#[cfg(windows)]
pub fn launch_installer(token: &str) -> Result<(), String> {
    installer_version(token)?;
    let ready = {
        let mut ready = READY_INSTALLER
            .lock()
            .map_err(|_| "Update staging unavailable")?;
        if !ready.as_ref().is_some_and(|ready| {
            ready.stage.token == token && ready.stage.ready_at.elapsed() <= INSTALLER_TTL
        }) {
            return Err("Verified installer is unavailable".into());
        }
        ready.take().ok_or("Verified installer is unavailable")?
    };
    let stage = &ready.stage;
    let directory = &ready.directory;
    let name = std::ffi::OsStr::new("Snapvere-Update.exe");
    let (mut file, size) =
        crate::pinned_directory::open_pinned_child(directory, name, stage.size, false)?;
    let mut hash = Sha256::new();
    let mut buffer = [0_u8; BLOCK];
    let mut total = 0_u64;
    loop {
        let count = file.read(&mut buffer).map_err(|error| error.to_string())?;
        if count == 0 {
            break;
        }
        total += count as u64;
        if total > stage.size {
            return Err("Oversized verified installer".into());
        }
        hash.update(&buffer[..count]);
    }
    if size != stage.size || total != size || format!("{:x}", hash.finalize()) != stage.digest {
        return Err("Verified installer changed before installation".into());
    }
    // Hold the exact read-only file and directory handles across both launches.
    // The path is derived exclusively from independently admitted native staging.
    let path = directory.path.join(name);
    let status = std::process::Command::new(&path)
        .arg("--check")
        .status()
        .map_err(|error| error.to_string())?;
    if !status.success() {
        return Err(
            "This installation type or version cannot use the Windows update package".into(),
        );
    }
    // Persist the intent before any installation process can mutate the
    // application. A journal entry is diagnostic evidence, never authority.
    handoff::record(
        directory,
        &stage.token,
        env!("CARGO_PKG_VERSION"),
        &stage.version,
        stage.size,
        &stage.digest,
    )?;
    // Retain evidence even when spawning fails. Never automatically replay.
    let _ = ready.stage.directory.keep();
    std::process::Command::new(&path)
        .arg("--apply")
        .spawn()
        .map_err(|error| error.to_string())?;
    drop(file);
    drop(ready.directory);
    Ok(())
}

fn begin_in(
    active: &Mutex<Option<Download>>,
    create: impl FnOnce() -> Result<Download, String>,
) -> Result<String, String> {
    let mut slot = active.lock().map_err(|_| "Download session unavailable")?;
    if slot.as_ref().is_some_and(|s| s.updated.elapsed() <= IDLE) {
        return Err("Another download is active".into());
    }
    *slot = None;
    let download = create()?;
    let token = download.token.clone();
    *slot = Some(download);
    Ok(token)
}

pub fn write(token: &str, offset: u64, encoded: &str) -> Result<(), String> {
    write_in(&ACTIVE, token, offset, encoded)
}

fn write_in(
    active: &Mutex<Option<Download>>,
    token: &str,
    offset: u64,
    encoded: &str,
) -> Result<(), String> {
    let mut slot = active.lock().map_err(|_| "Download session unavailable")?;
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
    finish_in(&ACTIVE, token)
}

fn finish_in(active: &Mutex<Option<Download>>, token: &str) -> Result<(), String> {
    let mut slot = active.lock().map_err(|_| "Download session unavailable")?;
    let session = slot.as_ref().ok_or("No update download")?;
    if session.token != token {
        return Err("Invalid update session".into());
    }
    if session.updated.elapsed() > IDLE {
        *slot = None;
        return Err("Update session expired".into());
    }
    let download = slot.take().ok_or("No update download")?;
    #[cfg(windows)]
    let mut download = download;
    #[cfg(windows)]
    let installer = download.installer.take();
    let directory = download.finish()?;
    #[cfg(windows)]
    if let Some(mut installer) = installer {
        installer.ready_at = Instant::now();
        *READY_INSTALLER
            .lock()
            .map_err(|_| "Update staging unavailable")? = Some(ReadyInstaller {
            directory,
            stage: installer,
        });
    }
    #[cfg(not(windows))]
    drop(directory);
    Ok(())
}

pub fn abort(token: &str) -> Result<(), String> {
    abort_in(&ACTIVE, token)?;
    #[cfg(windows)]
    {
        let mut ready = READY_INSTALLER
            .lock()
            .map_err(|_| "Update staging unavailable")?;
        if ready
            .as_ref()
            .is_some_and(|ready| ready.stage.token == token)
        {
            *ready = None;
        }
    }
    Ok(())
}

fn abort_in(active: &Mutex<Option<Download>>, token: &str) -> Result<(), String> {
    let mut slot = active.lock().map_err(|_| "Download session unavailable")?;
    if slot.as_ref().is_some_and(|s| s.token == token) {
        *slot = None;
    }
    Ok(())
}

#[cfg(all(test, any(windows, target_os = "linux")))]
mod tests {
    use super::*;

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_distribution_rejects_unknown_and_incomplete_installations() -> Result<(), String> {
        let root = tempfile::tempdir().map_err(|error| error.to_string())?;
        let info = root.path();
        let deb = Path::new("/usr/bin/snapvere");
        let classify = |exe, image, appdir| linux_distribution(exe, image, appdir, info);
        assert_eq!(classify(deb, None, None), None);
        let list = info.join("snapvere:amd64.list");
        std::fs::write(&list, "/usr/bin/snapvere-other\n").map_err(|e| e.to_string())?;
        assert_eq!(classify(deb, None, None), None);
        std::fs::write(&list, "/usr/bin/snapvere\n/usr/share/snapvere\n")
            .map_err(|e| e.to_string())?;
        assert_eq!(classify(deb, None, None), Some("linux-deb-amd64"));
        assert_eq!(classify(Path::new("/tmp/snapvere"), None, None), None);
        let image = info.join("Snapvere.AppImage");
        std::fs::write(&image, b"fixture").map_err(|e| e.to_string())?;
        let appdir = info.join("mount");
        let mounted_exe = appdir.join("usr/bin/snapvere");
        assert_eq!(
            classify(&mounted_exe, Some(&image), Some(&appdir)),
            Some("linux-appimage-x86_64")
        );
        assert_eq!(classify(deb, Some(&image), None), None);
        assert_eq!(classify(deb, None, Some(&appdir)), None);
        assert_eq!(classify(deb, Some(&image), Some(&appdir)), None);
        assert_eq!(
            classify(&mounted_exe, Some(&image), Some(Path::new("/"))),
            None
        );
        Ok(())
    }

    #[test]
    fn download_sink_verifies_before_publication() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let bytes = b"media fixture";
        let digest = format!("{:x}", Sha256::digest(bytes));
        let name = "copy.png".to_string();
        let target = dir.path().join(&name);
        let mut download = Download::new_validated(&target, &name, bytes.len() as u64, &digest)?;
        download.write(0, &STANDARD.encode(bytes))?;
        download.finish()?;
        assert_eq!(std::fs::read(&target).map_err(|e| e.to_string())?, bytes);
        assert!(Download::new_validated(&target, &name, bytes.len() as u64, &digest).is_err());
        let target = dir.path().join("bad.png");
        let mut invalid = Download::new_validated(&target, "bad.png", 3, &digest)?;
        invalid.write(0, "YWJj")?;
        assert!(invalid.finish().is_err());
        assert!(!target.exists());
        Ok(())
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn pinned_download_never_follows_replacement_destination() -> Result<(), String> {
        let root = tempfile::tempdir().map_err(|e| e.to_string())?;
        let folder = root.path().join("approved");
        let moved = root.path().join("moved");
        std::fs::create_dir(&folder).map_err(|e| e.to_string())?;
        let directory = PinnedDirectory::open(&folder)?;
        let bytes = b"verified media";
        let digest = format!("{:x}", Sha256::digest(bytes));
        let copy = directory.duplicate()?;
        assert_eq!(copy.identity()?, directory.identity()?);
        let mut download = Download::new_pinned(copy, "copy.png", bytes.len() as u64, &digest)?;
        std::fs::rename(&folder, &moved).map_err(|e| e.to_string())?;
        std::fs::create_dir(&folder).map_err(|e| e.to_string())?;
        download.write(0, &STANDARD.encode(bytes))?;
        download.finish()?;
        assert!(!folder.join("copy.png").exists());
        assert_eq!(
            std::fs::read(moved.join("copy.png")).map_err(|e| e.to_string())?,
            bytes
        );
        let (file, size) = crate::pinned_directory::open_pinned_child(
            &directory,
            std::ffi::OsStr::new("copy.png"),
            bytes.len() as u64,
            false,
        )?;
        let (_, actual) = crate::media_journal::digest_opened_file(file, size, bytes.len() as u64)?;
        assert_eq!(actual, digest);
        Ok(())
    }

    #[cfg(windows)]
    #[test]
    fn ready_installer_keeps_original_directory_pinned_until_discard() -> Result<(), String> {
        let root = tempfile::tempdir().map_err(|e| e.to_string())?;
        let temp = tempfile::tempdir_in(root.path()).map_err(|e| e.to_string())?;
        let original = temp.path().to_path_buf();
        let name = "Snapvere-Update.exe";
        let bytes = b"installer staging fixture";
        let digest = format!("{:x}", Sha256::digest(bytes));
        let mut download = Download::new(&original.join(name), name, bytes.len() as u64, &digest)?;
        let identity = download.directory.identity()?;
        download.write(0, &STANDARD.encode(bytes))?;
        let ready = ReadyInstaller {
            directory: download.finish()?,
            stage: InstallerStage {
                token: Uuid::new_v4().to_string(),
                directory: temp,
                version: "1.0.17".into(),
                size: bytes.len() as u64,
                digest,
                ready_at: Instant::now(),
            },
        };
        assert_eq!(ready.directory.identity()?, identity);
        let moved = root.path().join("replacement");
        assert!(std::fs::rename(&original, &moved).is_err());
        assert_eq!(
            std::fs::read(original.join(name)).map_err(|e| e.to_string())?,
            bytes
        );
        drop(ready);
        assert!(!original.exists());
        assert!(!moved.exists());
        Ok(())
    }

    #[test]
    fn download_capacity_reserves_headroom() {
        assert!(check_capacity(DISK_HEADROOM + 1, 1).is_ok());
        assert!(check_capacity(DISK_HEADROOM, 1).is_err());
        assert!(check_capacity(0, 0).is_err());
    }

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
    fn native_catalog_requires_independent_pin_and_exact_package() {
        // Public test fixture only, never a production trust anchor.
        let key = "ea4a6c63e29c520abef5507b132ec5f9954776aebebe7b92421eea691446d22c";
        let pin = "324be2dea8bc44461b0233e51fa48902ed6b1cc671e7739af2551e0bfe68f54e";
        let signed = r#"{"product":"snapvere-installed-delta-v1","channel":"stable","version":"1.0.8","packages":[{"name":"Snapvere-Update.exe","size":1024,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","from":"1.0.7","kind":"delta"},{"name":"Snapvere-Linux-Update.svpatch","size":1024,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","from":"1.0.7","kind":"delta"}]}"#;
        let signature = "49056d689c043083c35a194db79f65ea2b9180090338bd4b95000381a225f3ac4219f6ff52e73d8aabe89a7fce19653c81e1eef1683870a7ed23aa1b725ac702";
        let catalog = serde_json::json!({"signed":signed,"signature":signature}).to_string();
        let name = expected_name().unwrap();
        let digest = "a".repeat(64);
        // Exercise the historical signed fixture regardless of the build version.
        let admit = |catalog: &str, pin: &str, installed: &str, version: &str, size: u64| {
            admit_catalog(
                catalog,
                CatalogTrust {
                    key,
                    pin,
                    installed_version: installed,
                },
                version,
                name,
                size,
                &digest,
            )
        };
        let admitted = admit(&catalog, pin, "1.0.7", "1.0.8", 1024).unwrap();
        assert!(!admitted.is_installer());
        assert_eq!(admitted.name, name);
        assert_eq!(admitted.size, 1024);
        assert_eq!(admitted.digest, digest);
        #[cfg(windows)]
        {
            assert_eq!(admitted.version, "1.0.8");
            let root = tempfile::tempdir().unwrap();
            assert!(begin_installer(root.path(), admitted).is_err());
            assert_eq!(std::fs::read_dir(root.path()).unwrap().count(), 0);
        }
        assert!(admit(&catalog, pin, "1.0.8", "1.0.8", 1024).is_err());
        assert!(admit(&catalog, pin, "1.0.7", "1.0.8", 1025).is_err());
        assert!(admit(&catalog, pin, "1.0.7", "1.0.9", 1024).is_err());
        assert!(admit(&catalog, &"0".repeat(64), "1.0.7", "1.0.8", 1024).is_err());
        assert!(admit(signed, pin, "1.0.7", "1.0.8", 1024).is_err());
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
