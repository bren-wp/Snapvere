// Snapvere by Brendigo
//! Globalno stanje aplikacije, dijeljeno preko Tauri `State`.

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard};

use image::RgbaImage;

use crate::db::Db;
use crate::models::RecFrameRect;
use crate::record::Session;

/// Zaključaj mutex i oporavi se od "poisoned" stanja.
///
/// Ovo je namjerno: ako je neka dretva paničarila držeći lock, standardni
/// `.lock().unwrap()` bi paničario i u SVAKOJ sljedećoj dretvi — jedan lokalni
/// problem trajno bi srušio aplikaciju. Podaci iza ovih lockova su cache i
/// handleovi koje uvijek možemo pregaziti, pa je nastavak rada ispravan izbor.
pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    match m.lock() {
        Ok(g) => g,
        Err(poisoned) => {
            crate::logging::log("mutex je bio poisoned — nastavljam s oporavljenim stanjem");
            poisoned.into_inner()
        }
    }
}

/// Zamrznuti frameovi svih monitora u trenutku capture-a.
/// Drže se u memoriji samo dok je overlay otvoren, pa se oslobađaju.
#[derive(Default)]
pub struct FrozenFrames {
    pub frames: HashMap<u32, RgbaImage>,
    token: Option<i64>,
    recording_setup: bool,
    revealed: bool,
    recording_start_claimed: bool,
    screenshot_finish_claimed: bool,
    screenshot_finished: bool,
}

impl FrozenFrames {
    pub fn begin(&mut self, token: i64) {
        self.clear();
        self.token = Some(token);
    }

    pub fn begin_recording_setup(&mut self, token: i64) {
        self.begin(token);
        self.recording_setup = true;
    }

    pub fn is_recording_setup(&self, token: i64) -> bool {
        self.is_current(token) && self.recording_setup
    }

    pub fn acknowledge_reveal(&mut self, token: i64) -> bool {
        if !self.is_current(token) {
            return false;
        }
        self.revealed = true;
        true
    }

    pub fn screenshot_finish_in_progress(&self) -> bool {
        self.screenshot_finish_claimed
    }

    fn claim_screenshot_finish(&mut self, token: i64) -> bool {
        if !self.is_current(token)
            || self.recording_setup
            || !self.revealed
            || self.screenshot_finish_claimed
            || self.screenshot_finished
        {
            return false;
        }
        self.screenshot_finish_claimed = true;
        true
    }

    pub fn recording_start_in_progress(&self) -> bool {
        self.recording_start_claimed
    }

    pub fn claim_recording_start(&mut self, token: i64) -> bool {
        if !self.is_recording_setup(token) || !self.revealed || self.recording_start_claimed {
            return false;
        }
        self.recording_start_claimed = true;
        true
    }

    fn release_recording_start(&mut self, token: i64) {
        if self.is_current(token) {
            self.recording_start_claimed = false;
        }
    }

    pub fn awaiting_recording_reveal(&self, token: i64) -> bool {
        self.is_recording_setup(token) && !self.revealed
    }

    pub fn expire_recording_reveal(&mut self, token: i64) -> bool {
        if !self.awaiting_recording_reveal(token) {
            return false;
        }
        self.clear();
        true
    }

    pub fn is_current(&self, token: i64) -> bool {
        self.token == Some(token)
    }

    pub fn frame(&self, monitor_id: u32, token: i64) -> Option<&RgbaImage> {
        if self.is_current(token) {
            self.frames.get(&monitor_id)
        } else {
            None
        }
    }

    pub fn clear(&mut self) {
        self.frames.clear();
        self.token = None;
        self.recording_setup = false;
        self.revealed = false;
        self.recording_start_claimed = false;
        self.screenshot_finish_claimed = false;
        self.screenshot_finished = false;
    }
}

/// Keep a recording setup claim only during native initialization. Failure
/// releases it for retry; dropping a stale claim never modifies a newer token.
pub struct RecordingSetupClaim<'a> {
    frozen: &'a Mutex<FrozenFrames>,
    token: i64,
}

