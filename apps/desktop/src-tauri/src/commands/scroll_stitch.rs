// Snapvere by Brendigo
//! Exact, bounded vertical stitching of two explicitly selected PNG captures.
use super::*;
use image::RgbaImage;

const MAX_INPUT_BYTES: u64 = 32 * 1024 * 1024;
const MAX_INPUT_PIXELS: u64 = 8_000_000;
const MIN_OVERLAP: usize = 16;

fn load_png(app: &AppHandle, id: &str) -> Result<RgbaImage, String> {
    let (_, file) = media_path(app, id)?;
    let size = file.metadata().map_err(estr)?.len();
    if size == 0 || size > MAX_INPUT_BYTES {
        return Err("Scroll capture exceeds input byte limit".into());
    }
    let bytes = gallery_helpers::read_image_source(file, size)?;
    image_export::validate_editor_png_header(&bytes)?;
    let width = u32::from_be_bytes(bytes[16..20].try_into().map_err(estr)?);
    let height = u32::from_be_bytes(bytes[20..24].try_into().map_err(estr)?);
    if width > 32768 || height > 32768 || u64::from(width) * u64::from(height) > MAX_INPUT_PIXELS {
        return Err("Scroll capture exceeds input pixel limit".into());
    }
    let digest = crate::media_journal::digest_bytes(&bytes);
    let state = app.state::<AppState>();
    lock(&state.db)
        .check_media_digest(id, &digest)
        .map_err(estr)?;
    gallery_helpers::decode_image_bytes(&bytes, size)
}

fn stitch(top: &RgbaImage, bottom: &RgbaImage) -> Result<RgbaImage, String> {
    if top.width() == 0
        || top.width() != bottom.width()
        || [top, bottom].iter().any(|frame| {
            u64::from(frame.width()) * u64::from(frame.height()) > MAX_INPUT_PIXELS
                || frame.height() < (MIN_OVERLAP * 2) as u32
                || frame.height() > 32768
        })
    {
        return Err("Scroll captures must have equal widths and bounded dimensions".into());
    }
    let stride = top.width() as usize * 4;
    let pattern: Vec<&[u8]> = bottom.as_raw().chunks_exact(stride).collect();
    // Linear KMP comparisons over exact RGBA rows, not lossy similarity.
    let mut prefix = vec![0_usize; pattern.len()];
    for i in 1..pattern.len() {
        let mut matched = prefix[i - 1];
        while matched > 0 && pattern[i] != pattern[matched] {
            matched = prefix[matched - 1];
        }
        if pattern[i] == pattern[matched] {
            matched += 1;
        }
        prefix[i] = matched;
    }
    let mut overlap = 0;
    for row in top.as_raw().chunks_exact(stride) {
        while overlap > 0 && (overlap == pattern.len() || row != pattern[overlap]) {
            overlap = prefix[overlap - 1];
        }
        if row == pattern[overlap] {
            overlap += 1;
        }
    }
    if overlap < MIN_OVERLAP
        || top.height() as usize - overlap < MIN_OVERLAP
        || pattern.len() - overlap < MIN_OVERLAP
        || prefix[overlap - 1] >= MIN_OVERLAP
    {
        return Err("No unique exact scroll overlap; select two overlapping PNG captures".into());
    }
    let height = top.height() + bottom.height() - overlap as u32;
    if height > 32768 {
        return Err("Joined image exceeds supported height".into());
    }
    let tail = &bottom.as_raw()[overlap * stride..];
    let capacity = top.as_raw().len() + tail.len();
    let mut bytes = Vec::new();
    bytes.try_reserve_exact(capacity).map_err(estr)?;
    bytes.extend_from_slice(top.as_raw());
    bytes.extend_from_slice(tail);
    RgbaImage::from_raw(top.width(), height, bytes).ok_or("Invalid stitched image".into())
}

pub(super) fn join(app: &AppHandle, top_id: &str, bottom_id: &str) -> Result<Screenshot, String> {
    let _guard = image_export::SaveAsGuard::acquire()?;
    let top = load_png(app, top_id)?;
    let bottom = load_png(app, bottom_id)?;
    let image = stitch(&top, &bottom)?;
    drop(top);
    drop(bottom);
    let state = app.state::<AppState>();
    save_to_gallery(
        app,
        &state,
        &image,
        CaptureSource::Import,
        ImageFormat::Png,
        100,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    fn document() -> RgbaImage {
        RgbaImage::from_fn(8, 120, |x, y| Rgba([y as u8, x as u8, 9, 255]))
    }

    #[test]
    fn exact_scroll_overlap_preserves_every_original_pixel() -> anyhow::Result<()> {
        let original = document();
        let top = image::imageops::crop_imm(&original, 0, 0, 8, 80).to_image();
        let bottom = image::imageops::crop_imm(&original, 0, 40, 8, 80).to_image();
        let joined = stitch(&top, &bottom).map_err(anyhow::Error::msg)?;
        assert_eq!(joined, original);
        let png = capture::encode_png_fast(&joined)?;
        assert_eq!(image::load_from_memory(&png)?.into_rgba8(), original);
        assert!(stitch(&bottom, &top).is_err());
        assert!(stitch(&top, &top).is_err());
        Ok(())
    }

    #[test]
    fn rejects_ambiguous_repetitive_and_mismatched_captures() {
        let repeated = RgbaImage::from_pixel(8, 80, Rgba([7, 7, 7, 255]));
        let original = document();
        let top = image::imageops::crop_imm(&original, 0, 0, 8, 80).to_image();
        assert!(stitch(&repeated, &repeated).is_err());
        assert!(stitch(&top, &repeated).is_err());
        assert!(stitch(&top, &RgbaImage::new(9, 80)).is_err());
        let mut changed = image::imageops::crop_imm(&original, 0, 40, 8, 80).to_image();
        changed.put_pixel(0, 20, Rgba([0, 0, 0, 255]));
        assert!(stitch(&top, &changed).is_err());
    }
}
