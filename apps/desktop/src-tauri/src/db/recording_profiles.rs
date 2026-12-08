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
        );
        CREATE TABLE IF NOT EXISTS startup_recording_profile (
            id INTEGER PRIMARY KEY CHECK (id=1),
            slot INTEGER NOT NULL CHECK (slot BETWEEN 0 AND 5)
        );
        CREATE TABLE IF NOT EXISTS recording_profile_destinations (
            slot INTEGER PRIMARY KEY CHECK (slot BETWEEN 0 AND 5),
            path TEXT NOT NULL CHECK (length(path) BETWEEN 1 AND 32767)
        )",
    )?;
    Ok(())
}

fn write_catalog_snapshot(conn: &Connection, previous: bool, value: &Value) -> anyhow::Result<()> {
    let payload = serde_json::to_string(value)?;
    anyhow::ensure!(
        payload.len() <= MAX_BYTES,
        "Recording profile catalog exceeds storage limit"
    );
    let digest = crate::media_journal::digest_bytes(payload.as_bytes());
    conn.execute(
        "INSERT INTO recording_profile_catalog(previous,payload,digest)
         VALUES (?1,?2,?3)
         ON CONFLICT(previous) DO UPDATE SET
             payload=excluded.payload,digest=excluded.digest",
        params![previous, payload, digest],
    )?;
    Ok(())
}

