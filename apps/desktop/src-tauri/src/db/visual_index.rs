// Snapvere by Brendigo
//! Derived first-frame fingerprints keyed by actual source bytes, not paths.

use super::*;

pub(super) fn ensure(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS visual_fingerprints (
             media_id TEXT PRIMARY KEY NOT NULL REFERENCES screenshots(id) ON DELETE CASCADE,
             digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
             algorithm INTEGER NOT NULL CHECK (algorithm = 1),
             aspect REAL NOT NULL CHECK (aspect > 0),
             rgb BLOB NOT NULL CHECK (length(rgb) = 768)
         );",
    )?;
    Ok(())
}

impl Db {
    pub(crate) fn cached_visual_fingerprint(
        &self,
        id: &str,
        digest: &str,
    ) -> anyhow::Result<Option<(f64, Vec<u8>)>> {
        let cached: Option<(f64, Vec<u8>)> = self
            .conn
            .query_row(
                "SELECT aspect, rgb FROM visual_fingerprints
                 WHERE media_id = ?1 AND digest = ?2 AND algorithm = 1",
                params![id, digest],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        Ok(cached.filter(|(aspect, rgb)| aspect.is_finite() && *aspect > 0.0 && rgb.len() == 768))
    }

    pub(crate) fn store_visual_fingerprint(
        &self,
        id: &str,
        digest: &str,
        aspect: f64,
        rgb: &[u8],
    ) -> anyhow::Result<()> {
        anyhow::ensure!(
            aspect.is_finite() && aspect > 0.0 && rgb.len() == 768,
            "Invalid visual fingerprint"
        );
        self.check_media_digest(id, digest)?;
        self.conn.execute(
            "INSERT INTO visual_fingerprints(media_id, digest, algorithm, aspect, rgb)
             VALUES (?1, ?2, 1, ?3, ?4)
             ON CONFLICT(media_id) DO UPDATE SET digest = excluded.digest,
                 algorithm = excluded.algorithm, aspect = excluded.aspect, rgb = excluded.rgb",
            params![id, digest, aspect, rgb],
        )?;
        Ok(())
    }
}
