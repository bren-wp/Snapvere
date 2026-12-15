// Snapvere by Brendigo
//! Crash-recoverable gallery deletion. Never unlink a registered capture first.
//!
//! A durable SQLite intent is written before moving media within its own volume.
//! An atomic SQLite commit then removes the gallery entry and marks the intent as
//! committed. On startup an uncommitted intent is rolled back; committed intents
//! finish handle-bound cleanup on Windows. On Linux they retain staged media
//! and metadata for non-destructive recovery. No destination is overwritten.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use anyhow::{bail, ensure, Context, Result};
use uuid::Uuid;

use crate::db::{Db, PendingDeletion};
use crate::models::Screenshot;
use crate::pinned_directory::PinnedDirectory;

fn stage_path(source: &Path, token: &str, kind: &str) -> Result<PathBuf> {
    ensure!(source.is_absolute(), "Gallery media path is not absolute");
    let parent = source
        .parent()
        .context("Gallery media has no parent folder")?;
    Ok(parent.join(format!(".snapvere-delete-{token}-{kind}.pending")))
}

fn intent(shot: &Screenshot) -> Result<PendingDeletion> {
    let token = Uuid::new_v4().simple().to_string();
    let file = PathBuf::from(&shot.file_path);
    let thumbnail = shot.thumb_path.as_ref().map(PathBuf::from);
    if let Some(ref thumb) = thumbnail {
        ensure!(thumb != &file, "Gallery media and thumbnail paths overlap");
    }
    let file_identity = capture_identity(&file)?;
    ensure!(
        !file_identity.ends_with("|missing"),
        "Original capture unavailable; preserve gallery record"
    );
    Ok(PendingDeletion {
        id: shot.id.clone(),
        file_path: shot.file_path.clone(),
        staged_file_path: stage_path(&file, &token, "media")?
            .to_string_lossy()
            .into_owned(),
        thumb_path: shot.thumb_path.clone(),
        staged_thumb_path: thumbnail
            .as_deref()
            .map(|path| stage_path(path, &token, "thumb"))
            .transpose()?
            .map(|path| path.to_string_lossy().into_owned()),
        committed: false,
        file_identity: Some(file_identity),
        thumb_identity: thumbnail.as_deref().map(capture_identity).transpose()?,
    })
}

// Validate journal paths before touching either file. The staging name must
// be an exact generated sibling, never an arbitrary cleanup destination.
fn validate_stage_pair(source: &str, staged: &str, kind: &str) -> Result<Uuid> {
    let source = Path::new(source);
    let staged = Path::new(staged);
    ensure!(
        source.is_absolute()
            && source.file_name().is_some()
            && !source
                .components()
                .any(|part| matches!(part, std::path::Component::ParentDir))
            && staged.is_absolute()
            && source.parent() == staged.parent()
            && source != staged,
        "Invalid gallery deletion paths"
    );
    let name = staged
        .file_name()
        .and_then(|name| name.to_str())
        .context("Invalid staging filename")?;
    let suffix = format!("-{kind}.pending");
    let token = name
        .strip_prefix(".snapvere-delete-")
        .and_then(|name| name.strip_suffix(&suffix))
        .context("Invalid staging filename")?;
    let uuid = Uuid::parse_str(token).context("Invalid deletion token")?;
    ensure!(uuid.simple().to_string() == token, "Invalid deletion token");
    Ok(uuid)
}

fn validate_job(job: &PendingDeletion) -> Result<()> {
    let token = validate_stage_pair(&job.file_path, &job.staged_file_path, "media")?;
    match (&job.thumb_path, &job.staged_thumb_path) {
        (Some(source), Some(staged)) => {
            ensure!(
                validate_stage_pair(source, staged, "thumb")? == token
                    && source != &job.file_path
                    && source != &job.staged_file_path
                    && staged != &job.file_path,
                "Invalid thumbnail deletion intent"
            );
        }
        (None, None) => {}
        _ => bail!("Incomplete thumbnail deletion intent"),
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn rename_verified_noreplace(
    directory: &PinnedDirectory,
    source: &Path,
    destination: &Path,
    expected: &str,
) -> Result<()> {
    // Keep the original inode alive until the operation and its checks finish.
    // Linux has no identity-conditional rename; this detects but cannot
    // prevent an adversarial pathname replacement between check and rename.
    let (file, identity) = open_leaf_for(source, false, Some(expected))?;
    ensure!(identity == expected, "Gallery media identity changed");
    directory
        .rename_sibling_noreplace(source, destination)
        .map_err(anyhow::Error::msg)?;
    ensure!(
        leaf_stamp(&file, &file.metadata()?, Some(expected))? == expected,
        "Gallery media changed during rename"
    );
    verify_leaf(destination, expected)
}

#[cfg(windows)]
fn rename_verified_noreplace(
    _directory: &PinnedDirectory,
    source: &Path,
    destination: &Path,
    expected: &str,
) -> Result<()> {
    ensure!(
        source.parent() == destination.parent(),
        "Gallery rename requires sibling paths"
    );
    rename_windows_noreplace(source, destination, expected)
}

#[cfg(windows)]
fn rename_windows_noreplace(source: &Path, destination: &Path, expected: &str) -> Result<()> {
    use std::mem::{align_of, offset_of, size_of};
    use std::os::windows::{ffi::OsStrExt, io::AsRawHandle};
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        FileRenameInfo, SetFileInformationByHandle, FILE_RENAME_INFO,
    };

    ensure!(
        source.is_absolute() && destination.is_absolute(),
        "Gallery rename requires absolute paths"
    );
    let (file, identity) = open_leaf_for(source, true, Some(expected))?;
    ensure!(
        expected != "missing" && identity == expected,
        "Gallery media identity changed"
    );

    let mut name: Vec<u16> = destination.as_os_str().encode_wide().collect();
    ensure!(
        !name.is_empty() && name.len() < 32768 && !name.contains(&0),
        "Invalid gallery rename destination"
    );
    let name_bytes = name.len() * size_of::<u16>();
    name.push(0);
    let offset = offset_of!(FILE_RENAME_INFO, FileName);
    let bytes = size_of::<FILE_RENAME_INFO>().max(offset + name.len() * size_of::<u16>());
    ensure!(
        align_of::<FILE_RENAME_INFO>() <= align_of::<usize>(),
        "Unsupported rename buffer alignment"
    );
    let mut buffer = vec![0usize; bytes.div_ceil(size_of::<usize>())];
    let raw = buffer.as_mut_ptr().cast::<u8>();
    let info = raw.cast::<FILE_RENAME_INFO>();
    // SAFETY: the aligned, zero-initialized buffer covers the native header
    // and complete UTF-16 destination including its terminator. Zero flags
    // disable replacement; RootDirectory is null for an absolute path.
    // The verified DELETE-capable File remains alive and denies competing
    // write/delete handles until SetFileInformationByHandle returns.
    unsafe {
        std::ptr::addr_of_mut!((*info).FileNameLength).write(name_bytes as u32);
        std::ptr::copy_nonoverlapping(name.as_ptr(), raw.add(offset).cast::<u16>(), name.len());
        SetFileInformationByHandle(
            HANDLE(file.as_raw_handle()),
            FileRenameInfo,
            raw.cast(),
            bytes as u32,
        )
    }?;
    Ok(())
}

#[cfg(not(any(target_os = "linux", windows)))]
fn rename_verified_noreplace(
    _directory: &PinnedDirectory,
    _source: &Path,
    _destination: &Path,
    _expected: &str,
) -> Result<()> {
    bail!("Safe gallery rename is unsupported on this platform")
}

fn exists(path: &Path) -> Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.into()),
    }
}

