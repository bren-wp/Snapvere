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
        );
        CREATE TABLE IF NOT EXISTS editor_project_bindings (
            source TEXT PRIMARY KEY NOT NULL CHECK (length(source) = 64 AND source NOT GLOB '*[^0-9a-f]*'),
            media_id TEXT NOT NULL CHECK (length(media_id) BETWEEN 1 AND 128),
            source_digest TEXT NOT NULL CHECK (length(source_digest) = 64 AND source_digest NOT GLOB '*[^0-9a-f]*')
        );
        CREATE INDEX IF NOT EXISTS idx_editor_project_original
            ON editor_project_bindings(media_id, source_digest)",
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

fn valid_dimensions(width: u64, height: u64) -> bool {
    width > 0 && height > 0 && width <= 32768 && height <= 32768 && width * height <= 50_000_000
}

fn transform_number(value: &serde_json::Value, key: &str, fallback: u64) -> anyhow::Result<u64> {
    let text = value[key]
        .as_str()
        .ok_or_else(|| anyhow::anyhow!("Invalid transform field"))?;
    anyhow::ensure!(
        text.len() <= 10 && text.bytes().all(|b| b.is_ascii_digit()),
        "Invalid transform number"
    );
    if text.is_empty() {
        Ok(fallback)
    } else {
        Ok(text.parse()?)
    }
}

fn validate_transform(
    value: &serde_json::Value,
    source_width: u64,
    source_height: u64,
) -> anyhow::Result<()> {
    let fields = value
        .as_object()
        .ok_or_else(|| anyhow::anyhow!("Invalid project transform"))?;
    let has_effect = fields.contains_key("effect");
    anyhow::ensure!(
        fields.len() == if has_effect { 10 } else { 9 },
        "Invalid transform fields"
    );
    if has_effect {
        anyhow::ensure!(
            matches!(
                value["effect"].as_str(),
                Some("grayscale" | "sepia" | "contrast")
            ),
            "Invalid image effect"
        );
    }
    let x = transform_number(value, "x", 0)?;
    let y = transform_number(value, "y", 0)?;
    anyhow::ensure!(x < source_width && y < source_height, "Invalid crop origin");
    let width = transform_number(value, "width", source_width - x)?;
    let height = transform_number(value, "height", source_height - y)?;
    anyhow::ensure!(
        valid_dimensions(width, height) && width <= source_width - x && height <= source_height - y,
        "Invalid crop dimensions"
    );
    let rotation = value["rotation"].as_u64();
    anyhow::ensure!(
        matches!(rotation, Some(0 | 90 | 180 | 270))
            && value["flipX"].is_boolean()
            && value["flipY"].is_boolean(),
        "Invalid image orientation"
    );
    let (w, h) = if matches!(rotation, Some(90 | 270)) {
        (height, width)
    } else {
        (width, height)
    };
    let output_width = transform_number(value, "outputWidth", w)?;
    let output_height = transform_number(value, "outputHeight", h)?;
    anyhow::ensure!(
        valid_dimensions(output_width, output_height),
        "Invalid output dimensions"
    );
    Ok(())
}

// Mirror the persisted frontend layer contract, including history snapshots.
// Coordinates outside the image are legal for ordinary annotations, but
// redaction and photographic blur must overlap the actual source.
fn bounded_number(value: &serde_json::Value, min: f64, max: f64) -> anyhow::Result<f64> {
    let n = value
        .as_f64()
        .ok_or_else(|| anyhow::anyhow!("Invalid layer number"))?;
    anyhow::ensure!(
        n.is_finite() && n >= min && n <= max,
        "Invalid layer number"
    );
    Ok(n)
}

fn positive_decimal(text: &str) -> bool {
    let bytes = text.as_bytes();
    (1..=9).contains(&bytes.len())
        && matches!(bytes.first(), Some(b'1'..=b'9'))
        && bytes.iter().all(u8::is_ascii_digit)
}

