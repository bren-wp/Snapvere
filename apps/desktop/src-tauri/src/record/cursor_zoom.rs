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