// The handle remains live for the complete filesystem operation. On Linux,
// paths resolve through the pinned directory descriptor; on Windows ancestor
// handles deny deletion sharing and reparse-point traversal.
fn pin_parent(path: &Path) -> Result<PinnedDirectory> {
    let parent = path
        .parent()
        .context("Media path has no containing folder")?;
    PinnedDirectory::open(parent).map_err(anyhow::Error::msg)
}

fn pinned_path(directory: &PinnedDirectory, path: &Path) -> Result<PathBuf> {
    Ok(directory
        .path
        .join(path.file_name().context("Media path has no filename")?))
}

fn open_leaf(path: &Path, delete_access: bool) -> Result<(fs::File, String)> {
    open_leaf_for(path, delete_access, None)
}

fn open_leaf_for(
    path: &Path,
    delete_access: bool,
    expected: Option<&str>,
) -> Result<(fs::File, String)> {
    let before = fs::symlink_metadata(path)?;
    ensure!(
        before.is_file(),
        "Gallery operation requires a regular media file"
    );
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(not(windows))]
    let _ = delete_access;
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(1).custom_flags(0x00200000);
        if delete_access {
            // GENERIC_READ | DELETE; deny other write/delete opens.
            options.access_mode(0x80000000 | 0x00010000);
        }
    }
    let file = options.open(path)?;
    let metadata = file.metadata()?;
    ensure!(metadata.is_file(), "Gallery media changed type");
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        ensure!(
            before.dev() == metadata.dev()
                && before.ino() == metadata.ino()
                && metadata.nlink() == 1,
            "Gallery file changed or has multiple hard links"
        );
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use std::os::windows::io::AsRawHandle;
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::Storage::FileSystem::{
            GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
        };
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        // SAFETY: file owns the live handle and info is writable.
        unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info) }?;
        ensure!(
            metadata.file_attributes() & 0x400 == 0 && info.nNumberOfLinks == 1,
            "Redirected or multiply linked gallery file"
        );
    }
    let identity = leaf_stamp(&file, &metadata, expected)?;
    Ok((file, identity))
}

/// Legacy metadata fingerprint, kept readable for existing recovery journals.
fn leaf_metadata_stamp(file: &fs::File, metadata: &fs::Metadata) -> Result<String> {
    use std::time::{SystemTime, UNIX_EPOCH};

    fn timestamp(value: SystemTime) -> String {
        match value.duration_since(UNIX_EPOCH) {
            Ok(duration) => format!("+{}:{:09}", duration.as_secs(), duration.subsec_nanos()),
            Err(error) => {
                let duration = error.duration();
                format!("-{}:{:09}", duration.as_secs(), duration.subsec_nanos())
            }
        }
    }

    let id = crate::pinned_directory::file_identity(file).map_err(anyhow::Error::msg)?;
    let modified = timestamp(metadata.modified()?);
    // Some supported Linux filesystems do not expose creation time.
    let created = metadata
        .created()
        .map(timestamp)
        .unwrap_or_else(|_| "unavailable".to_owned());
    Ok(format!("v3:{id}:{}:{modified}:{created}", metadata.len()))
}

/// New intents bind the native identity to the exact streamed content.
/// Existing v3 intents remain readable; never reinterpret them as v4.
fn leaf_stamp(file: &fs::File, metadata: &fs::Metadata, expected: Option<&str>) -> Result<String> {
    use sha2::{Digest, Sha256};
    use std::io::{Read, Seek, SeekFrom};

    let stamp = leaf_metadata_stamp(file, metadata)?;
    if expected.is_some_and(|value| value.starts_with("v3:")) {
        return Ok(stamp);
    }
    let mut reader = file;
    reader.seek(SeekFrom::Start(0))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    let mut remaining = metadata.len();
    while remaining > 0 {
        let count = remaining.min(buffer.len() as u64) as usize;
        reader.read_exact(&mut buffer[..count])?;
        hasher.update(&buffer[..count]);
        remaining -= count as u64;
    }
    ensure!(reader.read(&mut buffer[..1])? == 0, "Gallery media grew");
    let after = file.metadata()?;
    ensure!(
        leaf_metadata_stamp(file, &after)? == stamp,
        "Gallery media changed during hashing"
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        ensure!(
            after.nlink() == 1
                && metadata.ctime() == after.ctime()
                && metadata.ctime_nsec() == after.ctime_nsec(),
            "Gallery media changed during hashing"
        );
    }
    reader.seek(SeekFrom::Start(0))?;
    Ok(format!("v4:{}:{:x}", &stamp[3..], hasher.finalize()))
}

fn leaf_identity(path: &Path) -> Result<String> {
    open_leaf(path, false).map(|(_, identity)| identity)
}

fn capture_identity(path: &Path) -> Result<String> {
    let directory = pin_parent(path)?;
    let path = pinned_path(&directory, path)?;
    let parent = directory.identity().map_err(anyhow::Error::msg)?;
    let leaf = if exists(&path)? {
        leaf_identity(&path)?
    } else {
        "missing".to_owned()
    };
    Ok(format!("{parent}|{leaf}"))
}

fn checked_leaf<'a>(directory: &PinnedDirectory, identity: Option<&'a str>) -> Result<&'a str> {
    let (parent, leaf) = identity
        .and_then(|value| value.split_once('|'))
        .context("Deletion journal has no verified filesystem identity")?;
    ensure!(
        directory.identity().map_err(anyhow::Error::msg)? == parent,
        "Gallery directory identity changed"
    );
    ensure!(
        leaf == "missing" || leaf.starts_with("v3:") || leaf.starts_with("v4:"),
        "Deletion journal uses an older identity format; preserve media for recovery"
    );
    Ok(leaf)
}

fn verify_leaf(path: &Path, expected: &str) -> Result<()> {
    ensure!(
        expected != "missing" && open_leaf_for(path, false, Some(expected))?.1 == expected,
        "Gallery media identity changed"
    );
    Ok(())
}

fn stage_one(source: &str, staged: &str, identity: Option<&str>) -> Result<()> {
    let source = Path::new(source);
    let staged = Path::new(staged);
    let directory = pin_parent(source)?;
    let expected = checked_leaf(&directory, identity)?;
    let source = pinned_path(&directory, source)?;
    let staged = pinned_path(&directory, staged)?;
    ensure!(!exists(&staged)?, "Unexpected staging file");
    if expected == "missing" {
        ensure!(
            !exists(&source)?,
            "Previously absent gallery media appeared"
        );
        return Ok(());
    }
    rename_verified_noreplace(&directory, &source, &staged, expected)
        .context("Could not stage media for deletion")?;
    verify_leaf(&staged, expected)
}