fn validate_layers(layers: &[serde_json::Value], width: u64, height: u64) -> anyhow::Result<()> {
    anyhow::ensure!(layers.len() <= 1000, "Too many project layers");
    let mut ids = std::collections::HashSet::new();
    for layer in layers {
        let fields = layer
            .as_object()
            .ok_or_else(|| anyhow::anyhow!("Invalid layer"))?;
        anyhow::ensure!(
            fields.keys().all(|key| matches!(
                key.as_str(),
                "id" | "tool" | "color" | "size" | "points" | "text" | "opacity" | "hidden"
            )),
            "Unknown layer field"
        );
        let id = layer["id"]
            .as_str()
            .and_then(|id| id.strip_prefix('a'))
            .ok_or_else(|| anyhow::anyhow!("Invalid layer identity"))?;
        anyhow::ensure!(
            positive_decimal(id) && ids.insert(id),
            "Invalid or duplicate layer identity"
        );
        let tool = layer["tool"]
            .as_str()
            .ok_or_else(|| anyhow::anyhow!("Invalid layer tool"))?;
        anyhow::ensure!(
            matches!(
                tool,
                "arrow"
                    | "rect"
                    | "ellipse"
                    | "line"
                    | "pen"
                    | "marker"
                    | "blur"
                    | "softBlur"
                    | "text"
                    | "step"
                    | "redact"
            ),
            "Unknown layer tool"
        );
        let color = layer["color"].as_str().unwrap_or("").as_bytes();
        anyhow::ensure!(
            color.len() == 7 && color[0] == b'#' && color[1..].iter().all(u8::is_ascii_hexdigit),
            "Invalid layer color"
        );
        bounded_number(&layer["size"], 1.0, 112.0)?;
        if let Some(opacity) = fields.get("opacity") {
            bounded_number(opacity, 0.0, 1.0)?;
        }
        if let Some(hidden) = fields.get("hidden") {
            anyhow::ensure!(hidden.is_boolean(), "Invalid layer visibility");
        }
        if let Some(text) = fields.get("text") {
            anyhow::ensure!(
                text.as_str()
                    .is_some_and(|s| s.encode_utf16().count() <= 512),
                "Invalid layer text"
            );
        }
        let points = layer["points"]
            .as_array()
            .ok_or_else(|| anyhow::anyhow!("Invalid layer points"))?;
        anyhow::ensure!((1..=10_000).contains(&points.len()), "Invalid point count");
        if matches!(tool, "text" | "step") {
            let text = layer["text"].as_str().unwrap_or("");
            // ECMAScript trim includes BOM, but not U+0085.
            let trimmed = text
                .trim_matches(|c: char| (c.is_whitespace() && c != '\u{0085}') || c == '\u{feff}');
            anyhow::ensure!(
                points.len() == 1 && !trimmed.is_empty(),
                "Invalid text layer"
            );
            if tool == "step" {
                anyhow::ensure!(positive_decimal(text), "Invalid numbered step");
            }
        } else if !matches!(tool, "pen" | "marker") {
            anyhow::ensure!(points.len() == 2, "Invalid shape point count");
        }
        let mut first = (0.0_f64, 0.0_f64);
        let mut last = first;
        for (index, point) in points.iter().enumerate() {
            anyhow::ensure!(
                point.as_object().is_some_and(|p| p.len() == 2),
                "Invalid layer point"
            );
            last = (
                bounded_number(&point["x"], -10_000_000.0, 10_000_000.0)?,
                bounded_number(&point["y"], -10_000_000.0, 10_000_000.0)?,
            );
            if index == 0 {
                first = last;
            }
        }
        if matches!(tool, "redact" | "softBlur") {
            anyhow::ensure!(
                first.0 != last.0
                    && first.1 != last.1
                    && first.0.max(last.0) > 0.0
                    && first.0.min(last.0) < width as f64
                    && first.1.max(last.1) > 0.0
                    && first.1.min(last.1) < height as f64,
                "Invalid redaction or blur geometry"
            );
        }
    }
    Ok(())
}

