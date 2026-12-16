// Snapvere by Brendigo
//! Copy, verify, publish, stage the source, then commit. Never delete recovery copies.
use super::*;
use crate::pinned_directory::{file_identity, PinnedDirectory};
use std::io::{Seek, SeekFrom};
use std::path::PathBuf;

pub(crate) struct CrossMove {
    pub token: String,
    pub destination_identity: Option<String>,
}

pub(super) fn different_volume(
    source: &Path,
    destination: &Path,
    source_identity: &str,
) -> anyhow::Result<bool> {
    let parent = destination
        .parent()
        .ok_or_else(|| anyhow::anyhow!("Missing target folder"))?;
    let directory = PinnedDirectory::open(parent).map_err(anyhow::Error::msg)?;
    let target = directory.identity().map_err(anyhow::Error::msg)?;
    let a = source_identity.rsplit_once(':').map(|(volume, _)| volume);
    let b = target.rsplit_once(':').map(|(volume, _)| volume);
    anyhow::ensure!(
        a.is_some() && b.is_some() && source.is_absolute(),
        "Invalid volume identity"
    );
    Ok(a != b)
}

fn paths(job: &RenameIntent, token: &str) -> anyhow::Result<(PathBuf, PathBuf)> {
    let id = uuid::Uuid::parse_str(token)?;
    anyhow::ensure!(id.to_string() == token, "Invalid cross-volume token");
    let source = Path::new(&job.source);
    let destination = Path::new(&job.destination);
    anyhow::ensure!(
        source.is_absolute()
            && destination.is_absolute()
            && source != destination
            && source.file_name().is_some()
            && source.file_name() == destination.file_name(),
        "Invalid cross-volume paths"
    );
    Ok((
        destination.with_file_name(format!(".snapvere-move-{token}.pending")),
        source.with_file_name(format!(".snapvere-move-{token}.rollback")),
    ))
}

fn verify(path: &Path, size: u64, digest: &str, identity: &str) -> anyhow::Result<()> {
    let (file, actual) = digest_file(path, size).map_err(anyhow::Error::msg)?;
    anyhow::ensure!(
        actual == digest && file_identity(&file).map_err(anyhow::Error::msg)? == identity,
        "Cross-volume media identity changed"
    );
    Ok(())
}

pub(crate) fn start(
    db: &Db,
    job: &RenameIntent,
    size: u64,
    operation: Option<&str>,
) -> anyhow::Result<()> {
    let token = uuid::Uuid::new_v4().to_string();
    let (stage, backup) = paths(job, &token)?;
    anyhow::ensure!(
        !rename_exists(&stage)? && !rename_exists(&backup)?,
        "Staging collision"
    );
    db.begin_cross_move(job, &token, operation)?;
    let (mut reader, digest) =
        digest_file(Path::new(&job.source), size).map_err(anyhow::Error::msg)?;
    anyhow::ensure!(
        digest == job.digest && file_identity(&reader).map_err(anyhow::Error::msg)? == job.identity,
        "Source changed before copy"
    );
    reader.seek(SeekFrom::Start(0))?;
    let directory = PinnedDirectory::open(
        stage
            .parent()
            .ok_or_else(|| anyhow::anyhow!("Missing stage parent"))?,
    )
    .map_err(anyhow::Error::msg)?;
    let pinned = directory.path.join(
        stage
            .file_name()
            .ok_or_else(|| anyhow::anyhow!("Missing stage filename"))?,
    );
    let mut writer = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(pinned)?;
    crate::streaming::copy_exact(&mut reader, &mut writer, size, &job.digest)?;
    writer.sync_all()?;
    let identity = file_identity(&writer).map_err(anyhow::Error::msg)?;
    drop(writer);
    drop(reader);
    directory.sync_entries().map_err(anyhow::Error::msg)?;
    verify(&stage, size, &job.digest, &identity)?;
    db.record_cross_copy(&job.id, &identity)?;
    resume(
        db,
        job,
        size,
        &CrossMove {
            token,
            destination_identity: Some(identity),
        },
    )
}

pub(super) fn resume(
    db: &Db,
    job: &RenameIntent,
    size: u64,
    record: &CrossMove,
) -> anyhow::Result<()> {
    let (stage, backup) = paths(job, &record.token)?;
    let source = Path::new(&job.source);
    let destination = Path::new(&job.destination);
    let Some(identity) = record.destination_identity.as_deref() else {
        verify(source, size, &job.digest, &job.identity)?;
        anyhow::ensure!(
            !rename_exists(destination)? && !rename_exists(&backup)?,
            "Unverified cross-volume destination or backup retained"
        );
        if !rename_exists(&stage)? {
            return db.finish_rename(job, false);
        }
        // A crash can occur after writing every byte but before persisting
        // the destination identity. Adopt only a complete, verified stage.
        // Partial or changed stages are retained, never silently removed.
        let (mut file, actual_size) = crate::pinned_directory::open_bounded_staging(&stage, size)
            .map_err(anyhow::Error::msg)?;
        anyhow::ensure!(actual_size == size, "Incomplete cross-volume copy retained");
        crate::streaming::copy_exact(&mut file, &mut std::io::sink(), size, &job.digest)?;
        let identity = file_identity(&file).map_err(anyhow::Error::msg)?;
        file.sync_all()?;
        drop(file);
        let parent = stage
            .parent()
            .ok_or_else(|| anyhow::anyhow!("Missing stage parent"))?;
        PinnedDirectory::open(parent)
            .map_err(anyhow::Error::msg)?
            .sync_entries()
            .map_err(anyhow::Error::msg)?;
        db.record_cross_copy(&job.id, &identity)?;
        return resume(
            db,
            job,
            size,
            &CrossMove {
                token: record.token.clone(),
                destination_identity: Some(identity),
            },
        );
    };
    // Verify the source or its staged original before publishing or committing.
    if rename_exists(source)? {
        verify(source, size, &job.digest, &job.identity)?;
        anyhow::ensure!(!rename_exists(&backup)?, "Source backup collision");
    } else {
        verify(&backup, size, &job.digest, &job.identity)?;
    }
    if rename_exists(destination)? {
        verify(destination, size, &job.digest, identity)?;
        anyhow::ensure!(!rename_exists(&stage)?, "Unexpected duplicate staging file");
    } else {
        verify(&stage, size, &job.digest, identity)?;
        crate::gallery_delete::publish_verified_sibling(&stage, destination, &job.digest)?;
        verify(destination, size, &job.digest, identity)?;
    }
    if rename_exists(source)? {
        crate::gallery_delete::relocate_verified(source, &backup, &job.digest, &job.identity)?;
    }
    verify(&backup, size, &job.digest, &job.identity)?;
    verify(destination, size, &job.digest, identity)?;
    db.finish_cross_move(
        job,
        &record.token,
        backup
            .to_str()
            .ok_or_else(|| anyhow::anyhow!("Invalid recovery path"))?,
    )
}
