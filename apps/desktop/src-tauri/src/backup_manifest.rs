// Snapvere by Brendigo
//! Native authenticated generation manifests. The caller must retain the
//! expected catalog identity and tip in an independent trusted authority.
//! No path mapping, active restore, retention or authority provisioning here.

use crate::backup_stream::{self, RecoveryKey};
use crate::pinned_directory::{open_pinned_child, PinnedDirectory};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::ffi::OsStr;
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use zeroize::Zeroizing;

const MAX_MANIFEST_BYTES: u64 = 4 * 1024 * 1024;
const MAX_ENTRIES: usize = 8192;
const MAX_GENERATIONS: u64 = 4096;
const DISK_HEADROOM: u64 = 64 * 1024 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MemberKind {
    Database,
    Settings,
    Image,
    Video,
    Project,
    RecoveryMetadata,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Member {
    pub id: [u8; 16],
    pub kind: MemberKind,
    pub size: u64,
    pub sha256: [u8; 32],
}

/// Opaque identities only. No untrusted filesystem names are admitted here.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Manifest {
    pub catalog: [u8; 16],
    pub generation: [u8; 16],
    pub sequence: u64,
    pub parent: Option<[u8; 32]>,
    pub members: Vec<Member>,
}

/// Must be obtained from an authority outside the untrusted backup store.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CatalogTip {
    pub sequence: u64,
    pub digest: [u8; 32],
}

/// Constructed only after authentication, structural checks and identity checks.
pub struct VerifiedManifest {
    manifest: Manifest,
    tip: CatalogTip,
}

impl VerifiedManifest {
    pub fn manifest(&self) -> &Manifest {
        &self.manifest
    }

    pub fn tip(&self) -> CatalogTip {
        self.tip
    }