impl<'a> RecordingSetupClaim<'a> {
    pub fn acquire(frozen: &'a Mutex<FrozenFrames>, token: i64) -> Result<Self, String> {
        if !lock(frozen).claim_recording_start(token) {
            return Err(
                "Recording setup is not ready or has expired. Open Record screen again.".into(),
            );
        }
        Ok(Self { frozen, token })
    }
}

impl Drop for RecordingSetupClaim<'_> {
    fn drop(&mut self) {
        lock(self.frozen).release_recording_start(self.token);
    }
}

/// A screenshot can be finalized only once per revealed token. Failed
/// operations release the claim for retry; old claims cannot mutate new state.
pub struct ScreenshotFinishClaim<'a> {
    frozen: &'a Mutex<FrozenFrames>,
    token: i64,
}

impl<'a> ScreenshotFinishClaim<'a> {
    pub fn acquire(frozen: &'a Mutex<FrozenFrames>, token: i64) -> Result<Self, String> {
        if !lock(frozen).claim_screenshot_finish(token) {
            return Err("Screenshot selection is not ready, already processing or expired.".into());
        }
        Ok(Self { frozen, token })
    }

    pub fn complete(&self) {
        let mut frozen = lock(self.frozen);
        if frozen.is_current(self.token) {
            frozen.screenshot_finished = true;
            frozen.frames.clear();
        }
    }
}

impl Drop for ScreenshotFinishClaim<'_> {
    fn drop(&mut self) {
        let mut frozen = lock(self.frozen);
        if frozen.is_current(self.token) {
            frozen.screenshot_finish_claimed = false;
        }
    }
}

/// Aplikacijsko stanje registrirano u Tauri builderu.
pub struct AppState {
    /// Zamrznuti capture po monitor id-u.
    pub frozen: Mutex<FrozenFrames>,
    /// Lokalna SQLite baza (povijest, tagovi).
    pub db: Mutex<Db>,
    /// Aktivna sesija snimanja ekrana (None kad se ne snima).
    pub recorder: Mutex<Option<Session>>,
    /// Područje koje se trenutno snima (za okvir `recframe`); None izvan snimanja.
    /// Drži se i ovdje, ne samo u eventu, da prozor okvira može povući stanje ako se
    /// učita nakon što je snimanje već krenulo.
    pub rec_frame: Mutex<Option<RecFrameRect>>,
    // Drop after the database and recorder; never remove the lock file.
    _recovery_lock: crate::recovery_lock::RecoveryLock,
}

impl AppState {
    pub(crate) fn new(db: Db, recovery_lock: crate::recovery_lock::RecoveryLock) -> Self {
        Self {
            frozen: Mutex::new(FrozenFrames::default()),
            db: Mutex::new(db),
            recorder: Mutex::new(None),
            rec_frame: Mutex::new(None),
            _recovery_lock: recovery_lock,
        }
    }
}

#[cfg(test)]
mod frozen_frame_tests {
    use super::*;

    #[test]
    fn recording_overlay_timeout_cannot_expire_revealed_or_newer_sessions() {
        let mut frozen = FrozenFrames::default();
        frozen.begin_recording_setup(1);
        assert!(frozen.awaiting_recording_reveal(1));
        assert!(frozen.acknowledge_reveal(1));
        assert!(!frozen.expire_recording_reveal(1));
        frozen.begin_recording_setup(2);
        assert!(!frozen.acknowledge_reveal(1));
        assert!(!frozen.expire_recording_reveal(1));
        assert!(frozen.expire_recording_reveal(2));
        assert!(!frozen.is_current(2));
        frozen.begin(3);
        assert!(!frozen.expire_recording_reveal(3));
    }

