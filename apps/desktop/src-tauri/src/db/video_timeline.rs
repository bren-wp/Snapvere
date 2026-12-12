// Snapvere by Brendigo
//! Source-bound, non-destructive clip metadata with transactional history.
use super::*;

const MAX_CLIPS: usize = 128;
const MAX_HISTORY: usize = 16;
const MAX_PAYLOAD: usize = 512 * 1024;
const MAX_DURATION_MS: u64 = 7 * 24 * 60 * 60 * 1000;

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct VideoClip {
    start_ms: u64,
    end_ms: u64,
    speed_permille: u32,
    muted: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct VideoTimeline {
    duration_ms: u64,
    clips: Vec<VideoClip>,
}

impl VideoTimeline {
    fn validate(&self) -> anyhow::Result<()> {
        anyhow::ensure!(
            (100..=MAX_DURATION_MS).contains(&self.duration_ms)
                && (1..=MAX_CLIPS).contains(&self.clips.len()),
            "Invalid video timeline bounds"
        );
        let mut output_ms = 0_u64;
        for clip in &self.clips {
            anyhow::ensure!(
                clip.start_ms < clip.end_ms
                    && clip.end_ms <= self.duration_ms
                    && clip.end_ms - clip.start_ms >= 100
                    && (250..=4000).contains(&clip.speed_permille),
                "Invalid video clip"
            );
            output_ms += (clip.end_ms - clip.start_ms) * 1000 / u64::from(clip.speed_permille);
            anyhow::ensure!(
                output_ms <= MAX_DURATION_MS,
                "Video timeline exceeds duration limit"
            );
        }
        Ok(())
    }
}

#[derive(serde::Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum TimelineAction {
    Load,
    Save {
        #[serde(rename = "expectedRevision")]
        expected_revision: u32,
        timeline: VideoTimeline,
    },
    Undo {
        #[serde(rename = "expectedRevision")]
        expected_revision: u32,
    },
    Redo {
        #[serde(rename = "expectedRevision")]
        expected_revision: u32,
    },
}

#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TimelineSnapshot {
    revision: u32,
    timeline: VideoTimeline,
    can_undo: bool,
    can_redo: bool,
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct History {
    revision: u32,
    current: VideoTimeline,
    undo: Vec<VideoTimeline>,
    redo: Vec<VideoTimeline>,
}

impl History {
    fn validate(&self) -> anyhow::Result<()> {
        anyhow::ensure!(
            self.revision > 0 && self.undo.len() <= MAX_HISTORY && self.redo.len() <= MAX_HISTORY,
            "Invalid video history"
        );
        for timeline in std::iter::once(&self.current)
            .chain(&self.undo)
            .chain(&self.redo)
        {
            timeline.validate()?;
            anyhow::ensure!(
                timeline.duration_ms == self.current.duration_ms,
                "Video source duration changed"
            );
        }
        Ok(())
    }

    fn snapshot(&self) -> TimelineSnapshot {
        TimelineSnapshot {
            revision: self.revision,
            timeline: self.current.clone(),
            can_undo: !self.undo.is_empty(),
            can_redo: !self.redo.is_empty(),
        }
    }

    fn advance(&mut self, expected: u32) -> anyhow::Result<()> {
        anyhow::ensure!(self.revision == expected, "Video timeline revision changed");
        self.revision = self
            .revision
            .checked_add(1)
            .ok_or_else(|| anyhow::anyhow!("Video timeline revision exhausted"))?;
        Ok(())
    }
}

fn push_bounded(history: &mut Vec<VideoTimeline>, timeline: VideoTimeline) {
    if history.len() >= MAX_HISTORY {
        history.remove(0);
    }
    history.push(timeline);
}

