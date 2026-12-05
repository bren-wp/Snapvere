// Snapvere by Brendigo
//! Explicitly retained local OCR text, separate from registered media integrity.
use super::*;
#[cfg(target_os = "linux")]
use crate::models::OcrResult;

pub(super) fn ensure(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(include_str!("ocr.sql"))?;
    let has_confidence: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_info('media_ocr')
         WHERE name='mean_confidence')",
        [],
        |row| row.get(0),
    )?;
    if !has_confidence {
        // Older indexes remain intact; their confidence was never measured.
        conn.execute_batch(
            "ALTER TABLE media_ocr ADD COLUMN mean_confidence INTEGER
             CHECK(mean_confidence BETWEEN 0 AND 100)",
        )?;
    }
    Ok(())
}

impl Db {
    #[cfg(target_os = "linux")]
    pub(crate) fn store_ocr(
        &self,
        id: &str,
        digest: &str,
        language: &str,
        result: &OcrResult,
    ) -> anyhow::Result<()> {
        self.check_media_digest(id, digest)?;
        self.conn.execute(
            "INSERT INTO media_ocr(screenshot_id, source_digest, language, engine, text, mean_confidence)
             VALUES (?1, ?2, ?3, 'tesseract-5', ?4, ?5)
             ON CONFLICT(screenshot_id) DO UPDATE SET source_digest=excluded.source_digest,
                 language=excluded.language, engine=excluded.engine, text=excluded.text,
                 mean_confidence=excluded.mean_confidence",
            params![id, digest, language, result.text, result.mean_confidence],
        )?;
        Ok(())
    }

    #[cfg(target_os = "linux")]
    pub(crate) fn read_ocr(&self, id: &str, digest: &str) -> anyhow::Result<Option<OcrResult>> {
        Ok(self
            .conn
            .query_row(
                "SELECT text, mean_confidence FROM media_ocr
                 WHERE screenshot_id=?1 AND source_digest=?2",
                params![id, digest],
                |row| {
                    Ok(OcrResult {
                        text: row.get(0)?,
                        mean_confidence: row.get(1)?,
                    })
                },
            )
            .optional()?)
    }

    pub(crate) fn clear_ocr(&self, id: &str) -> anyhow::Result<()> {
        self.conn
            .execute("DELETE FROM media_ocr WHERE screenshot_id=?1", params![id])?;
        Ok(())
    }
}
