// Snapvere by Brendigo
//! Zumiranje već obrađenog BGRA kadra bez pristupa pikselima izvan odabira.

#[cfg(windows)]
pub(super) fn local_cursor(
    target: &super::RecordTarget,
    ox: u32,
    oy: u32,
    width: u32,
    height: u32,
) -> Option<(u32, u32)> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut point = POINT::default();
    // SAFETY: POINT je valjan izlazni spremnik za trajanje poziva.
    unsafe { GetCursorPos(&mut point) }.ok()?;
    let x = i64::from(point.x) - i64::from(target.monitor_x) - i64::from(ox);
    let y = i64::from(point.y) - i64::from(target.monitor_y) - i64::from(oy);
    if x < 0 || y < 0 || x >= i64::from(width) || y >= i64::from(height) {
        return None;
    }
    Some((x as u32, y as u32))
}

/// Low-pass cursor center; output always stays inside the original crop.
#[derive(Default)]
pub(super) struct CursorTracker {
    center: Option<(f64, f64)>,
}

impl CursorTracker {
    pub(super) fn update(
        &mut self,
        point: Option<(u32, u32)>,
        elapsed: std::time::Duration,
    ) -> Option<(u32, u32)> {
        let Some((x, y)) = point else {
            self.center = None;
            return None;
        };
        let target = (f64::from(x), f64::from(y));
        let alpha = 1.0 - (-elapsed.as_secs_f64().min(0.25) / 0.075).exp();
        let center = match self.center {
            Some((cx, cy)) => (cx + (target.0 - cx) * alpha, cy + (target.1 - cy) * alpha),
            None => target,
        };
        self.center = Some(center);
        Some((center.0.round() as u32, center.1.round() as u32))
    }
}

pub(super) fn zoom2x(
    source: &[u8],
    destination: &mut [u8],
    width: u32,
    height: u32,
    point: (u32, u32),
) -> Result<(), String> {
    let size = super::pixels::checked_bgra_len(width, height)?;
    if width < 2
        || height < 2
        || !width.is_multiple_of(2)
        || !height.is_multiple_of(2)
        || source.len() != size
        || destination.len() != size
        || point.0 >= width
        || point.1 >= height
    {
        return Err("Invalid cursor zoom frame geometry".into());
    }
    let left = point.0.saturating_sub(width / 4).min(width / 2) as usize;
    let top = point.1.saturating_sub(height / 4).min(height / 2) as usize;
    let width = width as usize;
    for (y, row) in destination.chunks_exact_mut(width * 4).enumerate() {
        let start = ((top + y / 2) * width + left) * 4;
        let pixels = &source[start..start + width * 2];
        for (src, dst) in pixels
            .as_chunks::<4>()
            .0
            .iter()
            .zip(row.as_chunks_mut::<8>().0)
        {
            dst[..4].copy_from_slice(src);
            dst[4..].copy_from_slice(src);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tracker_smooths_motion_and_resets_outside_selection() {
        let mut tracker = CursorTracker::default();
        let step = std::time::Duration::from_millis(16);
        assert_eq!(tracker.update(Some((0, 0)), step), Some((0, 0)));
        let first = tracker.update(Some((100, 100)), step).unwrap();
        assert!(first.0 > 0 && first.0 < 100);
        let second = tracker.update(Some((100, 100)), step).unwrap();
        assert!(second.0 > first.0 && second.0 < 100);
        assert_eq!(tracker.update(None, step), None);
        assert_eq!(tracker.update(Some((100, 100)), step), Some((100, 100)));
    }

    #[test]
    fn zoomed_frames_are_encoded_into_a_real_gif() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("zoomed.gif");
        let (width, height) = (128_u32, 96_u32);
        let mut source = vec![255; (width * height * 4) as usize];
        for y in 0..height / 2 {
            for x in 0..width / 2 {
                let index = ((y * width + x) * 4) as usize;
                source[index..index + 4].copy_from_slice(&[0, 0, 0, 255]);
            }
        }
        let mut output = vec![0; source.len()];
        zoom2x(&source, &mut output, width, height, (0, 0)).unwrap();
        let mut encoder =
            super::super::gifenc::GifEncoder::new(&path, width, height, 10, 100).unwrap();
        for _ in 0..3 {
            encoder.write(&output).unwrap();
        }
        encoder.finish().unwrap();
        drop(encoder);
        let decoded = image::open(&path).unwrap().to_rgb8();
        assert_eq!(decoded.dimensions(), (width, height));
        assert!(decoded.pixels().all(|pixel| pixel.0 == [0, 0, 0]));
        assert_eq!(source.last(), Some(&255));
    }

    #[cfg(windows)]
    #[test]
    fn native_windows_mp4_roundtrip_contains_zoomed_pixels() {
        use super::super::mp4::{decode_mp4_preview, MfSession, Mp4Encoder};

        let dir = tempfile::tempdir().unwrap();
        let _session = MfSession::start().expect("Media Foundation runtime");
        let (width, height) = (128_u32, 96_u32);
        let mut source = vec![255_u8; (width * height * 4) as usize];
        for y in 0..height / 2 {
            for x in 0..width / 2 {
                let index = ((y * width + x) * 4) as usize;
                source[index..index + 4].copy_from_slice(&[0, 0, 0, 255]);
            }
        }
        let mut zoomed = vec![0; source.len()];
        zoom2x(&source, &mut zoomed, width, height, (0, 0)).unwrap();

        // Use the production encoder and source reader, not a canvas preview.
        // Compare both saved files after finalization. H.264 is lossy.
        for (name, pixels, expected_light_corner) in [
            ("original.mp4", &source, true),
            ("zoomed.mp4", &zoomed, false),
        ] {
            let path = dir.path().join(name);
            let mut encoder = Mp4Encoder::new(&path, width, height, 30, 100, None).unwrap();
            for frame in 0..30_i64 {
                let pts = frame * 10_000_000 / 30;
                let end = (frame + 1) * 10_000_000 / 30;
                encoder.write(pixels, pts, end - pts).unwrap();
            }
            encoder.finish().unwrap();
            drop(encoder);
            let encoded = std::fs::read(path).unwrap();
            let decoded = decode_mp4_preview(&encoded).unwrap();
            assert_eq!(decoded.dimensions(), (width, height));
            assert!(decoded.get_pixel(8, 8).0[..3].iter().all(|&v| v < 40));
            let corner = &decoded.get_pixel(width - 9, height - 9).0[..3];
            if expected_light_corner {
                assert!(corner.iter().all(|&v| v > 210));
            } else {
                assert!(corner.iter().all(|&v| v < 40));
            }
        }
    }

    #[test]
    fn cursor_zoom_clamps_edges_and_preserves_output_dimensions() {
        let source: Vec<u8> = (0..16).flat_map(|i| [i, i, i, 255]).collect();
        let mut output = vec![0; source.len()];
        zoom2x(&source, &mut output, 4, 4, (0, 0)).unwrap();
        assert_eq!(output[0], 0);
        assert_eq!(output[12], 1);
        assert_eq!(output[48], 4);
        zoom2x(&source, &mut output, 4, 4, (3, 3)).unwrap();
        assert_eq!(output[0], 10);
        assert_eq!(output[60], 15);
        assert!(zoom2x(&source, &mut output, 4, 4, (4, 3)).is_err());
        assert!(zoom2x(&source[..4], &mut output, 4, 4, (0, 0)).is_err());
    }
}
