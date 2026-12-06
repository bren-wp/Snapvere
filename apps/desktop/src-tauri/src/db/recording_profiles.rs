// Snapvere by Brendigo
//! Durable recording profile catalog. Legacy settings remain an import source.
use super::*;
use serde_json::Value;

const MAX_BYTES: usize = 1024 * 1024;

pub(super) fn ensure(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS recording_profile_catalog (
            previous INTEGER PRIMARY KEY CHECK (previous IN (0,1)),
            payload TEXT NOT NULL CHECK (json_valid(payload)
                AND length(CAST(payload AS BLOB)) BETWEEN 1 AND 1048576),
            digest TEXT NOT NULL CHECK (length(digest)=64
                AND digest NOT GLOB '*[^0-9a-f]*')
        )",
    )?;
    Ok(())
}

impl Db {
    fn recording_profile_snapshot(&self, previous: bool) -> anyhow::Result<Option<Value>> {
        let row: Option<(String, String)> = self
            .conn
            .query_row(
                "SELECT payload,digest FROM recording_profile_catalog WHERE previous=?1",
                params![previous],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        row.map(|(payload, digest)| {
            anyhow::ensure!(
                payload.len() <= MAX_BYTES
                    && crate::media_journal::digest_bytes(payload.as_bytes()) == digest,
                "Recording profile catalog integrity check failed"
            );
            Ok(serde_json::from_str(&payload)?)
        })
        .transpose()
    }

    pub(crate) fn recording_profile_catalog(&self, legacy: Value) -> anyhow::Result<Value> {
        Ok(self.recording_profile_snapshot(false)?.unwrap_or(legacy))
    }

    pub(crate) fn update_recording_profile_catalog(
        &self,
        legacy: Value,
        change: impl FnOnce(Value) -> Result<Vec<Value>, String>,
    ) -> anyhow::Result<Vec<Value>> {
        let tx = self.conn.unchecked_transaction()?;
        let current = self.recording_profile_catalog(legacy)?;
        let entries = change(current.clone()).map_err(anyhow::Error::msg)?;
        let next = Value::Array(entries.clone());
        let old_payload = serde_json::to_string(&current)?;
        let new_payload = serde_json::to_string(&next)?;
        anyhow::ensure!(
            old_payload.len() <= MAX_BYTES && new_payload.len() <= MAX_BYTES,
            "Recording profile catalog exceeds storage limit"
        );
        // Retain the previous committed catalog (including the exact imported
        // legacy value). Rotation and publication succeed or roll back together.
        if current != next || self.recording_profile_snapshot(false)?.is_none() {
            for (previous, payload) in [(true, old_payload), (false, new_payload)] {
                let digest = crate::media_journal::digest_bytes(payload.as_bytes());
                tx.execute(
                    "INSERT INTO recording_profile_catalog(previous,payload,digest)
                     VALUES (?1,?2,?3)
                     ON CONFLICT(previous) DO UPDATE SET
                         payload=excluded.payload,digest=excluded.digest",
                    params![previous, payload, digest],
                )?;
            }
        }
        tx.commit()?;
        Ok(entries)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_migration_reopen_and_failed_publication_preserve_records() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("gallery.sqlite");
        let legacy = serde_json::json!([{"name":"old"},{"future":true},null]);
        let next = serde_json::json!([{"name":"old"},{"future":true},{"name":"new"}]);
        {
            let db = Db::open(&path)?;
            assert_eq!(db.recording_profile_catalog(legacy.clone())?, legacy);
            db.update_recording_profile_catalog(legacy.clone(), |mut value| {
                value[2] = serde_json::json!({"name":"new"});
                Ok(value.as_array().unwrap().clone())
            })?;
            assert_eq!(db.recording_profile_snapshot(true)?, Some(legacy.clone()));
        }
        let db = Db::open(&path)?;
        assert_eq!(db.recording_profile_catalog(Value::Null)?, next);
        db.conn.execute_batch(
            "CREATE TRIGGER reject_profile BEFORE UPDATE ON recording_profile_catalog
             WHEN NEW.previous=0 BEGIN SELECT RAISE(ABORT, 'fixture failure'); END;",
        )?;
        assert!(db
            .update_recording_profile_catalog(Value::Null, |mut value| {
                value[0] = Value::Null;
                Ok(value.as_array().unwrap().clone())
            })
            .is_err());
        assert_eq!(db.recording_profile_catalog(Value::Null)?, next);
        assert_eq!(db.recording_profile_snapshot(true)?, Some(legacy));
        db.conn.execute_batch(
            "DROP TRIGGER reject_profile;
             UPDATE recording_profile_catalog SET digest=printf('%064d',0)
             WHERE previous=0;",
        )?;
        assert!(db.recording_profile_catalog(Value::Null).is_err());
        Ok(())
    }
}