pub(super) fn ensure(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS video_timeline_projects (
            media_id TEXT PRIMARY KEY NOT NULL CHECK (length(media_id) BETWEEN 1 AND 128),
            source_digest TEXT NOT NULL CHECK (length(source_digest)=64
                AND source_digest NOT GLOB '*[^0-9a-f]*'),
            payload TEXT NOT NULL CHECK (length(CAST(payload AS BLOB)) BETWEEN 1 AND 524288),
            digest TEXT NOT NULL CHECK (length(digest)=64
                AND digest NOT GLOB '*[^0-9a-f]*')
        )",
    )?;
    Ok(())
}

fn read_history(conn: &Connection, id: &str, digest: &str) -> anyhow::Result<Option<History>> {
    let row: Option<(String, String, String)> = conn
        .query_row(
            "SELECT source_digest,payload,digest FROM video_timeline_projects WHERE media_id=?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let Some((source, payload, checksum)) = row else {
        return Ok(None);
    };
    anyhow::ensure!(source == digest, "Video timeline source changed");
    anyhow::ensure!(
        payload.len() <= MAX_PAYLOAD
            && crate::media_journal::digest_bytes(payload.as_bytes()) == checksum,
        "Video timeline integrity check failed"
    );
    let history: History = serde_json::from_str(&payload)?;
    history.validate()?;
    Ok(Some(history))
}

