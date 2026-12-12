// Snapvere by Brendigo
//! Best-effort detection of concurrent changes to an already opened media file.

use std::fs::File;
use std::io;
#[cfg(target_os = "linux")]
use std::os::unix::fs::MetadataExt;
use std::time::SystemTime;

pub(crate) struct SourceStamp {
    size: u64,
    modified: SystemTime,
    #[cfg(target_os = "linux")]
    changed: (i64, i64),
}

impl SourceStamp {
    pub(crate) fn capture(file: &File, expected: u64) -> io::Result<Self> {
        let metadata = file.metadata()?;
        if !metadata.is_file() || metadata.len() != expected {
            return Err(io::Error::other("Media size or type changed"));
        }
        Ok(Self {
            size: expected,
            modified: metadata.modified()?,
            // Linux inode change time cannot be restored by setting mtime.
            // Conservative invalidation also covers metadata-only changes.
            #[cfg(target_os = "linux")]
            changed: (metadata.ctime(), metadata.ctime_nsec()),
        })
    }

    pub(crate) fn verify(&self, file: &File) -> io::Result<()> {
        let current = Self::capture(file, self.size)?;
        if current.modified != self.modified {
            return Err(io::Error::other("Media changed during read"));
        }
        #[cfg(target_os = "linux")]
        if current.changed != self.changed {
            return Err(io::Error::other("Media changed during read"));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::time::{Duration, UNIX_EPOCH};

    #[cfg(target_os = "linux")]
    #[test]
    fn rejects_rewrite_with_restored_mtime() {
        use std::io::Seek;

        let mut file = tempfile::tempfile().unwrap();
        file.write_all(b"original").unwrap();
        let original_mtime = UNIX_EPOCH + Duration::from_secs(1_600_000_000);
        file.set_modified(original_mtime).unwrap();
        let stamp = SourceStamp::capture(&file, 8).unwrap();
        assert!(stamp.verify(&file).is_ok());

        // Permit coarse filesystem timestamp resolution without relying on
        // a single short sleep to advance the inode change timestamp.
        for _ in 0..200 {
            std::thread::sleep(Duration::from_millis(10));
            file.rewind().unwrap();
            file.write_all(b"modified").unwrap();
            file.set_modified(original_mtime).unwrap();
            if SourceStamp::capture(&file, 8).unwrap().changed != stamp.changed {
                break;
            }
        }
        let current = SourceStamp::capture(&file, 8).unwrap();
        assert_eq!(current.modified, stamp.modified);
        assert_eq!(current.size, stamp.size);
        assert_ne!(current.changed, stamp.changed);
        assert!(stamp.verify(&file).is_err());
    }

    #[test]
    fn rejects_same_size_timestamp_change_and_truncation() {
        let mut file = tempfile::tempfile().unwrap();
        file.write_all(b"original").unwrap();
        file.set_modified(UNIX_EPOCH + Duration::from_secs(1_600_000_000))
            .unwrap();
        let stamp = SourceStamp::capture(&file, 8).unwrap();
        assert!(stamp.verify(&file).is_ok());
        file.set_modified(UNIX_EPOCH + Duration::from_secs(1_700_000_000))
            .unwrap();
        assert!(stamp.verify(&file).is_err());
        let current = SourceStamp::capture(&file, 8).unwrap();
        file.set_len(7).unwrap();
        assert!(current.verify(&file).is_err());
        assert!(SourceStamp::capture(&file, 8).is_err());
    }
}
