//! Snapvere by Brendigo — typed gallery pagination cursor validation.

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalleryCursor {
    created_at: i64,
    id: String,
    size_bytes: Option<i64>,
}

impl GalleryCursor {
    pub(super) fn validated(&self, order: &str) -> Result<(i64, &str), String> {
        if self.id.is_empty() || self.id.len() > 128 {
            return Err("Invalid gallery cursor".into());
        }
        let value = match order {
            "newest" | "oldest" => self.created_at,
            "largest" | "smallest" => self
                .size_bytes
                .filter(|size| *size >= 0)
                .ok_or("Invalid gallery size cursor")?,
            _ => return Err("Invalid gallery order".into()),
        };
        Ok((value, &self.id))
    }
}

#[cfg(test)]
mod tests {
    use super::GalleryCursor;

    fn cursor(id: &str, size_bytes: Option<i64>) -> GalleryCursor {
        GalleryCursor {
            created_at: -42,
            id: id.into(),
            size_bytes,
        }
    }

    #[test]
    fn cursor_preserves_order_specific_values() {
        let c = cursor("capture-id", Some(2048));
        for order in ["newest", "oldest"] {
            assert_eq!(c.validated(order).unwrap(), (-42, "capture-id"));
        }
        for order in ["largest", "smallest"] {
            assert_eq!(c.validated(order).unwrap(), (2048, "capture-id"));
        }
        assert!(c.validated("unknown").is_err());
    }

    #[test]
    fn cursor_rejects_missing_or_negative_size_for_size_orders() {
        for size in [None, Some(-1), Some(i64::MIN)] {
            let c = cursor("capture-id", size);
            assert!(c.validated("largest").is_err());
            assert!(c.validated("smallest").is_err());
            assert!(c.validated("newest").is_ok());
        }
        let c = cursor("capture-id", Some(0));
        assert_eq!(c.validated("largest").unwrap(), (0, "capture-id"));
    }

    #[test]
    fn cursor_id_limits_are_measured_in_utf8_bytes() {
        for id in [String::new(), "a".repeat(129), "é".repeat(65)] {
            assert!(cursor(&id, Some(1)).validated("newest").is_err());
        }
        for id in ["a".repeat(128), "é".repeat(64)] {
            let c = cursor(&id, None);
            assert_eq!(c.validated("oldest").unwrap(), (-42, id.as_str()));
        }
    }

    #[test]
    fn cursor_keeps_camel_case_ipc_payload_compatibility() {
        let c: GalleryCursor = serde_json::from_str(
            r#"{"createdAt":123,"id":"capture-id","sizeBytes":456}"#,
        )
        .unwrap();
        assert_eq!(c.validated("newest").unwrap(), (123, "capture-id"));
        assert_eq!(c.validated("smallest").unwrap(), (456, "capture-id"));
        let c: GalleryCursor =
            serde_json::from_str(r#"{"createdAt":123,"id":"capture-id"}"#).unwrap();
        assert!(c.validated("newest").is_ok());
        assert!(c.validated("smallest").is_err());
    }
}
