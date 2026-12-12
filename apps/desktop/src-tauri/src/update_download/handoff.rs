// Snapvere by Brendigo
//! Write-ahead NSIS handoff evidence. Never grants authority to execute a file.
use crate::pinned_directory::{open_pinned_child, PinnedDirectory};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::ffi::OsStr;
use std::io::{Read, Write};
use std::path::Path;
use tempfile::NamedTempFile;

const INTENT: &str = "handoff.json";
const OBSERVED: &str = "version-observed.json";
const INSTALLER_RESULT: &str = "installer-result.json";
const INSTALLER_ATTEMPT: &str = "installer-attempt.sha256";
const INSTALLER_PARTIAL: &str = "installer-result.partial";
const STARTUP_READY: &str = "startup-ready.json";
const MAX_RECORD: u64 = 4096;
const MAX_SCAN: usize = 4096;

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Intent {
    schema: u8,
    token: String,
    from: String,
    to: String,
    package: String,
    size: u64,
    sha256: String,
}

fn version(text: &str) -> Option<[u16; 3]> {
    let mut parts = text.split('.');
    let mut result = [0; 3];
    for part in &mut result {
        let value = parts.next()?;
        if value.is_empty()
            || value.len() > 5
            || (value.len() > 1 && value.starts_with('0'))
            || !value.bytes().all(|byte| byte.is_ascii_digit())
        {
            return None;
        }
        *part = value.parse().ok()?;
    }
    parts.next().is_none().then_some(result)
}

impl Intent {
    fn validate(&self) -> Result<(), String> {
        let from = version(&self.from).ok_or("Invalid installed version")?;
        let to = version(&self.to).ok_or("Invalid target version")?;
        if self.schema != 1
            || !uuid::Uuid::parse_str(&self.token).is_ok_and(|id| id.to_string() == self.token)
            || from >= to
            || self.package != "Snapvere-Update.exe"
            || !(1..=512 * 1024 * 1024).contains(&self.size)
            || self.sha256.len() != 64
            || !self
                .sha256
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        {
            return Err("Invalid update handoff record".into());
        }
        Ok(())
    }
}

fn write_once(
    directory: &PinnedDirectory,
    name: &str,
    value: &impl Serialize,
) -> Result<(), String> {
    let bytes = serde_json::to_vec(value).map_err(|error| error.to_string())?;
    if bytes.is_empty() || bytes.len() as u64 > MAX_RECORD {
        return Err("Invalid update record size".into());
    }
    let mut file = NamedTempFile::new_in(&directory.path).map_err(|error| error.to_string())?;
    file.write_all(&bytes).map_err(|error| error.to_string())?;
    file.as_file()
        .sync_all()
        .map_err(|error| error.to_string())?;
    file.persist_noclobber(directory.path.join(name))
        .map_err(|error| error.to_string())?;
    directory.sync_entries()
}

fn read_record_bytes(directory: &PinnedDirectory, name: &str) -> Result<Vec<u8>, String> {
    let (file, size) = open_pinned_child(directory, OsStr::new(name), MAX_RECORD, false)?;
    let mut bytes = Vec::with_capacity(size as usize);
    file.take(MAX_RECORD + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    if bytes.len() as u64 != size {
        return Err("Update record changed during read".into());
    }
    Ok(bytes)
}

fn read_record<T: serde::de::DeserializeOwned>(
    directory: &PinnedDirectory,
    name: &str,
) -> Result<T, String> {
    serde_json::from_slice(&read_record_bytes(directory, name)?).map_err(|error| error.to_string())
}

pub(super) fn record(
    directory: &PinnedDirectory,
    token: &str,
    from: &str,
    to: &str,
    size: u64,
    digest: &str,
) -> Result<(), String> {
    let intent = Intent {
        schema: 1,
        token: token.to_owned(),
        from: from.to_owned(),
        to: to.to_owned(),
        package: "Snapvere-Update.exe".into(),
        size,
        sha256: digest.to_owned(),
    };
    intent.validate()?;
    write_once(directory, INTENT, &intent)
}

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Observation {
    schema: u8,
    token: String,
    running_version: String,
}

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct InstallerResult {
    schema: u8,
    target: String,
    exit_code: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    intent_sha256: Option<String>,
}

#[derive(Debug, PartialEq, Eq)]
enum Receipt {
    Missing,
    Attempted,
    Interrupted,
    Success,
    Failed(u32),
    Legacy(u32),
}

fn record_exists(directory: &PinnedDirectory, name: &str) -> Result<bool, String> {
    match directory.path.join(name).symlink_metadata() {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.to_string()),
    }
}

