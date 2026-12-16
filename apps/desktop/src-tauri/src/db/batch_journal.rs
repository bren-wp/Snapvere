// Snapvere by Brendigo
//! Durable admission and outcome evidence for native file batches.
//! A running item after interruption is unresolved, never safe to replay.

use super::*;

const MAX_EXPORT_BYTES: u64 = 16 * 1024 * 1024 * 1024;

fn valid_export_digest(digest: &str) -> bool {
    digest.len() == 64
        && digest
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

pub(super) fn ensure(tx: &rusqlite::Transaction<'_>) -> anyhow::Result<()> {
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS file_batch_journal (
            operation_id TEXT NOT NULL,
            media_id TEXT NOT NULL,
            ordinal INTEGER NOT NULL CHECK (ordinal BETWEEN 0 AND 99),
            kind TEXT NOT NULL CHECK (kind IN ('duplicate', 'move', 'delete')),
            status TEXT NOT NULL CHECK (status IN
                ('pending', 'running', 'succeeded', 'uncertain', 'skipped')),
            PRIMARY KEY (operation_id, media_id),
            UNIQUE (operation_id, ordinal)
        );
        CREATE TABLE IF NOT EXISTS file_batch_duplicate_results (
            operation_id TEXT NOT NULL,
            media_id TEXT NOT NULL,
            result_id TEXT NOT NULL UNIQUE,
            PRIMARY KEY (operation_id, media_id),
            FOREIGN KEY (operation_id, media_id)
                REFERENCES file_batch_journal(operation_id, media_id)
        );
        CREATE TABLE IF NOT EXISTS file_batch_delete_links (
            media_id TEXT PRIMARY KEY NOT NULL
                REFERENCES pending_deletions(id) ON DELETE CASCADE,
            operation_id TEXT NOT NULL,
            FOREIGN KEY (operation_id, media_id)
                REFERENCES file_batch_journal(operation_id, media_id)
        );
        CREATE TABLE IF NOT EXISTS file_batch_move_results (
            operation_id TEXT NOT NULL,
            media_id TEXT NOT NULL,
            source TEXT NOT NULL,
            destination TEXT NOT NULL,
            digest TEXT NOT NULL CHECK (length(digest) = 64),
            PRIMARY KEY (operation_id, media_id),
            FOREIGN KEY (operation_id, media_id)
                REFERENCES file_batch_journal(operation_id, media_id)
        );
        CREATE TABLE IF NOT EXISTS file_batch_move_links (
            media_id TEXT PRIMARY KEY NOT NULL
                REFERENCES pending_renames(id) ON DELETE CASCADE,
            operation_id TEXT NOT NULL,
            FOREIGN KEY (operation_id, media_id)
                REFERENCES file_batch_move_results(operation_id, media_id)
        );
        CREATE TABLE IF NOT EXISTS file_batch_exports (
            operation_id TEXT NOT NULL,
            media_id TEXT NOT NULL,
            ordinal INTEGER NOT NULL CHECK (ordinal BETWEEN 0 AND 99),
            kind TEXT NOT NULL CHECK (kind IN ('export', 'convert')),
            preset TEXT NOT NULL,
            status TEXT NOT NULL CHECK (status IN
                ('pending', 'running', 'succeeded', 'uncertain', 'skipped')),
            result_id TEXT UNIQUE,
            destination TEXT,
            directory_identity TEXT,
            digest TEXT CHECK (digest IS NULL OR length(digest) = 64),
            size_bytes INTEGER CHECK (size_bytes > 0),
            file_identity TEXT,
            PRIMARY KEY (operation_id, media_id),
            UNIQUE (operation_id, ordinal)
        );",
    )?;
    Ok(())
}

#[cfg(any(target_os = "linux", windows))]
struct ExportRecovery {
    operation: String,
    media: String,
    result: String,
    destination: String,
    directory: String,
    digest: String,
    size: i64,
    identity: String,
}

