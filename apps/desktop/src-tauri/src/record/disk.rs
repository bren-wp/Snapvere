// Snapvere by Brendigo
//! Capacity checks for long recordings, independent of total file size.
use crate::pinned_directory::PinnedDirectory;
use std::path::Path;
use std::time::{Duration, Instant};

const START_RESERVE: u64 = 512 * 1024 * 1024;
const FINISH_RESERVE: u64 = 256 * 1024 * 1024;
const CHECK_INTERVAL: Duration = Duration::from_secs(1);

pub(super) struct DiskGuard {
    directory: PinnedDirectory,
    checked: Instant,
}

impl DiskGuard {
    pub(super) fn open(path: &Path) -> Result<Self, String> {
        let directory = PinnedDirectory::open(path.parent().ok_or("Missing recording directory")?)?;
        if directory.available_bytes()? < START_RESERVE {
            return Err(
                "Not enough disk space to start recording (512 MiB reserve required).".into(),
            );
        }
        Ok(Self {
            directory,
            checked: Instant::now(),
        })
    }

    pub(super) fn should_finish(&mut self, now: Instant) -> Result<bool, String> {
        if now.saturating_duration_since(self.checked) < CHECK_INTERVAL {
            return Ok(false);
        }
        self.checked = now;
        Ok(low_space(self.directory.available_bytes()?))
    }
}

fn low_space(available: u64) -> bool {
    available <= FINISH_RESERVE
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capacity_threshold_is_not_a_recording_file_size_limit() {
        assert!(low_space(0));
        assert!(low_space(FINISH_RESERVE));
        assert!(!low_space(FINISH_RESERVE + 1));
        assert!(!low_space(8 * 1024 * 1024 * 1024));
        assert!(!low_space(u64::MAX));
    }
}