impl Db {
    pub(crate) fn edit_video_timeline(
        &self,
        id: &str,
        digest: &str,
        action: TimelineAction,
    ) -> anyhow::Result<Option<TimelineSnapshot>> {
        // Read-only loads retain a deferred snapshot; edits reserve the
        // writer before checking source identity and optimistic revision.
        let behavior = if matches!(&action, TimelineAction::Load) {
            rusqlite::TransactionBehavior::Deferred
        } else {
            rusqlite::TransactionBehavior::Immediate
        };
        let tx = rusqlite::Transaction::new_unchecked(&self.conn, behavior)?;
        anyhow::ensure!(
            self.get(id)?.is_some_and(|shot| shot.format == "mp4"),
            "Registered MP4 required"
        );
        self.check_media_digest(id, digest)?;
        let existing = read_history(&tx, id, digest)?;
        let history = match action {
            TimelineAction::Load => return Ok(existing.map(|h| h.snapshot())),
            TimelineAction::Save {
                expected_revision,
                timeline,
            } => {
                timeline.validate()?;
                if let Some(mut history) = existing {
                    anyhow::ensure!(
                        history.current.duration_ms == timeline.duration_ms,
                        "Video source duration changed"
                    );
                    anyhow::ensure!(
                        history.revision == expected_revision,
                        "Video timeline revision changed"
                    );
                    if history.current == timeline {
                        return Ok(Some(history.snapshot()));
                    }
                    history.advance(expected_revision)?;
                    push_bounded(&mut history.undo, history.current);
                    history.current = timeline;
                    history.redo.clear();
                    history
                } else {
                    anyhow::ensure!(expected_revision == 0, "Video timeline revision changed");
                    History {
                        revision: 1,
                        current: timeline,
                        undo: Vec::new(),
                        redo: Vec::new(),
                    }
                }
            }
            TimelineAction::Undo { expected_revision } => {
                let mut history = existing.ok_or_else(|| anyhow::anyhow!("No video timeline"))?;
                history.advance(expected_revision)?;
                let previous = history
                    .undo
                    .pop()
                    .ok_or_else(|| anyhow::anyhow!("No earlier video revision"))?;
                push_bounded(&mut history.redo, history.current);
                history.current = previous;
                history
            }
            TimelineAction::Redo { expected_revision } => {
                let mut history = existing.ok_or_else(|| anyhow::anyhow!("No video timeline"))?;
                history.advance(expected_revision)?;
                let next = history
                    .redo
                    .pop()
                    .ok_or_else(|| anyhow::anyhow!("No later video revision"))?;
                push_bounded(&mut history.undo, history.current);
                history.current = next;
                history
            }
        };
        history.validate()?;
        let payload = serde_json::to_string(&history)?;
        anyhow::ensure!(payload.len() <= MAX_PAYLOAD, "Video timeline too large");
        let checksum = crate::media_journal::digest_bytes(payload.as_bytes());
        tx.execute(
            "INSERT INTO video_timeline_projects(media_id,source_digest,payload,digest)
             VALUES (?1,?2,?3,?4)
             ON CONFLICT(media_id) DO UPDATE SET payload=excluded.payload,digest=excluded.digest",
            params![id, digest, payload, checksum],
        )?;
        tx.commit()?;
        Ok(Some(history.snapshot()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn timeline() -> VideoTimeline {
        VideoTimeline {
            duration_ms: 10_000,
            clips: vec![
                VideoClip {
                    start_ms: 1000,
                    end_ms: 4000,
                    speed_permille: 1000,
                    muted: false,
                },
                VideoClip {
                    start_ms: 6000,
                    end_ms: 9000,
                    speed_permille: 2000,
                    muted: true,
                },
            ],
        }
    }

    #[test]
    fn timeline_validates_ordered_clips_and_rejects_bad_bounds() {
        let mut project = timeline();
        assert!(project.validate().is_ok());
        project.clips.reverse();
        assert!(project.validate().is_ok());
        project.clips[0].end_ms = 10_001;
        assert!(project.validate().is_err());
        project = timeline();
        project.clips[0].speed_permille = 0;
        assert!(project.validate().is_err());
        project.clips.clear();
        assert!(project.validate().is_err());
    }

    #[test]
    fn timeline_history_is_durable_and_rejects_stale_or_failed_edits() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("gallery.sqlite");
        let digest = "a".repeat(64);
        let db = Db::open(&path)?;
        db.insert(&Screenshot {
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
        })?;
        let save = |db: &Db, revision, timeline| {
            db.edit_video_timeline(
                "video",
                &digest,
                TimelineAction::Save {
                    expected_revision: revision,
                    timeline,
                },
            )
        };
        let first = timeline();
        db.conn.execute(
            "INSERT INTO media_integrity(screenshot_id,digest) VALUES (?1,?2)",
            params!["video", digest],
        )?;
        assert!(db
            .edit_video_timeline(
                "video",
                &"b".repeat(64),
                TimelineAction::Save {
                    expected_revision: 0,
                    timeline: first.clone(),
                },
            )
            .is_err());
        assert_eq!(
            db.edit_video_timeline("video", &digest, TimelineAction::Load)?,
            None
        );
        let initial = save(&db, 0, first.clone())?.unwrap();
        assert_eq!(initial.revision, 1);
        let mut second = first.clone();
        second.clips.reverse();
        let committed = save(&db, 1, second.clone())?.unwrap();
        assert_eq!(committed.revision, 2);
        assert!(committed.can_undo);
        assert!(save(&db, 1, first.clone()).is_err());
        drop(db);
        let db = Db::open(&path)?;
        assert_eq!(
            db.edit_video_timeline("video", &digest, TimelineAction::Load)?,
            Some(committed)
        );
        let undo = db
            .edit_video_timeline(
                "video",
                &digest,
                TimelineAction::Undo {
                    expected_revision: 2,
                },
            )?
            .unwrap();
        assert_eq!(undo.timeline, first);
        assert!(undo.can_redo);
        let redo = db
            .edit_video_timeline(
                "video",
                &digest,
                TimelineAction::Redo {
                    expected_revision: 3,
                },
            )?
            .unwrap();
        assert_eq!(redo.timeline, second);
        db.conn.execute_batch(
            "CREATE TRIGGER reject_timeline BEFORE UPDATE ON video_timeline_projects
             BEGIN SELECT RAISE(ABORT, 'fixture failure'); END;",
        )?;
        assert!(save(&db, 4, first).is_err());
        assert_eq!(
            db.edit_video_timeline("video", &digest, TimelineAction::Load)?,
            Some(redo)
        );
        assert!(db
            .edit_video_timeline("video", &"b".repeat(64), TimelineAction::Load)
            .is_err());
        Ok(())
    }
}
