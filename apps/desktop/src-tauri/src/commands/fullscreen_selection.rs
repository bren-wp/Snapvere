//! Snapvere by Brendigo — fullscreen monitor selection validation.

use crate::models::MonitorInfo;

// Bind the renderer's explicit selection to the observed physical geometry.
// The tray has its own primary-display path and never enters this command.
pub(super) fn valid_fullscreen_selection(
    monitor_id: Option<u32>,
    all_monitor_ids: Option<&[u32]>,
    expected: &[MonitorInfo],
) -> bool {
    if expected.is_empty() || expected.len() > 16 {
        return false;
    }
    match (monitor_id, all_monitor_ids) {
        (Some(id), None) => expected.len() == 1 && expected[0].id == id,
        (None, Some(ids)) => {
            if ids.len() != expected.len() || ids.len() < 2 {
                return false;
            }
            let mut ids = ids.to_vec();
            ids.sort_unstable();
            let mut snapshot: Vec<_> = expected.iter().map(|monitor| monitor.id).collect();
            snapshot.sort_unstable();
            ids == snapshot && !ids.windows(2).any(|pair| pair[0] == pair[1])
        }
        _ => false,
    }
}

#[cfg(test)]
#[test]
fn fullscreen_requires_an_exact_unique_monitor_snapshot() {
    let display = |id| MonitorInfo {
        id,
        name: "Display".into(),
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        scale: 1.0,
        is_primary: id == 1,
    };
    assert!(valid_fullscreen_selection(Some(1), None, &[display(1)]));
    assert!(!valid_fullscreen_selection(Some(1), None, &[display(2)]));
    assert!(!valid_fullscreen_selection(Some(1), None, &[]));
    assert!(valid_fullscreen_selection(
        None,
        Some(&[2, 1]),
        &[display(1), display(2)]
    ));
    assert!(!valid_fullscreen_selection(
        None,
        Some(&[1, 1]),
        &[display(1), display(1)]
    ));
    assert!(!valid_fullscreen_selection(
        None,
        Some(&[1, 2]),
        &[display(1), display(3)]
    ));
    assert!(!valid_fullscreen_selection(None, None, &[display(1)]));
}