#[cfg(any(target_os = "linux", windows))]
impl ExportRecovery {
    fn verify(&self) -> Result<(), String> {
        use crate::pinned_directory::{file_identity, open_pinned_child, PinnedDirectory};
        use std::path::{Component, Path};

        let expected_size = u64::try_from(self.size).map_err(|error| error.to_string())?;
        let result = uuid::Uuid::parse_str(&self.result).map_err(|error| error.to_string())?;
        let path = Path::new(&self.destination);
        let extension = path.extension().and_then(|value| value.to_str());
        if result.to_string() != self.result
            || !path.is_absolute()
            || path
                .components()
                .any(|part| matches!(part, Component::ParentDir))
            || !valid_export_digest(&self.digest)
            || self.directory.is_empty()
            || self.identity.is_empty()
            || expected_size == 0
            || expected_size > MAX_EXPORT_BYTES
            || !matches!(extension, Some("png" | "jpg" | "webp" | "gif" | "mp4"))
        {
            return Err("Invalid export recovery evidence".into());
        }
        let name = path.file_name().ok_or("Missing export filename")?;
        let expected = format!(
            "Snapvere-Pro-{}.{}",
            result.simple(),
            extension.unwrap_or("")
        );
        if name != std::ffi::OsStr::new(&expected) {
            return Err("Export result filename differs from journal".into());
        }
        let directory = PinnedDirectory::open(path.parent().ok_or("Missing export directory")?)?;
        if directory.identity()? != self.directory {
            return Err("Export directory identity differs from journal".into());
        }
        let (file, size) = open_pinned_child(&directory, name, MAX_EXPORT_BYTES, false)?;
        if file_identity(&file)? != self.identity {
            return Err("Export file identity differs from journal".into());
        }
        let (_file, digest) = crate::media_journal::digest_opened_file(file, size, expected_size)?;
        if digest != self.digest {
            return Err("Export digest differs from journal".into());
        }
        directory.sync_entries()?;
        Ok(())
    }
}

impl Db {
    /// Recover only already-published results with complete durable evidence.
    /// Never replay exports, publish staging files, or delete unresolved data.
    #[cfg(any(target_os = "linux", windows))]
    pub(super) fn recover_export_results(&self) -> anyhow::Result<()> {
        // A corrupt evidence field must not prevent unrelated, valid exports
        // from reconciling. Page by the SQLite-owned integer rowid so even a
        // malformed operation or media identifier cannot strand the cursor.
        let mut after = 0_i64;
        loop {
            let page = {
                let mut stmt = self.conn.prepare(
                    "SELECT rowid, operation_id, media_id, result_id, destination,
                            directory_identity, digest, size_bytes, file_identity
                     FROM file_batch_exports
                     WHERE rowid > ?1
                       AND status IN ('running', 'uncertain')
                       AND result_id IS NOT NULL AND destination IS NOT NULL
                       AND directory_identity IS NOT NULL AND digest IS NOT NULL
                       AND typeof(size_bytes) = 'integer'
                       AND size_bytes > 0 AND file_identity IS NOT NULL
                     ORDER BY rowid LIMIT 32",
                )?;
                let rows = stmt.query_map(params![after], |row| {
                    let rowid: i64 = row.get(0)?;
                    let item = (|| -> rusqlite::Result<ExportRecovery> {
                        Ok(ExportRecovery {
                            operation: row.get(1)?,
                            media: row.get(2)?,
                            result: row.get(3)?,
                            destination: row.get(4)?,
                            directory: row.get(5)?,
                            digest: row.get(6)?,
                            size: row.get(7)?,
                            identity: row.get(8)?,
                        })
                    })();
                    Ok((rowid, item))
                })?;
                rows.collect::<rusqlite::Result<Vec<_>>>()?
            };
            if page.is_empty() {
                return Ok(());
            }
            for (rowid, candidate) in page {
                after = rowid;
                let item = match candidate {
                    Ok(item) => item,
                    Err(_) => {
                        crate::logging::log(&format!(
                            "Export intent row {rowid} retained: invalid evidence encoding"
                        ));
                        continue;
                    }
                };
                if let Err(error) = item.verify() {
                    crate::logging::log(&format!(
                        "Export intent {} retained: {error}",
                        item.result
                    ));
                    continue;
                }
                self.conn.execute(
                    "UPDATE file_batch_exports SET status = 'succeeded'
                     WHERE operation_id = ?1 AND media_id = ?2
                       AND status IN ('running', 'uncertain')
                       AND result_id = ?3 AND destination = ?4
                       AND directory_identity = ?5 AND digest = ?6
                       AND size_bytes = ?7 AND file_identity = ?8",
                    params![
                        item.operation,
                        item.media,
                        item.result,
                        item.destination,
                        item.directory,
                        item.digest,
                        item.size,
                        item.identity
                    ],
                )?;
            }
        }
    }