    #[test]
    fn recording_start_requires_current_revealed_recording_setup_and_releases_on_drop() {
        let frozen = Mutex::new(FrozenFrames::default());
        assert!(RecordingSetupClaim::acquire(&frozen, 1).is_err());
        lock(&frozen).begin(1);
        assert!(lock(&frozen).acknowledge_reveal(1));
        assert!(RecordingSetupClaim::acquire(&frozen, 1).is_err());
        lock(&frozen).begin_recording_setup(2);
        assert!(RecordingSetupClaim::acquire(&frozen, 2).is_err());
        assert!(lock(&frozen).acknowledge_reveal(2));
        assert!(RecordingSetupClaim::acquire(&frozen, 1).is_err());
        let claim = RecordingSetupClaim::acquire(&frozen, 2).unwrap();
        assert!(lock(&frozen).recording_start_in_progress());
        assert!(RecordingSetupClaim::acquire(&frozen, 2).is_err());
        drop(claim);
        assert!(!lock(&frozen).recording_start_in_progress());
        let old = RecordingSetupClaim::acquire(&frozen, 2).unwrap();
        lock(&frozen).begin_recording_setup(3);
        assert!(lock(&frozen).acknowledge_reveal(3));
        let current = RecordingSetupClaim::acquire(&frozen, 3).unwrap();
        drop(old);
        assert!(lock(&frozen).recording_start_in_progress());
        drop(current);
        assert!(!lock(&frozen).recording_start_in_progress());
    }

    #[test]
    fn screenshot_finish_requires_reveal_and_rejects_replay_but_allows_retry() {
        let frozen = Mutex::new(FrozenFrames::default());
        lock(&frozen).begin(1);
        assert!(ScreenshotFinishClaim::acquire(&frozen, 1).is_err());
        assert!(lock(&frozen).acknowledge_reveal(1));
        lock(&frozen).frames.insert(7, RgbaImage::new(1, 1));
        assert!(ScreenshotFinishClaim::acquire(&frozen, 2).is_err());
        let claim = ScreenshotFinishClaim::acquire(&frozen, 1).unwrap();
        assert!(lock(&frozen).screenshot_finish_in_progress());
        assert!(ScreenshotFinishClaim::acquire(&frozen, 1).is_err());
        drop(claim);
        assert!(lock(&frozen).frame(7, 1).is_some());
        let retry = ScreenshotFinishClaim::acquire(&frozen, 1).unwrap();
        retry.complete();
        drop(retry);
        assert!(lock(&frozen).frame(7, 1).is_none());
        assert!(ScreenshotFinishClaim::acquire(&frozen, 1).is_err());
        lock(&frozen).begin_recording_setup(2);
        assert!(lock(&frozen).acknowledge_reveal(2));
        assert!(ScreenshotFinishClaim::acquire(&frozen, 2).is_err());
    }

    #[test]
    fn stale_screenshot_claim_cannot_clear_new_session() {
        let frozen = Mutex::new(FrozenFrames::default());
        lock(&frozen).begin(1);
        lock(&frozen).acknowledge_reveal(1);
        let old = ScreenshotFinishClaim::acquire(&frozen, 1).unwrap();
        lock(&frozen).begin(2);
        lock(&frozen).acknowledge_reveal(2);
        lock(&frozen).frames.insert(7, RgbaImage::new(1, 1));
        let current = ScreenshotFinishClaim::acquire(&frozen, 2).unwrap();
        old.complete();
        drop(old);
        assert!(lock(&frozen).screenshot_finish_in_progress());
        assert!(lock(&frozen).frame(7, 2).is_some());
        drop(current);
        assert!(!lock(&frozen).screenshot_finish_in_progress());
    }

    #[test]
    fn monitor_mismatch_never_returns_another_screen() {
        let mut frozen = FrozenFrames::default();
        frozen.begin(1);
        frozen.frames.insert(7, RgbaImage::new(1, 1));
        assert!(frozen.frame(7, 1).is_some());
        assert!(frozen.frame(8, 1).is_none());
        frozen.begin(2);
        frozen.frames.insert(7, RgbaImage::new(2, 1));
        assert!(frozen.frame(7, 1).is_none());
        assert!(frozen.frame(7, 2).is_some());
        assert!(!frozen.is_current(1));
        frozen.clear();
        assert!(frozen.frame(7, 2).is_none());
        assert!(!frozen.is_current(2));
    }
}
