//! Snapvere by Brendigo — frozen capture transport and clipboard image bounds.

/// Binary response format: 8 bytes of little-endian width and height, then
/// exactly width * height * 4 bytes of RGBA pixels. Never transmit file paths.
pub(super) fn frame_to_rgba_packet(frame: &image::RgbaImage) -> Vec<u8> {
    let raw = frame.as_raw();
    let mut out = Vec::with_capacity(8 + raw.len());
    out.extend_from_slice(&frame.width().to_le_bytes());
    out.extend_from_slice(&frame.height().to_le_bytes());
    out.extend_from_slice(raw);
    out
}

/// Clipboard imports are explicitly initiated from Home; malicious or
/// accidental giant clipboard images are rejected before allocating a second
/// RGBA buffer or attempting PNG encoding for the gallery.
pub(super) fn valid_clipboard_image(width: u32, height: u32, len: usize) -> bool {
    let pixels = u64::from(width) * u64::from(height);
    pixels > 0
        && pixels <= 28_000_000
        && pixels.checked_mul(4).and_then(|n| usize::try_from(n).ok()) == Some(len)
}

#[cfg(test)]
mod frozen_capture_transport_tests {
    use super::frame_to_rgba_packet;
    use image::{Rgba, RgbaImage};

    #[test]
    fn rgba_packet_keeps_dimensions_and_pixel_colors() {
        let mut image = RgbaImage::new(2, 1);
        image.put_pixel(0, 0, Rgba([9, 191, 217, 255]));
        image.put_pixel(1, 0, Rgba([232, 42, 87, 255]));
        let packet = frame_to_rgba_packet(&image);
        assert_eq!(&packet[..4], &2u32.to_le_bytes());
        assert_eq!(&packet[4..8], &1u32.to_le_bytes());
        assert_eq!(&packet[8..], &[9, 191, 217, 255, 232, 42, 87, 255]);
        assert_eq!(packet.len(), 8 + 2 * 4);
    }

    #[test]
    fn rgba_packet_empty_image_has_only_header() {
        let packet = frame_to_rgba_packet(&RgbaImage::new(0, 0));
        assert_eq!(packet, vec![0u8; 8]);
    }
}

#[cfg(test)]
mod browser_clipboard_import_tests {
    use super::valid_clipboard_image;

    #[test]
    fn permits_normal_screenshots_and_bounded_browser_pages() {
        assert!(valid_clipboard_image(1920, 1080, 1920 * 1080 * 4));
        assert!(valid_clipboard_image(3000, 9000, 3000 * 9000 * 4));
    }

    #[test]
    fn rejects_empty_corrupted_and_potentially_exhaustive_rgba() {
        assert!(!valid_clipboard_image(0, 600, 0));
        assert!(!valid_clipboard_image(100, 100, 4));
        assert!(!valid_clipboard_image(100, 100, 100 * 100 * 3));
        assert!(!valid_clipboard_image(5000, 10000, 5000 * 10000 * 4));
        assert!(!valid_clipboard_image(u32::MAX, u32::MAX, usize::MAX));
    }
}
