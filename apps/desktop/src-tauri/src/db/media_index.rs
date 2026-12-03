// Snapvere by Brendigo
//! Derived observations are not registration-time integrity attestations.

use super::*;

pub(super) fn ensure(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS observed_media_digests (
             media_id TEXT PRIMARY KEY NOT NULL REFERENCES screenshots(id) ON DELETE CASCADE,
             digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*')
         );
         CREATE INDEX IF NOT EXISTS idx_observed_media_digest ON observed_media_digests(digest);",
    )?;
    Ok(())
}

impl Db {
    pub(crate) fn index_page(&self, after: &str) -> anyhow::Result<(u64, u64, Vec<Screenshot>)> {
        let total: i64 = self.conn.query_row("SELECT count(*) FROM screenshots", [], |row| {
            row.get(0)
        })?;
        let processed: i64 = self.conn.query_row(
            "SELECT count(*) FROM screenshots WHERE id <= ?1",
            params![after],
            |row| row.get(0),
        )?;
        let mut stmt = self.conn.prepare(
            "SELECT id, file_path, thumb_path, name, format, width, height,
                    size_bytes, source, created_at, is_uploaded
             FROM screenshots WHERE id > ?1 ORDER BY id LIMIT 32",
        )?;
        let rows = stmt.query_map(params![after], Self::map_row)?;
        let items = rows.collect::<rusqlite::Result<Vec<_>>>()?;
        Ok((u64::try_from(total)?, u64::try_from(processed)?, items))
    }

    pub(crate) fn store_observed_digest(&self, id: &str, digest: &str) -> anyhow::Result<()> {
        self.check_media_digest(id, digest)?;
        self.conn.execute(
            "INSERT INTO observed_media_digests(media_id, digest) VALUES (?1, ?2)
             ON CONFLICT(media_id) DO UPDATE SET digest = excluded.digest",
            params![id, digest],
        )?;
        self.conn.execute(
            "DELETE FROM visual_fingerprints WHERE media_id = ?1 AND digest <> ?2",
            params![id, digest],
        )?;
        Ok(())
    }

    pub(crate) fn forget_observation(&self, id: &str) -> anyhow::Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute("DELETE FROM observed_media_digests WHERE media_id = ?1", params![id])?;
        tx.execute("DELETE FROM visual_fingerprints WHERE media_id = ?1", params![id])?;
        tx.commit()?;
        Ok(())
    }
}
