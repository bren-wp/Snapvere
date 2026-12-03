// Snapvere by Brendigo
//! Indexed same-size candidate selection without trusting stale fingerprints.

use super::*;

impl Db {
    pub(crate) fn duplicate_candidates(
        &self,
        id: &str,
        size: u64,
        digest: &str,
        offset: u32,
    ) -> anyhow::Result<(u64, Vec<Screenshot>)> {
        let size = i64::try_from(size)?;
        let count: i64 = self.conn.query_row(
            "SELECT count(*) FROM screenshots WHERE size_bytes = ?1 AND id <> ?2",
            params![size, id],
            |row| row.get(0),
        )?;
        let mut stmt = self.conn.prepare(
            "SELECT s.id, s.file_path, s.thumb_path, s.name, s.format, s.width,
                    s.height, s.size_bytes, s.source, s.created_at, s.is_uploaded
             FROM screenshots s LEFT JOIN media_integrity m ON m.screenshot_id = s.id
             WHERE s.size_bytes = ?1 AND s.id <> ?2
             ORDER BY CASE WHEN m.digest = ?3 THEN 0 ELSE 1 END, s.id LIMIT 32 OFFSET ?4",
        )?;
        let rows = stmt.query_map(params![size, id, digest, offset], Self::map_row)?;
        let items = rows.collect::<rusqlite::Result<Vec<_>>>()?;
        Ok((u64::try_from(count)?, items))
    }

    pub(crate) fn visual_candidates(
        &self,
        id: &str,
        offset: u32,
    ) -> anyhow::Result<(u64, Vec<Screenshot>)> {
        let count: i64 = self.conn.query_row(
            "SELECT count(*) FROM screenshots
             WHERE id <> ?1 AND source <> 'recording'
               AND format IN ('png', 'jpg', 'jpeg', 'webp')",
            params![id],
            |row| row.get(0),
        )?;
        let mut stmt = self.conn.prepare(
            "SELECT id, file_path, thumb_path, name, format, width, height,
                    size_bytes, source, created_at, is_uploaded
             FROM screenshots WHERE id <> ?1 AND source <> 'recording'
               AND format IN ('png', 'jpg', 'jpeg', 'webp')
             ORDER BY created_at DESC, id DESC LIMIT 32 OFFSET ?2",
        )?;
        let rows = stmt.query_map(params![id, offset], Self::map_row)?;
        let items = rows.collect::<rusqlite::Result<Vec<_>>>()?;
        Ok((u64::try_from(count)?, items))
    }
}