// The payload is inert JSON, never a path or native rendering instruction.
// Both native persistence and the renderer validate layers and transforms.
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
        valid_dimensions(width, height),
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
        validate_transform(&snapshot["transform"], width, height)?;
        let layers = snapshot["layers"]
            .as_array()
            .ok_or_else(|| anyhow::anyhow!("Invalid project layers"))?;
        validate_layers(layers, width, height)?;
    }
    Ok(())
}

impl Db {
    /// Reopen a uniquely bound project after a registered original is moved.
    /// Ambiguous legacy keys are deliberately left to the existing path lookup.
    pub(crate) fn unique_bound_editor_source(
        &self,
        media_id: &str,
        source_digest: &str,
    ) -> anyhow::Result<Option<String>> {
        validate_source(source_digest)?;
        let mut stmt = self.conn.prepare(
            "SELECT source FROM editor_project_bindings
             WHERE media_id=?1 AND source_digest=?2 ORDER BY source LIMIT 2",
        )?;
        let mut rows = stmt.query(params![media_id, source_digest])?;
        let Some(row) = rows.next()? else {
            return Ok(None);
        };
        let source: String = row.get(0)?;
        if rows.next()?.is_some() {
            return Ok(None);
        }
        validate_source(&source)?;
        Ok(Some(source))
    }

