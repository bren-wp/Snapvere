// Snapvere by Brendigo
//! Best-effort detection of concurrent changes to an already opened media file.

use std::fs::File;
use std::io;
use std::time::SystemTime;

pub(crate) struct SourceStamp {
    size: u64,
    modified: SystemTime,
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
        })
    }

    pub(crate) fn verify(&self, file: &File) -> io::Result<()> {
        let current = Self::capture(file, self.size)?;
        if current.modified != self.modified {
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
