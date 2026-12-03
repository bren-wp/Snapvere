// Snapvere by Brendigo
//! Durable smart collections and one-time migration from WebView storage.

use super::*;
use crate::models::SmartCollection;

const LIMIT: usize = 12;

pub(super) fn ensure(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS smart_collections (
             name TEXT NOT NULL UNIQUE,
             query TEXT NOT NULL,
             filter TEXT NOT NULL CHECK (filter IN ('all', 'images', 'videos', 'favorites'))
         );
         CREATE TABLE IF NOT EXISTS collection_migration (
             singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
             imported INTEGER NOT NULL CHECK (imported IN (0, 1))
         );
         INSERT OR IGNORE INTO collection_migration VALUES (1, 0);",
    )?;
    Ok(())
}

fn validate_name(name: &str) -> anyhow::Result<()> {
    anyhow::ensure!(
        !name.is_empty()
            && name.trim() == name
            && name.chars().count() <= 48
            && !name.chars().any(char::is_control),
        "Invalid collection name"
    );
    Ok(())
}

fn validate(item: &SmartCollection) -> anyhow::Result<()> {
    validate_name(&item.name)?;
    anyhow::ensure!(
        item.query.chars().count() <= 128 && !item.query.chars().any(char::is_control),
        "Invalid collection query"
    );
    anyhow::ensure!(
        matches!(
            item.filter.as_str(),
            "all" | "images" | "videos" | "favorites"
        ),
        "Invalid collection filter"
    );
    Ok(())
}

fn list(conn: &Connection) -> anyhow::Result<Vec<SmartCollection>> {
    let mut stmt =
        conn.prepare("SELECT name, query, filter FROM smart_collections ORDER BY rowid LIMIT 12")?;
    let rows = stmt.query_map([], |row| {
        Ok(SmartCollection {
            name: row.get(0)?,
            query: row.get(1)?,
            filter: row.get(2)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn insert(conn: &Connection, item: &SmartCollection) -> anyhow::Result<()> {
    validate(item)?;
    let count: i64 = conn.query_row("SELECT count(*) FROM smart_collections", [], |row| {
        row.get(0)
    })?;
    anyhow::ensure!(count < LIMIT as i64, "Collection limit reached");
    conn.execute(
        "INSERT INTO smart_collections(name, query, filter) VALUES (?1, ?2, ?3)",
        params![item.name, item.query, item.filter],
    )?;
    Ok(())
}

impl Db {
    pub(crate) fn import_smart_collections(
        &self,
        legacy: &[SmartCollection],
    ) -> anyhow::Result<Vec<SmartCollection>> {
        anyhow::ensure!(legacy.len() <= LIMIT, "Too many legacy collections");
        let tx = self.conn.unchecked_transaction()?;
        let imported: i64 = tx.query_row(
            "SELECT imported FROM collection_migration WHERE singleton = 1",
            [],
            |row| row.get(0),
        )?;
        if imported == 0 {
            for item in legacy {
                insert(&tx, item)?;
            }
            tx.execute(
                "UPDATE collection_migration SET imported = 1 WHERE singleton = 1",
                [],
            )?;
        }
        let items = list(&tx)?;
        tx.commit()?;
        Ok(items)
    }

    pub(crate) fn save_smart_collection(
        &self,
        item: &SmartCollection,
    ) -> anyhow::Result<Vec<SmartCollection>> {
        let tx = self.conn.unchecked_transaction()?;
        insert(&tx, item)?;
        let items = list(&tx)?;
        tx.commit()?;
        Ok(items)
    }

    pub(crate) fn remove_smart_collection(
        &self,
        name: &str,
    ) -> anyhow::Result<Vec<SmartCollection>> {
        validate_name(name)?;
        let tx = self.conn.unchecked_transaction()?;
        let removed = tx.execute(
            "DELETE FROM smart_collections WHERE name = ?1",
            params![name],
        )?;
        anyhow::ensure!(removed == 1, "Collection unavailable");
        let items = list(&tx)?;
        tx.commit()?;
        Ok(items)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(name: &str) -> SmartCollection {
        SmartCollection {
            name: name.to_owned(),
            query: "project".to_owned(),
            filter: "favorites".to_owned(),
        }
    }

    #[test]
    fn migrates_once_preserves_definitions_and_does_not_restore_removed_entries(
    ) -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let path = folder.path().join("gallery.sqlite");
        let legacy = vec![item("Existing")];
        {
            let db = Db::open(&path)?;
            assert_eq!(db.import_smart_collections(&legacy)?, legacy);
            assert!(db.save_smart_collection(&item("Existing")).is_err());
            assert!(db.remove_smart_collection("Existing")?.is_empty());
            db.save_smart_collection(&item("New"))?;
        }
        let db = Db::open(&path)?;
        assert_eq!(db.import_smart_collections(&legacy)?, vec![item("New")]);
        Ok(())
    }

    #[test]
    fn failed_migration_is_atomic() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        assert!(db
            .import_smart_collections(&[item("Good"), item("")])
            .is_err());
        assert_eq!(
            db.import_smart_collections(&[item("Good")])?,
            vec![item("Good")]
        );
        Ok(())
    }
}
