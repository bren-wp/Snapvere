// Snapvere by Brendigo
//! Single active batch ticket and cooperative cancellation at transaction boundaries.

use crate::db::Db;
use crate::models::{BatchExportItem, BatchExportReport};
use crate::state::lock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

static ACTIVE: Mutex<Option<Ticket>> = Mutex::new(None);

pub(super) struct Ticket {
    id: String,
    stop: Arc<AtomicBool>,
    owner: bool,
}

impl Ticket {
    pub(super) fn id(&self) -> &str {
        &self.id
    }

    pub(super) fn stopped(&self) -> bool {
        self.stop.load(Ordering::Acquire)
    }
}

impl Drop for Ticket {
    fn drop(&mut self) {
        if self.owner {
            if let Ok(mut active) = ACTIVE.lock() {
                if active.as_ref().is_some_and(|ticket| ticket.id == self.id) {
                    *active = None;
                }
            }
        }
    }
}

pub(super) fn begin(id: &str) -> Result<Ticket, String> {
    if !uuid::Uuid::parse_str(id).is_ok_and(|parsed| parsed.to_string() == id) {
        return Err("Invalid batch operation id".into());
    }
    let mut active = ACTIVE.lock().map_err(|error| error.to_string())?;
    if active.is_some() {
        return Err("Another file batch is active".into());
    }
    let stop = Arc::new(AtomicBool::new(false));
    *active = Some(Ticket {
        id: id.to_owned(),
        stop: Arc::clone(&stop),
        owner: false,
    });
    Ok(Ticket {
        id: id.to_owned(),
        stop,
        owner: true,
    })
}

pub(super) fn cancel(id: &str) -> Result<bool, String> {
    let active = ACTIVE.lock().map_err(|error| error.to_string())?;
    if let Some(ticket) = active.as_ref().filter(|ticket| ticket.id == id) {
        ticket.stop.store(true, Ordering::Release);
        Ok(true)
    } else {
        Ok(false)
    }
}

pub(super) fn cancelled() -> BatchExportReport {
    BatchExportReport {
        cancelled: true,
        items: Vec::new(),
    }
}

pub(super) fn run(
    ids: &[String],
    ticket: &Ticket,
    db: &Mutex<Db>,
    kind: &str,
    mut action: impl FnMut(&str) -> Result<(), String>,
) -> Result<BatchExportReport, String> {
    lock(db)
        .begin_file_batch(&ticket.id, kind, ids)
        .map_err(|error| error.to_string())?;
    let mut items = Vec::with_capacity(ids.len());
    let mut stopped = false;
    for id in ids {
        let succeeded = if stopped || ticket.stopped() {
            if !stopped {
                lock(db)
                    .skip_pending_file_batch_items(&ticket.id)
                    .map_err(|error| error.to_string())?;
                stopped = true;
            }
            false
        } else {
            // Commit admission before touching files. Never hold the database
            // mutex while the existing per-media journal executes.
            lock(db)
                .start_file_batch_item(&ticket.id, id)
                .map_err(|error| error.to_string())?;
            let succeeded = action(id).is_ok();
            lock(db)
                .finish_file_batch_item(&ticket.id, id, succeeded)
                .map_err(|error| error.to_string())?;
            succeeded
        };
        items.push(BatchExportItem {
            id: id.clone(),
            succeeded,
        });
    }
    Ok(BatchExportReport {
        cancelled: stopped,
        items,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ticket_cancellation_preserves_completed_and_unprocessed_results() {
        let id = uuid::Uuid::new_v4().to_string();
        let ticket = begin(&id).unwrap();
        assert!(begin(&uuid::Uuid::new_v4().to_string()).is_err());
        assert!(!cancel("unrelated").unwrap());
        let dir = tempfile::tempdir().unwrap();
        let db = Mutex::new(Db::open(&dir.path().join("gallery.sqlite")).unwrap());
        let ids: Vec<_> = (0..3).map(|_| uuid::Uuid::new_v4().to_string()).collect();
        let report = run(&ids, &ticket, &db, "duplicate", |value| {
            assert_eq!(value, ids[0]);
            assert!(cancel(&id).unwrap());
            Ok(())
        })
        .unwrap();
        assert!(report.cancelled);
        assert!(report.items[0].succeeded);
        assert!(!report.items[1].succeeded);
        assert!(!report.items[2].succeeded);
        assert!(run(&ids, &ticket, &db, "duplicate", |_| {
            panic!("recorded operation must not execute again")
        })
        .is_err());
        drop(ticket);
        assert!(!cancel(&id).unwrap());
        assert!(begin(&uuid::Uuid::new_v4().to_string()).is_ok());
    }
}