/// Publish a verified staged capture using the same no-replace native rename
/// as recovery. The expected digest is checked against the pinned leaf stamp.
#[cfg(any(target_os = "linux", windows))]
pub(crate) fn publish_verified_sibling(
    source: &Path,
    destination: &Path,
    digest: &str,
) -> Result<()> {
    ensure!(
        source.parent() == destination.parent() && source != destination,
        "Expected distinct sibling paths"
    );
    let identity = capture_identity(source)?;
    ensure!(
        identity
            .rsplit_once(':')
            .is_some_and(|(_, hash)| hash == digest),
        "Staged capture integrity mismatch"
    );
    let directory = pin_parent(source)?;
    let expected = checked_leaf(&directory, Some(&identity))?;
    let source = pinned_path(&directory, source)?;
    let destination = pinned_path(&directory, destination)?;
    let (file, stamp) = open_leaf(&source, false)?;
    ensure!(stamp == expected, "Staged capture identity changed");
    let native_id = crate::pinned_directory::file_identity(&file).map_err(anyhow::Error::msg)?;
    drop(file);
    rename_verified_noreplace(&directory, &source, &destination, expected)?;
    // NTFS can inherit a recently deleted destination's creation timestamp
    // during rename. Verify the native file ID and exact digest instead of
    // requiring the destination's creation timestamp to remain unchanged.
    let (published, stamp) = open_leaf(&destination, false)?;
    ensure!(
        crate::pinned_directory::file_identity(&published).map_err(anyhow::Error::msg)?
            == native_id
            && stamp
                .rsplit_once(':')
                .is_some_and(|(_, hash)| hash == digest),
        "Published capture identity or digest changed"
    );
    directory.sync_entries().map_err(anyhow::Error::msg)
}

/// Native no-replace premještanje. Ne radi copy-delete fallback na drugom volumenu.
#[cfg(any(windows, target_os = "linux"))]
pub(crate) fn relocate_verified(
    source: &Path,
    destination: &Path,
    digest: &str,
    native_identity: &str,
) -> Result<()> {
    ensure!(source != destination, "Media destination equals source");
    let identity = capture_identity(source)?;
    ensure!(
        identity
            .rsplit_once(':')
            .is_some_and(|(_, hash)| hash == digest),
        "Source digest changed"
    );
    let source_dir = pin_parent(source)?;
    let target_dir = pin_parent(destination)?;
    let expected = checked_leaf(&source_dir, Some(&identity))?;
    let source = pinned_path(&source_dir, source)?;
    let destination = pinned_path(&target_dir, destination)?;
    let (file, stamp) = open_leaf(&source, false)?;
    ensure!(
        stamp == expected
            && crate::pinned_directory::file_identity(&file).map_err(anyhow::Error::msg)?
                == native_identity,
        "Source identity changed"
    );
    #[cfg(target_os = "linux")]
    {
        source_dir
            .rename_between_noreplace(&source, &target_dir, &destination)
            .map_err(anyhow::Error::msg)?;
        ensure!(
            leaf_stamp(&file, &file.metadata()?, Some(expected))? == expected,
            "Source changed during relocation"
        );
    }
    drop(file);
    #[cfg(windows)]
    rename_windows_noreplace(&source, &destination, expected)?;
    let (published, stamp) = open_leaf(&destination, false)?;
    ensure!(
        crate::pinned_directory::file_identity(&published).map_err(anyhow::Error::msg)?
            == native_identity
            && stamp
                .rsplit_once(':')
                .is_some_and(|(_, hash)| hash == digest),
        "Relocated file identity changed"
    );
    source_dir.sync_entries().map_err(anyhow::Error::msg)?;
    target_dir.sync_entries().map_err(anyhow::Error::msg)
}

fn restore_one(source: &str, staged: &str, identity: Option<&str>) -> Result<()> {
    let source = Path::new(source);
    let staged = Path::new(staged);
    let directory = pin_parent(source)?;
    let expected = checked_leaf(&directory, identity)?;
    let source = pinned_path(&directory, source)?;
    let staged = pinned_path(&directory, staged)?;
    if expected == "missing" {
        ensure!(
            !exists(&source)? && !exists(&staged)?,
            "Unexpected media for missing-file intent"
        );
        return Ok(());
    }
    if exists(&staged)? {
        rename_verified_noreplace(&directory, &staged, &source, expected)
            .context("Could not restore staged gallery media")?;
    }
    verify_leaf(&source, expected)?;
    directory.sync_entries().map_err(anyhow::Error::msg)
}

#[cfg(windows)]
fn remove_verified(path: &Path, expected: &str) -> Result<()> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        FileDispositionInfo, SetFileInformationByHandle, FILE_DISPOSITION_INFO,
    };

    let (file, identity) = open_leaf_for(path, true, Some(expected))?;
    ensure!(identity == expected, "Gallery media identity changed");
    let info = FILE_DISPOSITION_INFO { DeleteFile: true };
    // SAFETY: the verified File owns the live DELETE-capable handle;
    // info is a correctly sized, initialized Windows ABI structure.
    unsafe {
        SetFileInformationByHandle(
            HANDLE(file.as_raw_handle()),
            FileDispositionInfo,
            (&info as *const FILE_DISPOSITION_INFO).cast(),
            std::mem::size_of::<FILE_DISPOSITION_INFO>() as u32,
        )
    }?;
    drop(file);
    ensure!(!exists(path)?, "Gallery cleanup remains pending");
    Ok(())
}

#[cfg(windows)]
fn delete_one(staged: &str, identity: Option<&str>) -> Result<()> {
    let staged = Path::new(staged);
    let directory = pin_parent(staged)?;
    let expected = checked_leaf(&directory, identity)?;
    let staged = pinned_path(&directory, staged)?;
    if exists(&staged)? {
        remove_verified(&staged, expected)?;
    }
    directory.sync_entries().map_err(anyhow::Error::msg)
}

/// Check both source/destination pairs before moving either member.
/// Rechecks in stage_one still protect against changes after this preflight.
fn preflight_stage(source: &str, staged: &str, identity: Option<&str>) -> Result<()> {
    let source = Path::new(source);
    let staged = Path::new(staged);
    let directory = pin_parent(source)?;
    let expected = checked_leaf(&directory, identity)?;
    let source = pinned_path(&directory, source)?;
    let staged = pinned_path(&directory, staged)?;
    ensure!(!exists(&staged)?, "Unexpected staging file");
    if expected == "missing" {
        ensure!(
            !exists(&source)?,
            "Previously absent gallery media appeared"
        );
    } else {
        verify_leaf(&source, expected)?;
    }
    Ok(())
}

fn stage_files(job: &PendingDeletion) -> Result<()> {
    validate_job(job)?;
    preflight_stage(
        &job.file_path,
        &job.staged_file_path,
        job.file_identity.as_deref(),
    )?;
    if let (Some(source), Some(staged)) = (&job.thumb_path, &job.staged_thumb_path) {
        preflight_stage(source, staged, job.thumb_identity.as_deref())?;
    }

    stage_one(
        &job.file_path,
        &job.staged_file_path,
        job.file_identity.as_deref(),
    )?;
    if let (Some(source), Some(staged)) = (&job.thumb_path, &job.staged_thumb_path) {
        stage_one(source, staged, job.thumb_identity.as_deref())?;
    }
    Ok(())
}

