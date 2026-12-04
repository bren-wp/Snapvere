// Snapvere by Brendigo
//! Checked physical desktop composition. No DPI resampling or guessed origins.
use crate::models::MonitorInfo;
use anyhow::{anyhow, ensure, Result};
use image::{GenericImage, RgbaImage};

const MAX_DISPLAYS: usize = 16;
const MAX_RGBA_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Clone, Copy)]
struct Bounds {
    left: i64,
    top: i64,
    right: i64,
    bottom: i64,
}

impl Bounds {
    fn from_monitor(monitor: &MonitorInfo) -> Result<Self> {
        ensure!(
            monitor.width > 0
                && monitor.height > 0
                && monitor.scale.is_finite()
                && monitor.scale > 0.0,
            "Invalid display geometry"
        );
        let left = i64::from(monitor.x);
        let top = i64::from(monitor.y);
        Ok(Self {
            left,
            top,
            right: left + i64::from(monitor.width),
            bottom: top + i64::from(monitor.height),
        })
    }

    fn overlaps(self, other: Self) -> bool {
        self.left < other.right
            && other.left < self.right
            && self.top < other.bottom
            && other.top < self.bottom
    }
}

pub(super) struct Layout {
    bounds: Bounds,
    width: u32,
    height: u32,
    bytes: usize,
}

impl Layout {
    pub(super) fn new(monitors: &[MonitorInfo], expected_ids: &[u32]) -> Result<Self> {
        ensure!(
            !monitors.is_empty() && monitors.len() <= MAX_DISPLAYS,
            "Unsupported display count"
        );
        let mut ids: Vec<_> = monitors.iter().map(|monitor| monitor.id).collect();
        ids.sort_unstable();
        let mut expected = expected_ids.to_vec();
        expected.sort_unstable();
        ensure!(
            ids == expected && !ids.windows(2).any(|pair| pair[0] == pair[1]),
            "Display selection changed"
        );
        let rectangles: Vec<_> = monitors
            .iter()
            .map(Bounds::from_monitor)
            .collect::<Result<_>>()?;
        let mut bounds = rectangles[0];
        for (index, rect) in rectangles.iter().enumerate() {
            ensure!(
                !rectangles[..index]
                    .iter()
                    .any(|other| rect.overlaps(*other)),
                "Overlapping or mirrored desktop geometry is unavailable"
            );
            bounds.left = bounds.left.min(rect.left);
            bounds.top = bounds.top.min(rect.top);
            bounds.right = bounds.right.max(rect.right);
            bounds.bottom = bounds.bottom.max(rect.bottom);
        }
        let width = u32::try_from(bounds.right - bounds.left)?;
        let height = u32::try_from(bounds.bottom - bounds.top)?;
        let bytes = u64::from(width)
            .checked_mul(u64::from(height))
            .and_then(|pixels| pixels.checked_mul(4))
            .filter(|bytes| *bytes <= MAX_RGBA_BYTES)
            .ok_or_else(|| anyhow!("Combined desktop exceeds the capture memory limit"))?;
        Ok(Self {
            bounds,
            width,
            height,
            bytes: usize::try_from(bytes)?,
        })
    }

    pub(super) fn allocate(&self) -> Result<RgbaImage> {
        let mut buffer = Vec::new();
        buffer.try_reserve_exact(self.bytes)?;
        buffer.resize(self.bytes, 0);
        // Empty desktop gaps are opaque black, including in JPEG exports.
        for pixel in buffer.as_chunks_mut::<4>().0 {
            pixel[3] = 255;
        }
        RgbaImage::from_raw(self.width, self.height, buffer)
            .ok_or_else(|| anyhow!("Invalid desktop allocation"))
    }

    pub(super) fn place(
        &self,
        output: &mut RgbaImage,
        monitor: &MonitorInfo,
        frame: &RgbaImage,
    ) -> Result<()> {
        ensure!(
            frame.dimensions() == (monitor.width, monitor.height)
                && output.dimensions() == (self.width, self.height),
            "Captured pixels do not match desktop geometry"
        );
        let x = u32::try_from(i64::from(monitor.x) - self.bounds.left)?;
        let y = u32::try_from(i64::from(monitor.y) - self.bounds.top)?;
        output.copy_from(frame, x, y)?;
        Ok(())
    }
}

pub(super) fn validate_topology(before: &[MonitorInfo], after: &[MonitorInfo]) -> Result<()> {
    ensure!(before.len() == after.len(), "Display topology changed");
    for monitor in before {
        let current = after
            .iter()
            .find(|candidate| candidate.id == monitor.id)
            .ok_or_else(|| anyhow!("Display topology changed"))?;
        super::validate_capture_geometry(monitor, current, (current.width, current.height))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    fn display(id: u32, x: i32, y: i32, width: u32, height: u32) -> MonitorInfo {
        MonitorInfo {
            id,
            name: format!("Display {id}"),
            x,
            y,
            width,
            height,
            scale: 1.0,
            is_primary: id == 1,
        }
    }

    #[test]
    fn negative_and_vertical_origins_preserve_pixels_and_fill_gaps() -> Result<()> {
        let left = display(1, -3, 0, 3, 2);
        let upper = display(2, 0, -2, 2, 4);
        let layout = Layout::new(&[left.clone(), upper.clone()], &[2, 1])?;
        let mut output = layout.allocate()?;
        layout.place(
            &mut output,
            &left,
            &RgbaImage::from_pixel(3, 2, Rgba([200, 1, 2, 255])),
        )?;
        layout.place(
            &mut output,
            &upper,
            &RgbaImage::from_pixel(2, 4, Rgba([1, 200, 2, 255])),
        )?;
        assert_eq!(output.dimensions(), (5, 4));
        assert_eq!(*output.get_pixel(0, 0), Rgba([0, 0, 0, 255]));
        assert_eq!(*output.get_pixel(0, 2), Rgba([200, 1, 2, 255]));
        assert_eq!(*output.get_pixel(4, 3), Rgba([1, 200, 2, 255]));
        Ok(())
    }

    #[test]
    fn rejects_overlap_stale_selection_and_unbounded_canvas() {
        let first = display(1, 0, 0, 100, 100);
        assert!(Layout::new(std::slice::from_ref(&first), &[2]).is_err());
        assert!(Layout::new(&[first.clone(), display(2, 50, 0, 100, 100)], &[1, 2]).is_err());
        assert!(Layout::new(&[first.clone(), display(2, i32::MAX, 0, 100, 100)], &[1, 2]).is_err());
        assert!(Layout::new(&[first.clone(), first], &[1, 1]).is_err());
    }

    #[test]
    fn topology_comparison_rejects_reposition_and_scale_changes() {
        let original = display(1, -1920, 0, 1920, 1080);
        let mut changed = original.clone();
        changed.scale = 1.5;
        assert!(validate_topology(std::slice::from_ref(&original), &[changed]).is_err());
        let mut changed = original.clone();
        changed.x = 0;
        assert!(validate_topology(std::slice::from_ref(&original), &[changed]).is_err());
        assert!(validate_topology(&[original], &[]).is_err());
    }
}