    fn check_editor_binding(
        &self,
        source: &str,
        media_id: &str,
        source_digest: &str,
    ) -> anyhow::Result<()> {
        validate_source(source)?;
        validate_source(source_digest)?;
        anyhow::ensure!(
            !media_id.is_empty() && media_id.len() <= 128,
            "Invalid editor media identity"
        );
        let binding: Option<(String, String)> = self
            .conn
            .query_row(
                "SELECT media_id, source_digest FROM editor_project_bindings WHERE source=?1",
                params![source],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        if let Some((id, digest)) = binding {
            anyhow::ensure!(
                id == media_id && digest == source_digest,
                "Project belongs to a different registered original"
            );
        }
        Ok(())
    }

    pub(crate) fn load_bound_editor_project(
        &self,
        source: &str,
        recovery: bool,
        previous: bool,
        media_id: &str,
        source_digest: &str,
    ) -> anyhow::Result<Option<String>> {
        self.check_editor_binding(source, media_id, source_digest)?;
        self.load_editor_project(source, recovery, previous)
    }

    fn load_editor_project(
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

    #[cfg(test)]
    fn store_editor_project(
        &self,
        source: &str,
        recovery: bool,
        payload: &str,
    ) -> anyhow::Result<()> {
        self.store_editor_project_inner(source, recovery, payload, None)
    }

    pub(crate) fn store_bound_editor_project(
        &self,
        source: &str,
        recovery: bool,
        payload: &str,
        media_id: &str,
        source_digest: &str,
    ) -> anyhow::Result<()> {
        self.store_editor_project_inner(source, recovery, payload, Some((media_id, source_digest)))
    }

    fn store_editor_project_inner(
        &self,
        source: &str,
        recovery: bool,
        payload: &str,
        binding: Option<(&str, &str)>,
    ) -> anyhow::Result<()> {
        validate_payload(source, payload)?;
        let tx = self.conn.unchecked_transaction()?;
        if let Some((media_id, source_digest)) = binding {
            self.check_editor_binding(source, media_id, source_digest)?;
            // Bind legacy keys on explicit save, preserving every existing slot.
            // A failed snapshot publication rolls the binding back as well.
            tx.execute(
                "INSERT INTO editor_project_bindings(source,media_id,source_digest)
                 VALUES (?1,?2,?3) ON CONFLICT(source) DO NOTHING",
                params![source, media_id, source_digest],
            )?;
        }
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
    fn native_layer_validation_preserves_existing_snapshots() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        let source = "a".repeat(64);
        let mut project: serde_json::Value = serde_json::from_str(&payload(&source, 0))?;
        let layer = serde_json::json!({
            "id": "a1", "tool": "redact", "color": "#000000", "size": 6,
            "points": [{"x": -2, "y": 2}, {"x": 20, "y": 20}]
        });
        project["present"]["layers"] = serde_json::json!([layer.clone()]);
        let original = project.to_string();
        db.store_editor_project(&source, false, &original)?;
        for (key, value) in [
            ("id", serde_json::json!("a01")),
            ("tool", serde_json::json!("unknown")),
            ("color", serde_json::json!("url(test)")),
            ("size", serde_json::json!(0)),
            ("opacity", serde_json::json!(1.1)),
            ("hidden", serde_json::json!("false")),
            ("text", serde_json::json!("a".repeat(513))),
            (
                "points",
                serde_json::json!([{"x": 2, "y": 2}, {"x": 2, "y": 9}]),
            ),
            (
                "points",
                serde_json::json!([{"x": 101, "y": 2}, {"x": 110, "y": 9}]),
            ),
            ("extra", serde_json::json!(true)),
        ] {
            let mut invalid = project.clone();
            invalid["present"]["layers"][0][key] = value;
            assert!(
                db.store_editor_project(&source, false, &invalid.to_string())
                    .is_err(),
                "{key}"
            );
        }
        let mut duplicate = project.clone();
        duplicate["past"] = serde_json::json!([project["present"].clone()]);
        duplicate["past"][0]["layers"] = serde_json::json!([layer.clone(), layer]);
        assert!(validate_payload(&source, &duplicate.to_string()).is_err());
        assert_eq!(
            db.load_editor_project(&source, false, false)?,
            Some(original)
        );
        assert_eq!(db.load_editor_project(&source, false, true)?, None);

        project["present"]["layers"] = serde_json::json!([
            {"id":"a1","tool":"step","color":"#ffffff","size":6,"points":[{"x":5,"y":5}],"text":"7"},
            {"id":"a2","tool":"pen","color":"#123456","size":2,"points":[{"x":-5,"y":1}],"opacity":0.5},
            {"id":"a3","tool":"text","color":"#ffffff","size":24,"points":[{"x":5,"y":5}],"text":"Živjo 🖼"}
        ]);
        db.store_editor_project(&source, true, &project.to_string())?;
        assert_eq!(
            db.load_editor_project(&source, true, false)?,
            Some(project.to_string())
        );
        Ok(())
    }

    #[test]
    fn invalid_transform_cannot_replace_a_saved_project() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        let source = "a".repeat(64);
        let original = payload(&source, 90);
        db.store_editor_project(&source, false, &original)?;
        let base: serde_json::Value = serde_json::from_str(&original)?;
        for (field, invalid) in [
            ("x", serde_json::json!("100")),
            ("width", serde_json::json!("101")),
            ("height", serde_json::json!("0")),
            ("y", serde_json::json!("-1")),
            ("rotation", serde_json::json!(45)),
            ("flipX", serde_json::json!("false")),
            ("outputWidth", serde_json::json!("32769")),
            ("outputHeight", serde_json::json!("9999999999")),
            ("effect", serde_json::json!(null)),
            ("extra", serde_json::json!(true)),
        ] {
            let mut candidate = base.clone();
            candidate["present"]["transform"][field] = invalid;
            assert!(db
                .store_editor_project(&source, false, &candidate.to_string())
                .is_err());
        }
        let mut candidate = base.clone();
        candidate["present"]["transform"]["outputWidth"] = serde_json::json!("10000");
        candidate["present"]["transform"]["outputHeight"] = serde_json::json!("10000");
        assert!(validate_payload(&source, &candidate.to_string()).is_err());
        let mut candidate = base.clone();
        candidate["past"] = serde_json::json!([base["present"].clone()]);
        candidate["past"][0]["transform"]["rotation"] = serde_json::json!(13);
        assert!(validate_payload(&source, &candidate.to_string()).is_err());
        assert_eq!(
            db.load_editor_project(&source, false, false)?,
            Some(original)
        );
        assert_eq!(db.load_editor_project(&source, false, true)?, None);

        let mut valid = base;
        valid["present"]["transform"]["effect"] = serde_json::json!("sepia");
        valid["present"]["transform"]["x"] = serde_json::json!("001");
        valid["present"]["transform"]["outputWidth"] = serde_json::json!("200");
        db.store_editor_project(&source, false, &valid.to_string())?;
        Ok(())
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
    fn bound_project_rejects_other_registered_originals_after_reopen() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let path = folder.path().join("gallery.sqlite");
        let source = "a".repeat(64);
        let digest = "b".repeat(64);
        let saved = payload(&source, 90);
        let recovery = payload(&source, 180);
        {
            let db = Db::open(&path)?;
            db.store_editor_project(&source, false, &saved)?;
            assert_eq!(
                db.load_bound_editor_project(&source, false, false, "original", &digest)?,
                Some(saved.clone())
            );
            db.store_bound_editor_project(&source, true, &recovery, "original", &digest)?;
        }
        let db = Db::open(&path)?;
        assert_eq!(
            db.load_bound_editor_project(&source, false, false, "original", &digest)?,
            Some(saved.clone())
        );
        assert_eq!(
            db.load_bound_editor_project(&source, true, false, "original", &digest)?,
            Some(recovery.clone())
        );
        for (id, changed) in [("other", digest.clone()), ("original", "c".repeat(64))] {
            assert!(db
                .load_bound_editor_project(&source, false, false, id, &changed)
                .is_err());
            assert!(db
                .store_bound_editor_project(&source, true, &saved, id, &changed)
                .is_err());
        }
        assert_eq!(
            db.load_bound_editor_project(&source, true, false, "original", &digest)?,
            Some(recovery)
        );
        Ok(())
    }

    #[test]
    fn unique_bound_source_survives_reopen_without_guessing_ambiguous_keys() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let path = folder.path().join("gallery.sqlite");
        let source = "a".repeat(64);
        let digest = "b".repeat(64);
        let other = "c".repeat(64);
        {
            let db = Db::open(&path)?;
            assert_eq!(db.unique_bound_editor_source("original", &digest)?, None);
            db.store_bound_editor_project(
                &source,
                true,
                &payload(&source, 90),
                "original",
                &digest,
            )?;
        }
        let db = Db::open(&path)?;
        assert_eq!(
            db.unique_bound_editor_source("original", &digest)?,
            Some(source.clone())
        );
        assert_eq!(db.unique_bound_editor_source("other", &digest)?, None);
        assert_eq!(db.unique_bound_editor_source("original", &other)?, None);
        db.store_bound_editor_project(&other, false, &payload(&other, 180), "original", &digest)?;
        assert_eq!(db.unique_bound_editor_source("original", &digest)?, None);
        assert!(db
            .load_bound_editor_project(&source, true, false, "original", &digest)?
            .is_some());
        assert!(db
            .load_bound_editor_project(&other, false, false, "original", &digest)?
            .is_some());
        Ok(())
    }

    #[test]
    fn failed_first_bound_write_rolls_back_identity() -> anyhow::Result<()> {
        let db = Db::open_in_memory()?;
        let source = "a".repeat(64);
        let digest = "b".repeat(64);
        let saved = payload(&source, 90);
        db.conn.execute_batch(
            "CREATE TRIGGER reject_bound_project BEFORE INSERT ON editor_project_slots
             BEGIN SELECT RAISE(ABORT, 'fixture failure'); END;",
        )?;
        assert!(db
            .store_bound_editor_project(&source, false, &saved, "original", &digest)
            .is_err());
        db.conn
            .execute_batch("DROP TRIGGER reject_bound_project;")?;
        db.store_bound_editor_project(&source, false, &saved, "other", &digest)?;
        assert_eq!(
            db.load_bound_editor_project(&source, false, false, "other", &digest)?,
            Some(saved)
        );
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
