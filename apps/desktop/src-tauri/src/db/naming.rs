// Snapvere by Brendigo
//! Portable filename templates, sharing the existing durable media sequence.

use super::*;

pub(super) fn ensure(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS media_name_settings (
             singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
             template TEXT NOT NULL CHECK (length(template) BETWEEN 5 AND 80)
         );
         INSERT OR IGNORE INTO media_name_settings(singleton, template)
             VALUES (1, 'Snapvere_{seq}');",
    )?;
    Ok(())
}

pub(super) fn validate(template: &str) -> anyhow::Result<()> {
    anyhow::ensure!(template.len() <= 80, "Filename template is too long");
    let prefix = template
        .strip_suffix("{seq}")
        .ok_or_else(|| anyhow::anyhow!("Filename template must end with {{seq}}"))?;
    anyhow::ensure!(
        prefix.matches("{date}").count() <= 1,
        "Only one date token is allowed"
    );
    anyhow::ensure!(
        prefix
            .replace("{date}", "")
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-')),
        "Filename template contains unsupported characters"
    );
    Ok(())
}

pub(super) fn render(template: &str, sequence: i64, date: &str) -> anyhow::Result<String> {
    validate(template)?;
    anyhow::ensure!(sequence > 0, "Invalid media sequence");
    Ok(template
        .replace("{date}", date)
        .replace("{seq}", &sequence.to_string()))
}

impl Db {
    pub(crate) fn media_name_template(&self) -> anyhow::Result<String> {
        Ok(self.conn.query_row(
            "SELECT template FROM media_name_settings WHERE singleton = 1",
            [],
            |row| row.get(0),
        )?)
    }

    pub(crate) fn set_media_name_template(&self, template: &str) -> anyhow::Result<()> {
        validate(template)?;
        self.conn.execute(
            "UPDATE media_name_settings SET template = ?1 WHERE singleton = 1",
            params![template],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn templates_preserve_sequence_and_reject_paths_and_unknown_tokens() {
        assert_eq!(
            render("Snapvere_{date}_{seq}", 42, "2026-12-03").unwrap(),
            "Snapvere_2026-12-03_42"
        );
        assert_eq!(render("{seq}", 1, "2026-12-03").unwrap(), "1");
        for bad in [
            "",
            "Snapvere",
            "../{seq}",
            "C:\\{seq}",
            "{seq}_{seq}",
            "{date}_{date}_{seq}",
            "{unknown}_{seq}",
            "name.{seq}",
        ] {
            assert!(validate(bad).is_err(), "{bad}");
        }
    }
}
