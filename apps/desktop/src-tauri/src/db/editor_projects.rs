// Snapvere by Brendigo
//! Source-keyed local editor snapshots. SQLite owns atomic publication and WAL recovery.
use super::*;

pub(crate) const MAX_BYTES: usize = 2 * 1024 * 1024;

pub(super) fn ensure(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS editor_project_slots (
            source TEXT NOT NULL CHECK (length(source) = 64 AND source NOT GLOB '*[^0-9a-f]*'),
            recovery INTEGER NOT NULL CHECK (recovery IN (0,1)),
            previous INTEGER NOT NULL CHECK (previous IN (0,1)),
            payload TEXT NOT NULL CHECK (length(CAST(payload AS BLOB)) BETWEEN 1 AND 2097152),
            digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
            PRIMARY KEY (source, recovery, previous)
        )",
    )?;
    Ok(())
}

fn validate_source(source: &str) -> anyhow::Result<()> {
    anyhow::ensure!(
        source.len() == 64
            && source
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)),
        "Invalid project source"
    );
    Ok(())
}

// The payload is inert JSON, never a path or native rendering instruction.
// The editor additionally validates every layer and transform before use.
pub(crate) fn validate_payload(source: &str, payload: &str) -> anyhow::Result<()> {
    validate_source(source)?;
    anyhow::ensure!(
        !payload.is_empty() && payload.len() <= MAX_BYTES,
        "Project exceeds storage limit"
    );
    let value: serde_json::Value = serde_json::from_str(payload)?;
    let fields = value
        .as_object()
        .ok_or_else(|| anyhow::anyhow!("Invalid project envelope"))?;
    anyhow::ensure!(
        fields.len() == 7
            && value["version"].as_u64() == Some(2)
            && value["source"].as_str() == Some(source),
        "Invalid project envelope"
    );
    let width = value["width"].as_u64().unwrap_or(0);
    let height = value["height"].as_u64().unwrap_or(0);
    anyhow::ensure!(
        width > 0
            && height > 0
            && width <= 32768
            && height <= 32768
            && width * height <= 50_000_000,
        "Invalid project dimensions"
    );
    let past = value["past"]
        .as_array()
        .ok_or_else(|| anyhow::anyhow!("Invalid past history"))?;
    let future = value["future"]
        .as_array()
        .ok_or_else(|| anyhow::anyhow!("Invalid future history"))?;
    anyhow::ensure!(past.len() + future.len() <= 40, "Invalid project history");
    for snapshot in past
        .iter()
        .chain(std::iter::once(&value["present"]))
        .chain(future)
    {
        let state = snapshot
            .as_object()
            .ok_or_else(|| anyhow::anyhow!("Invalid project state"))?;
        anyhow::ensure!(
            state.len() == 2
                && snapshot["layers"]
                    .as_array()
                    .is_some_and(|v| v.len() <= 1000)
                && snapshot["transform"].is_object(),
            "Invalid project state"
        );
    }
    Ok(())
}

