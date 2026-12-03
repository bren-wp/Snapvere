// Snapvere by Brendigo
//! Single active batch ticket and cooperative cancellation at transaction boundaries.

use crate::models::{BatchExportItem, BatchExportReport};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

static ACTIVE: Mutex<Option<Ticket>> = Mutex::new(None);

pub(super) struct Ticket {
    id: String,
    stop: Arc<AtomicBool>,
    owner: bool,
}

impl Ticket {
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
    mut action: impl FnMut(&str) -> Result<(), String>,
) -> BatchExportReport {
    let mut stopped = false;
    let items = ids
        .iter()
        .map(|id| {
            let succeeded = if stopped || ticket.stopped() {
                stopped = true;
                false
            } else {
                action(id).is_ok()
            };
            BatchExportItem {
                id: id.clone(),
                succeeded,
            }
        })
        .collect();
    BatchExportReport {
        cancelled: stopped,
        items,
    }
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
        let ids = vec!["a".into(), "b".into(), "c".into()];
        let report = run(&ids, &ticket, |value| {
            assert_eq!(value, "a");
            assert!(cancel(&id).unwrap());
            Ok(())
        });
        assert!(report.cancelled);
        assert!(report.items[0].succeeded);
        assert!(!report.items[1].succeeded);
        assert!(!report.items[2].succeeded);
        let report = run(&ids, &ticket, |_| panic!("cancelled before next file"));
        assert!(report.cancelled);
        assert!(report.items.iter().all(|item| !item.succeeded));
        drop(ticket);
        assert!(!cancel(&id).unwrap());
        assert!(begin(&uuid::Uuid::new_v4().to_string()).is_ok());
    }
}
