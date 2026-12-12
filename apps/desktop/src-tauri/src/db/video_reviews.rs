// Snapvere by Brendigo
//! Transactional, source-bound MP4 review ranges. No source pixels or paths.
use super::*;

#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct VideoReview {
    pub duration: f64,
    pub start: f64,
    pub end: f64,
}

impl VideoReview {
    fn validate(self) -> anyhow::Result<()> {
        anyhow::ensure!(
            self.duration.is_finite()
                && self.start.is_finite()
                && self.end.is_finite()
                && self.start >= 0.0
                && self.end <= self.duration
                && self.end - self.start >= 0.1,
            "Invalid video review range"
        );
        Ok(())
    }
}

pub(super) fn ensure(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS video_review_slots (
            media_id TEXT PRIMARY KEY NOT NULL CHECK (length(media_id) BETWEEN 1 AND 128),
            source_digest TEXT NOT NULL CHECK (length(source_digest)=64
                AND source_digest NOT GLOB '*[^0-9a-f]*'),
            payload TEXT NOT NULL CHECK (length(payload) BETWEEN 1 AND 1024),
            digest TEXT NOT NULL CHECK (length(digest)=64
                AND digest NOT GLOB '*[^0-9a-f]*')
        );
        CREATE TABLE IF NOT EXISTS video_review_previous (
            media_id TEXT PRIMARY KEY NOT NULL CHECK (length(media_id) BETWEEN 1 AND 128),
            source_digest TEXT NOT NULL CHECK (length(source_digest)=64
                AND source_digest NOT GLOB '*[^0-9a-f]*'),
            payload TEXT NOT NULL CHECK (length(payload) BETWEEN 1 AND 1024),
            digest TEXT NOT NULL CHECK (length(digest)=64
                AND digest NOT GLOB '*[^0-9a-f]*')
        )",
    )?;
    Ok(())
}

impl Db {
    pub(crate) fn load_video_review(
        &self,
        id: &str,
        source_digest: &str,
    ) -> anyhow::Result<Option<VideoReview>> {
        self.load_video_review_revision(id, source_digest, false)
    }

