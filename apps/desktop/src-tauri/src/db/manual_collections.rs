// Snapvere by Brendigo
//! Manual collection membership is independent of media paths and quarantine.

use super::*;
use crate::models::ManualCollection;
use std::collections::HashSet;

pub(super) fn ensure(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS manual_collections (
             id TEXT PRIMARY KEY NOT NULL,
             name TEXT NOT NULL UNIQUE
         );
         CREATE TABLE IF NOT EXISTS manual_collection_members (
             collection_id TEXT NOT NULL REFERENCES manual_collections(id) ON DELETE CASCADE,
             media_id TEXT NOT NULL,
             PRIMARY KEY (collection_id, media_id)
         );
         CREATE INDEX IF NOT EXISTS idx_manual_members_media
             ON manual_collection_members(media_id);
         CREATE TRIGGER IF NOT EXISTS manual_member_insert
         AFTER INSERT ON manual_collection_members BEGIN
             UPDATE gallery_revision SET revision = revision + 1 WHERE singleton = 1;
         END;
         CREATE TRIGGER IF NOT EXISTS manual_member_delete
         AFTER DELETE ON manual_collection_members BEGIN
             UPDATE gallery_revision SET revision = revision + 1 WHERE singleton = 1;
         END;",
    )?;
    Ok(())
}

pub(super) fn validate_id(id: &str) -> anyhow::Result<()> {
    let parsed = uuid::Uuid::parse_str(id)?;
    anyhow::ensure!(parsed.to_string() == id, "Invalid collection id");
    Ok(())
}

impl Db {
    pub(crate) fn list_manual_collections(&self) -> anyhow::Result<Vec<ManualCollection>> {
        let mut stmt = self.conn.prepare(
            "SELECT c.id, c.name, count(s.id)
             FROM manual_collections c
             LEFT JOIN manual_collection_members m ON c.id = m.collection_id
             LEFT JOIN screenshots s ON m.media_id = s.id
             GROUP BY c.id, c.name ORDER BY c.name, c.id LIMIT 100",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(ManualCollection {
                id: row.get(0)?,
                name: row.get(1)?,
                count: row.get::<_, i64>(2)? as u64,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub(crate) fn create_manual_collection(&self, name: &str) -> anyhow::Result<ManualCollection> {
        anyhow::ensure!(
            !name.is_empty() && name.chars().count() <= 48 && !name.chars().any(char::is_control),
            "Invalid collection name"
        );
        let tx = self.conn.unchecked_transaction()?;
        let count: i64 = tx.query_row("SELECT count(*) FROM manual_collections", [], |row| {
            row.get(0)
        })?;
        anyhow::ensure!(count < 100, "Collection limit reached");
        let id = uuid::Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO manual_collections(id, name) VALUES (?1, ?2)",
            params![id, name],
        )?;
        tx.commit()?;
        Ok(ManualCollection {
            id,
            name: name.to_owned(),
            count: 0,
        })
    }

    pub(crate) fn remove_manual_collection(&self, id: &str) -> anyhow::Result<()> {
        validate_id(id)?;
        let changed = self
            .conn
            .execute("DELETE FROM manual_collections WHERE id = ?1", params![id])?;
        anyhow::ensure!(changed == 1, "Collection unavailable");
        Ok(())
    }

    pub(crate) fn change_manual_members(
        &self,
        id: &str,
        ids: &[String],
        add: bool,
    ) -> anyhow::Result<()> {
        validate_id(id)?;
        anyhow::ensure!(
            !ids.is_empty() && ids.len() <= 100,
            "Invalid selection size"
        );
        let tx = self.conn.unchecked_transaction()?;
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM manual_collections WHERE id = ?1)",
            params![id],
            |row| row.get(0),
        )?;
        anyhow::ensure!(exists, "Collection unavailable");
        let mut seen = HashSet::new();
        for media in ids {
            anyhow::ensure!(
                !media.is_empty() && media.len() <= 128 && seen.insert(media),
                "Invalid or duplicate media id"
            );
            let available: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM screenshots s WHERE s.id = ?1
                 AND NOT EXISTS (SELECT 1 FROM pending_deletions p WHERE p.id = s.id)
                 AND NOT EXISTS (SELECT 1 FROM pending_renames r WHERE r.id = s.id))",
                params![media],
                |row| row.get(0),
            )?;
            anyhow::ensure!(available, "Gallery item is unavailable");
        }
        for media in ids {
            if add {
                tx.execute(
                    "INSERT OR IGNORE INTO manual_collection_members(collection_id, media_id)
                     VALUES (?1, ?2)",
                    params![id, media],
                )?;
            } else {
                tx.execute(
                    "DELETE FROM manual_collection_members WHERE collection_id = ?1 AND media_id = ?2",
                    params![id, media],
                )?;
            }
        }
        tx.commit()?;
        Ok(())
    }
}
