// Snapvere by Brendigo
//! Persistent cross-volume intent and retained-source recovery catalog.
use super::*;
use crate::media_journal::{cross_volume::CrossMove, RenameIntent};

pub(super) fn ensure(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS cross_volume_moves (
             id TEXT PRIMARY KEY NOT NULL REFERENCES pending_renames(id) ON DELETE CASCADE,
             token TEXT NOT NULL UNIQUE,
             destination_identity TEXT
         );
         CREATE TABLE IF NOT EXISTS retained_cross_volume_sources (
             token TEXT PRIMARY KEY NOT NULL,
             media_id TEXT NOT NULL,
             original_path TEXT NOT NULL,
             recovery_path TEXT NOT NULL UNIQUE,
             destination TEXT NOT NULL,
             digest TEXT NOT NULL,
             identity TEXT NOT NULL
         );",
    )?;
    Ok(())
}

impl Db {
    pub(crate) fn retained_move_page(
        &self,
        after: &str,
    ) -> anyhow::Result<Vec<crate::models::RetainedMove>> {
        let mut stmt = self.conn.prepare(
            "SELECT token, original_path, destination FROM retained_cross_volume_sources
             WHERE token > ?1 ORDER BY token LIMIT 50",
        )?;
        let rows = stmt.query_map(params![after], |row| {
            Ok(crate::models::RetainedMove {
                token: row.get(0)?,
                original_path: row.get(1)?,
                destination: row.get(2)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub(crate) fn retained_move_source(
        &self,
        token: &str,
    ) -> anyhow::Result<(String, String, String, String)> {
        Ok(self.conn.query_row(
            "SELECT original_path, recovery_path, digest, identity
             FROM retained_cross_volume_sources WHERE token = ?1",
            params![token],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )?)
    }

    pub(crate) fn begin_cross_move(
        &self,
        job: &RenameIntent,
        token: &str,
        operation: Option<&str>,
    ) -> anyhow::Result<()> {
        // No filesystem mutation until both durable records exist. A crash
        // between these inserts is recovered as an ordinary untouched rename.
        self.begin_rename(job, operation)?;
        self.conn.execute(
            "INSERT INTO cross_volume_moves(id, token) VALUES (?1, ?2)",
            params![job.id, token],
        )?;
        Ok(())
    }

    pub(crate) fn cross_move(&self, id: &str) -> anyhow::Result<Option<CrossMove>> {
        Ok(self
            .conn
            .query_row(
                "SELECT token, destination_identity FROM cross_volume_moves WHERE id = ?1",
                params![id],
                |row| {
                    Ok(CrossMove {
                        token: row.get(0)?,
                        destination_identity: row.get(1)?,
                    })
                },
            )
            .optional()?)
    }

    pub(crate) fn record_cross_copy(&self, id: &str, identity: &str) -> anyhow::Result<()> {
        let changed = self.conn.execute(
            "UPDATE cross_volume_moves SET destination_identity = ?1
             WHERE id = ?2 AND destination_identity IS NULL",
            params![identity, id],
        )?;
        anyhow::ensure!(changed == 1, "Cross-volume copy intent changed");
        Ok(())
    }

    pub(crate) fn finish_cross_move(
        &self,
        job: &RenameIntent,
        token: &str,
        recovery_path: &str,
    ) -> anyhow::Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        anyhow::ensure!(
            self.media_by_path(&job.destination)?.is_none(),
            "Destination already registered"
        );
        let changed = tx.execute(
            "UPDATE screenshots SET file_path = ?1, name = ?2 WHERE id = ?3 AND file_path = ?4",
            params![job.destination, job.name, job.id, job.source],
        )?;
        anyhow::ensure!(changed == 1, "Media identity changed");
        tx.execute(
            "INSERT INTO retained_cross_volume_sources
             (token, media_id, original_path, recovery_path, destination, digest, identity)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                token,
                job.id,
                job.source,
                recovery_path,
                job.destination,
                job.digest,
                job.identity
            ],
        )?;
        Self::reconcile_batch_move(&tx, job, true)?;
        let removed = tx.execute("DELETE FROM pending_renames WHERE id = ?1", params![job.id])?;
        anyhow::ensure!(removed == 1, "Move intent missing");
        tx.commit()?;
        Ok(())
    }
}