fn receipt(directory: &PinnedDirectory, intent: &Intent) -> Result<Receipt, String> {
    let bytes = read_record_bytes(directory, INTENT)?;
    let recorded: Intent = serde_json::from_slice(&bytes).map_err(|error| error.to_string())?;
    if &recorded != intent {
        return Err("Update transaction intent changed".into());
    }
    let digest = format!("{:x}", Sha256::digest(&bytes));
    let attempted = record_exists(directory, INSTALLER_ATTEMPT)?;
    if attempted && read_record_bytes(directory, INSTALLER_ATTEMPT)? != digest.as_bytes() {
        return Err("Installer attempt does not match the transaction intent".into());
    }
    let partial = record_exists(directory, INSTALLER_PARTIAL)?;
    let completed = record_exists(directory, INSTALLER_RESULT)?;
    if partial {
        if completed || !attempted {
            return Err("Conflicting installer result records".into());
        }
        return Ok(Receipt::Interrupted);
    }
    if !completed {
        return Ok(if attempted {
            Receipt::Attempted
        } else {
            Receipt::Missing
        });
    }
    let result: InstallerResult = read_record(directory, INSTALLER_RESULT)?;
    if result.target != intent.to || result.exit_code == 259 {
        return Err("Invalid installer result record".into());
    }
    if result.schema == 1 && result.intent_sha256.is_none() {
        return Ok(Receipt::Legacy(result.exit_code));
    }
    if !matches!(result.schema, 2 | 3)
        || (result.schema == 3 && !attempted)
        || result.intent_sha256.as_deref() != Some(digest.as_str())
    {
        return Err("Installer result does not match the transaction intent".into());
    }
    Ok(if result.exit_code == 0 {
        Receipt::Success
    } else {
        Receipt::Failed(result.exit_code)
    })
}

#[derive(Debug, PartialEq, Eq)]
enum State {
    Pending,
    Target,
    Newer,
}