// Recheck the complete staging set before the SQLite commit, not merely
// each individual rename. This still cannot make pathname operations atomic.
fn verify_staged_files(job: &PendingDeletion) -> Result<()> {
    let verify = |source: &str, staged: &str, identity: Option<&str>| -> Result<()> {
        let directory = pin_parent(Path::new(source))?;
        let expected = checked_leaf(&directory, identity)?;
        let source = pinned_path(&directory, Path::new(source))?;
        let staged = pinned_path(&directory, Path::new(staged))?;
        ensure!(!exists(&source)?, "Original gallery path reappeared");
        if expected == "missing" {
            ensure!(!exists(&staged)?, "Unexpected staging file");
        } else {
            verify_leaf(&staged, expected)?;
        }
        directory.sync_entries().map_err(anyhow::Error::msg)
    };
    verify(
        &job.file_path,
        &job.staged_file_path,
        job.file_identity.as_deref(),
    )?;
    if let (Some(source), Some(staged)) = (&job.thumb_path, &job.staged_thumb_path) {
        verify(source, staged, job.thumb_identity.as_deref())?;
    }
    Ok(())
}

/// Verify that a rollback member is either already restored or safe to restore.
/// A conflict in either member must leave both untouched during preflight.
fn preflight_restore(source: &str, staged: &str, identity: Option<&str>) -> Result<()> {
    let source = Path::new(source);
    let staged = Path::new(staged);
    let directory = pin_parent(source)?;
    let expected = checked_leaf(&directory, identity)?;
    let source = pinned_path(&directory, source)?;
    let staged = pinned_path(&directory, staged)?;
    let source_exists = exists(&source)?;
    let staged_exists = exists(&staged)?;
    if expected == "missing" {
        ensure!(
            !source_exists && !staged_exists,
            "Unexpected media for missing-file intent"
        );
    } else if staged_exists {
        ensure!(!source_exists, "Original gallery path is occupied");
        verify_leaf(&staged, expected)?;
    } else {
        ensure!(source_exists, "Original and staged media are unavailable");
        verify_leaf(&source, expected)?;
    }
    Ok(())
}

fn restore_files(job: &PendingDeletion) -> Result<()> {
    validate_job(job)?;
    preflight_restore(
        &job.file_path,
        &job.staged_file_path,
        job.file_identity.as_deref(),
    )?;
    if let (Some(source), Some(staged)) = (&job.thumb_path, &job.staged_thumb_path) {
        preflight_restore(source, staged, job.thumb_identity.as_deref())?;
    }

    // Revalidate each member during restoration. A failure leaves the journal
    // intact, including after a partial rollback caused by a concurrent change.
    restore_one(
        &job.file_path,
        &job.staged_file_path,
        job.file_identity.as_deref(),
    )?;
    if let (Some(source), Some(staged)) = (&job.thumb_path, &job.staged_thumb_path) {
        restore_one(source, staged, job.thumb_identity.as_deref())?;
    }
    Ok(())
}

