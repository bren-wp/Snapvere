// Snapvere by Brendigo
//! Native SQLite snapshot acceptance in an isolated temporary workspace.
//! No application files are replaced, no plaintext backup is published,
//! and no production encryption or recovery key provisioning is implied.

use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::time::Duration;

use anyhow::{ensure, Context, Result};
use rusqlite::{params, Connection, OpenFlags};
use sha2::{Digest, Sha256};
use tempfile::{NamedTempFile, TempDir};

fn open_read_only(path: &Path) -> Result<Connection> {
    let conn = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    conn.busy_timeout(Duration::from_secs(5))?;
    Ok(conn)
}

fn verify_gallery(conn: &Connection) -> Result<()> {
    let integrity: String = conn.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
    ensure!(integrity == "ok", "Snapshot integrity check failed");
    let violations: i64 =
        conn.query_row("SELECT count(*) FROM pragma_foreign_key_check", [], |row| {
            row.get(0)
        })?;
    ensure!(violations == 0, "Snapshot contains foreign key violations");
    let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    ensure!((1..=3).contains(&version), "Unsupported gallery schema");
    for table in [
        "screenshots",
        "tags",
        "screenshot_tags",
        "pending_deletions",
    ] {
        let count: i64 = conn.query_row(
            "SELECT count(*) FROM sqlite_schema WHERE type = 'table' AND name = ?1",
            params![table],
            |row| row.get(0),
        )?;
        ensure!(count == 1, "Missing gallery table: {table}");
    }
    if version == 3 {
        let count: i64 = conn.query_row(
            "SELECT count(*) FROM sqlite_schema
             WHERE type = 'table' AND name = 'quarantine_metadata'",
            [],
            |row| row.get(0),
        )?;
        ensure!(count == 1, "Missing quarantine metadata");
    }
    Ok(())
}

fn verified_snapshot(source: &Path, workspace: &TempDir) -> Result<(NamedTempFile, String)> {
    let conn = open_read_only(source)?;
    let mut snapshot = NamedTempFile::new_in(workspace.path())?;
    let destination = snapshot
        .path()
        .to_str()
        .context("Snapshot path is not UTF-8")?;
    // SQLite takes a consistent snapshot including committed WAL pages.
    // Never copy the active database file or its WAL independently.
    conn.execute("VACUUM INTO ?1", params![destination])?;
    drop(conn);
    {
        let copied = open_read_only(snapshot.path())?;
        verify_gallery(&copied)?;
    }
    snapshot.as_file().sync_all()?;
    let file = snapshot.as_file_mut();
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    file.seek(SeekFrom::Start(0))?;
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    file.seek(SeekFrom::Start(0))?;
    Ok((snapshot, format!("{:x}", hasher.finalize())))
}

fn fixture(workspace: &TempDir) -> Result<Connection> {
    let conn = Connection::open(workspace.path().join("gallery.sqlite"))?;
    conn.execute_batch(
        "PRAGMA journal_mode=WAL;
         PRAGMA wal_autocheckpoint=0;
         PRAGMA foreign_keys=ON;
         CREATE TABLE screenshots(id TEXT PRIMARY KEY, name TEXT NOT NULL);
         CREATE TABLE tags(id INTEGER PRIMARY KEY, name TEXT NOT NULL);
         CREATE TABLE screenshot_tags(
             screenshot_id TEXT REFERENCES screenshots(id),
             tag_id INTEGER REFERENCES tags(id));
         CREATE TABLE pending_deletions(id TEXT PRIMARY KEY);
         CREATE TABLE quarantine_metadata(id TEXT PRIMARY KEY);
         PRAGMA user_version=3;
         INSERT INTO screenshots VALUES('one','Original');
         INSERT INTO tags VALUES(1,'Private');
         INSERT INTO screenshot_tags VALUES('one',1);
         INSERT INTO pending_deletions VALUES('pending');
         INSERT INTO quarantine_metadata VALUES('retained');",
    )?;
    Ok(conn)
}

fn acceptance() -> Result<()> {
    let workspace = tempfile::tempdir()?;
    let writer = fixture(&workspace)?;
    let source = workspace.path().join("gallery.sqlite");
    ensure!(
        workspace.path().join("gallery.sqlite-wal").exists(),
        "Expected an active WAL"
    );
    let (snapshot, digest) = verified_snapshot(&source, &workspace)?;
    writer.execute("UPDATE screenshots SET name='Updated' WHERE id='one'", [])?;
    let copied = open_read_only(snapshot.path())?;
    let name: String =
        copied.query_row("SELECT name FROM screenshots WHERE id='one'", [], |row| {
            row.get(0)
        })?;
    ensure!(name == "Original", "Snapshot did not retain original data");
    for table in [
        "screenshot_tags",
        "pending_deletions",
        "quarantine_metadata",
    ] {
        let count: i64 = copied.query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
            row.get(0)
        })?;
        ensure!(count == 1, "Snapshot lost recovery data");
    }
    let live: String =
        writer.query_row("SELECT name FROM screenshots WHERE id='one'", [], |row| {
            row.get(0)
        })?;
    ensure!(live == "Updated", "Snapshot modified the live database");
    ensure!(digest.len() == 64, "Invalid snapshot hash");
    Ok(())
}

fn main() -> Result<()> {
    // Deliberately accepts no path arguments and only creates test fixtures.
    ensure!(
        std::env::args_os().count() == 1,
        "Only isolated snapshot acceptance is supported"
    );
    acceptance()?;
    println!("Verified isolated native SQLite snapshot");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snapshot_preserves_committed_wal_and_recovery_metadata() -> Result<()> {
        acceptance()
    }

    #[test]
    fn invalid_schema_is_rejected_without_replacing_source() -> Result<()> {
        let workspace = tempfile::tempdir()?;
        let source = workspace.path().join("invalid.sqlite");
        let conn = Connection::open(&source)?;
        conn.execute_batch("CREATE TABLE unrelated(value TEXT); PRAGMA user_version=99;")?;
        assert!(verified_snapshot(&source, &workspace).is_err());
        let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
        assert_eq!(version, 99);
        Ok(())
    }

    #[test]
    fn missing_source_is_never_created() -> Result<()> {
        let workspace = tempfile::tempdir()?;
        let source = workspace.path().join("missing.sqlite");
        assert!(verified_snapshot(&source, &workspace).is_err());
        assert!(!source.exists());
        Ok(())
    }
}
