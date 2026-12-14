// Snapvere by Brendigo
//! Native process-lifetime ownership of the application recovery boundary.
//! The lock is cooperative, not a substitute for media writer quiescence.

use crate::pinned_directory::PinnedDirectory;
use std::fs::{File, OpenOptions, TryLockError};
use std::path::Path;

const LOCK_NAME: &str = ".snapvere-recovery.lock";

/// Keep the same inode/file identity across normal shutdown and process crashes.
/// Never unlink this file on drop: that could let a second process lock a new
/// inode while the original is still locked.
pub(crate) struct RecoveryLock {
    _file: File,
    _directory: PinnedDirectory,
}

impl RecoveryLock {
    pub(crate) fn acquire(root: &Path) -> Result<Self, String> {
        let directory = PinnedDirectory::open(root)?;
        let mut options = OpenOptions::new();
        options.read(true).write(true).create(true).truncate(false);
        #[cfg(target_os = "linux")]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options
                .mode(0o600)
                .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
        }
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            // Do not share delete access or follow leaf reparse points.
            options.share_mode(3).custom_flags(0x00200000);
        }
        let file = options
            .open(directory.path.join(LOCK_NAME))
            .map_err(|error| error.to_string())?;
        let metadata = file.metadata().map_err(|error| error.to_string())?;
        if !metadata.is_file() || metadata.len() != 0 {
            return Err("Invalid recovery lock file".into());
        }
        #[cfg(target_os = "linux")]
        {
            use std::os::unix::fs::MetadataExt;
            if metadata.nlink() != 1 || metadata.mode() & 0o077 != 0 {
                return Err("Unsafe recovery lock permissions or links".into());
            }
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
            // SAFETY: the File owns the live handle and info is writable.
            unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info) }
                .map_err(|error| error.to_string())?;
            if metadata.file_attributes() & 0x400 != 0 || info.nNumberOfLinks != 1 {
                return Err("Redirected or multiply linked recovery lock".into());
            }
        }
        file.try_lock().map_err(|error| match error {
            TryLockError::WouldBlock => "Another Snapvere process owns the gallery".into(),
            TryLockError::Error(error) => error.to_string(),
        })?;
        #[cfg(target_os = "linux")]
        verify_locked_path(&file, &directory.path.join(LOCK_NAME))?;
        // Closing the live handle releases the OS lock, even after a crash.
        Ok(Self {
            _file: file,
            _directory: directory,
        })
    }
}