fn observe(directory: &PinnedDirectory, running: &str) -> Result<State, String> {
    let intent: Intent = read_record(directory, INTENT)?;
    intent.validate()?;
    let current = version(running).ok_or("Invalid running version")?;
    let target = version(&intent.to).ok_or("Invalid journal target")?;
    if current < target {
        return Ok(State::Pending);
    }
    let observation = Observation {
        schema: 1,
        token: intent.token.clone(),
        running_version: running.to_owned(),
    };
    match directory.path.join(OBSERVED).symlink_metadata() {
        Ok(_) => {
            let existing: Observation = read_record(directory, OBSERVED)?;
            let previous =
                version(&existing.running_version).ok_or("Invalid observation version")?;
            if existing.schema != 1 || existing.token != intent.token || previous < target {
                return Err("Invalid update version observation".into());
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            write_once(directory, OBSERVED, &observation)?;
        }
        Err(error) => return Err(error.to_string()),
    }
    Ok(if current == target {
        State::Target
    } else {
        State::Newer
    })
}

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct StartupReady {
    schema: u8,
    token: String,
    running_version: String,
}

// Only called after native startup reaches the event loop. This is bounded
// startup evidence, not proof of all application functions or authority to
// replay, delete or roll back an installation.
fn acknowledge_ready(directory: &PinnedDirectory, running: &str) -> Result<bool, String> {
    let intent: Intent = read_record(directory, INTENT)?;
    intent.validate()?;
    if running != intent.to || receipt(directory, &intent)? != Receipt::Success {
        return Ok(false);
    }
    let observation: Observation = read_record(directory, OBSERVED)?;
    if observation.schema != 1
        || observation.token != intent.token
        || observation.running_version != running
    {
        return Err("Invalid target startup observation".into());
    }
    let ready = StartupReady {
        schema: 1,
        token: intent.token,
        running_version: running.to_owned(),
    };
    match directory.path.join(STARTUP_READY).symlink_metadata() {
        Ok(_) => {
            let existing: StartupReady = read_record(directory, STARTUP_READY)?;
            if existing != ready {
                return Err("Invalid startup acknowledgement".into());
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            write_once(directory, STARTUP_READY, &ready)?;
        }
        Err(error) => return Err(error.to_string()),
    }
    Ok(true)
}

/// Bounded local-only reconciliation after native event-loop readiness.
/// No automatic replay, rollback, cleanup or full functional health claim.
pub(super) fn reconcile(root: &Path, running: &str, installed: bool) {
    // A portable or legacy MSI process may share the same app data and
    // version, but cannot provide evidence of a current-user NSIS restart.
    if !installed {
        return;
    }
    let Ok(root) = PinnedDirectory::open(root) else {
        return;
    };
    let Ok(entries) = std::fs::read_dir(&root.path) else {
        return;
    };
    let (mut pending, mut observed, mut invalid) = (0, 0, 0);
    let (mut missing_result, mut success_result, mut failed_result, mut invalid_result) =
        (0, 0, 0, 0);
    let mut legacy_result = 0;
    let (mut attempted_result, mut interrupted_result) = (0, 0);
    let (mut ready_count, mut invalid_ready) = (0, 0);
    for entry in entries.take(MAX_SCAN).flatten() {
        let name = entry.file_name();
        if !name
            .to_str()
            .is_some_and(|name| name.starts_with("snapvere-update-") && name.len() <= 80)
            || !entry.file_type().is_ok_and(|kind| kind.is_dir())
        {
            continue;
        }
        let Ok(directory) = PinnedDirectory::open(&entry.path()) else {
            invalid += 1;
            continue;
        };
        // Old staging directories without a write-ahead record are not
        // transactions. Never guess at their contents, delete or launch them.
        if directory
            .path
            .join(INTENT)
            .symlink_metadata()
            .is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound)
        {
            continue;
        }
        match read_record::<Intent>(&directory, INTENT).and_then(|intent| {
            intent.validate()?;
            receipt(&directory, &intent)
        }) {
            Ok(Receipt::Missing) => missing_result += 1,
            Ok(Receipt::Attempted) => attempted_result += 1,
            Ok(Receipt::Interrupted) => interrupted_result += 1,
            Ok(Receipt::Success) => success_result += 1,
            Ok(Receipt::Failed(_)) => failed_result += 1,
            Ok(Receipt::Legacy(_)) => legacy_result += 1,
            Err(_) => invalid_result += 1,
        }
        match observe(&directory, running) {
            Ok(State::Pending) => pending += 1,
            Ok(State::Target) => {
                observed += 1;
                match acknowledge_ready(&directory, running) {
                    Ok(true) => ready_count += 1,
                    Ok(false) => {}
                    Err(_) => invalid_ready += 1,
                }
            }
            Ok(State::Newer) => observed += 1,
            Err(_) => invalid += 1,
        }
    }
    if pending + observed + invalid > 0 {
        crate::logging::log(&format!(
            "NSIS handoff records: {pending} pending, {observed} target/newer version observed, {invalid} unreadable; installer reports: {success_result} success, {failed_result} failure, {missing_result} missing, {attempted_result} attempted without result, {interrupted_result} interrupted publication, {invalid_result} invalid, {legacy_result} legacy unbound; native startup acknowledgements: {ready_count} matching, {invalid_ready} invalid; no replay, rollback or deletion"
        ));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconciliation_requires_installed_nsis_identity() -> Result<(), String> {
        let root = tempfile::tempdir().map_err(|error| error.to_string())?;
        let path = root.path().join("snapvere-update-test");
        std::fs::create_dir(&path).map_err(|error| error.to_string())?;
        let directory = PinnedDirectory::open(&path)?;
        let token = uuid::Uuid::new_v4().to_string();
        record(&directory, &token, "1.0.13", "1.0.14", 42, &"a".repeat(64))?;
        let digest = format!(
            "{:x}",
            Sha256::digest(read_record_bytes(&directory, INTENT)?)
        );
        std::fs::write(path.join(INSTALLER_ATTEMPT), digest.as_bytes())
            .map_err(|error| error.to_string())?;
        let result = InstallerResult {
            schema: 3,
            target: "1.0.14".into(),
            exit_code: 0,
            intent_sha256: Some(digest),
        };
        write_once(&directory, INSTALLER_RESULT, &result)?;
        drop(directory);
        reconcile(root.path(), "1.0.14", false);
        assert!(!path.join(OBSERVED).exists());
        assert!(!path.join(STARTUP_READY).exists());
        reconcile(root.path(), "1.0.14", true);
        assert!(path.join(OBSERVED).is_file());
        assert!(path.join(STARTUP_READY).is_file());
        assert!(path.join(INSTALLER_ATTEMPT).is_file());
        assert!(path.join(INSTALLER_RESULT).is_file());
        Ok(())
    }

    #[test]
    fn handoff_survives_reopen_and_never_overwrites() -> Result<(), String> {
        let root = tempfile::tempdir().map_err(|error| error.to_string())?;
        let directory = PinnedDirectory::open(root.path())?;
        let token = uuid::Uuid::new_v4().to_string();
        let digest = "a".repeat(64);
        record(&directory, &token, "1.0.13", "1.0.14", 42, &digest)?;
        assert!(record(&directory, &token, "1.0.13", "1.0.15", 42, &digest).is_err());
        drop(directory);
        let reopened = PinnedDirectory::open(root.path())?;
        assert_eq!(observe(&reopened, "1.0.13")?, State::Pending);
        assert!(!reopened.path.join(OBSERVED).exists());
        assert_eq!(observe(&reopened, "1.0.14")?, State::Target);
        let first = std::fs::read(reopened.path.join(OBSERVED)).map_err(|e| e.to_string())?;
        assert_eq!(observe(&reopened, "1.0.15")?, State::Newer);
        assert_eq!(
            std::fs::read(reopened.path.join(OBSERVED)).map_err(|e| e.to_string())?,
            first
        );
        assert_eq!(observe(&reopened, "1.0.13")?, State::Pending);
        Ok(())
    }

    #[test]
    fn installer_result_is_distinct_from_version_and_survives_reopen() -> Result<(), String> {
        let root = tempfile::tempdir().map_err(|error| error.to_string())?;
        let directory = PinnedDirectory::open(root.path())?;
        let token = uuid::Uuid::new_v4().to_string();
        record(&directory, &token, "1.0.13", "1.0.14", 42, &"a".repeat(64))?;
        let intent: Intent = read_record(&directory, INTENT)?;
        assert_eq!(receipt(&directory, &intent)?, Receipt::Missing);
        // Observing a new executable version is not an installer result.
        assert_eq!(observe(&directory, "1.0.14")?, State::Target);
        assert_eq!(receipt(&directory, &intent)?, Receipt::Missing);
        let mut result = InstallerResult {
            schema: 2,
            target: "1.0.14".into(),
            exit_code: 15,
            intent_sha256: Some(format!(
                "{:x}",
                Sha256::digest(read_record_bytes(&directory, INTENT)?)
            )),
        };
        write_once(&directory, INSTALLER_RESULT, &result)?;
        drop(directory);
        let directory = PinnedDirectory::open(root.path())?;
        assert_eq!(receipt(&directory, &intent)?, Receipt::Failed(15));
        result.exit_code = 0;
        assert!(write_once(&directory, INSTALLER_RESULT, &result).is_err());
        assert_eq!(receipt(&directory, &intent)?, Receipt::Failed(15));
        std::fs::remove_file(directory.path.join(INSTALLER_RESULT))
            .map_err(|error| error.to_string())?;
        write_once(&directory, INSTALLER_RESULT, &result)?;
        assert_eq!(receipt(&directory, &intent)?, Receipt::Success);
        assert_eq!(observe(&directory, "1.0.13")?, State::Pending);
        std::fs::remove_file(directory.path.join(INSTALLER_RESULT))
            .map_err(|error| error.to_string())?;
        result.target = "1.0.15".into();
        write_once(&directory, INSTALLER_RESULT, &result)?;
        assert!(receipt(&directory, &intent).is_err());
        Ok(())
    }

    #[test]
    fn startup_ack_requires_exact_target_and_successful_receipt() -> Result<(), String> {
        let root = tempfile::tempdir().map_err(|error| error.to_string())?;
        let directory = PinnedDirectory::open(root.path())?;
        let token = uuid::Uuid::new_v4().to_string();
        record(&directory, &token, "1.0.13", "1.0.14", 42, &"a".repeat(64))?;
        assert_eq!(observe(&directory, "1.0.14")?, State::Target);
        assert!(!acknowledge_ready(&directory, "1.0.14")?);
        assert!(!directory.path.join(STARTUP_READY).exists());
        let mut result = InstallerResult {
            schema: 2,
            target: "1.0.14".into(),
            exit_code: 15,
            intent_sha256: Some(format!(
                "{:x}",
                Sha256::digest(read_record_bytes(&directory, INTENT)?)
            )),
        };
        write_once(&directory, INSTALLER_RESULT, &result)?;
        assert!(!acknowledge_ready(&directory, "1.0.14")?);
        assert!(!directory.path.join(STARTUP_READY).exists());
        std::fs::remove_file(directory.path.join(INSTALLER_RESULT))
            .map_err(|error| error.to_string())?;
        result.exit_code = 0;
        write_once(&directory, INSTALLER_RESULT, &result)?;
        assert!(!acknowledge_ready(&directory, "1.0.13")?);
        assert!(!acknowledge_ready(&directory, "1.0.15")?);
        assert!(acknowledge_ready(&directory, "1.0.14")?);
        let first =
            std::fs::read(directory.path.join(STARTUP_READY)).map_err(|error| error.to_string())?;
        drop(directory);
        let directory = PinnedDirectory::open(root.path())?;
        assert!(acknowledge_ready(&directory, "1.0.14")?);
        assert_eq!(
            std::fs::read(directory.path.join(STARTUP_READY)).map_err(|error| error.to_string())?,
            first
        );
        let invalid = StartupReady {
            schema: 1,
            token: uuid::Uuid::new_v4().to_string(),
            running_version: "1.0.14".into(),
        };
        assert!(write_once(&directory, STARTUP_READY, &invalid).is_err());
        std::fs::remove_file(directory.path.join(STARTUP_READY))
            .map_err(|error| error.to_string())?;
        write_once(&directory, STARTUP_READY, &invalid)?;
        assert!(acknowledge_ready(&directory, "1.0.14").is_err());
        Ok(())
    }

    #[test]
    fn receipt_binds_original_intent_and_rejects_legacy() -> Result<(), String> {
        let root = tempfile::tempdir().map_err(|error| error.to_string())?;
        let directory = PinnedDirectory::open(root.path())?;
        let token = uuid::Uuid::new_v4().to_string();
        record(&directory, &token, "1.0.13", "1.0.14", 42, &"a".repeat(64))?;
        let intent: Intent = read_record(&directory, INTENT)?;
        assert_eq!(observe(&directory, "1.0.14")?, State::Target);
        let mut result = InstallerResult {
            schema: 1,
            target: "1.0.14".into(),
            exit_code: 0,
            intent_sha256: None,
        };
        write_once(&directory, INSTALLER_RESULT, &result)?;
        assert_eq!(receipt(&directory, &intent)?, Receipt::Legacy(0));
        assert!(!acknowledge_ready(&directory, "1.0.14")?);
        std::fs::remove_file(directory.path.join(INSTALLER_RESULT))
            .map_err(|error| error.to_string())?;
        let mut bytes = read_record_bytes(&directory, INTENT)?;
        result.schema = 2;
        result.intent_sha256 = Some(format!("{:x}", Sha256::digest(&bytes)));
        write_once(&directory, INSTALLER_RESULT, &result)?;
        assert_eq!(receipt(&directory, &intent)?, Receipt::Success);
        // Same decoded JSON, different original bytes: the receipt is not transferable.
        bytes.push(b' ');
        std::fs::write(directory.path.join(INTENT), bytes).map_err(|error| error.to_string())?;
        assert!(receipt(&directory, &intent).is_err());
        assert!(acknowledge_ready(&directory, "1.0.14").is_err());
        assert!(!directory.path.join(STARTUP_READY).exists());
        Ok(())
    }

    #[test]
    fn attempt_bound_receipts_distinguish_interrupted_and_completed() -> Result<(), String> {
        let root = tempfile::tempdir().map_err(|error| error.to_string())?;
        let directory = PinnedDirectory::open(root.path())?;
        let token = uuid::Uuid::new_v4().to_string();
        record(&directory, &token, "1.0.13", "1.0.14", 42, &"a".repeat(64))?;
        let intent: Intent = read_record(&directory, INTENT)?;
        let digest = format!(
            "{:x}",
            Sha256::digest(read_record_bytes(&directory, INTENT)?)
        );
        let attempt = directory.path.join(INSTALLER_ATTEMPT);
        let partial = directory.path.join(INSTALLER_PARTIAL);
        let completed = directory.path.join(INSTALLER_RESULT);
        assert_eq!(observe(&directory, "1.0.14")?, State::Target);
        assert_eq!(receipt(&directory, &intent)?, Receipt::Missing);
        std::fs::write(&attempt, digest.as_bytes()).map_err(|e| e.to_string())?;
        assert_eq!(receipt(&directory, &intent)?, Receipt::Attempted);
        assert!(!acknowledge_ready(&directory, "1.0.14")?);
        std::fs::write(&partial, b"{").map_err(|e| e.to_string())?;
        assert_eq!(receipt(&directory, &intent)?, Receipt::Interrupted);
        assert!(!acknowledge_ready(&directory, "1.0.14")?);
        let result = InstallerResult {
            schema: 3,
            target: "1.0.14".into(),
            exit_code: 0,
            intent_sha256: Some(digest.clone()),
        };
        write_once(&directory, INSTALLER_RESULT, &result)?;
        assert!(receipt(&directory, &intent).is_err());
        assert!(acknowledge_ready(&directory, "1.0.14").is_err());
        std::fs::remove_file(&partial).map_err(|e| e.to_string())?;
        std::fs::remove_file(&attempt).map_err(|e| e.to_string())?;
        assert!(receipt(&directory, &intent).is_err());
        std::fs::write(&attempt, b"wrong").map_err(|e| e.to_string())?;
        assert!(receipt(&directory, &intent).is_err());
        assert!(!directory.path.join(STARTUP_READY).exists());
        std::fs::write(&attempt, digest.as_bytes()).map_err(|e| e.to_string())?;
        drop(directory);
        let directory = PinnedDirectory::open(root.path())?;
        assert_eq!(receipt(&directory, &intent)?, Receipt::Success);
        assert!(acknowledge_ready(&directory, "1.0.14")?);
        assert!(completed.is_file());
        assert!(attempt.is_file());
        Ok(())
    }

    #[test]
    fn corrupt_or_downgrade_records_never_observe() -> Result<(), String> {
        let root = tempfile::tempdir().map_err(|error| error.to_string())?;
        let directory = PinnedDirectory::open(root.path())?;
        let token = uuid::Uuid::new_v4().to_string();
        assert!(record(&directory, &token, "1.0.14", "1.0.13", 42, &"a".repeat(64)).is_err());
        assert!(record(&directory, &token, "1.0.13", "1.0.14", 42, "bad").is_err());
        std::fs::write(directory.path.join(INTENT), b"{}").map_err(|error| error.to_string())?;
        assert!(observe(&directory, "1.0.14").is_err());
        assert!(!directory.path.join(OBSERVED).exists());
        Ok(())
    }
}