    /// Read at most ten complete operations, using immutable UUID ordering.
    /// No filesystem access or state transition is authorised by this query.
    pub(crate) fn file_batch_history(
        &self,
        after: &str,
    ) -> anyhow::Result<crate::models::FileBatchHistoryPage> {
        anyhow::ensure!(
            after.is_empty()
                || uuid::Uuid::parse_str(after).is_ok_and(|id| id.to_string() == after),
            "Invalid batch history cursor"
        );
        let mut stmt = self.conn.prepare(
            "WITH page AS (
                SELECT operation_id FROM file_batch_journal WHERE operation_id > ?1
                UNION
                SELECT operation_id FROM file_batch_exports WHERE operation_id > ?1
                ORDER BY operation_id LIMIT 11
             )
             SELECT j.operation_id, j.media_id, j.ordinal, j.kind, j.status,
                    r.result_id, NULL AS digest
             FROM page JOIN file_batch_journal j USING (operation_id)
             LEFT JOIN file_batch_duplicate_results r USING (operation_id, media_id)
             UNION ALL
             SELECT e.operation_id, e.media_id, e.ordinal, e.kind, e.status,
                    e.result_id, e.digest
             FROM page JOIN file_batch_exports e USING (operation_id)
             ORDER BY 1, 3",
        )?;
        let rows = stmt.query_map(params![after], |row| {
            Ok(crate::models::FileBatchHistoryItem {
                operation_id: row.get(0)?,
                media_id: row.get(1)?,
                ordinal: row.get(2)?,
                kind: row.get(3)?,
                status: row.get(4)?,
                result_id: row.get(5)?,
                digest: row.get(6)?,
            })
        })?;
        let mut items: Vec<crate::models::FileBatchHistoryItem> = Vec::new();
        let mut operations = 0;
        let mut next_after = None;
        for row in rows {
            let item = row?;
            if items
                .last()
                .is_none_or(|last| last.operation_id != item.operation_id)
            {
                operations += 1;
                if operations > 10 {
                    next_after = items.last().map(|last| last.operation_id.clone());
                    break;
                }
            }
            items.push(item);
        }
        Ok(crate::models::FileBatchHistoryPage { items, next_after })
    }

    pub(super) fn link_batch_move(
        tx: &rusqlite::Transaction<'_>,
        job: &crate::media_journal::RenameIntent,
        operation: &str,
    ) -> anyhow::Result<()> {
        let linked = tx.execute(
            "INSERT INTO file_batch_move_results
                 (operation_id, media_id, source, destination, digest)
             SELECT operation_id, media_id, ?3, ?4, ?5 FROM file_batch_journal
             WHERE operation_id = ?1 AND media_id = ?2
               AND kind = 'move' AND status = 'running'",
            params![operation, job.id, job.source, job.destination, job.digest],
        )?;
        anyhow::ensure!(linked == 1, "Move batch item is not running");
        tx.execute(
            "INSERT INTO file_batch_move_links(media_id, operation_id) VALUES (?1, ?2)",
            params![job.id, operation],
        )?;
        Ok(())
    }

    pub(super) fn reconcile_batch_move(
        tx: &rusqlite::Transaction<'_>,
        job: &crate::media_journal::RenameIntent,
        moved: bool,
    ) -> anyhow::Result<()> {
        let status = if moved { "succeeded" } else { "uncertain" };
        tx.execute(
            "UPDATE file_batch_journal SET status = ?5
             WHERE kind = 'move' AND status IN ('running', 'uncertain')
               AND (operation_id, media_id) IN (
                   SELECT l.operation_id, l.media_id FROM file_batch_move_links l
                   JOIN file_batch_move_results r USING (operation_id, media_id)
                   WHERE l.media_id = ?1 AND r.source = ?2
                     AND r.destination = ?3 AND r.digest = ?4
               )",
            params![job.id, job.source, job.destination, job.digest, status],
        )?;
        Ok(())
    }

    pub(crate) fn begin_file_batch(
        &self,
        operation: &str,
        kind: &str,
        ids: &[String],
    ) -> anyhow::Result<()> {
        anyhow::ensure!(
            uuid::Uuid::parse_str(operation).is_ok_and(|id| id.to_string() == operation),
            "Invalid batch operation id"
        );
        anyhow::ensure!(!ids.is_empty() && ids.len() <= 100, "Invalid batch size");
        let tx = rusqlite::Transaction::new_unchecked(
            &self.conn,
            rusqlite::TransactionBehavior::Immediate,
        )?;
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM file_batch_journal WHERE operation_id = ?1
                UNION ALL SELECT 1 FROM file_batch_exports WHERE operation_id = ?1)",
            params![operation],
            |row| row.get(0),
        )?;
        anyhow::ensure!(!exists, "Batch operation already recorded");
        {
            let mut insert = tx.prepare(
                "INSERT INTO file_batch_journal
                 (operation_id, media_id, ordinal, kind, status)
                 VALUES (?1, ?2, ?3, ?4, 'pending')",
            )?;
            for (ordinal, id) in ids.iter().enumerate() {
                anyhow::ensure!(
                    uuid::Uuid::parse_str(id).is_ok_and(|value| value.to_string() == *id),
                    "Invalid batch media id"
                );
                insert.execute(params![operation, id, ordinal as i64, kind])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    /// Bind the native result identity and the existing publication intent
    /// in one transaction, before creating any staging file.
    pub(crate) fn begin_batch_duplicate_intent(
        &self,
        operation: &str,
        source: &str,
        shot: &Screenshot,
        digest: &str,
    ) -> anyhow::Result<()> {
        anyhow::ensure!(
            uuid::Uuid::parse_str(&shot.id).is_ok_and(|id| id.to_string() == shot.id)
                && shot.id != source,
            "Invalid duplicate result identity"
        );
        let tx = rusqlite::Transaction::new_unchecked(
            &self.conn,
            rusqlite::TransactionBehavior::Immediate,
        )?;
        let running: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM file_batch_journal
             WHERE operation_id = ?1 AND media_id = ?2
                 AND kind = 'duplicate' AND status = 'running')",
            params![operation, source],
            |row| row.get(0),
        )?;
        anyhow::ensure!(running, "Duplicate batch item is not running");
        anyhow::ensure!(
            self.get(&shot.id)?.is_none() && self.pending_media_by_id(&shot.id)?.is_none(),
            "Duplicate result identity already exists"
        );
        tx.execute(
            "INSERT INTO file_batch_duplicate_results(operation_id, media_id, result_id)
             VALUES (?1, ?2, ?3)",
            params![operation, source, shot.id],
        )?;
        self.begin_media_intent(shot, digest)?;
        tx.commit()?;
        Ok(())
    }

    pub(crate) fn start_file_batch_item(&self, operation: &str, id: &str) -> anyhow::Result<()> {
        let changed = self.conn.execute(
            "UPDATE file_batch_journal SET status = 'running'
             WHERE operation_id = ?1 AND media_id = ?2 AND status = 'pending'",
            params![operation, id],
        )?;
        anyhow::ensure!(changed == 1, "Batch item cannot be started");
        Ok(())
    }

    pub(crate) fn finish_file_batch_item(
        &self,
        operation: &str,
        id: &str,
        succeeded: bool,
    ) -> anyhow::Result<bool> {
        // A native media transaction may commit before its caller reports an
        // error. Never downgrade that durable success to an uncertain result.
        let status = if succeeded { "succeeded" } else { "uncertain" };
        let actual: String = self.conn.query_row(
            "UPDATE file_batch_journal
             SET status = CASE WHEN status = 'succeeded' THEN status ELSE ?3 END
             WHERE operation_id = ?1 AND media_id = ?2
               AND (status IN ('running', 'succeeded')
                    OR (status = 'uncertain' AND ?3 = 'uncertain'))
             RETURNING status",
            params![operation, id, status],
            |row| row.get(0),
        )?;
        Ok(actual == "succeeded")
    }

    pub(crate) fn skip_pending_file_batch_items(&self, operation: &str) -> anyhow::Result<usize> {
        let tx = self.conn.unchecked_transaction()?;
        let files = tx.execute(
            "UPDATE file_batch_journal SET status = 'skipped'
             WHERE operation_id = ?1 AND status = 'pending'",
            params![operation],
        )?;
        let exports = tx.execute(
            "UPDATE file_batch_exports SET status = 'skipped'
             WHERE operation_id = ?1 AND status = 'pending'",
            params![operation],
        )?;
        tx.commit()?;
        Ok(files + exports)
    }

    pub(crate) fn begin_export_batch(
        &self,
        operation: &str,
        preset: &str,
        ids: &[String],
    ) -> anyhow::Result<()> {
        anyhow::ensure!(
            uuid::Uuid::parse_str(operation).is_ok_and(|id| id.to_string() == operation)
                && !ids.is_empty()
                && ids.len() <= 100,
            "Invalid export batch"
        );
        let tx = rusqlite::Transaction::new_unchecked(
            &self.conn,
            rusqlite::TransactionBehavior::Immediate,
        )?;
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM file_batch_journal WHERE operation_id = ?1
                UNION ALL SELECT 1 FROM file_batch_exports WHERE operation_id = ?1)",
            params![operation],
            |row| row.get(0),
        )?;
        anyhow::ensure!(!exists, "Batch operation already recorded");
        let kind = if preset == "original" {
            "export"
        } else {
            "convert"
        };
        for (ordinal, id) in ids.iter().enumerate() {
            anyhow::ensure!(
                uuid::Uuid::parse_str(id).is_ok_and(|value| value.to_string() == *id),
                "Invalid export media id"
            );
            tx.execute(
                "INSERT INTO file_batch_exports
                 (operation_id, media_id, ordinal, kind, preset, status)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'pending')",
                params![operation, id, ordinal as i64, kind, preset],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub(crate) fn start_export_item(&self, operation: &str, id: &str) -> anyhow::Result<()> {
        let changed = self.conn.execute(
            "UPDATE file_batch_exports SET status = 'running'
             WHERE operation_id = ?1 AND media_id = ?2 AND status = 'pending'",
            params![operation, id],
        )?;
        anyhow::ensure!(changed == 1, "Export item cannot be started");
        Ok(())
    }

    pub(crate) fn reserve_export_result(
        &self,
        operation: &str,
        id: &str,
        result: &str,
        destination: &str,
        directory_identity: &str,
    ) -> anyhow::Result<()> {
        let changed = self.conn.execute(
            "UPDATE file_batch_exports
             SET result_id = ?3, destination = ?4, directory_identity = ?5
             WHERE operation_id = ?1 AND media_id = ?2 AND status = 'running'
               AND result_id IS NULL",
            params![operation, id, result, destination, directory_identity],
        )?;
        anyhow::ensure!(changed == 1, "Export result already reserved");
        Ok(())
    }

    pub(crate) fn record_export_stage(
        &self,
        operation: &str,
        id: &str,
        digest: &str,
        size: u64,
        identity: &str,
    ) -> anyhow::Result<()> {
        // Keep admission within the same limits used during restart recovery.
        anyhow::ensure!(
            (1..=MAX_EXPORT_BYTES).contains(&size)
                && valid_export_digest(digest)
                && !identity.is_empty(),
            "Invalid export stage evidence"
        );
        let size = i64::try_from(size)?;
        let changed = self.conn.execute(
            "UPDATE file_batch_exports SET digest = ?3, size_bytes = ?4, file_identity = ?5
             WHERE operation_id = ?1 AND media_id = ?2 AND status = 'running'
               AND result_id IS NOT NULL AND digest IS NULL",
            params![operation, id, digest, size, identity],
        )?;
        anyhow::ensure!(changed == 1, "Export stage cannot be recorded");
        Ok(())
    }

    pub(crate) fn finish_export_item(
        &self,
        operation: &str,
        id: &str,
        verified: bool,
    ) -> anyhow::Result<()> {
        let changed = self.conn.execute(
            "UPDATE file_batch_exports SET status = ?3
             WHERE operation_id = ?1 AND media_id = ?2 AND status = 'running'
               AND (?3 = 'uncertain' OR (digest IS NOT NULL AND file_identity IS NOT NULL))",
            params![
                operation,
                id,
                if verified { "succeeded" } else { "uncertain" }
            ],
        )?;
        anyhow::ensure!(changed == 1, "Export outcome cannot be recorded");
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn statuses(db: &Db, operation: &str) -> anyhow::Result<Vec<String>> {
        let mut stmt = db.conn.prepare(
            "SELECT status FROM file_batch_journal
             WHERE operation_id = ?1 ORDER BY ordinal",
        )?;
        let rows = stmt.query_map(params![operation], |row| row.get(0))?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    #[cfg(any(target_os = "linux", windows))]
    #[test]
    fn published_exports_recover_only_matching_durable_evidence() -> anyhow::Result<()> {
        use crate::pinned_directory::{file_identity, PinnedDirectory};

        let folder = tempfile::tempdir()?;
        let root = folder.path().canonicalize()?;
        let database = root.join("gallery.sqlite");
        let operation = uuid::Uuid::new_v4().to_string();
        let ids: Vec<_> = (0..6).map(|_| uuid::Uuid::new_v4().to_string()).collect();
        let mut paths = Vec::new();
        {
            let db = Db::open(&database)?;
            let directory = PinnedDirectory::open(&root).map_err(anyhow::Error::msg)?;
            let directory_id = directory.identity().map_err(anyhow::Error::msg)?;
            db.begin_export_batch(&operation, "original", &ids)?;
            for (index, id) in ids.iter().enumerate() {
                db.start_export_item(&operation, id)?;
                let result = uuid::Uuid::new_v4();
                let path = root.join(format!("Snapvere-Pro-{}.png", result.simple()));
                db.reserve_export_result(
                    &operation,
                    id,
                    &result.to_string(),
                    path.to_str().unwrap(),
                    &directory_id,
                )?;
                std::fs::write(&path, b"complete")?;
                if index != 3 {
                    let file = std::fs::File::open(&path)?;
                    let identity = file_identity(&file).map_err(anyhow::Error::msg)?;
                    db.record_export_stage(
                        &operation,
                        id,
                        &crate::media_journal::digest_bytes(b"complete"),
                        8,
                        &identity,
                    )?;
                }
                if index == 1 {
                    std::fs::write(&path, b"modified")?;
                }
                if index == 2 {
                    db.finish_export_item(&operation, id, false)?;
                }
                if index == 4 || index == 5 {
                    let sql = if index == 4 {
                        "UPDATE file_batch_exports SET size_bytes = 8.5"
                    } else {
                        "UPDATE file_batch_exports SET size_bytes = 17179869185"
                    };
                    db.conn.execute(
                        &format!("{sql} WHERE operation_id = ?1 AND media_id = ?2"),
                        params![operation, id],
                    )?;
                }
                paths.push(path);
            }
        }
        let db = Db::open(&database)?;
        db.recover_export_results()?;
        let history = db.file_batch_history("")?;
        let statuses: Vec<_> = history
            .items
            .iter()
            .map(|item| item.status.as_str())
            .collect();
        assert_eq!(
            statuses,
            [
                "succeeded",
                "running",
                "succeeded",
                "running",
                "running",
                "running"
            ]
        );
        assert_eq!(std::fs::read(&paths[0])?, b"complete");
        assert_eq!(std::fs::read(&paths[1])?, b"modified");
        assert_eq!(std::fs::read(&paths[2])?, b"complete");
        assert_eq!(std::fs::read(&paths[3])?, b"complete");
        assert_eq!(std::fs::read(&paths[4])?, b"complete");
        assert_eq!(std::fs::read(&paths[5])?, b"complete");
        db.recover_export_results()?;
        assert_eq!(db.file_batch_history("")?.items.len(), 6);
        Ok(())
    }

    #[cfg(any(target_os = "linux", windows))]
    #[test]
    fn malformed_export_evidence_does_not_block_later_recovery_pages() -> anyhow::Result<()> {
        use crate::pinned_directory::{file_identity, PinnedDirectory};

        let folder = tempfile::tempdir()?;
        let root = folder.path().canonicalize()?;
        let database = root.join("gallery.sqlite");
        let operation = uuid::Uuid::new_v4().to_string();
        let ids: Vec<_> = (0..34).map(|_| uuid::Uuid::new_v4().to_string()).collect();
        let mut paths = Vec::new();
        {
            let db = Db::open(&database)?;
            let directory = PinnedDirectory::open(&root).map_err(anyhow::Error::msg)?;
            let directory_id = directory.identity().map_err(anyhow::Error::msg)?;
            db.begin_export_batch(&operation, "original", &ids)?;
            for id in &ids {
                db.start_export_item(&operation, id)?;
                let result = uuid::Uuid::new_v4();
                let path = root.join(format!("Snapvere-Pro-{}.png", result.simple()));
                db.reserve_export_result(
                    &operation,
                    id,
                    &result.to_string(),
                    path.to_str().unwrap(),
                    &directory_id,
                )?;
                std::fs::write(&path, b"complete")?;
                let file = std::fs::File::open(&path)?;
                let identity = file_identity(&file).map_err(anyhow::Error::msg)?;
                db.record_export_stage(
                    &operation,
                    id,
                    &crate::media_journal::digest_bytes(b"complete"),
                    8,
                    &identity,
                )?;
                paths.push(path);
            }
            db.conn.execute(
                "UPDATE file_batch_exports SET destination = X'FF'
                 WHERE operation_id = ?1 AND media_id = ?2",
                params![operation, ids[0]],
            )?;
            db.conn.execute(
                "UPDATE file_batch_exports SET directory_identity = CAST(X'FF' AS TEXT)
                 WHERE operation_id = ?1 AND media_id = ?2",
                params![operation, ids[32]],
            )?;
        }
        let db = Db::open(&database)?;
        db.recover_export_results()?;
        let history = db.file_batch_history("")?;
        assert_eq!(history.items.len(), 34);
        for (index, item) in history.items.iter().enumerate() {
            assert_eq!(
                item.status,
                if index == 0 || index == 32 {
                    "running"
                } else {
                    "succeeded"
                }
            );
            assert_eq!(std::fs::read(&paths[index])?, b"complete");
        }
        db.recover_export_results()?;
        assert_eq!(db.file_batch_history("")?.items.len(), 34);
        Ok(())
    }

    #[test]
    fn file_batch_admission_and_interruption_survive_reopen() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("gallery.sqlite");
        let operation = uuid::Uuid::new_v4().to_string();
        let ids: Vec<_> = (0..4).map(|_| uuid::Uuid::new_v4().to_string()).collect();
        {
            let db = Db::open(&path)?;
            db.begin_file_batch(&operation, "duplicate", &ids)?;
            assert!(db.begin_file_batch(&operation, "delete", &ids).is_err());
            assert!(db
                .finish_file_batch_item(&operation, &ids[0], true)
                .is_err());
            db.start_file_batch_item(&operation, &ids[0])?;
            db.finish_file_batch_item(&operation, &ids[0], true)?;
            assert!(db.start_file_batch_item(&operation, &ids[0]).is_err());
            db.start_file_batch_item(&operation, &ids[1])?;
            db.finish_file_batch_item(&operation, &ids[1], false)?;
            db.start_file_batch_item(&operation, &ids[2])?;
        }
        let db = Db::open(&path)?;
        assert_eq!(
            statuses(&db, &operation)?,
            ["succeeded", "uncertain", "running", "pending"]
        );
        assert!(db.begin_file_batch(&operation, "duplicate", &ids).is_err());
        assert!(db.start_file_batch_item(&operation, &ids[2]).is_err());
        db.skip_pending_file_batch_items(&operation)?;
        assert_eq!(
            statuses(&db, &operation)?,
            ["succeeded", "uncertain", "running", "skipped"]
        );
        Ok(())
    }

    #[test]
    fn abandoned_pending_items_preserve_all_other_evidence() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let path = folder.path().join("gallery.sqlite");
        let operation = uuid::Uuid::new_v4().to_string();
        let other = uuid::Uuid::new_v4().to_string();
        let ids: Vec<_> = (0..5).map(|_| uuid::Uuid::new_v4().to_string()).collect();
        {
            let db = Db::open(&path)?;
            db.begin_file_batch(&operation, "delete", &ids)?;
            db.begin_file_batch(&other, "duplicate", &ids)?;
            db.start_file_batch_item(&operation, &ids[0])?;
            db.finish_file_batch_item(&operation, &ids[0], true)?;
            db.start_file_batch_item(&operation, &ids[1])?;
            db.finish_file_batch_item(&operation, &ids[1], false)?;
            db.start_file_batch_item(&operation, &ids[2])?;
        }
        let db = Db::open(&path)?;
        assert_eq!(db.skip_pending_file_batch_items(&operation)?, 2);
        assert_eq!(db.skip_pending_file_batch_items(&operation)?, 0);
        assert!(db.start_file_batch_item(&operation, &ids[3]).is_err());
        assert_eq!(
            statuses(&db, &operation)?,
            ["succeeded", "uncertain", "running", "skipped", "skipped"]
        );
        assert_eq!(statuses(&db, &other)?, ["pending"; 5]);
        drop(db);
        let db = Db::open(&path)?;
        assert_eq!(db.skip_pending_file_batch_items(&operation)?, 0);
        assert_eq!(
            statuses(&db, &operation)?,
            ["succeeded", "uncertain", "running", "skipped", "skipped"]
        );
        Ok(())
    }

    #[test]
    fn cancelled_export_retains_evidence_across_restart() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let path = folder.path().join("gallery.sqlite");
        let operation = uuid::Uuid::new_v4().to_string();
        let other = uuid::Uuid::new_v4().to_string();
        let ids: Vec<_> = (0..3).map(|_| uuid::Uuid::new_v4().to_string()).collect();
        {
            let db = Db::open(&path)?;
            db.begin_export_batch(&operation, "original", &ids)?;
            db.begin_export_batch(&other, "original", &ids)?;
            db.start_export_item(&operation, &ids[0])?;
            db.finish_export_item(&operation, &ids[0], false)?;
            assert_eq!(db.skip_pending_file_batch_items(&operation)?, 2);
            assert_eq!(db.skip_pending_file_batch_items(&operation)?, 0);
        }
        let db = Db::open(&path)?;
        let read = |operation: &str| -> anyhow::Result<Vec<String>> {
            let mut stmt = db.conn.prepare(
                "SELECT status FROM file_batch_exports
                 WHERE operation_id = ?1 ORDER BY ordinal",
            )?;
            let rows = stmt.query_map(params![operation], |row| row.get(0))?;
            Ok(rows.collect::<rusqlite::Result<Vec<String>>>()?)
        };
        assert_eq!(read(&operation)?, ["uncertain", "skipped", "skipped"]);
        assert_eq!(read(&other)?, ["pending"; 3]);
        assert!(db.start_export_item(&operation, &ids[1]).is_err());
        assert_eq!(db.skip_pending_file_batch_items(&operation)?, 0);
        assert!(db.begin_export_batch(&operation, "original", &ids).is_err());
        Ok(())
    }

    #[test]
    fn history_pages_preserve_complete_operations_and_never_mutate() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        let source = uuid::Uuid::new_v4().to_string();
        let other = uuid::Uuid::new_v4().to_string();
        let ids = vec![source.clone(), other.clone()];
        for n in 1..=12 {
            let operation = uuid::Uuid::from_u128(n).to_string();
            db.begin_file_batch(&operation, "duplicate", &ids)?;
            db.start_file_batch_item(&operation, &source)?;
            db.finish_file_batch_item(&operation, &source, true)?;
        }
        assert!(db.file_batch_history("invalid").is_err());
        let first = db.file_batch_history("")?;
        assert_eq!(first.items.len(), 20);
        let (pairs, remainder) = first.items.as_chunks::<2>();
        assert!(remainder.is_empty());
        for pair in pairs {
            assert_eq!(pair[0].operation_id, pair[1].operation_id);
            assert_eq!(pair[0].ordinal, 0);
            assert_eq!(pair[1].ordinal, 1);
            assert_eq!(pair[0].status, "succeeded");
            assert_eq!(pair[1].status, "pending");
            assert!(pair[0].result_id.is_none());
        }
        let cursor = first.next_after.as_deref().unwrap();
        assert_eq!(cursor, uuid::Uuid::from_u128(10).to_string());
        let second = db.file_batch_history(cursor)?;
        assert_eq!(second.items.len(), 4);
        assert!(second.next_after.is_none());
        assert_eq!(db.file_batch_history("")?.items.len(), 20);
        assert_eq!(
            statuses(&db, &uuid::Uuid::from_u128(1).to_string())?,
            ["succeeded", "pending"]
        );
        Ok(())
    }

    #[test]
    fn export_evidence_survives_reopen_without_implying_publication() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let path = folder.path().join("gallery.sqlite");
        let operation = uuid::Uuid::new_v4().to_string();
        let id = uuid::Uuid::new_v4().to_string();
        let result = uuid::Uuid::new_v4().to_string();
        let digest = "a".repeat(64);
        {
            let db = Db::open(&path)?;
            db.begin_export_batch(&operation, "webp", std::slice::from_ref(&id))?;
            db.start_export_item(&operation, &id)?;
            assert!(db.finish_export_item(&operation, &id, true).is_err());
            db.reserve_export_result(&operation, &id, &result, "/output.webp", "directory")?;
            for invalid in [0, MAX_EXPORT_BYTES + 1, 1_u64 << 63, u64::MAX] {
                assert!(db
                    .record_export_stage(&operation, &id, &digest, invalid, "file")
                    .is_err());
                let empty: bool = db.conn.query_row(
                    "SELECT digest IS NULL AND size_bytes IS NULL AND file_identity IS NULL
                     FROM file_batch_exports WHERE operation_id = ?1 AND media_id = ?2",
                    params![operation, id],
                    |row| row.get(0),
                )?;
                assert!(empty);
            }
            assert!(db
                .record_export_stage(&operation, &id, &"x".repeat(64), 12, "file")
                .is_err());
            assert!(db
                .record_export_stage(&operation, &id, &digest, 12, "")
                .is_err());
            db.record_export_stage(&operation, &id, &digest, 12, "file")?;
        }
        let db = Db::open(&path)?;
        let history = db.file_batch_history("")?;
        assert_eq!(history.items.len(), 1);
        assert_eq!(history.items[0].kind, "convert");
        assert_eq!(history.items[0].status, "running");
        assert_eq!(history.items[0].result_id.as_deref(), Some(result.as_str()));
        assert_eq!(history.items[0].digest.as_deref(), Some(digest.as_str()));
        let size: i64 = db.conn.query_row(
            "SELECT size_bytes FROM file_batch_exports
             WHERE operation_id = ?1 AND media_id = ?2",
            params![operation, id],
            |row| row.get(0),
        )?;
        assert_eq!(size, 12);
        assert_eq!(db.skip_pending_file_batch_items(&operation)?, 0);
        assert!(db.start_export_item(&operation, &id).is_err());
        assert!(db
            .begin_file_batch(&operation, "move", std::slice::from_ref(&id))
            .is_err());
        db.finish_export_item(&operation, &id, false)?;
        assert_eq!(db.file_batch_history("")?.items[0].status, "uncertain");
        Ok(())
    }

    #[test]
    fn invalid_batch_admission_rolls_back_every_row() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        let operation = uuid::Uuid::new_v4().to_string();
        let id = uuid::Uuid::new_v4().to_string();
        let ids = vec![id.clone(), id.clone()];
        assert!(db.begin_file_batch(&operation, "delete", &ids).is_err());
        assert!(statuses(&db, &operation)?.is_empty());
        db.begin_file_batch(&operation, "delete", &[id])?;
        assert_eq!(statuses(&db, &operation)?, ["pending"]);
        Ok(())
    }
}