    /// Verify the actual member bytes against the authenticated manifest.
    /// No plaintext is published and a valid tag alone is insufficient.
    pub fn verify_member(
        &self,
        id: [u8; 16],
        reader: &mut impl Read,
        key: &RecoveryKey,
        cancel: &AtomicBool,
    ) -> io::Result<()> {
        let member = self
            .manifest
            .members
            .iter()
            .find(|member| member.id == id)
            .ok_or_else(|| invalid("Unknown recovery member"))?;
        let context = member_context(self.manifest.catalog, self.manifest.generation, id);
        let receipt = backup_stream::verify(reader, member.size, key, &context, cancel)?;
        if receipt.sha256 != member.sha256 {
            return Err(invalid("Recovery member digest mismatch"));
        }
        Ok(())
    }
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

fn cancelled(cancel: &AtomicBool) -> io::Result<()> {
    if cancel.load(Ordering::Acquire) {
        return Err(io::Error::new(
            io::ErrorKind::Interrupted,
            "Recovery operation cancelled",
        ));
    }
    Ok(())
}

fn validate_sequence(sequence: u64) -> io::Result<()> {
    if !(1..=MAX_GENERATIONS).contains(&sequence) {
        return Err(invalid("Invalid recovery generation sequence"));
    }
    Ok(())
}

fn validate(manifest: &Manifest) -> io::Result<()> {
    validate_sequence(manifest.sequence)?;
    if manifest.catalog == [0; 16]
        || manifest.generation == [0; 16]
        || (manifest.sequence == 1) != manifest.parent.is_none()
        || manifest.members.is_empty()
        || manifest.members.len() > MAX_ENTRIES
    {
        return Err(invalid("Invalid recovery manifest"));
    }
    let mut ids = HashSet::with_capacity(manifest.members.len());
    for member in &manifest.members {
        if member.id == [0; 16] || !ids.insert(member.id) {
            return Err(invalid("Invalid or repeated recovery member"));
        }
        backup_stream::encrypted_size(member.size)?;
    }
    Ok(())
}

fn manifest_context(catalog: [u8; 16], sequence: u64) -> [u8; 32] {
    let mut hash = Sha256::new();
    hash.update(b"Snapvere native recovery manifest v1");
    hash.update(catalog);
    hash.update(sequence.to_be_bytes());
    hash.finalize().into()
}

/// Domain-separated from the manifest and bound to the generation and member.
pub fn member_context(catalog: [u8; 16], generation: [u8; 16], member: [u8; 16]) -> [u8; 32] {
    let mut hash = Sha256::new();
    hash.update(b"Snapvere native recovery content v1");
    hash.update(catalog);
    hash.update(generation);
    hash.update(member);
    hash.finalize().into()
}

fn filename(sequence: u64) -> String {
    format!("{sequence:08}.svmanifest")
}

fn capacity(available: u64, needed: u64) -> io::Result<()> {
    if available < needed.saturating_add(DISK_HEADROOM) {
        return Err(io::Error::other("Insufficient recovery catalog disk space"));
    }
    Ok(())
}

fn decode(
    reader: &mut impl Read,
    file_size: u64,
    catalog: [u8; 16],
    sequence: u64,
    parent: Option<[u8; 32]>,
    key: &RecoveryKey,
    cancel: &AtomicBool,
) -> io::Result<VerifiedManifest> {
    validate_sequence(sequence)?;
    let mut length = [0; 8];
    reader.read_exact(&mut length)?;
    let size = u64::from_be_bytes(length);
    if size == 0
        || size > MAX_MANIFEST_BYTES
        || file_size != 8 + backup_stream::encrypted_size(size)?
    {
        return Err(invalid("Invalid recovery manifest length"));
    }
    let mut plain = Zeroizing::new(Vec::with_capacity(size as usize));
    let receipt = backup_stream::decrypt_to_staging(
        reader,
        &mut *plain,
        size,
        key,
        &manifest_context(catalog, sequence),
        cancel,
        |_| {},
    )?;
    let manifest: Manifest = serde_json::from_slice(&plain).map_err(io::Error::other)?;
    validate(&manifest)?;
    if manifest.catalog != catalog || manifest.sequence != sequence || manifest.parent != parent {
        return Err(invalid("Recovery manifest identity or parent mismatch"));
    }
    let canonical = Zeroizing::new(serde_json::to_vec(&manifest).map_err(io::Error::other)?);
    if canonical.as_slice() != plain.as_slice() {
        return Err(invalid("Noncanonical recovery manifest"));
    }
    Ok(VerifiedManifest {
        manifest,
        tip: CatalogTip {
            sequence,
            digest: receipt.sha256,
        },
    })
}

fn read_manifest(
    directory: &PinnedDirectory,
    catalog: [u8; 16],
    sequence: u64,
    parent: Option<[u8; 32]>,
    key: &RecoveryKey,
    cancel: &AtomicBool,
) -> io::Result<VerifiedManifest> {
    validate_sequence(sequence)?;
    cancelled(cancel)?;
    let name = filename(sequence);
    let limit = 8 + backup_stream::encrypted_size(MAX_MANIFEST_BYTES)?;
    let (mut file, size) =
        open_pinned_child(directory, OsStr::new(&name), limit, false).map_err(io::Error::other)?;
    decode(&mut file, size, catalog, sequence, parent, key, cancel)
}

fn verify_pinned_chain(
    directory: &PinnedDirectory,
    catalog: [u8; 16],
    expected: CatalogTip,
    key: &RecoveryKey,
    cancel: &AtomicBool,
) -> io::Result<VerifiedManifest> {
    validate_sequence(expected.sequence)?;
    let mut previous: Option<VerifiedManifest> = None;
    let mut generations = HashSet::new();
    for sequence in 1..=expected.sequence {
        let parent = previous.as_ref().map(|manifest| manifest.tip.digest);
        let current = read_manifest(directory, catalog, sequence, parent, key, cancel)?;
        if !generations.insert(current.manifest.generation) {
            return Err(invalid("Repeated recovery generation identity"));
        }
        previous = Some(current);
    }
    let last = previous.ok_or_else(|| invalid("Missing recovery generation"))?;
    if last.tip != expected {
        return Err(invalid("Independent recovery tip mismatch"));
    }
    Ok(last)
}

/// Verify the complete manifest chain against an independently retained tip.
/// Missing or altered generations fail closed; unrelated/orphaned files are
/// not deleted or silently accepted as committed generations.
pub fn verify_chain(
    root: &Path,
    catalog: [u8; 16],
    expected: CatalogTip,
    key: &RecoveryKey,
    cancel: &AtomicBool,
) -> io::Result<VerifiedManifest> {
    let directory = PinnedDirectory::open(root).map_err(io::Error::other)?;
    verify_pinned_chain(&directory, catalog, expected, key, cancel)
}

/// Publish one authenticated manifest using an exclusive final name. The
/// caller must verify/persist all members before this step and commit the
/// returned tip to an independent authority afterwards. A crash between
/// these steps leaves an orphan, never permission to overwrite or delete it.
pub fn publish(
    root: &Path,
    manifest: &Manifest,
    previous: Option<CatalogTip>,
    key: &RecoveryKey,
    cancel: &AtomicBool,
) -> io::Result<CatalogTip> {
    validate(manifest)?;
    cancelled(cancel)?;
    let (sequence, parent) = match previous {
        Some(tip) => {
            validate_sequence(tip.sequence)?;
            (tip.sequence + 1, Some(tip.digest))
        }
        None => (1, None),
    };
    if manifest.sequence != sequence || manifest.parent != parent {
        return Err(invalid("Recovery generation does not extend trusted tip"));
    }
    let directory = PinnedDirectory::open(root).map_err(io::Error::other)?;
    if let Some(tip) = previous {
        verify_pinned_chain(&directory, manifest.catalog, tip, key, cancel)?;
        // The entire preceding chain has authenticated. Check new identity
        // against every committed generation before admitting this manifest.
        let mut parent = None;
        for sequence in 1..=tip.sequence {
            let item = read_manifest(&directory, manifest.catalog, sequence, parent, key, cancel)?;
            if item.manifest.generation == manifest.generation {
                return Err(invalid("Repeated recovery generation identity"));
            }
            parent = Some(item.tip.digest);
        }
        if parent != Some(tip.digest) {
            return Err(invalid("Recovery chain changed before publication"));
        }
    }
    let plain = Zeroizing::new(serde_json::to_vec(manifest).map_err(io::Error::other)?);
    let size = plain.len() as u64;
    if size > MAX_MANIFEST_BYTES {
        return Err(invalid("Recovery manifest exceeds size limit"));
    }
    let needed = 8 + backup_stream::encrypted_size(size)?;
    capacity(
        directory.available_bytes().map_err(io::Error::other)?,
        needed,
    )?;
    let target = directory.path.join(filename(sequence));
    let mut stage = tempfile::NamedTempFile::new_in(&directory.path)?;
    stage.write_all(&size.to_be_bytes())?;
    backup_stream::encrypt(
        &mut plain.as_slice(),
        &mut stage,
        size,
        key,
        &manifest_context(manifest.catalog, sequence),
        cancel,
        |_| {},
    )?;
    stage.as_file().sync_all()?;
    stage.as_file_mut().seek(SeekFrom::Start(0))?;
    let verified = decode(
        stage.as_file_mut(),
        needed,
        manifest.catalog,
        sequence,
        parent,
        key,
        cancel,
    )?;
    if verified.manifest != *manifest {
        return Err(invalid("Staged recovery manifest mismatch"));
    }
    cancelled(cancel)?;
    stage
        .persist_noclobber(target)
        .map_err(|error| error.error)?;
    directory.sync_entries().map_err(io::Error::other)?;
    Ok(verified.tip)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn fixture(sequence: u64, parent: Option<[u8; 32]>) -> Manifest {
        Manifest {
            catalog: [1; 16],
            generation: [sequence as u8; 16],
            sequence,
            parent,
            members: vec![Member {
                id: [7; 16],
                kind: MemberKind::Database,
                size: 3,
                sha256: Sha256::digest(b"abc").into(),
            }],
        }
    }

    #[test]
    fn published_chain_rejects_wrong_keys_missing_generations_and_stale_tips() -> io::Result<()> {
        let workspace = tempfile::tempdir()?;
        let root = workspace.path();
        let key = RecoveryKey::generate()?;
        let wrong = RecoveryKey::generate()?;
        let cancel = AtomicBool::new(false);
        let first = fixture(1, None);
        let tip = publish(root, &first, None, &key, &cancel)?;
        let original = std::fs::read(root.join(filename(1)))?;
        assert!(publish(root, &first, None, &key, &cancel).is_err());
        assert_eq!(std::fs::read(root.join(filename(1)))?, original);
        let second = fixture(2, Some(tip.digest));
        let next = publish(root, &second, Some(tip), &key, &cancel)?;
        assert_eq!(
            verify_chain(root, first.catalog, next, &key, &cancel)?.manifest(),
            &second
        );
        assert!(verify_chain(root, first.catalog, next, &wrong, &cancel).is_err());
        assert!(verify_chain(root, [2; 16], next, &key, &cancel).is_err());
        let forged = CatalogTip {
            sequence: 2,
            digest: tip.digest,
        };
        assert!(verify_chain(root, first.catalog, forged, &key, &cancel).is_err());
        assert!(publish(
            root,
            &fixture(3, Some(next.digest)),
            Some(tip),
            &key,
            &cancel
        )
        .is_err());
        std::fs::remove_file(root.join(filename(1)))?;
        assert!(verify_chain(root, first.catalog, next, &key, &cancel).is_err());
        assert!(root.join(filename(2)).is_file());
        Ok(())
    }

    #[test]
    fn member_content_and_generation_identity_are_verified() -> io::Result<()> {
        let workspace = tempfile::tempdir()?;
        let root = workspace.path();
        let key = RecoveryKey::generate()?;
        let cancel = AtomicBool::new(false);
        let first = fixture(1, None);
        let tip = publish(root, &first, None, &key, &cancel)?;
        let verified = verify_chain(root, first.catalog, tip, &key, &cancel)?;
        let id = first.members[0].id;
        let context = member_context(first.catalog, first.generation, id);
        let mut content = Vec::new();
        backup_stream::encrypt(
            &mut Cursor::new(b"abc"),
            &mut content,
            3,
            &key,
            &context,
            &cancel,
            |_| {},
        )?;
        verified.verify_member(id, &mut Cursor::new(&content), &key, &cancel)?;
        assert!(verified
            .verify_member([8; 16], &mut Cursor::new(&content), &key, &cancel)
            .is_err());
        let mut wrong_content = Vec::new();
        backup_stream::encrypt(
            &mut Cursor::new(b"xyz"),
            &mut wrong_content,
            3,
            &key,
            &context,
            &cancel,
            |_| {},
        )?;
        assert!(verified
            .verify_member(id, &mut Cursor::new(&wrong_content), &key, &cancel)
            .is_err());
        let mut repeated = fixture(2, Some(tip.digest));
        repeated.generation = first.generation;
        assert!(publish(root, &repeated, Some(tip), &key, &cancel).is_err());
        assert!(!root.join(filename(2)).exists());
        Ok(())
    }

    #[test]
    fn tampered_manifest_duplicate_member_and_cancel_are_rejected() -> io::Result<()> {
        let workspace = tempfile::tempdir()?;
        let root = workspace.path();
        let key = RecoveryKey::generate()?;
        let cancel = AtomicBool::new(false);
        let first = fixture(1, None);
        let mut duplicate = first.clone();
        duplicate.members.push(duplicate.members[0].clone());
        assert!(publish(root, &duplicate, None, &key, &cancel).is_err());
        cancel.store(true, Ordering::Release);
        assert!(publish(root, &first, None, &key, &cancel).is_err());
        assert!(!root.join(filename(1)).exists());
        cancel.store(false, Ordering::Release);
        let tip = publish(root, &first, None, &key, &cancel)?;
        let path = root.join(filename(1));
        let mut bytes = std::fs::read(&path)?;
        let last = bytes.len() - 1;
        bytes[last] ^= 1;
        std::fs::write(path, bytes)?;
        assert!(verify_chain(root, first.catalog, tip, &key, &cancel).is_err());
        assert!(capacity(DISK_HEADROOM, 1).is_err());
        Ok(())
    }
}
