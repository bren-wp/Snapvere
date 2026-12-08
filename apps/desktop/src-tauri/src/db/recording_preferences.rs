// Snapvere by Brendigo
//! Authoritative active recording preferences. Import the old store once.
use super::*;
use serde_json::{Map, Value};

pub(crate) const KEYS: [&str; 9] = [
    "recordFormat",
    "recordFps",
    "recordQuality",
    "recordCursor",
    "recordMic",
    "recordSystemAudio",
    "recordMaxSeconds",
    "proMicGain",
    "proSystemGain",
];
const MAX_BYTES: usize = 1024 * 1024;

pub(super) fn ensure(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS active_recording_preferences (
            id INTEGER PRIMARY KEY CHECK (id=1),
            payload TEXT NOT NULL CHECK (json_valid(payload)
                AND json_type(payload)='object'
                AND length(CAST(payload AS BLOB)) BETWEEN 2 AND 1048576),
            digest TEXT NOT NULL CHECK (length(digest)=64
                AND digest NOT GLOB '*[^0-9a-f]*')
        )",
    )?;
    Ok(())
}

impl Db {
    pub(crate) fn recording_preferences(&self) -> anyhow::Result<Option<Map<String, Value>>> {
        let row: Option<(String, String)> = self
            .conn
            .query_row(
                "SELECT payload,digest FROM active_recording_preferences WHERE id=1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        row.map(|(payload, digest)| {
            anyhow::ensure!(
                payload.len() <= MAX_BYTES
                    && crate::media_journal::digest_bytes(payload.as_bytes()) == digest,
                "Recording preferences integrity check failed"
            );
            Ok(serde_json::from_str(&payload)?)
        })
        .transpose()
    }

    pub(crate) fn initialize_recording_preferences(
        &self,
        legacy: Map<String, Value>,
    ) -> anyhow::Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        if self.recording_preferences()?.is_none() {
            let values: Map<String, Value> = legacy
                .into_iter()
                .filter(|(key, _)| KEYS.contains(&key.as_str()))
                .collect();
            let payload = serde_json::to_string(&values)?;
            anyhow::ensure!(payload.len() <= MAX_BYTES, "Recording preferences too large");
            let digest = crate::media_journal::digest_bytes(payload.as_bytes());
            tx.execute(
                "INSERT INTO active_recording_preferences(id,payload,digest) VALUES (1,?1,?2)",
                params![payload, digest],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub(crate) fn update_recording_preferences(
        &self,
        updates: &[(&str, Value)],
    ) -> anyhow::Result<()> {
        anyhow::ensure!(
            updates.iter().all(|(key, _)| KEYS.contains(key)),
            "Invalid recording preference key"
        );
        let tx = self.conn.unchecked_transaction()?;
        let mut values = self
            .recording_preferences()?
            .ok_or_else(|| anyhow::anyhow!("Recording preferences not initialized"))?;
        for (key, value) in updates {
            values.insert((*key).to_owned(), value.clone());
        }
        let payload = serde_json::to_string(&values)?;
        anyhow::ensure!(payload.len() <= MAX_BYTES, "Recording preferences too large");
        let digest = crate::media_journal::digest_bytes(payload.as_bytes());
        tx.execute(
            "UPDATE active_recording_preferences SET payload=?1,digest=?2 WHERE id=1",
            params![payload, digest],
        )?;
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn legacy_import_is_idempotent_and_profile_updates_are_atomic() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("gallery.sqlite");
        let legacy = json!({"recordFps":120,"recordFormat":"mp4","proMicGain":0,"other":true});
        {
            let db = Db::open(&path)?;
            assert!(db.recording_preferences()?.is_none());
            db.initialize_recording_preferences(legacy.as_object().unwrap().clone())?;
            let old = db.recording_preferences()?.unwrap();
            assert!(!old.contains_key("other"));
            assert_eq!(old["proMicGain"], 0);
            db.update_recording_preferences(&[
                ("recordFormat", json!("gif")),
                ("recordFps", json!(50)),
            ])?;
        }
        let db = Db::open(&path)?;
        db.initialize_recording_preferences(legacy.as_object().unwrap().clone())?;
        let committed = db.recording_preferences()?.unwrap();
        assert_eq!(committed["recordFormat"], "gif");
        assert_eq!(committed["recordFps"], 50);
        assert_eq!(committed["proMicGain"], 0);
        db.conn.execute_batch(
            "CREATE TRIGGER reject_active_recording_preferences
             BEFORE UPDATE ON active_recording_preferences
             BEGIN SELECT RAISE(ABORT, 'fixture failure'); END;",
        )?;
        assert!(db
            .update_recording_preferences(&[("recordFps", json!(24)), ("recordMic", json!(true))])
            .is_err());
        assert_eq!(db.recording_preferences()?.unwrap(), committed);
        assert!(db
            .update_recording_preferences(&[("saveFolder", json!("/untrusted"))])
            .is_err());
        db.conn.execute_batch(
            "DROP TRIGGER reject_active_recording_preferences;
             UPDATE active_recording_preferences SET digest=printf('%064d',0);",
        )?;
        assert!(db.recording_preferences().is_err());
        assert!(db.initialize_recording_preferences(Map::new()).is_err());
        Ok(())
    }

    #[test]
    fn empty_legacy_snapshot_is_not_reimported() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        db.initialize_recording_preferences(Map::new())?;
        db.initialize_recording_preferences(json!({"recordFps":120}).as_object().unwrap().clone())?;
        assert_eq!(db.recording_preferences()?, Some(Map::new()));
        Ok(())
    }
}
