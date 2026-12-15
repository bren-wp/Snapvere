// Snapvere by Brendigo
//! Atomic gallery metadata mutations shared by individual and batch actions.

use super::*;
use std::collections::HashSet;

impl Db {
    pub(crate) fn change_batch_tag(
        &self,
        ids: &[String],
        tag: &str,
        add: bool,
    ) -> anyhow::Result<()> {
        let tag = tag.trim();
        anyhow::ensure!(
            !ids.is_empty() && ids.len() <= 100,
            "Invalid selection size"
        );
        anyhow::ensure!(
            !tag.is_empty() && tag.chars().count() <= 64 && !tag.chars().any(char::is_control),
            "Invalid tag"
        );
        let mut seen = HashSet::with_capacity(ids.len());
        for id in ids {
            anyhow::ensure!(
                !id.is_empty() && id.len() <= 128 && seen.insert(id),
                "Invalid or duplicate gallery media id"
            );
        }
        // Reserve the writer before checking journal ownership. A deferred
        // read transaction can fail its write upgrade under WAL contention.
        let tx = rusqlite::Transaction::new_unchecked(
            &self.conn,
            rusqlite::TransactionBehavior::Immediate,
        )?;
        {
            let mut available = tx.prepare(
                "SELECT EXISTS(SELECT 1 FROM screenshots s WHERE s.id = ?1
                    AND NOT EXISTS (SELECT 1 FROM pending_deletions p WHERE p.id = s.id)
                    AND NOT EXISTS (SELECT 1 FROM pending_renames r WHERE r.id = s.id))",
            )?;
            for id in ids {
                let found: bool = available.query_row(params![id], |row| row.get(0))?;
                anyhow::ensure!(found, "Gallery item is unavailable");
            }
        }
        if add {
            tx.execute("INSERT OR IGNORE INTO tags(name) VALUES (?1)", params![tag])?;
        }
        {
            let mut mutation = tx.prepare(if add {
                "INSERT OR IGNORE INTO screenshot_tags(screenshot_id, tag_id)
                 VALUES (?1, (SELECT id FROM tags WHERE name = ?2))"
            } else {
                "DELETE FROM screenshot_tags WHERE screenshot_id = ?1
                 AND tag_id = (SELECT id FROM tags WHERE name = ?2)"
            })?;
            for id in ids {
                mutation.execute(params![id, tag])?;
            }
        }
        tx.commit()?;
        Ok(())
    }
}