    pub(crate) fn load_video_review_revision(
        &self,
        id: &str,
        source_digest: &str,
        previous: bool,
    ) -> anyhow::Result<Option<VideoReview>> {
        self.check_media_digest(id, source_digest)?;
        let query = if previous {
            "SELECT source_digest,payload,digest FROM video_review_previous WHERE media_id=?1"
        } else {
            "SELECT source_digest,payload,digest FROM video_review_slots WHERE media_id=?1"
        };
        let row: Option<(String, String, String)> = self
            .conn
            .query_row(query, params![id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .optional()?;
        let Some((source, payload, digest)) = row else {
            return Ok(None);
        };
        anyhow::ensure!(source == source_digest, "Video review source changed");
        anyhow::ensure!(
            crate::media_journal::digest_bytes(payload.as_bytes()) == digest,
            "Video review integrity check failed"
        );
        let review: VideoReview = serde_json::from_str(&payload)?;
        review.validate()?;
        Ok(Some(review))
    }

    pub(crate) fn store_video_review(
        &self,
        id: &str,
        source_digest: &str,
        review: VideoReview,
    ) -> anyhow::Result<()> {
        review.validate()?;
        // Reserve the writer before checking registration and reading history.
        // Another connection cannot change the source identity between checks
        // and publication of the new review.
        let tx = rusqlite::Transaction::new_unchecked(
            &self.conn,
            rusqlite::TransactionBehavior::Immediate,
        )?;
        anyhow::ensure!(
            self.get(id)?.is_some_and(|shot| shot.format == "mp4"),
            "Registered MP4 required"
        );
        // Never overwrite a record bound to changed bytes or a damaged record.
        let current = self.load_video_review(id, source_digest)?;
        if current == Some(review) {
            tx.commit()?;
            return Ok(());
        }
        // Keep the last distinct committed range. Rotation and publication
        // share one transaction, including rollback on disk or SQL failure.
        tx.execute(
            "INSERT INTO video_review_previous(media_id,source_digest,payload,digest)
             SELECT media_id,source_digest,payload,digest FROM video_review_slots
             WHERE media_id=?1
             ON CONFLICT(media_id) DO UPDATE SET source_digest=excluded.source_digest,
                 payload=excluded.payload,digest=excluded.digest",
            params![id],
        )?;
        let payload = serde_json::to_string(&review)?;
        let digest = crate::media_journal::digest_bytes(payload.as_bytes());
        tx.execute(
            "INSERT INTO video_review_slots(media_id,source_digest,payload,digest)
             VALUES (?1,?2,?3,?4)
             ON CONFLICT(media_id) DO UPDATE SET payload=excluded.payload,digest=excluded.digest",
            params![id, source_digest, payload, digest],
        )?;
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn video_review_reopens_and_rejects_changed_or_corrupt_source() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("gallery.sqlite");
        let digest = "a".repeat(64);
        let review = VideoReview {
            duration: 10.0,
            start: 2.0,
            end: 7.0,
        };
        {
            let db = Db::open(&path)?;
            let shot = Screenshot {
                id: "video".into(),
                file_path: "fixture.mp4".into(),
                thumb_path: None,
                name: "fixture".into(),
                format: "mp4".into(),
                width: 1920,
                height: 1080,
                size_bytes: 4096,
                source: "recording".into(),
                created_at: 1,
                is_uploaded: false,
                tags: Vec::new(),
            };
            db.insert(&shot)?;
            db.conn.execute(
                "INSERT INTO media_integrity(screenshot_id,digest) VALUES (?1,?2)",
                params!["video", digest],
            )?;
            let wrong = "b".repeat(64);
            assert!(db.load_video_review("video", &wrong).is_err());
            assert!(db.store_video_review("video", &wrong, review).is_err());
            assert_eq!(db.load_video_review("video", &digest)?, None);
            assert_eq!(db.load_video_review_revision("video", &digest, true)?, None);
            db.store_video_review("video", &digest, review)?;
        }
        let db = Db::open(&path)?;
        assert_eq!(db.load_video_review("video", &digest)?, Some(review));
        assert_eq!(db.load_video_review_revision("video", &digest, true)?, None);
        let second = VideoReview {
            start: 2.5,
            ..review
        };
        db.store_video_review("video", &digest, second)?;
        db.store_video_review("video", &digest, second)?;
        assert_eq!(
            db.load_video_review_revision("video", &digest, true)?,
            Some(review)
        );
        assert!(db
            .load_video_review_revision("video", &"b".repeat(64), true)
            .is_err());
        assert!(db.load_video_review("video", &"b".repeat(64)).is_err());
        assert!(db
            .store_video_review("video", &"b".repeat(64), review)
            .is_err());
        db.conn.execute_batch(
            "CREATE TRIGGER reject_review BEFORE UPDATE ON video_review_slots
             BEGIN SELECT RAISE(ABORT, 'fixture failure'); END;",
        )?;
        let next = VideoReview {
            start: 3.0,
            ..review
        };
        assert!(db.store_video_review("video", &digest, next).is_err());
        assert_eq!(db.load_video_review("video", &digest)?, Some(second));
        assert_eq!(
            db.load_video_review_revision("video", &digest, true)?,
            Some(review)
        );
        assert!(db
            .store_video_review(
                "video",
                &digest,
                VideoReview {
                    end: 11.0,
                    ..review
                }
            )
            .is_err());
        db.conn.execute_batch(
            "DROP TRIGGER reject_review;
             UPDATE video_review_slots SET digest=printf('%064d',0);",
        )?;
        assert!(db.load_video_review("video", &digest).is_err());
        assert_eq!(
            db.load_video_review_revision("video", &digest, true)?,
            Some(review)
        );
        drop(db);
        let db = Db::open(&path)?;
        assert_eq!(
            db.load_video_review_revision("video", &digest, true)?,
            Some(review)
        );
        Ok(())
    }
}