impl Db {
    pub(crate) fn load_editor_project(
        &self,
        source: &str,
        recovery: bool,
        previous: bool,
    ) -> anyhow::Result<Option<String>> {
        validate_source(source)?;
        let stored: Option<(String, String)> = self
            .conn
            .query_row(
                "SELECT payload, digest FROM editor_project_slots
                 WHERE source=?1 AND recovery=?2 AND previous=?3",
                params![source, recovery, previous],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let Some((payload, digest)) = stored else {
            return Ok(None);
        };
        anyhow::ensure!(
            crate::media_journal::digest_bytes(payload.as_bytes()) == digest,
            "Project snapshot integrity check failed"
        );
        validate_payload(source, &payload)?;
        Ok(Some(payload))
    }

    pub(crate) fn store_editor_project(
        &self,
        source: &str,
        recovery: bool,
        payload: &str,
    ) -> anyhow::Result<()> {
        validate_payload(source, payload)?;
        let tx = self.conn.unchecked_transaction()?;
        let current = self.load_editor_project(source, recovery, false)?;
        if current.as_deref() == Some(payload) {
            tx.commit()?;
            return Ok(());
        }
        // Keep one previous committed snapshot, never rotate on a failed write.
        tx.execute(
            "INSERT INTO editor_project_slots(source,recovery,previous,payload,digest)
             SELECT source,recovery,1,payload,digest FROM editor_project_slots
             WHERE source=?1 AND recovery=?2 AND previous=0
             ON CONFLICT(source,recovery,previous) DO UPDATE SET
                 payload=excluded.payload,digest=excluded.digest",
            params![source, recovery],
        )?;
        let digest = crate::media_journal::digest_bytes(payload.as_bytes());
        tx.execute(
            "INSERT INTO editor_project_slots(source,recovery,previous,payload,digest)
             VALUES (?1,?2,0,?3,?4)
             ON CONFLICT(source,recovery,previous) DO UPDATE SET
                 payload=excluded.payload,digest=excluded.digest",
            params![source, recovery, payload, digest],
        )?;
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn payload(source: &str, rotation: u32) -> String {
        serde_json::json!({
            "version":2,"source":source,"width":100,"height":100,"past":[],"future":[],
            "present":{"layers":[],"transform":{"x":"0","y":"0","width":"","height":"",
                "rotation":rotation,"flipX":false,"flipY":false,"outputWidth":"","outputHeight":""}}
        })
        .to_string()
    }

    #[test]
    fn editor_project_reopen_retains_saved_draft_and_previous() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let path = folder.path().join("gallery.sqlite");
        let source = "a".repeat(64);
        let first = payload(&source, 0);
        let second = payload(&source, 90);
        let draft = payload(&source, 180);
        {
            let db = Db::open(&path)?;
            db.store_editor_project(&source, false, &first)?;
            db.store_editor_project(&source, false, &second)?;
            db.store_editor_project(&source, false, &second)?;
            db.store_editor_project(&source, true, &draft)?;
        }
        let db = Db::open(&path)?;
        assert_eq!(db.load_editor_project(&source, false, false)?, Some(second));
        assert_eq!(db.load_editor_project(&source, false, true)?, Some(first));
        assert_eq!(db.load_editor_project(&source, true, false)?, Some(draft));
        assert_eq!(db.load_editor_project(&"b".repeat(64), false, false)?, None);
        Ok(())
    }

    #[test]
    fn editor_project_failed_transaction_retains_both_snapshots() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        let source = "a".repeat(64);
        let first = payload(&source, 0);
        let second = payload(&source, 90);
        db.store_editor_project(&source, false, &first)?;
        db.store_editor_project(&source, false, &second)?;
        db.conn.execute_batch(
            "CREATE TRIGGER reject_project_update BEFORE UPDATE ON editor_project_slots
             WHEN NEW.previous=0 BEGIN SELECT RAISE(ABORT, 'fixture failure'); END;",
        )?;
        assert!(db
            .store_editor_project(&source, false, &payload(&source, 180))
            .is_err());
        assert_eq!(db.load_editor_project(&source, false, false)?, Some(second));
        assert_eq!(db.load_editor_project(&source, false, true)?, Some(first));
        assert!(db.store_editor_project("../bad", false, "{}").is_err());
        assert!(db.store_editor_project(&source, false, "{}").is_err());
        assert!(db
            .store_editor_project(&source, false, &" ".repeat(MAX_BYTES + 1))
            .is_err());
        // End the injected write failure before simulating a corrupt digest.
        db.conn
            .execute_batch("DROP TRIGGER reject_project_update;")?;
        db.conn.execute(
            "UPDATE editor_project_slots SET digest=?1 WHERE previous=0",
            params!["0".repeat(64)],
        )?;
        assert!(db.load_editor_project(&source, false, false).is_err());
        assert!(db.load_editor_project(&source, false, true)?.is_some());
        Ok(())
    }
}
