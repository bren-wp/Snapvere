// Snapvere by Brendigo
//! Lokalna SQLite baza za povijest screenshotova, tagove i pretragu.
//! Shema prati `docs/SPECIFICATION.md` §6.1.

use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

use rusqlite::{params, Connection, OptionalExtension};

use crate::models::Screenshot;

mod batch_journal;
mod batch_metadata;
mod collections;
mod cross_moves;
mod duplicates;
pub(crate) mod editor_projects;
mod manual_collections;
mod media_index;
mod naming;
mod ocr;
pub(crate) mod recording_preferences;
mod recording_profiles;
mod search;
pub(crate) mod video_reviews;
pub(crate) mod video_timeline;
mod visual_index;

pub struct Db {
    conn: Connection,
}

/// A deletion intent survives an unexpected process termination. Its staged
/// files always remain on the same volume as the originals.
pub struct PendingDeletion {
    pub id: String,
    pub file_path: String,
    pub staged_file_path: String,
    pub thumb_path: Option<String>,
    pub staged_thumb_path: Option<String>,
    pub committed: bool,
    pub file_identity: Option<String>,
    pub thumb_identity: Option<String>,
}

impl Db {
    /// Otvori (ili kreiraj) bazu na zadanoj putanji i pokreni migracije.
    pub fn open(path: &Path) -> anyhow::Result<Self> {
        let conn = Connection::open(path)?;
        conn.busy_timeout(Duration::from_secs(5))?;
        // Inspect the existing database before running schema changes. Never
        // replace damaged user data with a new, empty gallery.
        let integrity: String = conn.query_row("PRAGMA quick_check(1)", [], |row| row.get(0))?;
        anyhow::ensure!(
            integrity == "ok",
            "SQLite gallery integrity check failed: {integrity}"
        );
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "FULL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        let db = Self { conn };
        db.migrate()?;
        crate::gallery_delete::recover(&db)?;
        crate::media_journal::recover(&db)?;
        #[cfg(any(windows, target_os = "linux"))]
        crate::media_journal::recover_renames(&db)?;
        #[cfg(any(windows, target_os = "linux"))]
        db.recover_export_results()?;
        Ok(db)
    }

    /// Isolated test fixture: production must never silently substitute an
    /// ephemeral database when the on-disk gallery cannot be opened.
    #[cfg(test)]
    fn open_in_memory() -> anyhow::Result<Self> {
        let conn = Connection::open_in_memory()?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        let db = Self { conn };
        db.migrate()?;
        Ok(db)
    }

