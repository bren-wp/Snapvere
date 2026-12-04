// Snapvere by Brendigo
//! Explicitly retained local OCR text, separate from registered media integrity.
use super::*;

pub(super) fn ensure(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(include_str!("ocr.sql"))?;
    Ok(())
}

impl Db {
    #[cfg(target_os = "linux")]
    pub(crate) fn store_ocr(
        &self,
        id: &str,
        digest: &str,
        language: &str,
        text: &str,
    ) -> anyhow::Result<()> {
        self.check_media_digest(id, digest)?;
        self.conn.execute(
            "INSERT INTO media_ocr(screenshot_id, source_digest, language, engine, text)
             VALUES (?1, ?2, ?3, 'tesseract-5', ?4)
             ON CONFLICT(screenshot_id) DO UPDATE SET source_digest=excluded.source_digest,
                 language=excluded.language, engine=excluded.engine, text=excluded.text",
            params![id, digest, language, text],
        )?;
        Ok(())
    }

    #[cfg(target_os = "linux")]
    pub(crate) fn read_ocr(&self, id: &str, digest: &str) -> anyhow::Result<Option<String>> {
        Ok(self
            .conn
            .query_row(
                "SELECT text FROM media_ocr WHERE screenshot_id=?1 AND source_digest=?2",
                params![id, digest],
                |row| row.get(0),
            )
            .optional()?)
    }

    pub(crate) fn clear_ocr(&self, id: &str) -> anyhow::Result<()> {
        self.conn.execute(
            "DELETE FROM media_ocr WHERE screenshot_id=?1",
            params![id],
        )?;
        Ok(())
    }
}