impl Db {
    pub(crate) fn recording_profile_destinations(&self) -> anyhow::Result<Vec<Option<String>>> {
        let mut result = vec![None; 6];
        let mut statement = self
            .conn
            .prepare("SELECT slot,path FROM recording_profile_destinations ORDER BY slot")?;
        let rows = statement.query_map([], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
        })?;
        for row in rows {
            let (index, path) = row?;
            anyhow::ensure!((0..6).contains(&index), "Invalid recording profile slot");
            result[index as usize] = Some(path);
        }
        Ok(result)
    }

    pub(crate) fn set_recording_profile_destination(
        &self,
        legacy: Value,
        index: usize,
        expected: &Value,
        destination: Option<&str>,
    ) -> anyhow::Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        let catalog = self.recording_profile_catalog(legacy)?;
        anyhow::ensure!(
            index < 6 && !expected.is_null() && catalog.get(index) == Some(expected),
            "Recording profile changed"
        );
        if self.recording_profile_snapshot(false)?.is_none() {
            write_catalog_snapshot(&tx, true, &catalog)?;
            write_catalog_snapshot(&tx, false, &catalog)?;
        }
        if let Some(path) = destination {
            anyhow::ensure!(
                std::path::Path::new(path).is_absolute()
                    && std::path::Path::new(path).is_dir(),
                "Recording destination is unavailable"
            );
            tx.execute(
                "INSERT INTO recording_profile_destinations(slot,path) VALUES (?1,?2)
                 ON CONFLICT(slot) DO UPDATE SET path=excluded.path",
                params![index as i64, path],
            )?;
        } else {
            tx.execute(
                "DELETE FROM recording_profile_destinations WHERE slot=?1",
                params![index as i64],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub(crate) fn startup_recording_profile_slot(&self) -> anyhow::Result<Option<usize>> {
        let slot: Option<i64> = self
            .conn
            .query_row(
                "SELECT slot FROM startup_recording_profile WHERE id=1",
                [],
                |row| row.get(0),
            )
            .optional()?;
        slot.map(|index| {
            anyhow::ensure!((0..6).contains(&index), "Invalid startup profile slot");
            Ok(index as usize)
        })
        .transpose()
    }

    pub(crate) fn set_startup_recording_profile(
        &self,
        legacy: Value,
        index: Option<usize>,
    ) -> anyhow::Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        if let Some(index) = index {
            let catalog = self.recording_profile_catalog(legacy)?;
            anyhow::ensure!(
                index < 6 && catalog.get(index).is_some_and(|entry| !entry.is_null()),
                "Startup profile slot is empty"
            );
            if self.recording_profile_snapshot(false)?.is_none() {
                write_catalog_snapshot(&tx, true, &catalog)?;
                write_catalog_snapshot(&tx, false, &catalog)?;
            }
            tx.execute(
                "INSERT INTO startup_recording_profile(id,slot) VALUES(1,?1)
                 ON CONFLICT(id) DO UPDATE SET slot=excluded.slot",
                params![index as i64],
            )?;
        } else {
            tx.execute("DELETE FROM startup_recording_profile WHERE id=1", [])?;
        }
        tx.commit()?;
        Ok(())
    }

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
        self.change_recording_profile_catalog(legacy, None, change)
    }

    pub(crate) fn duplicate_recording_profile_catalog(
        &self,
        legacy: Value,
        source: usize,
        change: impl FnOnce(Value) -> Result<Vec<Value>, String>,
    ) -> anyhow::Result<Vec<Value>> {
        self.change_recording_profile_catalog(legacy, Some(source), change)
    }

    fn change_recording_profile_catalog(
        &self,
        legacy: Value,
        duplicate_source: Option<usize>,
        change: impl FnOnce(Value) -> Result<Vec<Value>, String>,
    ) -> anyhow::Result<Vec<Value>> {
        let tx = self.conn.unchecked_transaction()?;
        let current = self.recording_profile_catalog(legacy)?;
        let entries = change(current.clone()).map_err(anyhow::Error::msg)?;
        let next = Value::Array(entries.clone());
        // Rotation, publication and clearing a deleted startup slot are atomic.
        if current != next || self.recording_profile_snapshot(false)?.is_none() {
            write_catalog_snapshot(&tx, true, &current)?;
            write_catalog_snapshot(&tx, false, &next)?;
        }
        if self
            .startup_recording_profile_slot()?
            .is_some_and(|index| entries.get(index).is_none_or(Value::is_null))
        {
            tx.execute("DELETE FROM startup_recording_profile WHERE id=1", [])?;
        }
        for index in 0..6 {
            if entries.get(index).is_none_or(Value::is_null) {
                tx.execute(
                    "DELETE FROM recording_profile_destinations WHERE slot=?1",
                    params![index as i64],
                )?;
            }
        }
        if let Some(source) = duplicate_source {
            let destination = (0..6)
                .find(|&index| {
                    current.get(index).is_none_or(Value::is_null)
                        && entries.get(index).is_some_and(|entry| !entry.is_null())
                })
                .ok_or_else(|| anyhow::anyhow!("Missing duplicated profile"))?;
            tx.execute(
                "INSERT INTO recording_profile_destinations(slot,path)
                 SELECT ?1,path FROM recording_profile_destinations WHERE slot=?2
                 ON CONFLICT(slot) DO UPDATE SET path=excluded.path",
                params![destination as i64, source as i64],
            )?;
        }
        tx.commit()?;
        Ok(entries)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn profile_destination_survives_duplicate_and_is_removed_with_slot() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("profiles.sqlite");
        let folder = dir.path().to_str().unwrap();
        let profile = serde_json::json!({"name":"Tutorial"});
        let legacy = serde_json::json!([profile.clone(), null, {"future":true}]);
        {
            let db = Db::open(&path)?;
            db.set_recording_profile_destination(legacy.clone(), 0, &profile, Some(folder))?;
            assert!(db
                .set_recording_profile_destination(Value::Null, 0, &Value::Null, Some(folder))
                .is_err());
            db.duplicate_recording_profile_catalog(Value::Null, 0, |mut value| {
                value[1] = value[0].clone();
                Ok(value.as_array().unwrap().clone())
            })?;
        }
        let db = Db::open(&path)?;
        assert_eq!(
            db.recording_profile_destinations()?[1].as_deref(),
            Some(folder)
        );
        db.update_recording_profile_catalog(Value::Null, |mut value| {
            value[0] = Value::Null;
            Ok(value.as_array().unwrap().clone())
        })?;
        let destinations = db.recording_profile_destinations()?;
        assert!(destinations[0].is_none());
        assert_eq!(destinations[1].as_deref(), Some(folder));
        assert_eq!(db.recording_profile_catalog(Value::Null)?[2], legacy[2]);
        Ok(())
    }

    #[test]
    fn startup_slot_persists_and_clears_atomically_with_deleted_profile() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("profiles.sqlite");
        let legacy = serde_json::json!([{"name":"old"},null,{"future":true}]);
        {
            let db = Db::open(&path)?;
            assert!(db
                .set_startup_recording_profile(legacy.clone(), Some(1))
                .is_err());
            db.set_startup_recording_profile(legacy.clone(), Some(0))?;
            assert_eq!(db.startup_recording_profile_slot()?, Some(0));
        }
        let db = Db::open(&path)?;
        assert_eq!(db.recording_profile_catalog(Value::Null)?, legacy);
        db.update_recording_profile_catalog(Value::Null, |mut value| {
            value[0]["name"] = serde_json::json!("renamed");
            Ok(value.as_array().unwrap().clone())
        })?;
        assert_eq!(db.startup_recording_profile_slot()?, Some(0));
        db.conn.execute_batch(
            "CREATE TRIGGER reject_startup_clear BEFORE DELETE ON startup_recording_profile
             BEGIN SELECT RAISE(ABORT, 'fixture failure'); END;",
        )?;
        let remove = |mut value: Value| {
            value[0] = Value::Null;
            Ok(value.as_array().unwrap().clone())
        };
        assert!(db
            .update_recording_profile_catalog(Value::Null, remove)
            .is_err());
        assert_eq!(db.startup_recording_profile_slot()?, Some(0));
        assert_eq!(
            db.recording_profile_catalog(Value::Null)?[0]["name"],
            "renamed"
        );
        db.conn
            .execute_batch("DROP TRIGGER reject_startup_clear;")?;
        let next = db.update_recording_profile_catalog(Value::Null, remove)?;
        assert_eq!(db.startup_recording_profile_slot()?, None);
        assert!(next[0].is_null());
        assert_eq!(next[2], legacy[2]);
        Ok(())
    }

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