// A successful flock alone does not establish that the named entry still
// refers to the locked inode. Reject replacements detected during admission.
// This is a cooperative lock, not protection against later external unlink.
#[cfg(target_os = "linux")]
fn verify_locked_path(file: &File, path: &Path) -> Result<(), String> {
    use std::os::unix::fs::MetadataExt;

    let held = file.metadata().map_err(|error| error.to_string())?;
    let named = std::fs::symlink_metadata(path).map_err(|error| error.to_string())?;
    if !held.is_file()
        || !named.is_file()
        || held.len() != 0
        || named.len() != 0
        || held.nlink() != 1
        || named.nlink() != 1
        || held.mode() & 0o077 != 0
        || named.mode() & 0o077 != 0
        || held.dev() != named.dev()
        || held.ino() != named.ino()
    {
        return Err("Recovery lock changed during admission".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    #[test]
    fn exclusive_lock_survives_process_contention() {
        const ROOT: &str = "SNAPVERE_TEST_RECOVERY_LOCK_ROOT";
        const BUSY: &str = "SNAPVERE_TEST_RECOVERY_LOCK_BUSY";
        if let Some(root) = std::env::var_os(ROOT) {
            let busy = std::env::var(BUSY).unwrap() == "1";
            assert_eq!(RecoveryLock::acquire(Path::new(&root)).is_err(), busy);
            return;
        }
        let workspace = tempfile::tempdir().unwrap();
        let root = workspace.path();
        let first = RecoveryLock::acquire(root).unwrap();
        assert!(RecoveryLock::acquire(root).is_err());
        let probe = |busy: &str| {
            let result = Command::new(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    "recovery_lock::tests::exclusive_lock_survives_process_contention",
                    "--nocapture",
                ])
                .env(ROOT, root)
                .env(BUSY, busy)
                .output()
                .unwrap();
            assert!(
                result.status.success(),
                "{} {}",
                String::from_utf8_lossy(&result.stdout),
                String::from_utf8_lossy(&result.stderr)
            );
            assert!(
                String::from_utf8_lossy(&result.stdout).contains("1 passed"),
                "Recovery probe was not executed"
            );
        };
        probe("1");
        drop(first);
        assert!(root.join(LOCK_NAME).is_file());
        probe("0");
        assert!(RecoveryLock::acquire(root).is_ok());
    }

    #[test]
    fn process_exit_releases_lock_without_unlinking() {
        const ROOT: &str = "SNAPVERE_TEST_ABRUPT_RECOVERY_ROOT";
        if let Some(root) = std::env::var_os(ROOT) {
            let _lock = RecoveryLock::acquire(Path::new(&root)).unwrap();
            // Exit without unwinding or running the lock's destructor.
            std::process::exit(73);
        }

        let workspace = tempfile::tempdir().unwrap();
        let root = workspace.path();
        let result = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "recovery_lock::tests::process_exit_releases_lock_without_unlinking",
                "--nocapture",
            ])
            .env(ROOT, root)
            .output()
            .unwrap();
        assert_eq!(result.status.code(), Some(73));
        let path = root.join(LOCK_NAME);
        assert!(path.is_file());
        assert_eq!(std::fs::metadata(&path).unwrap().len(), 0);
        let reopened = RecoveryLock::acquire(root).unwrap();
        assert!(RecoveryLock::acquire(root).is_err());
        drop(reopened);
        assert!(path.is_file());
    }

    #[test]
    fn existing_lock_content_is_never_truncated() {
        let workspace = tempfile::tempdir().unwrap();
        let path = workspace.path().join(LOCK_NAME);
        std::fs::write(&path, b"preserve").unwrap();
        assert!(RecoveryLock::acquire(workspace.path()).is_err());
        assert_eq!(std::fs::read(path).unwrap(), b"preserve");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn locked_path_rejects_replaced_inode_and_changed_permissions() {
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};

        let workspace = tempfile::tempdir().unwrap();
        let path = workspace.path().join(LOCK_NAME);
        let lock = RecoveryLock::acquire(workspace.path()).unwrap();
        assert!(verify_locked_path(&lock._file, &path).is_ok());

        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert!(verify_locked_path(&lock._file, &path).is_err());
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        assert!(verify_locked_path(&lock._file, &path).is_ok());

        // The old handle stays locked and the replacement remains untouched.
        let displaced = workspace.path().join("displaced.lock");
        std::fs::rename(&path, &displaced).unwrap();
        let replacement = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&path)
            .unwrap();
        assert!(verify_locked_path(&lock._file, &path).is_err());
        assert_eq!(replacement.metadata().unwrap().len(), 0);
        assert!(verify_locked_path(&lock._file, &displaced).is_ok());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linked_lock_files_are_rejected() {
        use std::os::unix::fs::symlink;
        let workspace = tempfile::tempdir().unwrap();
        let target = workspace.path().join("unrelated");
        let lock = workspace.path().join(LOCK_NAME);
        File::create(&target).unwrap();
        symlink(&target, &lock).unwrap();
        assert!(RecoveryLock::acquire(workspace.path()).is_err());
        std::fs::remove_file(&lock).unwrap();
        std::fs::hard_link(&target, &lock).unwrap();
        assert!(RecoveryLock::acquire(workspace.path()).is_err());
        assert_eq!(std::fs::metadata(target).unwrap().len(), 0);
    }
}