    fn migrate(&self) -> anyhow::Result<()> {
        // Acquire the write lock before reading the schema version. Keep all
        // schema changes and the final version marker in one transaction.
        let tx = rusqlite::Transaction::new_unchecked(
            &self.conn,
            rusqlite::TransactionBehavior::Immediate,
        )?;
        let version: i64 = tx.query_row("PRAGMA user_version", [], |row| row.get(0))?;
        anyhow::ensure!(
            (0..=12).contains(&version),
            "Unsupported gallery schema version"
        );
        if version < 2 {
            // SQLite DDL participates in the same transaction as the indexes.
            tx.execute_batch(
                r#"
            CREATE TABLE IF NOT EXISTS screenshots (
                id            TEXT PRIMARY KEY,
                file_path     TEXT NOT NULL,
                thumb_path    TEXT,
                name          TEXT NOT NULL,
                format        TEXT NOT NULL,
                width         INTEGER NOT NULL,
                height        INTEGER NOT NULL,
                size_bytes    INTEGER NOT NULL,
                source        TEXT NOT NULL,
                created_at    INTEGER NOT NULL,
                remote_id     TEXT,
                remote_slug   TEXT,
                remote_url    TEXT,
                remote_expires_at INTEGER,
                is_uploaded   INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS tags (
                id   INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE
            );
            CREATE TABLE IF NOT EXISTS screenshot_tags (
                screenshot_id TEXT NOT NULL REFERENCES screenshots(id) ON DELETE CASCADE,
                tag_id        INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
                PRIMARY KEY (screenshot_id, tag_id)
            );

            -- Persisted BEFORE files are staged, retained AFTER row deletion,
            -- and cleared only after rollback or cleanup succeeds.
            CREATE TABLE IF NOT EXISTS pending_deletions (
                id                TEXT PRIMARY KEY,
                file_path         TEXT NOT NULL,
                staged_file_path  TEXT NOT NULL,
                thumb_path        TEXT,
                staged_thumb_path TEXT,
                committed         INTEGER NOT NULL DEFAULT 0 CHECK (committed IN (0, 1))
            );
                "#,
            )?;
            tx.execute_batch(
                "ALTER TABLE pending_deletions ADD COLUMN file_identity TEXT;
                 ALTER TABLE pending_deletions ADD COLUMN thumb_identity TEXT;",
            )?;
        }
        // Idempotent index maintenance also runs for already migrated galleries.
        // Never replay the ALTER TABLE statements for a schema-v2 database.
        tx.execute_batch(
            "CREATE INDEX IF NOT EXISTS idx_screenshots_order
                 ON screenshots(created_at DESC, id DESC);
             DROP INDEX IF EXISTS idx_screenshots_created;
             CREATE INDEX IF NOT EXISTS idx_screenshots_name ON screenshots(name);
             CREATE INDEX IF NOT EXISTS idx_screenshots_size
                 ON screenshots(size_bytes DESC, id DESC);
             CREATE TABLE IF NOT EXISTS media_name_sequence (
                 singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                 last_value INTEGER NOT NULL CHECK (typeof(last_value) = 'integer' AND last_value >= 0)
             );
             INSERT OR IGNORE INTO media_name_sequence(singleton, last_value)
                 SELECT 1, COALESCE(MAX(CAST(substr(name, 10) AS INTEGER)), 0)
                 FROM screenshots WHERE name GLOB 'Snapvere_[0-9]*';
             CREATE TABLE IF NOT EXISTS recovered_previews (
                 screenshot_id TEXT PRIMARY KEY NOT NULL
                     REFERENCES screenshots(id) ON DELETE CASCADE,
                 source_digest TEXT NOT NULL CHECK (length(source_digest) = 64),
                 webp BLOB NOT NULL CHECK (length(webp) BETWEEN 12 AND 2097152)
             );
             CREATE TABLE IF NOT EXISTS quarantine_metadata (
                 id TEXT PRIMARY KEY NOT NULL REFERENCES pending_deletions(id) ON DELETE RESTRICT,
                 snapshot TEXT NOT NULL CHECK (json_valid(snapshot))
             );
             CREATE TABLE IF NOT EXISTS gallery_revision (
                 singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                 revision INTEGER NOT NULL CHECK (typeof(revision) = 'integer' AND revision >= 0)
             );
             INSERT OR IGNORE INTO gallery_revision(singleton, revision) VALUES (1, 0);
             CREATE TRIGGER IF NOT EXISTS gallery_revision_screenshots_insert
                 AFTER INSERT ON screenshots BEGIN
                     UPDATE gallery_revision SET revision = revision + 1 WHERE singleton = 1;
                 END;
             CREATE TRIGGER IF NOT EXISTS gallery_revision_screenshots_update
                 AFTER UPDATE ON screenshots BEGIN
                     UPDATE gallery_revision SET revision = revision + 1 WHERE singleton = 1;
                 END;
             CREATE TRIGGER IF NOT EXISTS gallery_revision_screenshots_delete
                 AFTER DELETE ON screenshots BEGIN
                     UPDATE gallery_revision SET revision = revision + 1 WHERE singleton = 1;
                 END;
             CREATE TRIGGER IF NOT EXISTS gallery_revision_screenshot_tags_insert
                 AFTER INSERT ON screenshot_tags BEGIN
                     UPDATE gallery_revision SET revision = revision + 1 WHERE singleton = 1;
                 END;
             CREATE TRIGGER IF NOT EXISTS gallery_revision_screenshot_tags_update
                 AFTER UPDATE ON screenshot_tags BEGIN
                     UPDATE gallery_revision SET revision = revision + 1 WHERE singleton = 1;
                 END;
             CREATE TRIGGER IF NOT EXISTS gallery_revision_screenshot_tags_delete
                 AFTER DELETE ON screenshot_tags BEGIN
                     UPDATE gallery_revision SET revision = revision + 1 WHERE singleton = 1;
                 END;
             CREATE TRIGGER IF NOT EXISTS gallery_revision_tags_insert
                 AFTER INSERT ON tags BEGIN
                     UPDATE gallery_revision SET revision = revision + 1 WHERE singleton = 1;
                 END;
             CREATE TRIGGER IF NOT EXISTS gallery_revision_tags_update
                 AFTER UPDATE ON tags BEGIN
                     UPDATE gallery_revision SET revision = revision + 1 WHERE singleton = 1;
                 END;
             CREATE TRIGGER IF NOT EXISTS gallery_revision_tags_delete
                 AFTER DELETE ON tags BEGIN
                     UPDATE gallery_revision SET revision = revision + 1 WHERE singleton = 1;
                 END;
             CREATE TABLE IF NOT EXISTS pending_media (
                 id TEXT PRIMARY KEY NOT NULL,
                 snapshot TEXT NOT NULL CHECK (json_valid(snapshot)),
                 digest TEXT NOT NULL CHECK (length(digest) = 64)
             );
             CREATE TABLE IF NOT EXISTS pending_renames (
                 id TEXT PRIMARY KEY NOT NULL REFERENCES screenshots(id) ON DELETE RESTRICT,
                 source TEXT NOT NULL,
                 destination TEXT NOT NULL UNIQUE,
                 name TEXT NOT NULL,
                 digest TEXT NOT NULL CHECK (length(digest) = 64),
                 identity TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS recording_lifecycle (
                 session_id TEXT PRIMARY KEY NOT NULL,
                 file_path TEXT NOT NULL UNIQUE,
                 phase TEXT NOT NULL CHECK (phase IN ('recording', 'finalized'))
             );
             CREATE INDEX IF NOT EXISTS idx_screenshots_file_path ON screenshots(file_path);
             CREATE TABLE IF NOT EXISTS media_integrity (
                 screenshot_id TEXT PRIMARY KEY NOT NULL
                     REFERENCES screenshots(id) ON DELETE CASCADE,
                 digest TEXT NOT NULL CHECK (length(digest) = 64
                     AND digest NOT GLOB '*[^0-9a-f]*')
             );
             CREATE INDEX IF NOT EXISTS idx_media_integrity_digest ON media_integrity(digest);",
        )?;
        batch_journal::ensure(&tx)?;
        search::ensure(&tx, version)?;
        naming::ensure(&tx)?;
        collections::ensure(&tx)?;
        manual_collections::ensure(&tx)?;
        visual_index::ensure(&tx)?;
        media_index::ensure(&tx)?;
        cross_moves::ensure(&tx)?;
        ocr::ensure(&tx)?;
        editor_projects::ensure(&tx)?;
        video_reviews::ensure(&tx)?;
        video_timeline::ensure(&tx)?;
        recording_profiles::ensure(&tx)?;
        recording_preferences::ensure(&tx)?;
        tx.pragma_update(None, "user_version", 12)?;
        tx.commit()?;
        Ok(())
    }

    /// Durable change token, advanced by SQLite in the same transaction as media changes.
    pub fn gallery_revision(&self) -> anyhow::Result<i64> {
        Ok(self.conn.query_row(
            "SELECT revision FROM gallery_revision WHERE singleton = 1",
            [],
            |row| row.get(0),
        )?)
    }

    /// Rezerviraj broj prije stvaranja datoteke. Broj se ne vraća nakon brisanja
    /// ili otkazivanja snimanja, tako da ponovni pokušaj ne prepisuje stare medije.
    pub(crate) fn reserve_media_name(&self) -> anyhow::Result<String> {
        let template = self.media_name_template()?;
        naming::validate(&template)?;
        let next: i64 = self.conn.query_row(
            "UPDATE media_name_sequence SET last_value = last_value + 1
             WHERE singleton = 1 AND last_value < 9223372036854775807
             RETURNING last_value",
            [],
            |row| row.get(0),
        )?;
        naming::render(&template, next, &crate::clock::utc_date())
    }

    /// Record the intended output before any encoder creates it.
    pub fn begin_recording(&self, session_id: &str, path: &str) -> anyhow::Result<()> {
        self.conn.execute(
            "INSERT INTO recording_lifecycle(session_id, file_path, phase)
             VALUES (?1, ?2, 'recording')",
            params![session_id, path],
        )?;
        Ok(())
    }

    /// The finalized digest and lifecycle transition must survive together.
    pub fn finalize_recording(&self, shot: &Screenshot, digest: &str) -> anyhow::Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        self.begin_media_intent(shot, digest)?;
        let changed = tx.execute(
            "UPDATE recording_lifecycle SET phase = 'finalized' WHERE file_path = ?1",
            params![shot.file_path],
        )?;
        anyhow::ensure!(changed == 1, "Recording lifecycle intent missing");
        tx.commit()?;
        Ok(())
    }

    pub fn discard_recording_intent(&self, session_id: &str) -> anyhow::Result<()> {
        self.conn.execute(
            "DELETE FROM recording_lifecycle WHERE session_id = ?1 AND phase = 'recording'",
            params![session_id],
        )?;
        Ok(())
    }

    pub(crate) fn has_pending_rename(&self, id: &str) -> anyhow::Result<bool> {
        Ok(self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM pending_renames WHERE id = ?1)",
            params![id],
            |row| row.get(0),
        )?)
    }

    #[cfg(any(windows, target_os = "linux"))]
    pub(crate) fn begin_rename(
        &self,
        job: &crate::media_journal::RenameIntent,
        operation: Option<&str>,
    ) -> anyhow::Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        anyhow::ensure!(
            self.pending_delete(&job.id)?.is_none(),
            "Media deletion is pending"
        );
        let shot = self
            .get(&job.id)?
            .ok_or_else(|| anyhow::anyhow!("Media unavailable"))?;
        anyhow::ensure!(shot.file_path == job.source, "Media path changed");
        anyhow::ensure!(
            self.media_by_path(&job.destination)?.is_none(),
            "Destination already registered"
        );
        tx.execute(
            "INSERT INTO pending_renames(id, source, destination, name, digest, identity)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                job.id,
                job.source,
                job.destination,
                job.name,
                job.digest,
                job.identity
            ],
        )?;
        if let Some(operation) = operation {
            Self::link_batch_move(&tx, job, operation)?;
        }
        tx.commit()?;
        Ok(())
    }

    #[cfg(any(windows, target_os = "linux"))]
    pub(crate) fn rename_jobs_after(
        &self,
        after: &str,
    ) -> anyhow::Result<Vec<crate::media_journal::RenameIntent>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, source, destination, name, digest, identity
             FROM pending_renames WHERE id > ?1 ORDER BY id LIMIT 64",
        )?;
        let rows = stmt.query_map(params![after], |row| {
            Ok(crate::media_journal::RenameIntent {
                id: row.get(0)?,
                source: row.get(1)?,
                destination: row.get(2)?,
                name: row.get(3)?,
                digest: row.get(4)?,
                identity: row.get(5)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    #[cfg(any(windows, target_os = "linux"))]
    pub(crate) fn finish_rename(
        &self,
        job: &crate::media_journal::RenameIntent,
        moved: bool,
    ) -> anyhow::Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        if moved {
            anyhow::ensure!(
                self.media_by_path(&job.destination)?.is_none(),
                "Destination already registered"
            );
            let changed = tx.execute(
                "UPDATE screenshots SET file_path = ?1, name = ?2 WHERE id = ?3 AND file_path = ?4",
                params![job.destination, job.name, job.id, job.source],
            )?;
            anyhow::ensure!(changed == 1, "Media identity changed");
        }
        Self::reconcile_batch_move(&tx, job, moved)?;
        let removed = tx.execute("DELETE FROM pending_renames WHERE id = ?1", params![job.id])?;
        anyhow::ensure!(removed == 1, "Rename intent missing");
        tx.commit()?;
        Ok(())
    }

    /// Persist the exact intended media metadata before registration.
    pub fn begin_media_intent(&self, shot: &Screenshot, digest: &str) -> anyhow::Result<()> {
        self.conn.execute(
            "INSERT INTO pending_media(id, snapshot, digest) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO NOTHING",
            params![shot.id, serde_json::to_string(shot)?, digest],
        )?;
        let (snapshot, expected): (String, String) = self.conn.query_row(
            "SELECT snapshot, digest FROM pending_media WHERE id = ?1",
            params![shot.id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        let intended: Screenshot = serde_json::from_str(&snapshot)?;
        anyhow::ensure!(
            intended.id == shot.id
                && intended.file_path == shot.file_path
                && intended.size_bytes == shot.size_bytes
                && intended.format == shot.format
                && expected == digest,
            "Conflicting pending media identity"
        );
        Ok(())
    }

    pub fn cancel_media_intent(&self, id: &str) -> anyhow::Result<()> {
        self.conn
            .execute("DELETE FROM pending_media WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn pending_media_by_id(&self, id: &str) -> anyhow::Result<Option<(Screenshot, String)>> {
        let row: Option<(String, String)> = self
            .conn
            .query_row(
                "SELECT snapshot, digest FROM pending_media WHERE id = ?1",
                params![id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        row.map(|(snapshot, digest)| Ok((serde_json::from_str(&snapshot)?, digest)))
            .transpose()
    }

    pub fn pending_media_after(
        &self,
        after: &str,
    ) -> anyhow::Result<Vec<(String, String, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, snapshot, digest FROM pending_media WHERE id > ?1 ORDER BY id LIMIT 64",
        )?;
        let rows = stmt.query_map(params![after], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub(crate) fn media_path_owned_by_other(&self, path: &str, id: &str) -> anyhow::Result<bool> {
        Ok(self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM screenshots WHERE file_path = ?1 AND id <> ?2)",
            params![path, id],
            |row| row.get(0),
        )?)
    }

    pub fn media_by_path(&self, path: &str) -> anyhow::Result<Option<Screenshot>> {
        let id: Option<String> = self
            .conn
            .query_row(
                "SELECT id FROM screenshots WHERE file_path = ?1 ORDER BY id LIMIT 1",
                params![path],
                |row| row.get(0),
            )
            .optional()?;
        match id {
            Some(id) => self.get(&id),
            None => Ok(None),
        }
    }

    /// The gallery row and journal retirement commit together. Existing user
    /// metadata is never overwritten by a retry.
    pub fn finish_media_intent(&self, shot: &Screenshot) -> anyhow::Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        let pending = self.pending_media_by_id(&shot.id)?;
        if let Some((intended, _)) = &pending {
            anyhow::ensure!(
                intended.id == shot.id
                    && intended.file_path == shot.file_path
                    && intended.size_bytes == shot.size_bytes
                    && intended.format == shot.format,
                "Media intent mismatch"
            );
        }
        if let Some(existing) = self.get(&shot.id)? {
            anyhow::ensure!(
                existing.file_path == shot.file_path
                    && existing.size_bytes == shot.size_bytes
                    && existing.format == shot.format,
                "Conflicting media identity"
            );
        } else {
            anyhow::ensure!(pending.is_some(), "Media intent missing");
            anyhow::ensure!(
                self.media_by_path(&shot.file_path)?.is_none(),
                "Media path already registered"
            );
            self.insert(shot)?;
        }
        // Commit the verified registration fingerprint before retiring its journal.
        if let Some((_, digest)) = pending {
            tx.execute(
                "INSERT INTO media_integrity(screenshot_id, digest) VALUES (?1, ?2)
                 ON CONFLICT(screenshot_id) DO NOTHING",
                params![shot.id, digest],
            )?;
            self.check_media_digest(&shot.id, &digest)?;
            // A linked duplicate becomes successful only in the same commit
            // as its verified gallery registration and journal retirement.
            tx.execute(
                "UPDATE file_batch_journal SET status = 'succeeded'
                 WHERE kind = 'duplicate' AND status IN ('running', 'uncertain')
                   AND (operation_id, media_id) IN (
                       SELECT operation_id, media_id FROM file_batch_duplicate_results
                       WHERE result_id = ?1
                   )",
                params![shot.id],
            )?;
        }
        tx.execute("DELETE FROM pending_media WHERE id = ?1", params![shot.id])?;
        tx.execute(
            "DELETE FROM recording_lifecycle WHERE file_path = ?1 AND phase = 'finalized'",
            params![shot.file_path],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Legacy rows have no attested fingerprint. Never silently establish a
    /// new baseline from potentially modified bytes.
    pub(crate) fn check_media_digest(&self, id: &str, actual: &str) -> anyhow::Result<()> {
        let expected: Option<String> = self
            .conn
            .query_row(
                "SELECT digest FROM media_integrity WHERE screenshot_id = ?1",
                params![id],
                |row| row.get(0),
            )
            .optional()?;
        anyhow::ensure!(
            expected.as_deref().is_none_or(|digest| digest == actual),
            "Media differs from its registered SHA-256; original retained"
        );
        Ok(())
    }

    /// Ubaci novi zapis screenshota.
    pub fn insert(&self, s: &Screenshot) -> anyhow::Result<()> {
        self.conn.execute(
            r#"INSERT INTO screenshots
               (id, file_path, thumb_path, name, format, width, height, size_bytes, source, created_at, is_uploaded)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)"#,
            params![
                s.id,
                s.file_path,
                s.thumb_path,
                s.name,
                s.format,
                s.width,
                s.height,
                s.size_bytes as i64,
                s.source,
                s.created_at,
                s.is_uploaded as i32,
            ],
        )?;
        Ok(())
    }

    /// The same paginated SQL result set powers All, Images, Videos and text search.
    /// Category fragments are selected from fixed literals, never user-supplied SQL.
    #[cfg(test)]
    pub fn gallery_page(
        &self,
        query: &str,
        category: &str,
        limit: u32,
        offset: u32,
    ) -> anyhow::Result<Vec<Screenshot>> {
        self.gallery_page_after(query, category, limit, offset, None)
    }

    #[cfg(test)]
    pub fn gallery_page_after(
        &self,
        query: &str,
        category: &str,
        limit: u32,
        offset: u32,
        cursor: Option<(i64, &str)>,
    ) -> anyhow::Result<Vec<Screenshot>> {
        self.gallery_page_sorted(query, category, limit, offset, cursor, "newest")
    }

    /// Sort the complete SQL result before pagination, using fixed SQL fragments.
    pub fn gallery_page_sorted(
        &self,
        query: &str,
        category: &str,
        limit: u32,
        offset: u32,
        cursor: Option<(i64, &str)>,
        order: &str,
    ) -> anyhow::Result<Vec<Screenshot>> {
        let (column, direction, comparison) = match order {
            "newest" => ("s.created_at", "DESC", "<"),
            "oldest" => ("s.created_at", "ASC", ">"),
            "largest" => ("s.size_bytes", "DESC", "<"),
            "smallest" => ("s.size_bytes", "ASC", ">"),
            _ => anyhow::bail!("Invalid gallery order"),
        };
        anyhow::ensure!(
            query.chars().count() <= 128,
            "Search query exceeds 128 characters"
        );
        let collection_id = match category.strip_prefix("collection:") {
            Some(id) => {
                manual_collections::validate_id(id)?;
                id
            }
            None => "",
        };
        let category_sql = match category {
            "all" => "1",
            "images" => "NOT (s.source = 'recording' OR s.format = 'mp4')",
            "videos" => "(s.source = 'recording' OR s.format = 'mp4')",
            "favorites" => {
                "EXISTS (SELECT 1 FROM screenshot_tags f
                JOIN tags t ON t.id = f.tag_id
                WHERE f.screenshot_id = s.id AND t.name = 'snapvere:favorite')"
            }
            _ if !collection_id.is_empty() => "1",
            _ => anyhow::bail!("Invalid gallery category"),
        };
        // Literal wildcard behavior must stay identical to legacy gallery search.
        let escaped = query
            .trim()
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_");
        let pattern = if escaped.is_empty() {
            String::new()
        } else {
            format!("%{escaped}%")
        };
        let cursor_sql = if cursor.is_some() {
            format!("AND ({column}, s.id) {comparison} (?5, ?6)")
        } else {
            String::new()
        };
        let search_sql = search::clause(query.trim());
        let sql = format!(
            r#"SELECT s.id, s.file_path, s.thumb_path, s.name, s.format, s.width,
                      s.height, s.size_bytes, s.source, s.created_at, s.is_uploaded
               FROM screenshots s
               WHERE {category_sql}
                 AND (?4 = '' OR EXISTS (SELECT 1 FROM manual_collection_members m
                     WHERE m.collection_id = ?4 AND m.media_id = s.id))
                 AND ({search_sql})
                 {cursor_sql}
               ORDER BY {column} {direction}, s.id {direction}
               LIMIT ?2 OFFSET ?3"#
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = match cursor {
            Some((sort_value, id)) => stmt.query_map(
                params![pattern, limit.min(500), 0, collection_id, sort_value, id],
                Self::map_row,
            )?,
            None => stmt.query_map(
                params![pattern, limit.min(500), offset, collection_id],
                Self::map_row,
            )?,
        };
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        self.attach_tags(&mut out)?;
        Ok(out)
    }

    /// Predmemorija je izvedeni sadržaj, ne mijenja reviziju galerije.
    pub(crate) fn cached_preview(
        &self,
        id: &str,
        path: &str,
        size: u64,
        digest: &str,
    ) -> anyhow::Result<Option<Vec<u8>>> {
        let size = i64::try_from(size)?;
        Ok(self
            .conn
            .query_row(
                "SELECT p.webp FROM recovered_previews p
                 JOIN screenshots s ON s.id = p.screenshot_id
                 WHERE s.id = ?1 AND s.file_path = ?2 AND s.size_bytes = ?3
                   AND p.source_digest = ?4 AND length(p.webp) BETWEEN 12 AND 2097152
                   AND NOT EXISTS (SELECT 1 FROM pending_deletions d WHERE d.id = s.id)",
                params![id, path, size, digest],
                |row| row.get(0),
            )
            .optional()?)
    }

    /// Ograniči trajnu predmemoriju na 32 zapisa (najviše 64 MiB BLOB sadržaja).
    /// Upis i uklanjanje starih zapisa pripadaju istoj SQLite transakciji.
    pub(crate) fn cache_preview(
        &self,
        id: &str,
        path: &str,
        size: u64,
        digest: &str,
        webp: &[u8],
    ) -> anyhow::Result<bool> {
        let size = i64::try_from(size)?;
        let tx = self.conn.unchecked_transaction()?;
        let written = tx.execute(
            "INSERT OR REPLACE INTO recovered_previews(screenshot_id, source_digest, webp)
             SELECT id, ?4, ?5 FROM screenshots
             WHERE id = ?1 AND file_path = ?2 AND size_bytes = ?3
               AND NOT EXISTS (SELECT 1 FROM pending_deletions d WHERE d.id = screenshots.id)",
            params![id, path, size, digest, webp],
        )?;
        if written == 1 {
            tx.execute(
                "DELETE FROM recovered_previews WHERE rowid NOT IN
                    (SELECT rowid FROM recovered_previews ORDER BY rowid DESC LIMIT 32)",
                [],
            )?;
        }
        tx.commit()?;
        Ok(written == 1)
    }

    /// Jedan zapis po id-u (preglednik u galeriji).
    pub fn get(&self, id: &str) -> anyhow::Result<Option<Screenshot>> {
        let mut stmt = self.conn.prepare(
            r#"SELECT id, file_path, thumb_path, name, format, width, height, size_bytes,
                      source, created_at, is_uploaded
               FROM screenshots
               WHERE id = ?1"#,
        )?;
        let mut rows = stmt.query_map(params![id], Self::map_row)?;
        match rows.next() {
            Some(r) => {
                let mut s = r?;
                s.tags = self.tags_for(&s.id)?;
                Ok(Some(s))
            }
            None => Ok(None),
        }
    }

    /// Write durable intent before the filesystem is touched.
    pub fn prepare_delete(&self, job: &PendingDeletion) -> anyhow::Result<()> {
        self.prepare_delete_with_batch(job, None)
    }

    pub(crate) fn prepare_delete_with_batch(
        &self,
        job: &PendingDeletion,
        operation: Option<&str>,
    ) -> anyhow::Result<()> {
        let tx = rusqlite::Transaction::new_unchecked(
            &self.conn,
            rusqlite::TransactionBehavior::Immediate,
        )?;
        let changed = tx.execute(
            "INSERT INTO pending_deletions
             (id, file_path, staged_file_path, thumb_path, staged_thumb_path, committed,
              file_identity, thumb_identity)
             SELECT ?1, ?2, ?3, ?4, ?5, 0, ?6, ?7
             FROM screenshots WHERE id = ?1 AND file_path = ?2 AND thumb_path IS ?4
               AND NOT EXISTS (
                 SELECT 1 FROM screenshots other WHERE other.id <> ?1
                   AND (other.file_path IN (?2, ?3, ?4, ?5)
                     OR other.thumb_path IN (?2, ?3, ?4, ?5))
               )
               AND NOT EXISTS (
                 SELECT 1 FROM pending_deletions other WHERE other.id <> ?1
                   AND (other.file_path IN (?2, ?3, ?4, ?5)
                     OR other.thumb_path IN (?2, ?3, ?4, ?5)
                     OR other.staged_file_path IN (?2, ?3, ?4, ?5)
                     OR other.staged_thumb_path IN (?2, ?3, ?4, ?5))
               )",
            params![
                job.id,
                job.file_path,
                job.staged_file_path,
                job.thumb_path,
                job.staged_thumb_path,
                job.file_identity,
                job.thumb_identity
            ],
        )?;
        anyhow::ensure!(
            changed == 1,
            "Gallery item disappeared or shares a recovery path"
        );
        if let Some(operation) = operation {
            let linked = tx.execute(
                "INSERT INTO file_batch_delete_links(media_id, operation_id)
                 SELECT media_id, operation_id FROM file_batch_journal
                 WHERE operation_id = ?1 AND media_id = ?2
                   AND kind = 'delete' AND status = 'running'",
                params![operation, job.id],
            )?;
            anyhow::ensure!(linked == 1, "Deletion batch item is not running");
        }
        tx.commit()?;
        Ok(())
    }

    /// Atomically retire the active gallery row and commit its recovery intent.
    pub fn commit_delete(&mut self, id: &str) -> anyhow::Result<()> {
        let tx = self.conn.transaction()?;
        #[cfg(target_os = "linux")]
        {
            // Preserve all record metadata and tag names in the same transaction
            // before the gallery row and cascading tag relations are removed.
            let archived = tx.execute(
                "INSERT INTO quarantine_metadata (id, snapshot)
                 SELECT s.id, json_object(
                     'id', s.id, 'file_path', s.file_path, 'thumb_path', s.thumb_path,
                     'name', s.name, 'format', s.format, 'width', s.width,
                     'height', s.height, 'size_bytes', s.size_bytes,
                     'source', s.source, 'created_at', s.created_at,
                     'remote_id', s.remote_id, 'remote_slug', s.remote_slug,
                     'remote_url', s.remote_url, 'remote_expires_at', s.remote_expires_at,
                     'is_uploaded', s.is_uploaded,
                     'media_digest', (SELECT digest FROM media_integrity WHERE screenshot_id = s.id),
                     'tags', json((SELECT json_group_array(t.name)
                         FROM screenshot_tags st JOIN tags t ON t.id = st.tag_id
                         WHERE st.screenshot_id = s.id))
                 )
                 FROM screenshots s JOIN pending_deletions p ON p.id = s.id
                 WHERE s.id = ?1 AND p.committed = 0",
                params![id],
            )?;
            anyhow::ensure!(
                archived == 1,
                "Could not preserve gallery recovery metadata"
            );
        }
        let removed = tx.execute(
            "DELETE FROM screenshots WHERE id = ?1 AND EXISTS (
                SELECT 1 FROM pending_deletions p
                WHERE p.id = screenshots.id AND p.committed = 0
                  AND p.file_path = screenshots.file_path
                  AND p.thumb_path IS screenshots.thumb_path
                  AND p.file_identity IS NOT NULL
                  AND (p.thumb_path IS NULL OR p.thumb_identity IS NOT NULL)
                  AND NOT EXISTS (
                    SELECT 1 FROM screenshots other WHERE other.id <> p.id
                      AND (other.file_path IN (p.file_path, p.thumb_path, p.staged_file_path, p.staged_thumb_path)
                        OR other.thumb_path IN (p.file_path, p.thumb_path, p.staged_file_path, p.staged_thumb_path))
                  )
            )",
            params![id],
        )?;
        anyhow::ensure!(removed == 1, "No gallery entry to delete");
        let marked = tx.execute(
            "UPDATE pending_deletions SET committed = 1 WHERE id = ?1 AND committed = 0",
            params![id],
        )?;
        anyhow::ensure!(marked == 1, "Missing prepared gallery deletion");
        tx.execute(
            "UPDATE file_batch_journal SET status = 'succeeded'
             WHERE kind = 'delete' AND status IN ('running', 'uncertain')
               AND (operation_id, media_id) IN (
                   SELECT operation_id, media_id FROM file_batch_delete_links
                   WHERE media_id = ?1
               )",
            params![id],
        )?;
        tx.commit()?;
        Ok(())
    }

    #[cfg(target_os = "linux")]
    pub fn latest_quarantine(&self) -> anyhow::Result<Option<(String, String)>> {
        Ok(self
            .conn
            .query_row(
                "SELECT q.id, json_extract(q.snapshot, '$.name')
             FROM quarantine_metadata q JOIN pending_deletions p ON p.id = q.id
             WHERE p.committed = 1 ORDER BY q.rowid DESC LIMIT 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?)
    }

    /// Validate the complete archived row against the retained journal.
    #[cfg(target_os = "linux")]
    fn quarantine_snapshot(conn: &Connection, job: &PendingDeletion) -> anyhow::Result<String> {
        conn.query_row(
            "SELECT q.snapshot FROM quarantine_metadata q
             JOIN pending_deletions p ON p.id = q.id
             WHERE p.id = ?1 AND p.committed = 1
               AND p.file_path = ?2 AND p.thumb_path IS ?3
               AND p.staged_file_path = ?4 AND p.staged_thumb_path IS ?5
               AND p.file_identity IS ?6 AND p.thumb_identity IS ?7
               AND json_extract(q.snapshot, '$.id') = p.id
               AND json_extract(q.snapshot, '$.file_path') = p.file_path
               AND json_extract(q.snapshot, '$.thumb_path') IS p.thumb_path
               AND json_type(q.snapshot, '$.tags') = 'array'
               AND NOT EXISTS (
                 SELECT 1 FROM screenshots s WHERE s.id = p.id
                   OR s.file_path IN (p.file_path, p.thumb_path, p.staged_file_path, p.staged_thumb_path)
                   OR s.thumb_path IN (p.file_path, p.thumb_path, p.staged_file_path, p.staged_thumb_path)
               )",
            params![job.id, job.file_path, job.thumb_path, job.staged_file_path,
                job.staged_thumb_path, job.file_identity, job.thumb_identity],
            |row| row.get(0),
        ).optional()?.ok_or_else(|| anyhow::anyhow!("Quarantine metadata or destination conflicts"))
    }

    #[cfg(target_os = "linux")]
    pub fn validate_quarantine_restore(&self, job: &PendingDeletion) -> anyhow::Result<()> {
        Self::quarantine_snapshot(&self.conn, job)?;
        Ok(())
    }

    #[cfg(target_os = "linux")]
    pub fn commit_quarantine_restore(&mut self, job: &PendingDeletion) -> anyhow::Result<()> {
        let tx = self
            .conn
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let snapshot = Self::quarantine_snapshot(&tx, job)?;
        let inserted = tx.execute(
            "INSERT INTO screenshots
             (id, file_path, thumb_path, name, format, width, height, size_bytes,
              source, created_at, remote_id, remote_slug, remote_url, remote_expires_at, is_uploaded)
             SELECT json_extract(?1, '$.id'), json_extract(?1, '$.file_path'),
                    json_extract(?1, '$.thumb_path'), json_extract(?1, '$.name'),
                    json_extract(?1, '$.format'), json_extract(?1, '$.width'),
                    json_extract(?1, '$.height'), json_extract(?1, '$.size_bytes'),
                    json_extract(?1, '$.source'), json_extract(?1, '$.created_at'),
                    json_extract(?1, '$.remote_id'), json_extract(?1, '$.remote_slug'),
                    json_extract(?1, '$.remote_url'), json_extract(?1, '$.remote_expires_at'),
                    json_extract(?1, '$.is_uploaded')",
            params![snapshot],
        )?;
        anyhow::ensure!(inserted == 1, "Missing restored record");
        // Old quarantine snapshots lack this field; leave them unattested.
        tx.execute(
            "INSERT INTO media_integrity(screenshot_id, digest)
             SELECT ?1, json_extract(?2, '$.media_digest')
             WHERE json_extract(?2, '$.media_digest') IS NOT NULL",
            params![job.id, snapshot],
        )?;
        tx.execute(
            "INSERT INTO tags(name)
             SELECT DISTINCT value FROM json_each(?1, '$.tags')
             WHERE 1 ON CONFLICT(name) DO NOTHING",
            params![snapshot],
        )?;
        tx.execute(
            "INSERT INTO screenshot_tags(screenshot_id, tag_id)
             SELECT DISTINCT ?1, t.id FROM json_each(?2, '$.tags') j
             JOIN tags t ON t.name = j.value",
            params![job.id, snapshot],
        )?;
        anyhow::ensure!(
            tx.execute(
                "DELETE FROM quarantine_metadata WHERE id = ?1",
                params![job.id]
            )? == 1,
            "Missing quarantine metadata"
        );
        anyhow::ensure!(
            tx.execute(
                "DELETE FROM pending_deletions WHERE id = ?1 AND committed = 1",
                params![job.id]
            )? == 1,
            "Missing committed quarantine journal"
        );
        tx.commit()?;
        Ok(())
    }

    pub fn forget_delete(&self, id: &str) -> anyhow::Result<()> {
        let tx = rusqlite::Transaction::new_unchecked(
            &self.conn,
            rusqlite::TransactionBehavior::Immediate,
        )?;
        // An uncommitted deletion has been restored by the caller. Retain
        // conservative batch evidence and retire only the active association.
        tx.execute(
            "UPDATE file_batch_journal SET status = 'uncertain'
             WHERE kind = 'delete' AND status = 'running'
               AND (operation_id, media_id) IN (
                   SELECT l.operation_id, l.media_id FROM file_batch_delete_links l
                   JOIN pending_deletions p ON p.id = l.media_id
                   WHERE p.id = ?1 AND p.committed = 0
               )",
            params![id],
        )?;
        tx.execute("DELETE FROM pending_deletions WHERE id = ?1", params![id])?;
        tx.commit()?;
        Ok(())
    }

    pub fn pending_delete(&self, id: &str) -> anyhow::Result<Option<PendingDeletion>> {
        Ok(self
            .conn
            .query_row(
                "SELECT id, file_path, staged_file_path, thumb_path, staged_thumb_path, committed,
                        file_identity, thumb_identity
                 FROM pending_deletions WHERE id = ?1",
                params![id],
                Self::map_pending,
            )
            .optional()?)
    }

    pub fn pending_deletions(&self) -> anyhow::Result<Vec<PendingDeletion>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, file_path, staged_file_path, thumb_path, staged_thumb_path, committed,
                        file_identity, thumb_identity
             FROM pending_deletions ORDER BY id",
        )?;
        let rows = stmt.query_map([], Self::map_pending)?;
        let pending = rows.collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(pending)
    }

    fn map_pending(row: &rusqlite::Row) -> rusqlite::Result<PendingDeletion> {
        Ok(PendingDeletion {
            id: row.get(0)?,
            file_path: row.get(1)?,
            staged_file_path: row.get(2)?,
            thumb_path: row.get(3)?,
            staged_thumb_path: row.get(4)?,
            committed: row.get::<_, i32>(5)? != 0,
            file_identity: row.get(6)?,
            thumb_identity: row.get(7)?,
        })
    }

    // Test fixtures exercise the same transaction used by the live gallery.
    #[cfg(test)]
    fn add_tag(&self, screenshot_id: &str, tag: &str) -> anyhow::Result<()> {
        self.change_batch_tag(&[screenshot_id.to_owned()], tag, true)
    }

    /// Oznaka je dio postojeće trajne galerijske metapodatkovne transakcije.
    pub(crate) fn set_favorite(&self, id: &str, favorite: bool) -> anyhow::Result<()> {
        self.change_batch_tag(&[id.to_owned()], "snapvere:favorite", favorite)
    }

    /// Load tags for one page using one SQL query (avoids N+1 tag lookups).
    fn attach_tags(&self, items: &mut [Screenshot]) -> anyhow::Result<()> {
        if items.is_empty() {
            return Ok(());
        }
        let slots = vec!["?"; items.len()].join(", ");
        let sql = format!(
            "SELECT st.screenshot_id, t.name FROM screenshot_tags st
             JOIN tags t ON t.id = st.tag_id
             WHERE st.screenshot_id IN ({slots}) ORDER BY t.name"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let pairs = stmt.query_map(
            rusqlite::params_from_iter(items.iter().map(|s| s.id.as_str())),
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
        )?;
        let mut tags: HashMap<String, Vec<String>> = HashMap::new();
        for pair in pairs {
            let (id, name) = pair?;
            tags.entry(id).or_default().push(name);
        }
        for item in items {
            item.tags = tags.remove(&item.id).unwrap_or_default();
        }
        Ok(())
    }

    fn tags_for(&self, screenshot_id: &str) -> anyhow::Result<Vec<String>> {
        let mut stmt = self.conn.prepare(
            r#"SELECT t.name FROM tags t
               JOIN screenshot_tags st ON st.tag_id = t.id
               WHERE st.screenshot_id = ?1
               ORDER BY t.name"#,
        )?;
        let rows = stmt.query_map(params![screenshot_id], |row| row.get::<_, String>(0))?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    fn map_row(row: &rusqlite::Row) -> rusqlite::Result<Screenshot> {
        Ok(Screenshot {
            id: row.get(0)?,
            file_path: row.get(1)?,
            thumb_path: row.get(2)?,
            name: row.get(3)?,
            format: row.get(4)?,
            width: row.get(5)?,
            height: row.get(6)?,
            size_bytes: row.get::<_, i64>(7)? as u64,
            source: row.get(8)?,
            created_at: row.get(9)?,
            is_uploaded: row.get::<_, i32>(10)? != 0,
            tags: Vec::new(),
        })
    }
}

#[cfg(test)]
mod gallery_tests {
    use super::*;

    fn shot(id: &str, time: i64) -> Screenshot {
        Screenshot {
            id: id.into(),
            file_path: format!("/tmp/{id}.png"),
            thumb_path: None,
            name: format!("Snapvere {id}"),
            format: "png".into(),
            width: 4,
            height: 4,
            size_bytes: 64,
            source: "region".into(),
            created_at: time,
            is_uploaded: false,
            tags: Vec::new(),
        }
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn ocr_index_replaces_text_and_removes_deleted_media() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        db.insert(&shot("ocr-test", 1))?;
        let digest = "a".repeat(64);
        let first = crate::models::OcrResult {
            text: "private invoice".into(),
            mean_confidence: Some(95),
        };
        db.store_ocr("ocr-test", &digest, "eng", &first)?;
        assert_eq!(db.gallery_page("invoice", "all", 10, 0)?.len(), 1);
        assert_eq!(db.read_ocr("ocr-test", &digest)?, Some(first));
        let next = crate::models::OcrResult {
            text: "novi dokument".into(),
            mean_confidence: Some(87),
        };
        db.store_ocr("ocr-test", &digest, "hrv", &next)?;
        assert_eq!(db.read_ocr("ocr-test", &digest)?, Some(next));
        assert!(db.gallery_page("invoice", "all", 10, 0)?.is_empty());
        assert_eq!(db.gallery_page("dokument", "all", 10, 0)?.len(), 1);
        db.conn
            .execute("DELETE FROM screenshots WHERE id=?1", params!["ocr-test"])?;
        assert!(db.read_ocr("ocr-test", &digest)?.is_none());
        assert!(db.gallery_page("dokument", "all", 10, 0)?.is_empty());
        Ok(())
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn ocr_confidence_migration_preserves_legacy_index() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        db.insert(&shot("legacy-ocr", 1))?;
        let digest = "a".repeat(64);
        db.conn
            .execute_batch("ALTER TABLE media_ocr DROP COLUMN mean_confidence;")?;
        db.conn.execute(
            "INSERT INTO media_ocr(screenshot_id,source_digest,language,engine,text)
             VALUES ('legacy-ocr',?1,'eng','tesseract-5','legacy invoice')",
            params![digest],
        )?;
        ocr::ensure(&db.conn)?;
        ocr::ensure(&db.conn)?;
        assert_eq!(
            db.read_ocr("legacy-ocr", &digest)?,
            Some(crate::models::OcrResult {
                text: "legacy invoice".into(),
                mean_confidence: None,
            })
        );
        assert_eq!(db.gallery_page("invoice", "all", 10, 0)?.len(), 1);
        Ok(())
    }

    #[test]
    fn snapshot_preserves_production_gallery_schema_and_committed_wal() -> anyhow::Result<()> {
        let workspace = tempfile::tempdir()?;
        let path = workspace.path().join("gallery.sqlite");
        let db = Db::open(&path)?;
        db.conn.pragma_update(None, "wal_autocheckpoint", 0)?;
        let media = shot("snapshot-original", 123);
        db.begin_media_intent(&media, &"a".repeat(64))?;
        db.finish_media_intent(&media)?;
        db.add_tag(&media.id, "Private")?;
        db.set_favorite(&media.id, true)?;
        let collection = db.create_manual_collection("Preserved collection")?;
        db.change_manual_members(&collection.id, std::slice::from_ref(&media.id), true)?;
        db.save_smart_collection(&crate::models::SmartCollection {
            name: "Saved search".into(),
            query: "Private".into(),
            filter: "favorites".into(),
        })?;
        let template = db.media_name_template()?;
        let pending = shot("snapshot-pending", 124);
        db.begin_media_intent(&pending, &"b".repeat(64))?;
        db.begin_recording("pending-session", &pending.file_path)?;
        let revision = db.gallery_revision()?;
        let snapshot = tempfile::NamedTempFile::new_in(workspace.path())?;
        let target = snapshot.path().to_str().unwrap();
        db.conn.execute("VACUUM INTO ?1", params![target])?;
        snapshot.as_file().sync_all()?;
        // Never open a backup through Db::open: startup recovery would
        // follow its live media paths and mutate the source environment.
        let copy = Connection::open_with_flags(
            snapshot.path(),
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )?;
        let version: i64 = copy.query_row("PRAGMA user_version", [], |row| row.get(0))?;
        assert_eq!(version, 12);
        let integrity: String = copy.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
        assert_eq!(integrity, "ok");
        let violations: i64 =
            copy.query_row("SELECT count(*) FROM pragma_foreign_key_check", [], |row| {
                row.get(0)
            })?;
        assert_eq!(violations, 0);
        let saved = Db { conn: copy };
        assert_eq!(saved.gallery_revision()?, revision);
        let item = saved.get(&media.id)?.unwrap();
        assert!(item.tags.contains(&"Private".to_owned()));
        assert!(item.tags.contains(&"snapvere:favorite".to_owned()));
        assert_eq!(saved.gallery_page("Private", "favorites", 10, 0)?.len(), 1);
        assert_eq!(saved.list_manual_collections()?[0].count, 1);
        let saved_searches: i64 = saved.conn.query_row(
            "SELECT count(*) FROM smart_collections WHERE name = 'Saved search'",
            [],
            |row| row.get(0),
        )?;
        assert_eq!(saved_searches, 1);
        assert_eq!(saved.media_name_template()?, template);
        assert!(saved.pending_media_by_id(&pending.id)?.is_some());
        let lifecycle: i64 = saved.conn.query_row(
            "SELECT count(*) FROM recording_lifecycle WHERE phase = 'recording'",
            [],
            |row| row.get(0),
        )?;
        assert_eq!(lifecycle, 1);
        db.add_tag(&media.id, "After snapshot")?;
        assert!(!saved
            .get(&media.id)?
            .unwrap()
            .tags
            .contains(&"After snapshot".into()));
        assert!(db
            .get(&media.id)?
            .unwrap()
            .tags
            .contains(&"After snapshot".into()));
        Ok(())
    }

    #[test]
    fn cross_volume_copy_commits_original_identity_and_retains_recovery_source(
    ) -> anyhow::Result<()> {
        let root = tempfile::tempdir()?;
        #[cfg(target_os = "linux")]
        let target = tempfile::tempdir_in("/dev/shm").or_else(|_| tempfile::tempdir())?;
        #[cfg(windows)]
        let target = tempfile::tempdir()?;
        let source_root = root.path().canonicalize()?;
        let target_root = target.path().canonicalize()?;
        let path = source_root.join("original.png");
        let bytes = vec![7_u8; 300_000];
        std::fs::write(&path, &bytes)?;
        let db_path = source_root.join("gallery.sqlite");
        let db = Db::open(&db_path)?;
        let mut item = shot("cross", 123);
        item.file_path = path.to_str().unwrap().to_owned();
        item.size_bytes = bytes.len() as u64;
        db.insert(&item)?;
        let (file, digest) = crate::media_journal::digest_file(&path, item.size_bytes)
            .map_err(anyhow::Error::msg)?;
        let identity = crate::pinned_directory::file_identity(&file).map_err(anyhow::Error::msg)?;
        drop(file);
        let destination = target_root.join("original.png");
        let job = crate::media_journal::RenameIntent {
            id: item.id.clone(),
            source: item.file_path.clone(),
            destination: destination.to_str().unwrap().to_owned(),
            name: item.name.clone(),
            digest,
            identity,
        };
        crate::media_journal::cross_volume::start(&db, &job, item.size_bytes, None)?;
        assert!(!path.exists());
        assert_eq!(std::fs::read(&destination)?, bytes);
        assert_eq!(db.get("cross")?.unwrap().file_path, job.destination);
        assert!(!db.has_pending_rename("cross")?);
        let backup: String = db.conn.query_row(
            "SELECT recovery_path FROM retained_cross_volume_sources WHERE media_id='cross'",
            [],
            |row| row.get(0),
        )?;
        assert_eq!(std::fs::read(backup)?, bytes);
        drop(db);
        assert_eq!(
            Db::open(&db_path)?.get("cross")?.unwrap().file_path,
            job.destination
        );
        Ok(())
    }

    #[test]
    fn cross_volume_reopen_recovers_complete_stage_and_preserves_partial_stage(
    ) -> anyhow::Result<()> {
        for complete in [true, false] {
            let root = tempfile::tempdir()?;
            let target = tempfile::tempdir()?;
            let source_root = root.path().canonicalize()?;
            let target_root = target.path().canonicalize()?;
            let path = source_root.join("original.png");
            let destination = target_root.join("original.png");
            let bytes = vec![19_u8; 100_000];
            std::fs::write(&path, &bytes)?;
            let db_path = source_root.join("gallery.sqlite");
            let db = Db::open(&db_path)?;
            let mut item = shot(&uuid::Uuid::new_v4().to_string(), 123);
            item.file_path = path.to_str().unwrap().to_owned();
            item.size_bytes = bytes.len() as u64;
            db.insert(&item)?;
            let (file, digest) = crate::media_journal::digest_file(&path, item.size_bytes)
                .map_err(anyhow::Error::msg)?;
            let identity =
                crate::pinned_directory::file_identity(&file).map_err(anyhow::Error::msg)?;
            drop(file);
            let job = crate::media_journal::RenameIntent {
                id: item.id.clone(),
                source: item.file_path.clone(),
                destination: destination.to_str().unwrap().to_owned(),
                name: item.name.clone(),
                digest,
                identity,
            };
            let token = uuid::Uuid::new_v4().to_string();
            let operation = uuid::Uuid::new_v4().to_string();
            db.begin_file_batch(&operation, "move", std::slice::from_ref(&item.id))?;
            db.start_file_batch_item(&operation, &item.id)?;
            db.begin_cross_move(&job, &token, Some(&operation))?;
            let stage = target_root.join(format!(".snapvere-move-{token}.pending"));
            let staged = if complete { &bytes[..] } else { &bytes[..32] };
            std::fs::write(&stage, staged)?;
            drop(db);
            let db = Db::open(&db_path)?;
            let (status, recorded): (String, String) = db.conn.query_row(
                "SELECT j.status, r.destination FROM file_batch_journal j
                 JOIN file_batch_move_results r USING (operation_id, media_id)
                 WHERE j.operation_id = ?1",
                params![operation],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?;
            assert_eq!(recorded, job.destination);
            assert_eq!(status, if complete { "succeeded" } else { "running" });
            if complete {
                assert!(!db.has_pending_rename(&item.id)?);
                assert!(!path.exists());
                assert!(!stage.exists());
                assert_eq!(std::fs::read(&destination)?, bytes);
                assert_eq!(db.get(&item.id)?.unwrap().file_path, job.destination);
                let (_, recovery, _, _) = db.retained_move_source(&token)?;
                assert_eq!(std::fs::read(recovery)?, bytes);
            } else {
                assert!(db.has_pending_rename(&item.id)?);
                assert_eq!(std::fs::read(&path)?, bytes);
                assert_eq!(std::fs::read(&stage)?, staged);
                assert!(!destination.exists());
                assert_eq!(db.get(&item.id)?.unwrap().file_path, job.source);
            }
        }
        Ok(())
    }

    #[test]
    fn batch_move_recovery_distinguishes_committed_and_untouched_intents() -> anyhow::Result<()> {
        for moved in [true, false] {
            let folder = tempfile::tempdir()?;
            let root = folder.path().canonicalize()?;
            let destination_dir = root.join("destination");
            std::fs::create_dir(&destination_dir)?;
            let source = root.join("capture.png");
            let destination = destination_dir.join("capture.png");
            let bytes = b"batch relocation fixture";
            std::fs::write(&source, bytes)?;
            let path = root.join("gallery.sqlite");
            let db = Db::open(&path)?;
            let mut item = shot(&uuid::Uuid::new_v4().to_string(), 100);
            item.file_path = source.to_string_lossy().into_owned();
            item.size_bytes = bytes.len() as u64;
            db.insert(&item)?;
            let (file, digest) = crate::media_journal::digest_file(&source, item.size_bytes)
                .map_err(anyhow::Error::msg)?;
            let identity =
                crate::pinned_directory::file_identity(&file).map_err(anyhow::Error::msg)?;
            drop(file);
            let job = crate::media_journal::RenameIntent {
                id: item.id.clone(),
                source: item.file_path.clone(),
                destination: destination.to_string_lossy().into_owned(),
                name: item.name.clone(),
                digest,
                identity,
            };
            let operation = uuid::Uuid::new_v4().to_string();
            db.begin_file_batch(&operation, "move", std::slice::from_ref(&item.id))?;
            assert!(db.begin_rename(&job, Some(&operation)).is_err());
            assert!(!db.has_pending_rename(&item.id)?);
            db.start_file_batch_item(&operation, &item.id)?;
            db.begin_rename(&job, Some(&operation))?;
            if moved {
                crate::gallery_delete::relocate_verified(
                    &source,
                    &destination,
                    &job.digest,
                    &job.identity,
                )?;
            }
            drop(db);
            let db = Db::open(&path)?;
            assert!(!db.has_pending_rename(&item.id)?);
            let (status, recorded): (String, String) = db.conn.query_row(
                "SELECT j.status, r.destination FROM file_batch_journal j
                 JOIN file_batch_move_results r USING (operation_id, media_id)
                 WHERE j.operation_id = ?1",
                params![operation],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?;
            assert_eq!(recorded, job.destination);
            assert_eq!(status, if moved { "succeeded" } else { "uncertain" });
            let expected = if moved { &destination } else { &source };
            assert_eq!(std::fs::read(expected)?, bytes);
            assert_eq!(
                db.get(&item.id)?.unwrap().file_path,
                expected.to_string_lossy()
            );
            assert_eq!(
                db.finish_file_batch_item(&operation, &item.id, false)?,
                moved
            );
            if !moved {
                crate::media_journal::move_media(&db, &item.id, &destination_dir)?;
                let status: String = db.conn.query_row(
                    "SELECT status FROM file_batch_journal WHERE operation_id = ?1",
                    params![operation],
                    |row| row.get(0),
                )?;
                assert_eq!(status, "uncertain");
            }
        }
        Ok(())
    }

    #[test]
    fn naming_template_survives_reopen_without_resetting_sequence() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let path = folder.path().join("gallery.sqlite");
        {
            let db = Db::open(&path)?;
            assert_eq!(db.reserve_media_name()?, "Snapvere_1");
            db.set_media_name_template("Work_{seq}")?;
            assert_eq!(db.reserve_media_name()?, "Work_2");
            assert!(db.set_media_name_template("../{seq}").is_err());
        }
        let db = Db::open(&path)?;
        assert_eq!(db.media_name_template()?, "Work_{seq}");
        assert_eq!(db.reserve_media_name()?, "Work_3");
        db.set_media_name_template("Snapvere_{seq}")?;
        assert_eq!(db.reserve_media_name()?, "Snapvere_4");
        Ok(())
    }

    #[test]
    fn library_index_pages_and_observed_digests_are_not_attestations() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        for i in 0..70 {
            db.insert(&shot(&format!("item-{i:03}"), i))?;
        }
        let revision = db.gallery_revision()?;
        let total = db.index_total()?;
        let first = db.index_page("")?;
        assert_eq!((total, first.len()), (70, 32));
        let second = db.index_page(&first.last().unwrap().id)?;
        assert_eq!(second.len(), 32);
        let last = db.index_page(&second.last().unwrap().id)?;
        assert_eq!(last.len(), 6);
        let ids: std::collections::HashSet<_> = first
            .iter()
            .chain(&second)
            .chain(&last)
            .map(|item| &item.id)
            .collect();
        assert_eq!(ids.len(), 70);
        assert!(db.index_page(&last.last().unwrap().id)?.is_empty());
        let digest = "a".repeat(64);
        db.store_observed_digest("item-000", &digest)?;
        assert_eq!(db.gallery_revision()?, revision);
        let attested: i64 = db.conn.query_row(
            "SELECT count(*) FROM media_integrity WHERE screenshot_id = 'item-000'",
            [],
            |row| row.get(0),
        )?;
        assert_eq!(attested, 0);
        let actual: String = db.conn.query_row(
            "SELECT digest FROM observed_media_digests WHERE media_id = 'item-000'",
            [],
            |row| row.get(0),
        )?;
        assert_eq!(actual, digest);
        db.store_observed_digest("item-001", &digest)?;
        assert_eq!(db.observed_duplicate_groups()?, (1, 2));
        db.forget_observation("item-001")?;
        assert_eq!(db.observed_duplicate_groups()?, (0, 0));
        db.conn
            .execute("DELETE FROM screenshots WHERE id = 'item-000'", [])?;
        let count: i64 =
            db.conn
                .query_row("SELECT count(*) FROM observed_media_digests", [], |row| {
                    row.get(0)
                })?;
        assert_eq!(count, 0);
        Ok(())
    }

    #[test]
    fn visual_index_reopens_and_never_reuses_a_different_digest() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let path = folder.path().join("gallery.sqlite");
        let digest = "a".repeat(64);
        let pixels = vec![42_u8; 768];
        {
            let db = Db::open(&path)?;
            db.insert(&shot("a", 100))?;
            db.store_visual_fingerprint("a", &digest, 1.5, &pixels)?;
            assert!(db
                .cached_visual_fingerprint("a", &"b".repeat(64))?
                .is_none());
            assert!(db
                .store_visual_fingerprint("a", &digest, 0.0, &pixels)
                .is_err());
        }
        let db = Db::open(&path)?;
        assert_eq!(
            db.cached_visual_fingerprint("a", &digest)?,
            Some((1.5, pixels))
        );
        db.conn
            .execute("DELETE FROM screenshots WHERE id = 'a'", [])?;
        assert!(db.cached_visual_fingerprint("a", &digest)?.is_none());
        Ok(())
    }

    #[test]
    fn exact_duplicate_candidates_are_bounded_and_include_legacy() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        let selected = shot("selected", 100);
        db.insert(&selected)?;
        for i in 0..40 {
            db.insert(&shot(&format!("candidate-{i:02}"), i))?;
        }
        let mut different = shot("different", 1);
        different.size_bytes = 99;
        db.insert(&different)?;
        let digest = "a".repeat(64);
        db.conn.execute(
            "INSERT INTO media_integrity(screenshot_id, digest) VALUES ('candidate-39', ?1)",
            params![digest],
        )?;
        let (count, items) =
            db.duplicate_candidates(&selected.id, selected.size_bytes, &digest, 0)?;
        assert_eq!(count, 40);
        assert_eq!(items.len(), 32);
        assert_eq!(items[0].id, "candidate-39");
        assert!(items.iter().all(|item| item.id != selected.id));
        let (_, rest) = db.duplicate_candidates(&selected.id, selected.size_bytes, &digest, 32)?;
        assert_eq!(rest.len(), 8);
        assert!(rest
            .iter()
            .all(|item| !items.iter().any(|first| first.id == item.id)));
        let (_, first_visual) = db.visual_candidates(&selected.id, 0)?;
        let (_, rest_visual) = db.visual_candidates(&selected.id, 32)?;
        assert!(rest_visual
            .iter()
            .all(|item| !first_visual.iter().any(|first| first.id == item.id)));
        Ok(())
    }

    #[test]
    fn manual_collection_membership_survives_reopen_and_media_recovery() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let path = folder.path().join("gallery.sqlite");
        let id;
        {
            let db = Db::open(&path)?;
            db.insert(&shot("a", 100))?;
            db.insert(&shot("b", 200))?;
            db.insert(&shot("c", 300))?;
            let entry = db.create_manual_collection("Project")?;
            id = entry.id;
            let members = vec!["a".to_owned(), "b".to_owned()];
            db.change_manual_members(&id, &members, true)?;
            assert!(db
                .change_manual_members(&id, &["c".into(), "missing".into()], true)
                .is_err());
            let category = format!("collection:{id}");
            assert_eq!(db.gallery_page("", &category, 10, 0)?.len(), 2);
            db.conn
                .execute("DELETE FROM screenshots WHERE id = 'a'", [])?;
            assert_eq!(db.gallery_page("", &category, 10, 0)?.len(), 1);
        }
        let db = Db::open(&path)?;
        db.insert(&shot("a", 100))?;
        let category = format!("collection:{id}");
        let first = db.gallery_page_sorted("", &category, 1, 0, None, "newest")?;
        assert_eq!(first[0].id, "b");
        let rest = db.gallery_page_sorted("", &category, 10, 0, Some((200, "b")), "newest")?;
        assert_eq!(rest.len(), 1);
        assert_eq!(rest[0].id, "a");
        db.change_manual_members(&id, &["a".into()], false)?;
        assert_eq!(db.list_manual_collections()?[0].count, 1);
        db.remove_manual_collection(&id)?;
        assert!(db.get("a")?.is_some());
        assert!(db.get("b")?.is_some());
        assert!(db.list_manual_collections()?.is_empty());
        Ok(())
    }

    #[test]
    fn batch_metadata_is_atomic_and_idempotent() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        db.insert(&shot("a", 100))?;
        db.insert(&shot("b", 200))?;
        let ids = vec!["a".to_owned(), "b".to_owned()];
        let invalid = vec!["a".to_owned(), "missing".to_owned()];
        assert!(db.change_batch_tag(&invalid, "work", true).is_err());
        assert!(db.get("a")?.unwrap().tags.is_empty());
        db.change_batch_tag(&ids, "work", true)?;
        db.change_batch_tag(&ids, "work", true)?;
        assert_eq!(db.get("a")?.unwrap().tags, vec!["work"]);
        assert_eq!(db.get("b")?.unwrap().tags, vec!["work"]);
        assert!(db.change_batch_tag(&invalid, "work", false).is_err());
        assert_eq!(db.get("a")?.unwrap().tags, vec!["work"]);
        let duplicate = vec!["a".to_owned(), "a".to_owned()];
        assert!(db.change_batch_tag(&duplicate, "work", false).is_err());
        db.change_batch_tag(&ids, "work", false)?;
        assert!(db.get("a")?.unwrap().tags.is_empty());
        assert!(db.get("b")?.unwrap().tags.is_empty());
        db.change_batch_tag(&ids, "snapvere:favorite", true)?;
        assert_eq!(db.gallery_page("", "favorites", 10, 0)?.len(), 2);
        Ok(())
    }

    #[test]
    fn batch_metadata_respects_journal_ownership_and_writer_contention() -> anyhow::Result<()> {
        let directory = tempfile::tempdir()?;
        let path = directory.path().join("gallery.sqlite");
        let db = Db::open(&path)?;
        db.conn.busy_timeout(Duration::ZERO)?;
        db.insert(&shot("a", 100))?;
        db.insert(&shot("b", 200))?;
        let ids = vec!["a".to_owned(), "b".to_owned()];
        db.change_batch_tag(&ids, "work", true)?;

        let other = Connection::open(&path)?;
        other.execute_batch("BEGIN IMMEDIATE")?;
        assert!(db.change_batch_tag(&ids, "work", false).is_err());
        assert_eq!(db.get("a")?.unwrap().tags, vec!["work"]);
        other.execute_batch("ROLLBACK")?;

        db.conn.execute(
            "INSERT INTO pending_deletions(id, file_path, staged_file_path)
             SELECT id, file_path, 'staged-b' FROM screenshots WHERE id = 'b'",
            [],
        )?;
        let revision = db.gallery_revision()?;
        assert!(db.change_batch_tag(&ids, "new", true).is_err());
        assert!(db.change_batch_tag(&ids, "work", false).is_err());
        assert_eq!(db.gallery_revision()?, revision);
        assert_eq!(db.get("a")?.unwrap().tags, vec!["work"]);
        assert_eq!(db.get("b")?.unwrap().tags, vec!["work"]);
        db.conn
            .execute("DELETE FROM pending_deletions WHERE id = 'b'", [])?;
        db.conn.execute(
            "INSERT INTO pending_renames(id, source, destination, name, digest, identity)
             SELECT id, file_path, 'renamed-b', 'renamed', ?1, 'fixture'
             FROM screenshots WHERE id = 'b'",
            params!["a".repeat(64)],
        )?;
        let revision = db.gallery_revision()?;
        assert!(db.change_batch_tag(&ids, "new", true).is_err());
        assert!(db.change_batch_tag(&ids, "work", false).is_err());
        assert_eq!(db.gallery_revision()?, revision);
        assert_eq!(db.get("a")?.unwrap().tags, vec!["work"]);
        assert_eq!(db.get("b")?.unwrap().tags, vec!["work"]);
        let count: i64 =
            db.conn
                .query_row("SELECT count(*) FROM tags WHERE name = 'new'", [], |row| {
                    row.get(0)
                })?;
        assert_eq!(count, 0);
        db.conn
            .execute("DELETE FROM pending_renames WHERE id = 'b'", [])?;
        db.change_batch_tag(&ids, "work", false)?;
        assert!(db.get("a")?.unwrap().tags.is_empty());
        assert!(db.get("b")?.unwrap().tags.is_empty());
        Ok(())
    }

    #[test]
    fn gallery_revision_tracks_commits_and_ignores_rollbacks() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        let initial = db.gallery_revision()?;
        db.insert(&shot("first", 100))?;
        let committed = db.gallery_revision()?;
        assert!(committed > initial);
        assert!(db.insert(&shot("first", 100)).is_err());
        assert_eq!(db.gallery_revision()?, committed);
        db.conn.execute_batch("BEGIN IMMEDIATE")?;
        db.insert(&shot("rolled-back", 200))?;
        assert!(db.gallery_revision()? > committed);
        db.conn.execute_batch("ROLLBACK")?;
        assert_eq!(db.gallery_revision()?, committed);
        assert!(db.get("rolled-back")?.is_none());
        db.add_tag("first", "test")?;
        let tagged = db.gallery_revision()?;
        assert!(tagged > committed);
        db.add_tag("first", "test")?;
        assert_eq!(db.gallery_revision()?, tagged);
        db.conn
            .execute("DELETE FROM screenshots WHERE id = 'first'", [])?;
        assert!(db.gallery_revision()? > tagged);
        Ok(())
    }

    #[test]
    fn gallery_revision_survives_database_reopen() -> anyhow::Result<()> {
        let folder =
            std::env::temp_dir().join(format!("snapvere-revision-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&folder)?;
        let path = folder.join("gallery.sqlite");
        let revision = {
            let db = Db::open(&path)?;
            db.insert(&shot("persisted", 100))?;
            db.gallery_revision()?
        };
        {
            let db = Db::open(&path)?;
            assert_eq!(db.gallery_revision()?, revision);
            assert!(db.get("persisted")?.is_some());
        }
        std::fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn conflicting_media_format_never_retires_recovery_intent() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        let media = shot("format-conflict", 100);
        let digest = "a".repeat(64);
        db.begin_media_intent(&media, &digest)?;
        let mut wrong = media.clone();
        wrong.format = "mp4".into();
        assert!(db.finish_media_intent(&wrong).is_err());
        assert!(db.get(&media.id)?.is_none());
        assert!(db.pending_media_by_id(&media.id)?.is_some());
        db.finish_media_intent(&media)?;
        assert!(db.finish_media_intent(&wrong).is_err());
        assert_eq!(db.get(&media.id)?.unwrap().format, "png");
        db.begin_media_intent(&wrong, &digest)?;
        assert!(db.finish_media_intent(&media).is_err());
        assert!(db.pending_media_by_id(&media.id)?.is_some());
        Ok(())
    }

    #[test]
    fn media_intent_commit_is_idempotent_and_retires_journal() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        let media = shot("journal-media", 100);
        db.begin_media_intent(&media, &"a".repeat(64))?;
        db.begin_media_intent(&media, &"a".repeat(64))?;
        assert!(db.begin_media_intent(&media, &"b".repeat(64)).is_err());
        assert_eq!(db.pending_media_after("")?.len(), 1);
        assert!(db.get(&media.id)?.is_none());
        db.finish_media_intent(&media)?;
        let revision = db.gallery_revision()?;
        db.finish_media_intent(&media)?;
        assert_eq!(db.gallery_revision()?, revision);
        assert!(db.pending_media_after("")?.is_empty());
        db.check_media_digest(&media.id, &"a".repeat(64))?;
        assert!(db.check_media_digest(&media.id, &"b".repeat(64)).is_err());
        assert_eq!(db.gallery_page("", "all", 10, 0)?.len(), 1);
        let mut conflict = media.clone();
        conflict.id = "different-id".into();
        db.begin_media_intent(&conflict, &"a".repeat(64))?;
        assert!(db.finish_media_intent(&conflict).is_err());
        assert_eq!(db.pending_media_after("")?.len(), 1);
        Ok(())
    }

    #[test]
    fn journal_recovery_reopens_verified_file_and_retains_changed_file() -> anyhow::Result<()> {
        let folder = std::env::temp_dir().join(format!("snapvere-media-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&folder)?;
        let folder = folder.canonicalize()?;
        let path = folder.join("gallery.sqlite");
        let mut good = shot(&uuid::Uuid::new_v4().to_string(), 100);
        let mut changed = shot(&uuid::Uuid::new_v4().to_string(), 200);
        let good_path = folder.join("good.png");
        let changed_path = folder.join("changed.png");
        let image = image::RgbaImage::from_pixel(2, 2, image::Rgba([1, 2, 3, 255]));
        image.save(&good_path)?;
        let bytes = std::fs::read(&good_path)?;
        std::fs::write(&changed_path, vec![0; bytes.len()])?;
        good.file_path = good_path.to_string_lossy().into_owned();
        changed.file_path = changed_path.to_string_lossy().into_owned();
        good.size_bytes = bytes.len() as u64;
        changed.size_bytes = good.size_bytes;
        let digest = crate::media_journal::digest_bytes(&bytes);
        {
            let db = Db::open(&path)?;
            db.begin_media_intent(&good, &digest)?;
            db.begin_media_intent(&changed, &digest)?;
        }
        {
            let db = Db::open(&path)?;
            assert!(db.get(&good.id)?.is_some());
            db.check_media_digest(&good.id, &digest)?;
            assert!(db.check_media_digest(&good.id, &"0".repeat(64)).is_err());
            assert!(db.get(&changed.id)?.is_none());
            assert_eq!(db.pending_media_after("")?.len(), 1);
            assert!(changed_path.exists());
        }
        std::fs::remove_dir_all(folder)?;
        Ok(())
    }

    #[test]
    fn recording_lifecycle_retires_with_verified_registration() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        let media = shot("recording", 100);
        let digest = "a".repeat(64);
        assert!(db.finalize_recording(&media, &digest).is_err());
        assert!(db.pending_media_after("")?.is_empty());
        db.begin_recording("session", &media.file_path)?;
        db.finalize_recording(&media, &digest)?;
        db.finalize_recording(&media, &digest)?;
        db.finish_media_intent(&media)?;
        let count: i64 =
            db.conn
                .query_row("SELECT COUNT(*) FROM recording_lifecycle", [], |row| {
                    row.get(0)
                })?;
        assert_eq!(count, 0);
        assert!(db.pending_media_after("")?.is_empty());
        assert!(db.get(&media.id)?.is_some());
        Ok(())
    }

    #[cfg(any(target_os = "linux", windows))]
    #[test]
    fn batch_duplicate_recovery_commits_linked_result_without_replay() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let root = folder.path().canonicalize()?;
        let path = root.join("gallery.sqlite");
        let operation = uuid::Uuid::new_v4().to_string();
        let source = uuid::Uuid::new_v4().to_string();
        let result = uuid::Uuid::new_v4().to_string();
        let mut media = shot(&result, 100);
        media.file_path = root.join("duplicate.png").to_string_lossy().into_owned();
        let bytes = b"staged duplicate regression fixture";
        media.size_bytes = bytes.len() as u64;
        let digest = crate::media_journal::digest_bytes(bytes);
        let staged =
            crate::media_journal::capture_write_path(&media).map_err(anyhow::Error::msg)?;
        {
            let db = Db::open(&path)?;
            db.begin_file_batch(&operation, "duplicate", std::slice::from_ref(&source))?;
            db.start_file_batch_item(&operation, &source)?;
            db.begin_batch_duplicate_intent(&operation, &source, &media, &digest)?;
            let mut other = media.clone();
            other.id = uuid::Uuid::new_v4().to_string();
            assert!(db
                .begin_batch_duplicate_intent(&operation, &source, &other, &digest)
                .is_err());
            assert!(db.pending_media_by_id(&other.id)?.is_none());
            std::fs::write(&staged, bytes)?;
            db.finish_file_batch_item(&operation, &source, false)?;
        }
        for _ in 0..2 {
            let db = Db::open(&path)?;
            assert_eq!(std::fs::read(&media.file_path)?, bytes);
            assert!(db.get(&result)?.is_some());
            assert!(db.pending_media_by_id(&result)?.is_none());
            let (status, linked): (String, String) = db.conn.query_row(
                "SELECT j.status, r.result_id FROM file_batch_journal j
                 JOIN file_batch_duplicate_results r USING (operation_id, media_id)
                 WHERE j.operation_id = ?1 AND j.media_id = ?2",
                params![operation, source],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?;
            assert_eq!(status, "succeeded");
            assert_eq!(linked, result);
            db.finish_file_batch_item(&operation, &source, true)?;
            assert!(db.start_file_batch_item(&operation, &source).is_err());
            assert!(!staged.exists());
        }
        Ok(())
    }

    #[test]
    fn recovery_publishes_verified_staged_capture() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let root = folder.path().canonicalize()?;
        let path = root.join("gallery.sqlite");
        let mut media = shot(&uuid::Uuid::new_v4().to_string(), 100);
        media.file_path = root.join("capture.png").to_string_lossy().into_owned();
        let bytes = b"staged capture regression fixture";
        media.size_bytes = bytes.len() as u64;
        let digest = crate::media_journal::digest_bytes(bytes);
        let staged =
            crate::media_journal::capture_write_path(&media).map_err(anyhow::Error::msg)?;
        {
            let db = Db::open(&path)?;
            db.begin_media_intent(&media, &digest)?;
            std::fs::write(&staged, bytes)?;
        }
        {
            let db = Db::open(&path)?;
            assert!(db.get(&media.id)?.is_some());
            assert!(db.pending_media_after("")?.is_empty());
            assert_eq!(std::fs::read(&media.file_path)?, bytes);
            assert!(!staged.exists());
        }
        Ok(())
    }

    #[cfg(any(target_os = "linux", windows))]
    #[test]
    fn recovery_retains_stage_when_journal_size_is_wrong() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let root = folder.path().canonicalize()?;
        let path = root.join("gallery.sqlite");
        let mut media = shot(&uuid::Uuid::new_v4().to_string(), 100);
        media.file_path = root.join("capture.png").to_string_lossy().into_owned();
        let image = image::RgbaImage::from_pixel(2, 2, image::Rgba([1, 2, 3, 255]));
        let bytes = crate::capture::encode_png_fast(&image)?;
        let digest = crate::media_journal::digest_bytes(&bytes);
        media.size_bytes = bytes.len() as u64 + 1;
        let staged =
            crate::media_journal::capture_write_path(&media).map_err(anyhow::Error::msg)?;
        {
            let db = Db::open(&path)?;
            db.begin_media_intent(&media, &digest)?;
            std::fs::write(&staged, &bytes)?;
        }
        let db = Db::open(&path)?;
        assert!(db.get(&media.id)?.is_none());
        assert!(db.pending_media_by_id(&media.id)?.is_some());
        assert!(!Path::new(&media.file_path).exists());
        assert_eq!(std::fs::read(&staged)?, bytes);
        Ok(())
    }

    #[cfg(any(target_os = "linux", windows))]
    #[test]
    fn recovery_retains_stage_when_destination_has_another_owner() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let root = folder.path().canonicalize()?;
        let path = root.join("gallery.sqlite");
        let mut media = shot(&uuid::Uuid::new_v4().to_string(), 100);
        media.file_path = root.join("capture.png").to_string_lossy().into_owned();
        let image = image::RgbaImage::from_pixel(2, 2, image::Rgba([1, 2, 3, 255]));
        let bytes = crate::capture::encode_png_fast(&image)?;
        let digest = crate::media_journal::digest_bytes(&bytes);
        media.size_bytes = bytes.len() as u64;
        let staged =
            crate::media_journal::capture_write_path(&media).map_err(anyhow::Error::msg)?;
        let mut owner = media.clone();
        owner.id = uuid::Uuid::new_v4().to_string();
        {
            let db = Db::open(&path)?;
            db.insert(&owner)?;
            db.begin_media_intent(&media, &digest)?;
            std::fs::write(&staged, &bytes)?;
        }
        let db = Db::open(&path)?;
        assert!(db.get(&media.id)?.is_none());
        assert!(db.get(&owner.id)?.is_some());
        assert!(db.pending_media_by_id(&media.id)?.is_some());
        assert!(!Path::new(&media.file_path).exists());
        assert_eq!(std::fs::read(&staged)?, bytes);
        Ok(())
    }

    #[cfg(any(target_os = "linux", windows))]
    #[test]
    fn recovery_publishes_finalized_recording_without_overwriting() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let root = folder.path().canonicalize()?;
        let database = root.join("gallery.sqlite");
        let id = uuid::Uuid::new_v4().to_string();
        let final_path = root.join(format!("Snapvere recording - {id}.gif"));
        let mut media = shot(&id, 100);
        media.file_path = final_path.to_string_lossy().into_owned();
        media.source = "recording".into();
        media.format = "gif".into();
        let bytes = b"finalized recording regression fixture";
        media.size_bytes = bytes.len() as u64;
        let digest = crate::media_journal::digest_bytes(bytes);
        let staged = crate::media_journal::recording_write_path(&final_path, &id)
            .map_err(anyhow::Error::msg)?;
        {
            let db = Db::open(&database)?;
            db.begin_recording("session", &media.file_path)?;
            std::fs::write(&staged, bytes)?;
            db.finalize_recording(&media, &digest)?;
            std::fs::write(&final_path, b"existing user file")?;
        }
        {
            let db = Db::open(&database)?;
            assert!(db.get(&id)?.is_none());
            assert!(db.pending_media_by_id(&id)?.is_some());
            assert_eq!(std::fs::read(&final_path)?, b"existing user file");
            assert_eq!(std::fs::read(&staged)?, bytes);
        }
        std::fs::remove_file(&final_path)?;
        {
            let db = Db::open(&database)?;
            assert!(db.get(&id)?.is_some());
            assert!(db.pending_media_by_id(&id)?.is_none());
            assert_eq!(std::fs::read(&final_path)?, bytes);
            assert!(!staged.exists());
        }
        Ok(())
    }

    #[test]
    fn cursor_survives_insert_and_boundary_deletion_with_timestamp_ties() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        for id in ["a", "b", "c", "d"] {
            db.insert(&shot(id, 100))?;
        }
        let first = db.gallery_page_after("", "all", 2, 0, None)?;
        assert_eq!(
            first.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(),
            ["d", "c"]
        );
        db.insert(&shot("new", 200))?;
        db.conn
            .execute("DELETE FROM screenshots WHERE id = 'c'", [])?;
        let next = db.gallery_page_after("", "all", 2, 0, Some((100, "c")))?;
        assert_eq!(
            next.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(),
            ["b", "a"]
        );
        assert!(db
            .gallery_page_after("", "all", 2, 0, Some((100, "a")))?
            .is_empty());
        Ok(())
    }

    #[cfg(any(windows, target_os = "linux"))]
    #[test]
    fn native_rename_and_move_preserve_media_identity_and_reject_collision() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let root = dir.path().canonicalize()?;
        let target = root.join("destination");
        std::fs::create_dir(&target)?;
        let db = Db::open(&root.join("gallery.sqlite"))?;
        let mut item = shot("relocate", 10);
        let source = root.join("Snapvere_1.png");
        let bytes = b"media operation fixture";
        std::fs::write(&source, bytes)?;
        item.file_path = source.to_string_lossy().into_owned();
        item.size_bytes = bytes.len() as u64;
        db.insert(&item)?;
        db.add_tag(&item.id, "project")?;
        std::fs::write(root.join("occupied.png"), b"keep")?;
        assert!(crate::media_journal::rename_media(&db, &item.id, "occupied").is_err());
        let renamed = crate::media_journal::rename_media(&db, &item.id, "Project")?;
        assert_eq!(renamed.id, item.id);
        assert!(renamed.tags.contains(&"project".to_owned()));
        assert!(!source.exists());
        assert_eq!(std::fs::read(root.join("occupied.png"))?, b"keep");
        let moved = crate::media_journal::move_media(&db, &item.id, &target)?;
        assert_eq!(
            moved.file_path,
            target.join("Project.png").to_string_lossy()
        );
        assert_eq!(std::fs::read(&moved.file_path)?, bytes);
        assert!(!root.join("Project.png").exists());
        assert!(!db.has_pending_rename(&item.id)?);
        Ok(())
    }

    #[test]
    fn favorites_persist_and_filter_the_complete_gallery() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("favorites.sqlite");
        {
            let db = Db::open(&path)?;
            db.insert(&shot("a", 30))?;
            db.insert(&shot("b", 20))?;
            db.insert(&shot("c", 10))?;
            db.set_favorite("a", true)?;
            db.set_favorite("c", true)?;
            db.set_favorite("a", true)?;
            assert!(db.set_favorite("missing", true).is_err());
        }
        let db = Db::open(&path)?;
        let first = db.gallery_page_sorted("", "favorites", 1, 0, None, "newest")?;
        assert_eq!(first[0].id, "a");
        let rest = db.gallery_page_sorted("", "favorites", 10, 0, Some((30, "a")), "newest")?;
        assert_eq!(rest.len(), 1);
        assert_eq!(rest[0].id, "c");
        db.set_favorite("a", false)?;
        assert!(!db
            .get("a")?
            .unwrap()
            .tags
            .iter()
            .any(|tag| tag == "snapvere:favorite"));
        assert_eq!(
            db.gallery_page_sorted("", "favorites", 10, 0, None, "newest")?
                .len(),
            1
        );
        assert!(db.get("b")?.is_some());
        Ok(())
    }

    #[test]
    fn media_path_reservation_skips_existing_files_across_formats() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let root = dir.path().canonicalize()?;
        let db = Db::open_in_memory()?;
        std::fs::write(root.join("Snapvere_1.mp4"), b"existing")?;
        let (name, path) = crate::media_journal::reserve_media_path(&db, &root, "png")
            .map_err(anyhow::Error::msg)?;
        assert_eq!(name, "Snapvere_2");
        assert_eq!(path, root.join("Snapvere_2.png"));
        let (name, path) = crate::media_journal::reserve_media_path(&db, &root, "gif")
            .map_err(anyhow::Error::msg)?;
        assert_eq!(name, "Snapvere_3");
        assert_eq!(path, root.join("Snapvere_3.gif"));
        assert_eq!(std::fs::read(root.join("Snapvere_1.mp4"))?, b"existing");
        Ok(())
    }

    #[test]
    fn media_names_are_monotonic_across_restart_and_deletion() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("names.sqlite");
        {
            let db = Db::open(&path)?;
            let mut item = shot("named", 1);
            item.name = db.reserve_media_name()?;
            assert_eq!(item.name, "Snapvere_1");
            db.insert(&item)?;
            assert_eq!(db.reserve_media_name()?, "Snapvere_2");
            db.conn.execute("DELETE FROM screenshots", [])?;
        }
        let db = Db::open(&path)?;
        assert_eq!(db.reserve_media_name()?, "Snapvere_3");
        Ok(())
    }

    #[test]
    fn preview_cache_survives_reopen_and_rejects_stale_sources() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("gallery.sqlite");
        let digest = "a".repeat(64);
        let other = "b".repeat(64);
        let bytes = b"RIFF1234WEBP";
        let item = shot("cached", 1);
        {
            let db = Db::open(&path)?;
            db.insert(&item)?;
            let revision = db.gallery_revision()?;
            assert!(db.cache_preview(&item.id, &item.file_path, 64, &digest, bytes)?);
            assert_eq!(db.gallery_revision()?, revision);
            assert!(!db.cache_preview(&item.id, "other.png", 64, &digest, bytes)?);
        }
        let db = Db::open(&path)?;
        assert_eq!(
            db.cached_preview(&item.id, &item.file_path, 64, &digest)?,
            Some(bytes.to_vec())
        );
        assert!(db
            .cached_preview(&item.id, &item.file_path, 64, &other)?
            .is_none());
        assert!(db
            .cached_preview(&item.id, &item.file_path, 63, &digest)?
            .is_none());
        db.conn
            .execute("DELETE FROM screenshots WHERE id = ?1", params![item.id])?;
        assert_eq!(
            db.conn
                .query_row("SELECT count(*) FROM recovered_previews", [], |row| row
                    .get::<_, i64>(0),)?,
            0
        );
        Ok(())
    }

    #[test]
    fn preview_cache_evicts_oldest_entries_without_removing_media() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        let digest = "a".repeat(64);
        let bytes = b"RIFF1234WEBP";
        for i in 0..35 {
            let item = shot(&format!("item-{i}"), i);
            db.insert(&item)?;
            assert!(db.cache_preview(&item.id, &item.file_path, 64, &digest, bytes)?);
        }
        assert_eq!(
            db.conn
                .query_row("SELECT count(*) FROM recovered_previews", [], |row| row
                    .get::<_, i64>(0),)?,
            32
        );
        assert!(db.get("item-0")?.is_some());
        assert!(db
            .cached_preview("item-0", "/tmp/item-0.png", 64, &digest)?
            .is_none());
        assert!(db
            .cached_preview("item-34", "/tmp/item-34.png", 64, &digest)?
            .is_some());
        Ok(())
    }

    #[test]
    fn sorted_gallery_pages_apply_category_search_and_stable_size_cursor() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        for (id, time, size) in [("a", 30, 200), ("b", 20, 100), ("c", 10, 200)] {
            let mut item = shot(id, time);
            item.size_bytes = size;
            db.insert(&item)?;
            db.add_tag(id, "project")?;
        }
        let mut video = shot("video", 40);
        video.source = "recording".into();
        video.format = "mp4".into();
        video.size_bytes = 900;
        db.insert(&video)?;
        db.add_tag("video", "project")?;
        for (order, expected, boundary) in [
            ("newest", ["a", "b", "c"], 30),
            ("oldest", ["c", "b", "a"], 10),
            ("largest", ["c", "a", "b"], 200),
            ("smallest", ["b", "a", "c"], 100),
        ] {
            let first = db.gallery_page_sorted("project", "images", 1, 0, None, order)?;
            assert_eq!(first[0].id, expected[0]);
            let rest = db.gallery_page_sorted(
                "project",
                "images",
                2,
                0,
                Some((boundary, expected[0])),
                order,
            )?;
            assert_eq!(
                rest.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(),
                expected[1..]
            );
        }
        assert!(db
            .gallery_page_sorted("", "all", 2, 0, None, "invalid")
            .is_err());
        Ok(())
    }

    #[test]
    fn list_search_pagination_and_tag_loading() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        db.insert(&shot("one", 100))?;
        db.insert(&shot("two", 200))?;
        db.add_tag("one", "design")?;
        db.add_tag("one", "team")?;
        db.add_tag("two", "team")?;
        let all = db.gallery_page("", "all", 200, 0)?;
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].id, "two");
        assert_eq!(all[0].tags, vec!["team"]);
        assert_eq!(all[1].tags, vec!["design", "team"]);
        assert_eq!(
            db.gallery_page("design", "all", 200, 0)?[0].tags,
            vec!["design", "team"]
        );
        assert_eq!(db.gallery_page("", "all", 1, 1)?[0].id, "one");
        assert!(db.gallery_page("", "all", 1, 10)?.is_empty());
        assert!(db.gallery_page("", "all", 0, 0)?.is_empty());
        Ok(())
    }

    #[test]
    fn search_treats_wildcards_as_literal_characters() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        db.insert(&shot("one%two", 100))?;
        db.insert(&shot("one_two", 200))?;
        db.insert(&shot("oneXtwo", 300))?;
        assert_eq!(db.gallery_page("%", "all", 200, 0)?[0].id, "one%two");
        assert_eq!(db.gallery_page("%", "all", 200, 0)?.len(), 1);
        assert_eq!(db.gallery_page("_", "all", 200, 0)?[0].id, "one_two");
        assert_eq!(db.gallery_page("_", "all", 200, 0)?.len(), 1);
        assert_eq!(db.gallery_page("one", "all", 200, 0)?.len(), 3);
        Ok(())
    }

    #[test]
    fn fts_search_survives_migration_and_mutations() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        db.insert(&shot("alpha", 100))?;
        db.add_tag("alpha", "Project Delta")?;
        db.conn.execute_batch(
            "DROP TRIGGER gallery_name_fts_insert;
             DROP TRIGGER gallery_name_fts_update;
             DROP TRIGGER gallery_name_fts_delete;
             DROP TRIGGER gallery_tag_fts_insert;
             DROP TRIGGER gallery_tag_fts_update;
             DROP TRIGGER gallery_tag_fts_delete;
             DROP TABLE gallery_name_fts;
             DROP TABLE gallery_tag_fts;
             PRAGMA user_version = 4;",
        )?;
        db.migrate()?;
        assert_eq!(db.gallery_page("ALPHA", "all", 10, 0)?.len(), 1);
        assert_eq!(db.gallery_page("Delta", "all", 10, 0)?.len(), 1);
        db.conn.execute_batch(
            "UPDATE screenshots SET name = 'Renamed' WHERE id = 'alpha';
             UPDATE tags SET name = 'Project Gamma' WHERE name = 'Project Delta';",
        )?;
        assert!(db.gallery_page("Delta", "all", 10, 0)?.is_empty());
        assert!(db.gallery_page("alpha", "all", 10, 0)?.is_empty());
        assert_eq!(db.gallery_page("Gamma", "all", 10, 0)?.len(), 1);
        assert_eq!(db.gallery_page("Renamed", "all", 10, 0)?.len(), 1);
        db.conn.execute_batch("VACUUM;")?;
        assert_eq!(db.gallery_page("Renamed", "all", 10, 0)?.len(), 1);
        db.conn
            .execute("DELETE FROM screenshots WHERE id = 'alpha'", [])?;
        assert!(db.gallery_page("Renamed", "all", 10, 0)?.is_empty());
        assert!(db.gallery_page("Gamma", "all", 10, 0)?.is_empty());
        Ok(())
    }

    #[test]
    fn gallery_pages_ten_thousand_real_mixed_media_files() -> anyhow::Result<()> {
        use base64::Engine;
        use std::io::Cursor;

        let folder = tempfile::tempdir()?;
        let path = folder.path().join("gallery.sqlite");
        let mp4 = base64::engine::general_purpose::STANDARD
            .decode(include_str!("db/mixed_media_fixture.b64").trim())?;
        let image = image::DynamicImage::ImageRgb8(image::RgbImage::from_pixel(
            16,
            16,
            image::Rgb([31, 63, 95]),
        ));
        let mut fixtures = Vec::new();
        for (extension, format) in [
            ("png", image::ImageFormat::Png),
            ("jpg", image::ImageFormat::Jpeg),
            ("webp", image::ImageFormat::WebP),
            ("gif", image::ImageFormat::Gif),
        ] {
            let mut encoded = Cursor::new(Vec::new());
            image.write_to(&mut encoded, format)?;
            let bytes = encoded.into_inner();
            assert_eq!(image::guess_format(&bytes)?, format);
            assert_eq!(image::load_from_memory(&bytes)?.width(), 16);
            fixtures.push((extension, bytes));
        }
        assert_eq!(&mp4[4..8], b"ftyp");
        assert_eq!(
            crate::media_journal::digest_bytes(&mp4),
            "af8e8e5fcfdd47737e1270323eefdcade40fbaa423508108501a2e035c37dc72"
        );
        fixtures.push(("mp4", mp4));
        {
            let db = Db::open(&path)?;
            let tx = db.conn.unchecked_transaction()?;
            for i in 0..10_000_u32 {
                let mut item = shot(&format!("asset-{i:05}"), i64::from(i));
                let (extension, bytes) = &fixtures[(i % 5) as usize];
                let file = folder.path().join(format!("{}.{extension}", item.id));
                std::fs::write(&file, bytes)?;
                item.file_path = file.to_string_lossy().into_owned();
                item.format = (*extension).into();
                item.width = 16;
                item.height = 16;
                if matches!(*extension, "gif" | "mp4") {
                    item.source = "recording".into();
                }
                item.size_bytes = std::fs::metadata(&file)?.len();
                db.insert(&item)?;
                tx.execute(
                    "INSERT INTO observed_media_digests(media_id, digest) VALUES (?1, ?2)",
                    params![item.id, crate::media_journal::digest_bytes(bytes)],
                )?;
            }
            tx.commit()?;
            // Exercise the real metadata transaction outside bulk fixture setup.
            let tagged: Vec<String> = (0..10_000_u32)
                .step_by(10)
                .map(|i| format!("asset-{i:05}"))
                .collect();
            for batch in tagged.chunks(100) {
                db.change_batch_tag(batch, "project-alpha", true)?;
            }
        }
        let db = Db::open(&path)?;
        let mut cursor = None;
        let mut seen = std::collections::HashSet::new();
        loop {
            let page = db.gallery_page_after(
                "asset",
                "all",
                120,
                0,
                cursor
                    .as_ref()
                    .map(|(time, id): &(i64, String)| (*time, id.as_str())),
            )?;
            if page.is_empty() {
                break;
            }
            for item in &page {
                assert!(seen.insert(item.id.clone()));
                assert_eq!(std::fs::metadata(&item.file_path)?.len(), item.size_bytes);
                let bytes = std::fs::read(&item.file_path)?;
                let expected = fixtures
                    .iter()
                    .find(|(extension, _)| *extension == item.format.as_str())
                    .unwrap();
                assert_eq!(&bytes, &expected.1);
                let observed: String = db.conn.query_row(
                    "SELECT digest FROM observed_media_digests WHERE media_id = ?1",
                    params![item.id],
                    |row| row.get(0),
                )?;
                assert_eq!(observed, crate::media_journal::digest_bytes(&bytes));
            }
            cursor = page.last().map(|item| (item.created_at, item.id.clone()));
        }
        assert_eq!(seen.len(), 10_000);
        assert_eq!(db.observed_duplicate_groups()?, (5, 10_000));
        for (category, count) in [("images", 6000), ("videos", 4000)] {
            let mut offset = 0;
            loop {
                let page = db.gallery_page("asset", category, 500, offset)?;
                if page.is_empty() {
                    break;
                }
                assert!(page.iter().all(|item| {
                    let video = item.source == "recording" || item.format == "mp4";
                    video == (category == "videos")
                }));
                offset += page.len() as u32;
            }
            assert_eq!(offset, count);
        }
        assert_eq!(db.gallery_page("project-alpha", "all", 500, 0)?.len(), 500);
        assert_eq!(
            db.gallery_page("project-alpha", "all", 500, 500)?.len(),
            500
        );
        assert!(db.gallery_page("project-alpha", "all", 1, 1000)?.is_empty());
        Ok(())
    }

    #[test]
    fn gallery_order_index_replaces_legacy_timestamp_index() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        let index: String = db.conn.query_row(
            "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_screenshots_order'",
            [],
            |row| row.get(0),
        )?;
        assert!(index.contains("(created_at DESC, id DESC)"));
        let legacy: i64 = db.conn.query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'idx_screenshots_created'",
            [],
            |row| row.get(0),
        )?;
        assert_eq!(legacy, 0);
        Ok(())
    }

    #[test]
    fn existing_gallery_data_survives_timestamp_index_upgrade() -> anyhow::Result<()> {
        let folder =
            std::env::temp_dir().join(format!("snapvere-index-upgrade-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&folder)?;
        let path = folder.join("gallery.sqlite");
        {
            let db = Db::open(&path)?;
            db.insert(&shot("persisted-capture", 200))?;
        }
        {
            let connection = Connection::open(&path)?;
            // Reproduce the pre-upgrade index layout on an existing DB file.
            connection.execute_batch(
                "DROP INDEX idx_screenshots_order;
                 CREATE INDEX idx_screenshots_created ON screenshots(created_at DESC);",
            )?;
        }
        {
            let db = Db::open(&path)?;
            assert!(db.get("persisted-capture")?.is_some());
            assert_eq!(db.gallery_page("", "all", 10, 0)?.len(), 1);
            let new_index: i64 = db.conn.query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE name = 'idx_screenshots_order'",
                [],
                |row| row.get(0),
            )?;
            let old_index: i64 = db.conn.query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE name = 'idx_screenshots_created'",
                [],
                |row| row.get(0),
            )?;
            assert_eq!((new_index, old_index), (1, 0));
        }
        std::fs::remove_dir_all(&folder)?;
        Ok(())
    }

    #[test]
    fn stable_pagination_across_matching_timestamps() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        db.insert(&shot("same_a", 100))?;
        db.insert(&shot("same_b", 100))?;
        db.insert(&shot("older", 90))?;
        assert_eq!(db.gallery_page("", "all", 1, 0)?[0].id, "same_b");
        assert_eq!(db.gallery_page("", "all", 1, 1)?[0].id, "same_a");
        assert_eq!(db.gallery_page("", "all", 1, 2)?[0].id, "older");
        assert_eq!(db.gallery_page("same", "all", 1, 0)?[0].id, "same_b");
        assert_eq!(db.gallery_page("same", "all", 1, 1)?[0].id, "same_a");
        assert!(db.gallery_page("same", "all", 1, 2)?.is_empty());
        Ok(())
    }

    #[test]
    fn category_filter_pages_entire_gallery_before_limiting() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        for i in 0..135 {
            db.insert(&shot(&format!("image-{i:03}"), i + 100))?;
        }
        let mut older_video = shot("older-gif", 2);
        older_video.format = "gif".into();
        older_video.source = "recording".into();
        db.insert(&older_video)?;
        db.add_tag("older-gif", "training")?;
        let mut mp4 = shot("older-mp4", 3);
        mp4.format = "mp4".into();
        mp4.source = "fullscreen".into();
        db.insert(&mp4)?;

        let videos = db.gallery_page("", "videos", 120, 0)?;
        assert_eq!(videos.len(), 2);
        assert_eq!(videos[0].id, "older-mp4");
        assert_eq!(videos[1].id, "older-gif");
        assert_eq!(videos[1].tags, vec!["training"]);
        assert_eq!(db.gallery_page("", "images", 120, 0)?.len(), 120);
        assert_eq!(db.gallery_page("", "images", 120, 120)?.len(), 15);
        assert_eq!(db.gallery_page("", "all", 120, 120)?.len(), 17);
        assert_eq!(
            db.gallery_page("training", "videos", 10, 0)?[0].id,
            "older-gif"
        );
        assert!(db.gallery_page("training", "images", 10, 0)?.is_empty());
        assert!(db.gallery_page("", "unexpected", 10, 0).is_err());
        assert!(db.gallery_page(&"x".repeat(129), "all", 10, 0).is_err());
        Ok(())
    }

    #[test]
    fn reject_invalid_tags_and_oversized_search() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        db.insert(&shot("one", 100))?;
        assert!(db.add_tag("one", "").is_err());
        assert!(db.add_tag("one", "a\nb").is_err());
        assert!(db.add_tag("one", &"x".repeat(65)).is_err());
        assert!(db.add_tag("missing", "valid").is_err());
        db.add_tag("one", "  useful  ")?;
        assert_eq!(db.get("one")?.expect("record").tags, vec!["useful"]);
        assert!(db.gallery_page(&"x".repeat(129), "all", 10, 0).is_err());
        Ok(())
    }

    #[test]
    fn search_does_not_duplicate_matches_across_tags() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        db.insert(&shot("one", 100))?;
        db.add_tag("one", "meeting")?;
        db.add_tag("one", "meet-up")?;
        assert_eq!(db.gallery_page("meet", "all", 10, 0)?.len(), 1);
        Ok(())
    }

    #[test]
    fn reopening_existing_gallery_preserves_capture_tags_and_legacy_metadata() -> anyhow::Result<()>
    {
        let folder = std::env::temp_dir().join(format!(
            "snapvere-db-upgrade-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&folder)?;
        let path = folder.join("gallery.db");

        let result = (|| -> anyhow::Result<()> {
            {
                let original = Db::open(&path)?;
                original.insert(&shot("saved-before-upgrade", 100))?;
                original.add_tag("saved-before-upgrade", "keep-me")?;
                original.conn.execute(
                    "UPDATE screenshots SET remote_id = ?1, remote_url = ?2 WHERE id = ?3",
                    params![
                        "legacy-upload",
                        "legacy-remote-link",
                        "saved-before-upgrade"
                    ],
                )?;
            }
            {
                // The same public API opens an existing on-disk SQLite/WAL
                // gallery after a dependency upgrade; no destructive migrations.
                let upgraded = Db::open(&path)?;
                let version: i64 = upgraded
                    .conn
                    .query_row("PRAGMA user_version", [], |r| r.get(0))?;
                assert_eq!(version, 12);
                let record = upgraded.get("saved-before-upgrade")?.expect("saved record");
                assert_eq!(record.tags, vec!["keep-me"]);
                assert_eq!(upgraded.gallery_page("", "all", 10, 0)?.len(), 1);
                let (id, url): (String, String) = upgraded.conn.query_row(
                    "SELECT remote_id, remote_url FROM screenshots WHERE id = ?1",
                    params!["saved-before-upgrade"],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )?;
                assert_eq!(id, "legacy-upload");
                assert_eq!(url, "legacy-remote-link");
            }
            Ok(())
        })();

        // Remove test-only DB and its WAL/SHM companions after closing both
        // connections, leaving no real user data touched.
        let _ = std::fs::remove_dir_all(folder);
        result
    }

    #[test]
    fn schema_v3_upgrade_preserves_legacy_media_without_inventing_digest() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        db.insert(&shot("legacy-media", 100))?;
        db.add_tag("legacy-media", "preserved")?;
        db.conn
            .execute_batch("DROP TABLE media_integrity; PRAGMA user_version = 3;")?;
        db.migrate()?;
        let legacy = db.get("legacy-media")?.expect("legacy media");
        assert_eq!(legacy.tags, vec!["preserved"]);
        let count: i64 = db
            .conn
            .query_row("SELECT count(*) FROM media_integrity", [], |row| row.get(0))?;
        assert_eq!(count, 0);
        db.check_media_digest(&legacy.id, &"b".repeat(64))?;
        db.migrate()?;
        Ok(())
    }

    #[test]
    fn schema_v1_failed_upgrade_rolls_back_ddl_and_preserves_rows() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("migration.sqlite");
        {
            let db = Db::open(&path)?;
            db.conn.execute_batch(
                "ALTER TABLE pending_deletions DROP COLUMN file_identity;
                 ALTER TABLE pending_deletions DROP COLUMN thumb_identity;
                 PRAGMA user_version = 1;
                 INSERT INTO pending_deletions
                    (id, file_path, staged_file_path, committed)
                 VALUES ('legacy', 'original', 'staged', 0);
                 CREATE TRIGGER reject_migration BEFORE INSERT ON media_name_sequence
                 BEGIN SELECT RAISE(ABORT, 'fixture migration failure'); END;",
            )?;
            assert!(db.migrate().is_err());
            assert!(db.conn.is_autocommit());
        }
        // Inspect without running application recovery on fixture paths.
        let conn = Connection::open(&path)?;
        let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
        assert_eq!(version, 1);
        let columns: i64 = conn.query_row(
            "SELECT count(*) FROM pragma_table_info('pending_deletions')
             WHERE name IN ('file_identity', 'thumb_identity')",
            [],
            |row| row.get(0),
        )?;
        assert_eq!(columns, 0);
        let original: String = conn.query_row(
            "SELECT file_path FROM pending_deletions WHERE id='legacy'",
            [],
            |row| row.get(0),
        )?;
        assert_eq!(original, "original");
        conn.execute_batch("DROP TRIGGER reject_migration;")?;
        let db = Db { conn };
        db.migrate()?;
        assert_eq!(
            db.conn
                .query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0))?,
            12
        );
        let legacy = db.pending_delete("legacy")?.expect("legacy journal");
        assert_eq!(legacy.file_path, "original");
        assert!(legacy.file_identity.is_none());
        Ok(())
    }

    #[test]
    fn schema_v1_upgrade_preserves_legacy_pending_rows() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        db.conn.execute_batch(
            "ALTER TABLE pending_deletions DROP COLUMN file_identity;
             ALTER TABLE pending_deletions DROP COLUMN thumb_identity;
             PRAGMA user_version = 1;
             INSERT INTO pending_deletions
                (id, file_path, staged_file_path, committed)
             VALUES ('legacy', 'original', 'staged', 0);",
        )?;
        db.migrate()?;
        let legacy = db.pending_delete("legacy")?.expect("legacy journal");
        assert!(legacy.file_identity.is_none());
        assert!(legacy.thumb_identity.is_none());
        assert_eq!(legacy.file_path, "original");
        db.migrate()?;
        assert!(db.pending_delete("legacy")?.is_some());
        Ok(())
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_quarantine_preserves_metadata_and_prevents_forgetting_journal() -> anyhow::Result<()> {
        let mut db = Db::open_in_memory()?;
        db.insert(&shot("one", 100))?;
        db.add_tag("one", "important")?;
        db.conn.execute(
            "UPDATE screenshots SET remote_id = 'legacy-id' WHERE id = 'one'",
            [],
        )?;
        db.conn.execute(
            "INSERT INTO pending_deletions
             (id, file_path, staged_file_path, thumb_path, committed, file_identity, thumb_identity)
             SELECT id, file_path, 'staged', thumb_path, 0, 'test-id', 'test-thumb'
             FROM screenshots WHERE id = 'one'",
            [],
        )?;
        db.commit_delete("one")?;
        assert!(db.get("one")?.is_none());
        let (tag, remote): (String, String) = db.conn.query_row(
            "SELECT json_extract(snapshot, '$.tags[0]'),
                    json_extract(snapshot, '$.remote_id')
             FROM quarantine_metadata WHERE id = 'one'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        assert_eq!(tag, "important");
        assert_eq!(remote, "legacy-id");
        assert!(db.forget_delete("one").is_err());
        assert!(db.pending_delete("one")?.unwrap().committed);
        Ok(())
    }

    #[test]
    fn in_memory_delete_cascades_tag_relations() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        db.insert(&shot("one", 100))?;
        db.add_tag("one", "important")?;
        // Validate SQLite foreign-key behavior without bypassing the
        // crash-recoverable deletion API in production.
        db.conn
            .execute("DELETE FROM screenshots WHERE id = ?1", params!["one"])?;
        let count: i64 = db
            .conn
            .query_row("SELECT COUNT(*) FROM screenshot_tags", [], |r| r.get(0))?;
        assert_eq!(count, 0);
        Ok(())
    }
}

#[cfg(test)]
mod database_corruption_tests {
    use super::*;

    #[test]
    fn invalid_existing_database_is_preserved_for_recovery() {
        let path = std::env::temp_dir().join(format!(
            "snapvere-broken-db-{}.sqlite",
            uuid::Uuid::new_v4()
        ));
        let original = b"This is not an SQLite database. User files must survive.";
        std::fs::write(&path, original).unwrap();

        assert!(Db::open(&path).is_err(), "Corrupt DB must not open");
        assert_eq!(std::fs::read(&path).unwrap(), original);
        std::fs::remove_file(&path).unwrap();
    }
}
