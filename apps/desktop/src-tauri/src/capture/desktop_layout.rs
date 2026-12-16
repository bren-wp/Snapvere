// Snapvere by Brendigo
//! Checked physical desktop composition. No DPI resampling or guessed origins.
use crate::models::MonitorInfo;
use anyhow::{anyhow, ensure, Result};
use image::RgbaImage;

const MAX_DISPLAYS: usize = 16;
const MAX_RGBA_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Clone, Copy, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct DesktopRegion {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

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

    fn intersection(self, other: Self) -> Option<Self> {
        let intersection = Self {
            left: self.left.max(other.left),
            top: self.top.max(other.top),
            right: self.right.min(other.right),
            bottom: self.bottom.min(other.bottom),
        };
        (intersection.left < intersection.right && intersection.top < intersection.bottom)
            .then_some(intersection)
    }

    fn overlaps(self, other: Self) -> bool {
        self.intersection(other).is_some()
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
        Self::from_bounds(Self::desktop_bounds(monitors, expected_ids)?)
    }

    // Validate the entire topology without applying the output allocation
    // budget to desktop space that a selected region will never allocate.
    fn desktop_bounds(monitors: &[MonitorInfo], expected_ids: &[u32]) -> Result<Bounds> {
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
        Ok(bounds)
    }

    pub(super) fn region(
        monitors: &[MonitorInfo],
        expected_ids: &[u32],
        region: DesktopRegion,
    ) -> Result<Self> {
        let desktop = Self::desktop_bounds(monitors, expected_ids)?;
        let left = i64::from(region.x);
        let top = i64::from(region.y);
        let bounds = Bounds {
            left,
            top,
            right: left + i64::from(region.width),
            bottom: top + i64::from(region.height),
        };
        ensure!(
            region.width > 0
                && region.height > 0
                && bounds.left >= desktop.left
                && bounds.top >= desktop.top
                && bounds.right <= desktop.right
                && bounds.bottom <= desktop.bottom,
            "Region is outside the selected desktop"
        );
        let mut intersecting = 0;
        for monitor in monitors {
            if bounds.overlaps(Bounds::from_monitor(monitor)?) {
                // Capture still obtains one full native monitor frame at a
                // time. Refuse oversized source frames before allocation.
                validate_monitor_capture(monitor)?;
                intersecting += 1;
            }
        }
        ensure!(
            intersecting >= 2,
            "Select a region across at least two displays"
        );
        Self::from_bounds(bounds)
    }

    fn from_bounds(bounds: Bounds) -> Result<Self> {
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

    pub(super) fn intersects(&self, monitor: &MonitorInfo) -> Result<bool> {
        Ok(self.bounds.overlaps(Bounds::from_monitor(monitor)?))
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
        let monitor_bounds = Bounds::from_monitor(monitor)?;
        let Some(overlap) = self.bounds.intersection(monitor_bounds) else {
            return Ok(());
        };
        // Copy only intersecting rows, in physical pixels, without a second
        // cropped image allocation or resampling between DPI scales.
        let source_x = usize::try_from(overlap.left - monitor_bounds.left)?;
        let source_y = usize::try_from(overlap.top - monitor_bounds.top)?;
        let dest_x = usize::try_from(overlap.left - self.bounds.left)?;
        let dest_y = usize::try_from(overlap.top - self.bounds.top)?;
        let rows = usize::try_from(overlap.bottom - overlap.top)?;
        let row_bytes = usize::try_from(overlap.right - overlap.left)? * 4;
        let source_stride = usize::try_from(frame.width())? * 4;
        let dest_stride = usize::try_from(output.width())? * 4;
        let source = frame.as_raw();
        let dest: &mut [u8] = output.as_mut();
        for row in 0..rows {
            let from = (source_y + row) * source_stride + source_x * 4;
            let to = (dest_y + row) * dest_stride + dest_x * 4;
            let source_row = source
                .get(from..from + row_bytes)
                .ok_or_else(|| anyhow!("Invalid source row"))?;
            let dest_row = dest
                .get_mut(to..to + row_bytes)
                .ok_or_else(|| anyhow!("Invalid destination row"))?;
            dest_row.copy_from_slice(source_row);
        }
        Ok(())
    }
}

/// Reject impossible or oversized monitor frames before asking the platform
/// capture backend to allocate pixel storage. Use the same budget as composition.
pub(super) fn validate_monitor_capture(monitor: &MonitorInfo) -> Result<()> {
    Layout::from_bounds(Bounds::from_monitor(monitor)?)?;
    Ok(())
}

pub(super) fn validate_topology(before: &[MonitorInfo], after: &[MonitorInfo]) -> Result<()> {
    ensure!(before.len() == after.len(), "Display topology changed");
    let mut before_ids: Vec<_> = before.iter().map(|monitor| monitor.id).collect();
    let mut after_ids: Vec<_> = after.iter().map(|monitor| monitor.id).collect();
    before_ids.sort_unstable();
    after_ids.sort_unstable();
    ensure!(
        before_ids == after_ids && !before_ids.windows(2).any(|pair| pair[0] == pair[1]),
        "Display topology changed"
    );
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
    fn cross_display_region_preserves_mixed_dpi_pixels_and_black_gaps() -> Result<()> {
        let left = display(1, -3, 0, 3, 2);
        let mut right = display(2, 0, -2, 2, 4);
        right.scale = 1.5;
        let other = display(3, 2, 0, 2, 2);
        let region = DesktopRegion {
            x: -1,
            y: -1,
            width: 3,
            height: 3,
        };
        let layout = Layout::region(
            &[left.clone(), right.clone(), other.clone()],
            &[1, 2, 3],
            region,
        )?;
        assert!(!layout.intersects(&other)?);
        let mut output = layout.allocate()?;
        let left_image = RgbaImage::from_fn(3, 2, |x, y| Rgba([x as u8, y as u8, 10, 255]));
        let right_image = RgbaImage::from_fn(2, 4, |x, y| Rgba([x as u8, y as u8, 20, 255]));
        layout.place(&mut output, &left, &left_image)?;
        layout.place(&mut output, &right, &right_image)?;
        assert_eq!(output.dimensions(), (3, 3));
        assert_eq!(*output.get_pixel(0, 0), Rgba([0, 0, 0, 255]));
        assert_eq!(*output.get_pixel(0, 1), *left_image.get_pixel(2, 0));
        assert_eq!(*output.get_pixel(2, 2), *right_image.get_pixel(1, 3));
        let encoded = crate::capture::encode_png_fast(&output)?;
        assert_eq!(image::load_from_memory(&encoded)?.to_rgba8(), output);
        Ok(())
    }

    #[test]
    fn small_region_does_not_allocate_the_entire_large_desktop() -> Result<()> {
        let monitors = [
            display(1, 0, 0, 7680, 4320),
            display(2, 7680, 0, 7680, 4320),
            display(3, 15360, 0, 7680, 4320),
        ];
        let ids = [1, 2, 3];
        assert!(Layout::new(&monitors, &ids).is_err());
        let region = DesktopRegion {
            x: 7678,
            y: 20,
            width: 4,
            height: 3,
        };
        let layout = Layout::region(&monitors, &ids, region)?;
        assert_eq!(layout.allocate()?.dimensions(), (4, 3));
        assert!(layout.intersects(&monitors[0])?);
        assert!(layout.intersects(&monitors[1])?);
        assert!(!layout.intersects(&monitors[2])?);
        let oversized = [
            display(1, 0, 0, 8192, 8193),
            display(2, 8192, 0, 100, 100),
        ];
        assert!(Layout::region(
            &oversized,
            &[1, 2],
            DesktopRegion { x: 8191, ..region },
        )
        .is_err());
        Ok(())
    }

    #[test]
    fn cross_display_region_rejects_invalid_and_single_display_selection() {
        let monitors = [display(1, -10, 0, 10, 10), display(2, 0, 0, 10, 10)];
        let valid = DesktopRegion {
            x: -1,
            y: 0,
            width: 2,
            height: 1,
        };
        assert!(Layout::region(&monitors, &[1, 2], valid).is_ok());
        for invalid in [
            DesktopRegion { width: 0, ..valid },
            DesktopRegion { x: -11, ..valid },
            DesktopRegion { width: 1, ..valid },
            DesktopRegion {
                width: u32::MAX,
                ..valid
            },
        ] {
            assert!(Layout::region(&monitors, &[1, 2], invalid).is_err());
        }
        assert!(Layout::region(&monitors, &[1, 1], valid).is_err());
    }

    #[test]
    fn single_monitor_capture_checks_geometry_and_memory_before_grab() {
        assert!(validate_monitor_capture(&display(1, -7680, 0, 7680, 4320)).is_ok());
        assert!(validate_monitor_capture(&display(1, 0, 0, 8192, 8192)).is_ok());
        assert!(validate_monitor_capture(&display(1, 0, 0, 8192, 8193)).is_err());
        assert!(validate_monitor_capture(&display(1, 0, 0, u32::MAX, u32::MAX)).is_err());
        assert!(validate_monitor_capture(&display(1, 0, 0, 0, 1080)).is_err());
        let mut invalid = display(1, 0, 0, 1920, 1080);
        invalid.scale = f64::NAN as _;
        assert!(validate_monitor_capture(&invalid).is_err());
        invalid.scale = 0.0;
        assert!(validate_monitor_capture(&invalid).is_err());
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
        assert!(validate_topology(std::slice::from_ref(&original), &[]).is_err());
        let second = display(2, 0, 0, 1920, 1080);
        assert!(validate_topology(
            &[original.clone(), original.clone()],
            &[original.clone(), second.clone()],
        )
        .is_err());
        assert!(validate_topology(
            &[original.clone(), second.clone()],
            &[second, original],
        )
        .is_ok());
    }
}