fn cleanup_files(job: &PendingDeletion) -> Result<()> {
    validate_job(job)?;
    // Validate the entire staged set before removing either member. A conflict
    // must preserve the remaining media and its durable journal for review.
    let preflight = |staged: &str, identity: Option<&str>| -> Result<()> {
        let staged = Path::new(staged);
        let directory = pin_parent(staged)?;
        let expected = checked_leaf(&directory, identity)?;
        let staged = pinned_path(&directory, staged)?;
        if exists(&staged)? {
            verify_leaf(&staged, expected)?;
        }
        Ok(())
    };
    preflight(&job.staged_file_path, job.file_identity.as_deref())?;
    if let Some(staged) = &job.staged_thumb_path {
        preflight(staged, job.thumb_identity.as_deref())?;
    }
    #[cfg(windows)]
    {
        // Each handle-bound removal still rechecks its identity.
        delete_one(&job.staged_file_path, job.file_identity.as_deref())?;
        if let Some(staged) = &job.staged_thumb_path {
            delete_one(staged, job.thumb_identity.as_deref())?;
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        // Never unlink by name after a separate identity check. Retain the
        // committed journal even if a member is absent. A future explicit
        // reconciliation must not infer that the media was safely purged.
        bail!("Committed gallery media retained for non-destructive recovery")
    }
}

pub fn delete(db: &mut Db, id: &str) -> Result<()> {
    delete_with_batch(db, id, None)
}

pub(crate) fn delete_with_batch(db: &mut Db, id: &str, operation: Option<&str>) -> Result<()> {
    ensure!(
        !db.has_pending_rename(id)?,
        "Media rename recovery is pending"
    );
    let shot = db
        .get(id)?
        .context("This capture is no longer in the gallery")?;
    let job = intent(&shot)?;
    validate_job(&job)?;
    // Bind new deletion intents to the registered original before staging.
    // Legacy rows without an attested digest retain their existing policy.
    let digest = job
        .file_identity
        .as_deref()
        .and_then(|identity| identity.rsplit_once(':'))
        .map(|(_, digest)| digest)
        .context("Missing deletion content digest")?;
    db.check_media_digest(id, digest)?;
    if operation.is_some() {
        db.prepare_delete_with_batch(&job, operation)?;
    } else {
        db.prepare_delete(&job)?;
    }

    if let Err(error) = stage_files(&job).and_then(|()| verify_staged_files(&job)) {
        if let Err(restore_error) = restore_files(&job) {
            bail!("{error}; recovery is pending: {restore_error}");
        }
        db.forget_delete(id)?;
        return Err(error);
    }

    if let Err(error) = db.commit_delete(id) {
        // A commit error could have happened before or after it became durable.
        // Inspect the journal; never restore a file once its gallery row is gone.
        match db.pending_delete(id)? {
            Some(saved) if saved.committed => {
                crate::logging::log("Deletion committed; cleanup will retry on restart");
            }
            Some(saved) => {
                restore_files(&saved)
                    .context("Database commit failed; automatic media restore failed")?;
                db.forget_delete(id)?;
            }
            None => bail!("Database deletion state is uncertain; {error}"),
        }
        return Err(error);
    }

    if let Err(error) = cleanup_files(&job) {
        // The row is already removed; leave the committed journal for next launch.
        crate::logging::log(&format!("Gallery deletion cleanup deferred: {error}"));
        return Ok(());
    }
    db.forget_delete(id)?;
    Ok(())
}

/// Explicit recovery of a committed Linux quarantine item. A failed
/// filesystem or SQLite step retains the journal for a later retry.
#[cfg(target_os = "linux")]
pub fn restore_quarantined(db: &mut Db, id: &str) -> Result<()> {
    let job = db.pending_delete(id)?.context("No quarantine journal")?;
    ensure!(job.committed, "Quarantine item is not committed");
    db.validate_quarantine_restore(&job)?;
    ensure!(
        job.file_identity
            .as_deref()
            .is_some_and(|id| !id.ends_with("|missing")),
        "Original capture identity is unavailable"
    );
    restore_files(&job)?;
    // Recheck the complete restored set before registering it again.
    restore_files(&job)?;
    db.commit_quarantine_restore(&job)
}

fn recover_job(db: &Db, job: &PendingDeletion) -> Result<()> {
    let current = db.get(&job.id)?;
    if job.committed {
        ensure!(
            current.is_none(),
            "Committed deletion still has a gallery row"
        );
        cleanup_files(job).context("Could not complete a committed gallery deletion")
    } else {
        let shot = current.context("Uncommitted deletion has no gallery row")?;
        ensure!(
            shot.file_path == job.file_path && shot.thumb_path == job.thumb_path,
            "Recovery journal does not match gallery media"
        );
        restore_files(job).context("Could not restore interrupted gallery deletion")
    }
}

pub fn recover(db: &Db) -> Result<()> {
    for job in db.pending_deletions()? {
        let result = recover_job(db, &job);
        if let Err(error) = result {
            // A locked file, disconnected media drive or transient access error
            // must not make the whole app unavailable. Retain the journal for
            // a future startup; never drop an un-restored capture reference.
            crate::logging::log(&format!(
                "Deferred recovery for gallery item {}: {error:#}",
                job.id
            ));
            continue;
        }
        db.forget_delete(&job.id)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Screenshot;

    fn fixture() -> Result<(PathBuf, Db, Screenshot)> {
        let folder = std::env::temp_dir().join(format!("snapvere-delete-{}", Uuid::new_v4()));
        fs::create_dir_all(&folder)?;
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        fs::create_dir_all(folder.join("media"))?;
        let shot = Screenshot {
            id: Uuid::new_v4().to_string(),
            file_path: folder
                .join("media")
                .join("capture.png")
                .to_string_lossy()
                .into_owned(),
            thumb_path: Some(
                folder
                    .join("media")
                    .join("thumb.webp")
                    .to_string_lossy()
                    .into_owned(),
            ),
            name: "Test capture".into(),
            format: "png".into(),
            width: 2,
            height: 2,
            size_bytes: 4,
            source: "region".into(),
            created_at: 1,
            is_uploaded: false,
            tags: Vec::new(),
        };
        fs::write(&shot.file_path, b"original")?;
        fs::write(shot.thumb_path.as_deref().unwrap(), b"thumbnail")?;
        db.insert(&shot)?;
        Ok((folder, db, shot))
    }

    fn batch_status(folder: &Path, operation: &str) -> Result<String> {
        let conn = rusqlite::Connection::open(folder.join("gallery.sqlite"))?;
        Ok(conn.query_row(
            "SELECT status FROM file_batch_journal WHERE operation_id = ?1",
            rusqlite::params![operation],
            |row| row.get(0),
        )?)
    }

    #[test]
    fn batch_delete_commit_survives_restart_without_acknowledgement() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        let operation = Uuid::new_v4().to_string();
        db.begin_file_batch(&operation, "delete", std::slice::from_ref(&shot.id))?;
        db.start_file_batch_item(&operation, &shot.id)?;
        let job = intent(&shot)?;
        db.prepare_delete_with_batch(&job, Some(&operation))?;
        stage_files(&job)?;
        verify_staged_files(&job)?;
        db.commit_delete(&shot.id)?;
        assert_eq!(batch_status(&folder, &operation)?, "succeeded");
        drop(db);
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert!(db.get(&shot.id)?.is_none());
        assert_eq!(batch_status(&folder, &operation)?, "succeeded");
        assert!(db.finish_file_batch_item(&operation, &shot.id, false)?);
        assert!(db.start_file_batch_item(&operation, &shot.id).is_err());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn interrupted_batch_delete_restores_original_without_adopting_later_delete() -> Result<()> {
        let (folder, db, shot) = fixture()?;
        let operation = Uuid::new_v4().to_string();
        db.begin_file_batch(&operation, "delete", std::slice::from_ref(&shot.id))?;
        let job = intent(&shot)?;
        assert!(db
            .prepare_delete_with_batch(&job, Some(&operation))
            .is_err());
        assert!(db.pending_delete(&shot.id)?.is_none());
        db.start_file_batch_item(&operation, &shot.id)?;
        db.prepare_delete_with_batch(&job, Some(&operation))?;
        stage_files(&job)?;
        drop(db);
        let mut db = Db::open(&folder.join("gallery.sqlite"))?;
        assert!(db.get(&shot.id)?.is_some());
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        assert_eq!(fs::read(shot.thumb_path.as_deref().unwrap())?, b"thumbnail");
        assert_eq!(batch_status(&folder, &operation)?, "uncertain");
        assert!(!db.finish_file_batch_item(&operation, &shot.id, false)?);
        delete(&mut db, &shot.id)?;
        assert_eq!(batch_status(&folder, &operation)?, "uncertain");
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn registered_digest_mismatch_preserves_media_and_gallery() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        let digest = crate::media_journal::digest_bytes(b"original");
        db.begin_media_intent(&shot, &digest)?;
        db.finish_media_intent(&shot)?;
        fs::write(&shot.file_path, b"modified")?;
        assert!(delete(&mut db, &shot.id).is_err());
        assert!(db.get(&shot.id)?.is_some());
        assert!(db.pending_deletions()?.is_empty());
        assert_eq!(fs::read(&shot.file_path)?, b"modified");
        assert_eq!(fs::read(shot.thumb_path.as_deref().unwrap())?, b"thumbnail");
        // A restored registered original is still eligible for deletion.
        fs::write(&shot.file_path, b"original")?;
        delete(&mut db, &shot.id)?;
        assert!(db.get(&shot.id)?.is_none());
        assert!(!Path::new(&shot.file_path).exists());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn multiply_linked_gallery_media_is_not_deleted() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        let alias = folder.join("alias.png");
        fs::hard_link(&shot.file_path, &alias)?;
        assert!(delete(&mut db, &shot.id).is_err());
        assert!(db.get(&shot.id)?.is_some());
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        assert_eq!(fs::read(&alias)?, b"original");
        assert!(db.pending_deletions()?.is_empty());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn prepare_rejects_a_journal_that_does_not_match_the_gallery() -> Result<()> {
        let (folder, db, shot) = fixture()?;
        let mut job = intent(&shot)?;
        job.file_path = folder.join("other.png").to_string_lossy().into_owned();
        assert!(db.prepare_delete(&job).is_err());
        assert!(db.pending_deletions()?.is_empty());
        assert!(db.get(&shot.id)?.is_some());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn recovery_rejects_a_journal_that_does_not_match_the_gallery() -> Result<()> {
        let (folder, db, shot) = fixture()?;
        let mut job = intent(&shot)?;
        job.file_path = folder.join("other.png").to_string_lossy().into_owned();
        assert!(recover_job(&db, &job).is_err());
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        assert!(db.get(&shot.id)?.is_some());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    fn rename_for_test(source: &Path, target: &Path, expected: &str) -> Result<()> {
        ensure!(source.parent() == target.parent(), "Expected sibling paths");
        let directory = pin_parent(source)?;
        let source = pinned_path(&directory, source)?;
        let target = pinned_path(&directory, target)?;
        rename_verified_noreplace(&directory, &source, &target, expected)
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn descriptor_rename_does_not_touch_replacement_directory() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let media = folder.path().join("media");
        let moved = folder.path().join("moved");
        fs::create_dir(&media)?;
        let source = media.join("source.png");
        let target = media.join("target.png");
        fs::write(&source, b"original")?;
        let directory = pin_parent(&source)?;
        let pinned_source = pinned_path(&directory, &source)?;
        let pinned_target = pinned_path(&directory, &target)?;
        let identity = leaf_identity(&pinned_source)?;
        fs::rename(&media, &moved)?;
        fs::create_dir(&media)?;
        fs::write(&source, b"replacement")?;
        fs::write(&target, b"unrelated destination")?;

        rename_verified_noreplace(&directory, &pinned_source, &pinned_target, &identity)?;
        assert_eq!(fs::read(moved.join("target.png"))?, b"original");
        assert!(!moved.join("source.png").exists());
        assert_eq!(fs::read(&source)?, b"replacement");
        assert_eq!(fs::read(&target)?, b"unrelated destination");
        Ok(())
    }

    #[test]
    fn rename_never_replaces_an_existing_destination() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let source = folder.path().join("source.png");
        let target = folder.path().join("target.png");
        fs::write(&source, b"source")?;
        fs::write(&target, b"target")?;
        let identity = leaf_identity(&source)?;
        assert!(rename_for_test(&source, &target, &identity).is_err());
        assert_eq!(fs::read(source)?, b"source");
        assert_eq!(fs::read(target)?, b"target");
        Ok(())
    }

    #[test]
    fn verified_rename_rejects_replaced_source_and_preserves_destination() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let source = folder.path().join("source.png");
        let target = folder.path().join("target.png");
        let backup = folder.path().join("original.png");
        fs::write(&source, b"original")?;
        let identity = leaf_identity(&source)?;
        fs::rename(&source, &backup)?;
        fs::write(&source, b"replacement")?;
        assert!(rename_for_test(&source, &target, &identity).is_err());
        assert_eq!(fs::read(&source)?, b"replacement");
        assert_eq!(fs::read(&backup)?, b"original");
        assert!(!target.exists());
        fs::remove_file(&source)?;
        fs::rename(&backup, &source)?;
        rename_for_test(&source, &target, &identity)?;
        assert!(!source.exists());
        assert_eq!(fs::read(&target)?, b"original");
        assert_eq!(leaf_identity(&target)?, identity);
        Ok(())
    }

    #[cfg(windows)]
    #[test]
    fn verified_rename_defers_while_source_is_locked() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let source = folder.path().join("source.png");
        let target = folder.path().join("target.png");
        fs::write(&source, b"original")?;
        let identity = leaf_identity(&source)?;
        let (locked, _) = open_leaf(&source, false)?;
        assert!(rename_for_test(&source, &target, &identity).is_err());
        assert_eq!(fs::read(&source)?, b"original");
        assert!(!target.exists());
        drop(locked);
        rename_for_test(&source, &target, &identity)?;
        assert_eq!(fs::read(target)?, b"original");
        Ok(())
    }

    #[test]
    fn staging_thumbnail_conflict_preserves_both_original_paths() -> Result<()> {
        let (folder, db, shot) = fixture()?;
        let job = intent(&shot)?;
        db.prepare_delete(&job)?;
        let thumb = shot.thumb_path.as_deref().unwrap();
        let backup = folder.join("original-thumbnail.webp");
        fs::rename(thumb, &backup)?;
        fs::write(thumb, b"unrelated thumbnail")?;
        assert!(stage_files(&job).is_err());
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        assert_eq!(fs::read(thumb)?, b"unrelated thumbnail");
        assert_eq!(fs::read(&backup)?, b"thumbnail");
        assert!(!Path::new(&job.staged_file_path).exists());
        assert!(!Path::new(job.staged_thumb_path.as_deref().unwrap()).exists());
        assert!(db.get(&shot.id)?.is_some());
        assert!(db.pending_delete(&shot.id)?.is_some());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn changed_content_on_same_file_identity_blocks_staging() -> Result<()> {
        let (folder, db, shot) = fixture()?;
        let job = intent(&shot)?;
        db.prepare_delete(&job)?;
        fs::write(&shot.file_path, b"modified original with different length")?;
        assert!(stage_files(&job).is_err());
        assert_eq!(
            fs::read(&shot.file_path)?,
            b"modified original with different length"
        );
        assert!(!Path::new(&job.staged_file_path).exists());
        assert!(db.get(&shot.id)?.is_some());
        assert!(db.pending_delete(&shot.id)?.is_some());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn shared_registered_media_prevents_gallery_deletion() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        let job = intent(&shot)?;
        let mut other = db.get(&shot.id)?.context("Missing fixture")?;
        other.id = Uuid::new_v4().to_string();
        db.insert(&other)?;
        assert!(delete(&mut db, &shot.id).is_err());
        assert!(db.get(&shot.id)?.is_some());
        assert!(db.get(&other.id)?.is_some());
        assert!(db.pending_deletions()?.is_empty());
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        assert!(!Path::new(&job.staged_file_path).exists());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn shared_path_added_after_preparation_blocks_commit() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        let job = intent(&shot)?;
        db.prepare_delete(&job)?;
        let mut other = db.get(&shot.id)?.context("Missing fixture")?;
        other.id = Uuid::new_v4().to_string();
        other.file_path = job.staged_file_path.clone();
        db.insert(&other)?;
        assert!(db.commit_delete(&shot.id).is_err());
        assert!(db.get(&shot.id)?.is_some());
        assert!(db.get(&other.id)?.is_some());
        assert!(
            !db.pending_delete(&shot.id)?
                .context("Missing journal")?
                .committed
        );
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn same_length_content_change_with_restored_mtime_blocks_staging() -> Result<()> {
        let (folder, db, shot) = fixture()?;
        let modified = fs::metadata(&shot.file_path)?.modified()?;
        let job = intent(&shot)?;
        db.prepare_delete(&job)?;
        fs::write(&shot.file_path, b"tampered")?;
        fs::OpenOptions::new()
            .write(true)
            .open(&shot.file_path)?
            .set_modified(modified)?;
        assert!(stage_files(&job).is_err());
        assert_eq!(fs::read(&shot.file_path)?, b"tampered");
        assert!(!Path::new(&job.staged_file_path).exists());
        assert!(db.get(&shot.id)?.is_some());
        assert!(db.pending_delete(&shot.id)?.is_some());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn legacy_inode_only_journal_preserves_both_staged_members() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        let mut job = intent(&shot)?;
        stage_files(&job)?;
        let directory = pin_parent(Path::new(&job.staged_file_path))?;
        let parent = directory.identity().map_err(anyhow::Error::msg)?;
        let (file, _) = open_leaf(Path::new(&job.staged_file_path), false)?;
        let id = crate::pinned_directory::file_identity(&file).map_err(anyhow::Error::msg)?;
        drop(file);
        drop(directory);
        job.file_identity = Some(format!("{parent}|{id}"));
        db.prepare_delete(&job)?;
        db.commit_delete(&shot.id)?;
        drop(db);
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert!(db.pending_delete(&shot.id)?.is_some());
        assert_eq!(fs::read(&job.staged_file_path)?, b"original");
        assert_eq!(
            fs::read(job.staged_thumb_path.as_deref().unwrap())?,
            b"thumbnail"
        );
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn invalid_staging_journal_cannot_delete_unrelated_file() -> Result<()> {
        let (folder, db, shot) = fixture()?;
        let victim = folder.join("unrelated.png");
        fs::write(&victim, b"keep")?;
        let mut job = intent(&shot)?;
        job.staged_file_path = victim.to_string_lossy().into_owned();
        assert!(stage_files(&job).is_err());
        assert!(restore_files(&job).is_err());
        assert!(cleanup_files(&job).is_err());
        assert_eq!(fs::read(&victim)?, b"keep");
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    fn assert_committed_retention_policy(db: &Db, job: &PendingDeletion) -> Result<()> {
        #[cfg(windows)]
        {
            assert!(db.pending_delete(&job.id)?.is_none());
            assert!(!Path::new(&job.staged_file_path).exists());
            assert!(!Path::new(job.staged_thumb_path.as_deref().unwrap()).exists());
        }
        #[cfg(not(windows))]
        {
            assert!(db.pending_delete(&job.id)?.unwrap().committed);
            assert_eq!(fs::read(&job.staged_file_path)?, b"original");
            assert_eq!(
                fs::read(job.staged_thumb_path.as_deref().unwrap())?,
                b"thumbnail"
            );
        }
        Ok(())
    }

    #[test]
    fn deletion_respects_platform_retention_policy() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        db.change_batch_tag(std::slice::from_ref(&shot.id), "important", true)?;
        delete(&mut db, &shot.id)?;
        assert!(db.get(&shot.id)?.is_none());
        assert!(!Path::new(&shot.file_path).exists());
        assert!(!Path::new(shot.thumb_path.as_deref().unwrap()).exists());
        #[cfg(windows)]
        assert!(db.pending_deletions()?.is_empty());
        #[cfg(not(windows))]
        {
            let job = db.pending_delete(&shot.id)?.expect("retained journal");
            assert_committed_retention_policy(&db, &job)?;
        }
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn quarantine_restore_retries_after_interrupted_restore() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        db.change_batch_tag(std::slice::from_ref(&shot.id), "important", true)?;
        delete(&mut db, &shot.id)?;
        let job = db.pending_delete(&shot.id)?.unwrap();
        restore_files(&job)?;
        drop(db);
        let mut db = Db::open(&folder.join("gallery.sqlite"))?;
        assert!(db.get(&shot.id)?.is_none());
        assert!(db.pending_delete(&shot.id)?.is_some());
        restore_quarantined(&mut db, &shot.id)?;
        assert_eq!(db.get(&shot.id)?.unwrap().tags, vec!["important"]);
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        assert_eq!(fs::read(shot.thumb_path.as_deref().unwrap())?, b"thumbnail");
        assert!(db.pending_delete(&shot.id)?.is_none());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn quarantine_restore_never_overwrites_occupied_destination() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        delete(&mut db, &shot.id)?;
        let job = db.pending_delete(&shot.id)?.unwrap();
        fs::write(&shot.file_path, b"new capture")?;
        assert!(restore_quarantined(&mut db, &shot.id).is_err());
        assert_eq!(fs::read(&shot.file_path)?, b"new capture");
        assert_eq!(fs::read(&job.staged_file_path)?, b"original");
        assert!(db.pending_delete(&shot.id)?.is_some());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn interrupted_precommit_deletion_restores_media_on_restart() -> Result<()> {
        let (folder, db, shot) = fixture()?;
        let job = intent(&shot)?;
        db.prepare_delete(&job)?;
        stage_files(&job)?;
        assert!(!Path::new(&shot.file_path).exists());
        drop(db);
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert!(db.get(&shot.id)?.is_some());
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        assert_eq!(fs::read(shot.thumb_path.as_deref().unwrap())?, b"thumbnail");
        assert!(db.pending_deletions()?.is_empty());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn staged_directory_cannot_replace_media_during_recovery() -> Result<()> {
        let (folder, db, shot) = fixture()?;
        let job = intent(&shot)?;
        db.prepare_delete(&job)?;
        stage_files(&job)?;

        let staged = PathBuf::from(&job.staged_file_path);
        let backup = folder.join("staged-media-backup.tmp");
        fs::rename(&staged, &backup)?;
        fs::create_dir(&staged)?;
        drop(db);

        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert!(db.get(&shot.id)?.is_some());
        assert!(db.pending_delete(&shot.id)?.is_some());
        assert!(staged.is_dir());
        assert!(!Path::new(&shot.file_path).exists());
        drop(db);

        fs::remove_dir(&staged)?;
        fs::rename(&backup, &staged)?;
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        assert_eq!(fs::read(shot.thumb_path.as_deref().unwrap())?, b"thumbnail");
        assert!(db.pending_deletions()?.is_empty());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn rollback_thumbnail_conflict_preserves_both_staged_members() -> Result<()> {
        let (folder, db, shot) = fixture()?;
        let job = intent(&shot)?;
        db.prepare_delete(&job)?;
        stage_files(&job)?;
        let thumb = shot.thumb_path.as_deref().unwrap();
        let staged_thumb = job.staged_thumb_path.as_deref().unwrap();

        // An unrelated file appeared at the original thumbnail destination.
        fs::write(thumb, b"unrelated thumbnail")?;
        drop(db);
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert!(db.get(&shot.id)?.is_some());
        assert!(db.pending_delete(&shot.id)?.is_some());
        assert!(!Path::new(&shot.file_path).exists());
        assert_eq!(fs::read(&job.staged_file_path)?, b"original");
        assert_eq!(fs::read(staged_thumb)?, b"thumbnail");
        assert_eq!(fs::read(thumb)?, b"unrelated thumbnail");
        drop(db);

        let preserved = folder.join("preserved-thumbnail.webp");
        fs::rename(thumb, &preserved)?;
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        assert_eq!(fs::read(thumb)?, b"thumbnail");
        assert_eq!(fs::read(preserved)?, b"unrelated thumbnail");
        assert!(db.pending_deletions()?.is_empty());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn interrupted_postcommit_deletion_respects_retention_on_restart() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        let job = intent(&shot)?;
        db.prepare_delete(&job)?;
        stage_files(&job)?;
        db.commit_delete(&shot.id)?;
        assert!(Path::new(&job.staged_file_path).exists());
        drop(db);
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert!(db.get(&shot.id)?.is_none());
        assert_committed_retention_policy(&db, &job)?;
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn recovery_retains_intent_when_media_directory_is_replaced() -> Result<()> {
        let (folder, db, shot) = fixture()?;
        let job = intent(&shot)?;
        db.prepare_delete(&job)?;
        stage_files(&job)?;
        let media = folder.join("media");
        let offline = folder.join("offline");
        fs::rename(&media, &offline)?;
        fs::create_dir(&media)?;
        drop(db);

        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert!(db.get(&shot.id)?.is_some());
        assert!(db.pending_delete(&shot.id)?.is_some());
        assert!(!Path::new(&shot.file_path).exists());
        drop(db);

        fs::remove_dir(&media)?;
        fs::rename(&offline, &media)?;
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        assert_eq!(fs::read(shot.thumb_path.as_deref().unwrap())?, b"thumbnail");
        assert!(db.pending_deletions()?.is_empty());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn recovery_keeps_intent_while_media_drive_is_unavailable() -> Result<()> {
        let (folder, db, shot) = fixture()?;
        let job = intent(&shot)?;
        db.prepare_delete(&job)?;
        stage_files(&job)?;
        fs::rename(folder.join("media"), folder.join("offline"))?;
        drop(db);

        // The database remains available. An absent file on an unavailable
        // volume must not be mistaken for completed restoration.
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert!(db.get(&shot.id)?.is_some());
        assert!(db.pending_delete(&shot.id)?.is_some());
        drop(db);

        fs::rename(folder.join("offline"), folder.join("media"))?;
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        assert_eq!(fs::read(shot.thumb_path.as_deref().unwrap())?, b"thumbnail");
        assert!(db.pending_deletions()?.is_empty());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[cfg(windows)]
    #[test]
    fn verified_windows_cleanup_defers_while_file_is_locked() -> Result<()> {
        use std::os::windows::fs::OpenOptionsExt;

        let folder = tempfile::tempdir()?;
        let path = folder.path().join("staged.png");
        fs::write(&path, b"original")?;
        let expected = leaf_identity(&path)?;
        let guard = fs::OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(&path)?;
        assert!(remove_verified(&path, &expected).is_err());
        assert_eq!(fs::read(&path)?, b"original");
        drop(guard);
        assert!(remove_verified(&path, "unexpected identity").is_err());
        assert_eq!(fs::read(&path)?, b"original");
        remove_verified(&path, &expected)?;
        assert!(!path.exists());
        Ok(())
    }

    #[test]
    fn committed_cleanup_rejects_replaced_regular_file() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        let job = intent(&shot)?;
        db.prepare_delete(&job)?;
        stage_files(&job)?;
        db.commit_delete(&shot.id)?;
        let backup = folder.join("original-staged.png");
        fs::rename(&job.staged_file_path, &backup)?;
        fs::write(&job.staged_file_path, b"unrelated")?;
        drop(db);
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert_eq!(fs::read(&job.staged_file_path)?, b"unrelated");
        assert!(db.pending_delete(&shot.id)?.is_some());
        drop(db);
        fs::remove_file(&job.staged_file_path)?;
        fs::rename(&backup, &job.staged_file_path)?;
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert_committed_retention_policy(&db, &job)?;
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn committed_thumbnail_conflict_preserves_staged_media() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        let job = intent(&shot)?;
        db.prepare_delete(&job)?;
        stage_files(&job)?;
        db.commit_delete(&shot.id)?;
        let staged_thumb = job.staged_thumb_path.as_deref().unwrap();
        let backup = folder.join("original-staged-thumb.webp");
        fs::rename(staged_thumb, &backup)?;
        fs::write(staged_thumb, b"unrelated")?;
        drop(db);

        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert_eq!(fs::read(&job.staged_file_path)?, b"original");
        assert_eq!(fs::read(staged_thumb)?, b"unrelated");
        assert_eq!(fs::read(&backup)?, b"thumbnail");
        assert!(db.pending_delete(&shot.id)?.is_some());
        drop(db);

        fs::remove_file(staged_thumb)?;
        fs::rename(&backup, staged_thumb)?;
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert_committed_retention_policy(&db, &job)?;
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn legacy_intent_without_identity_never_removes_media() -> Result<()> {
        let (folder, db, shot) = fixture()?;
        let mut job = intent(&shot)?;
        job.file_identity = None;
        job.thumb_identity = None;
        db.prepare_delete(&job)?;
        assert!(recover_job(&db, &job).is_err());
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        assert!(db.pending_delete(&shot.id)?.is_some());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn committed_cleanup_failure_does_not_block_startup() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        let job = intent(&shot)?;
        db.prepare_delete(&job)?;
        stage_files(&job)?;
        db.commit_delete(&shot.id)?;
        let blocked = PathBuf::from(&job.staged_file_path);
        let backup = folder.join("pending-backup.tmp");
        fs::rename(&blocked, &backup)?;
        // A directory at the staged file location forces cleanup to fail
        // portably, just as a Windows sharing violation can prevent deletion.
        fs::create_dir(&blocked)?;
        drop(db);

        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert!(db.get(&shot.id)?.is_none());
        assert!(db.pending_delete(&shot.id)?.is_some());
        drop(db);

        fs::remove_dir(&blocked)?;
        fs::rename(&backup, &blocked)?;
        let db = Db::open(&folder.join("gallery.sqlite"))?;
        assert_committed_retention_policy(&db, &job)?;
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn failed_sqlite_delete_restores_original_and_thumbnail() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        {
            let guard = rusqlite::Connection::open(folder.join("gallery.sqlite"))?;
            guard.execute_batch(
                "CREATE TRIGGER block_delete BEFORE DELETE ON screenshots
                 BEGIN SELECT RAISE(FAIL, 'simulated database write failure'); END;",
            )?;
        }
        assert!(delete(&mut db, &shot.id).is_err());
        assert!(db.get(&shot.id)?.is_some());
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        assert_eq!(fs::read(shot.thumb_path.as_deref().unwrap())?, b"thumbnail");
        assert!(db.pending_deletions()?.is_empty());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn sqlite_prepare_failure_leaves_original_media_untouched() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        {
            let guard = rusqlite::Connection::open(folder.join("gallery.sqlite"))?;
            guard.execute_batch(
                "CREATE TRIGGER block_prepare BEFORE INSERT ON pending_deletions
                 BEGIN SELECT RAISE(FAIL, 'simulated disk full'); END;",
            )?;
        }
        assert!(delete(&mut db, &shot.id).is_err());
        assert!(db.get(&shot.id)?.is_some());
        assert_eq!(fs::read(&shot.file_path)?, b"original");
        assert_eq!(fs::read(shot.thumb_path.as_deref().unwrap())?, b"thumbnail");
        assert!(db.pending_deletions()?.is_empty());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn unavailable_original_preserves_gallery_record() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        let original = folder.join("offline.png");
        fs::rename(&shot.file_path, &original)?;
        assert!(delete(&mut db, &shot.id).is_err());
        assert!(db.get(&shot.id)?.is_some());
        assert!(db.pending_deletions()?.is_empty());
        assert_eq!(fs::read(&original)?, b"original");
        assert_eq!(fs::read(shot.thumb_path.as_deref().unwrap())?, b"thumbnail");
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn unsafe_directory_media_cannot_be_deleted() -> Result<()> {
        let (folder, mut db, shot) = fixture()?;
        fs::remove_file(&shot.file_path)?;
        fs::create_dir(&shot.file_path)?;
        assert!(delete(&mut db, &shot.id).is_err());
        assert!(Path::new(&shot.file_path).is_dir());
        assert!(db.get(&shot.id)?.is_some());
        assert!(db.pending_deletions()?.is_empty());
        drop(db);
        fs::remove_dir_all(folder)?;
        Ok(())
    }
}
