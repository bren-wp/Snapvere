// Snapvere by Brendigo
//! Derived gallery search indexes; original names and tags remain authoritative.

use rusqlite::Connection;

pub(super) fn ensure(conn: &Connection, previous_version: i64) -> anyhow::Result<()> {
    conn.execute_batch(include_str!("search.sql"))?;
    if previous_version < 5 {
        // Rebuild only during migration, within the caller's transaction.
        conn.execute_batch(
            "DELETE FROM gallery_name_fts;
             DELETE FROM gallery_tag_fts;
             INSERT INTO gallery_name_fts(media_id, name) SELECT id, name FROM screenshots;
             INSERT INTO gallery_tag_fts(rowid, name) SELECT id, name FROM tags;",
        )?;
    }
    Ok(())
}

pub(super) fn clause(query: &str) -> &'static str {
    // The FTS5 trigram index accelerates LIKE without ESCAPE. Preserve literal
    // wildcard behavior and short/unicode search with the original predicate.
    if query.len() >= 3
        && query.is_ascii()
        && !query.bytes().any(|b| matches!(b, b'%' | b'_' | b'\\' | 0))
    {
        "s.id IN (
            SELECT media_id FROM gallery_name_fts WHERE name LIKE ?1
            UNION
            SELECT st.screenshot_id FROM screenshot_tags st
            JOIN gallery_tag_fts f ON st.tag_id = f.rowid WHERE f.name LIKE ?1
            UNION
            SELECT media_id FROM gallery_ocr_fts WHERE text LIKE ?1
            UNION
            SELECT m.media_id FROM manual_collection_members m
            JOIN manual_collections c ON c.id=m.collection_id WHERE c.name LIKE ?1
        )"
    } else {
        r#"?1 = '' OR s.name LIKE ?1 ESCAPE '\'
            OR EXISTS (
                SELECT 1 FROM screenshot_tags st
                JOIN tags t ON t.id = st.tag_id
                WHERE st.screenshot_id = s.id AND t.name LIKE ?1 ESCAPE '\'
            )
            OR EXISTS (SELECT 1 FROM media_ocr o
                WHERE o.screenshot_id=s.id AND o.text LIKE ?1 ESCAPE '\')
            OR EXISTS (SELECT 1 FROM manual_collection_members m
                JOIN manual_collections c ON c.id=m.collection_id
                WHERE m.media_id=s.id AND c.name LIKE ?1 ESCAPE '\')"#
    }
}
