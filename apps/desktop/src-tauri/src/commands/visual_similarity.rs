// Snapvere by Brendigo
//! Approximate, bounded first-frame comparison; never removes media.
use super::*;
use crate::models::{DuplicateMatch, DuplicateReport, DuplicateScanCursor};

pub(super) const MAX_IMAGE_BYTES: u64 = 32 * 1024 * 1024;
const MAX_SCAN_BYTES: u64 = 256 * 1024 * 1024;

struct Fingerprint {
    aspect: f64,
    rgb: Vec<u8>,
}

fn fingerprint(image: &image::RgbaImage) -> Result<Fingerprint, String> {
    if image.width() == 0 || image.height() == 0 {
        return Err("Invalid image dimensions".into());
    }
    let small = image::imageops::resize(image, 16, 16, image::imageops::FilterType::Triangle);
    let mut rgb = Vec::with_capacity(16 * 16 * 3);
    for pixel in small.pixels() {
        let alpha = u32::from(pixel[3]);
        for channel in &pixel.0[..3] {
            rgb.push(((u32::from(*channel) * alpha + 255 * (255 - alpha) + 127) / 255) as u8);
        }
    }
    Ok(Fingerprint {
        aspect: f64::from(image.width()) / f64::from(image.height()),
        rgb,
    })
}

fn similar(a: &Fingerprint, b: &Fingerprint) -> bool {
    if a.aspect.min(b.aspect) / a.aspect.max(b.aspect) < 0.95 {
        return false;
    }
    let difference: u32 = a
        .rgb
        .iter()
        .zip(&b.rgb)
        .map(|(x, y)| u32::from(x.abs_diff(*y)))
        .sum();
    difference <= 12 * 16 * 16 * 3
}

fn read_fingerprint(state: &AppState, shot: &Screenshot) -> Result<(Fingerprint, String), String> {
    if shot.size_bytes == 0 || shot.size_bytes > MAX_IMAGE_BYTES {
        return Err("Image exceeds comparison limit".into());
    }
    {
        let db = lock(&state.db);
        if db.has_pending_rename(&shot.id).map_err(estr)?
            || db.pending_delete(&shot.id).map_err(estr)?.is_some()
        {
            return Err("Media operation pending".into());
        }
    }
    let (file, size) =
        crate::pinned_directory::open_bounded_source(Path::new(&shot.file_path), MAX_IMAGE_BYTES)?;
    if size != shot.size_bytes {
        return Err("Media size changed".into());
    }
    let bytes = gallery_helpers::read_image_source(file, size)?;
    let digest = crate::media_journal::digest_bytes(&bytes);
    lock(&state.db)
        .check_media_digest(&shot.id, &digest)
        .map_err(estr)?;
    if !matches!(
        image::guess_format(&bytes).map_err(estr)?,
        image::ImageFormat::Png | image::ImageFormat::Jpeg | image::ImageFormat::WebP
    ) {
        return Err("Unsupported comparison format".into());
    }
    if let Some((aspect, rgb)) = lock(&state.db)
        .cached_visual_fingerprint(&shot.id, &digest)
        .map_err(estr)?
    {
        return Ok((Fingerprint { aspect, rgb }, digest));
    }
    let decoded = gallery_helpers::decode_image_bytes(&bytes, size)?;
    let result = fingerprint(&decoded)?;
    lock(&state.db)
        .store_visual_fingerprint(&shot.id, &digest, result.aspect, &result.rgb)
        .map_err(estr)?;
    Ok((result, digest))
}

pub(super) fn index_image(state: &AppState, shot: &Screenshot) -> Result<String, String> {
    read_fingerprint(state, shot).map(|(_, digest)| digest)
}

pub(super) fn find(
    app: &AppHandle,
    id: &str,
    cursor: Option<DuplicateScanCursor>,
) -> Result<DuplicateReport, String> {
    let _guard = image_export::SaveAsGuard::acquire()?;
    let state = app.state::<AppState>();
    let revision = lock(&state.db)
        .gallery_revision()
        .map_err(estr)?
        .to_string();
    let original = lock(&state.db)
        .get(id)
        .map_err(estr)?
        .ok_or("Media unavailable")?;
    if original.source == "recording"
        || !matches!(original.format.as_str(), "png" | "jpg" | "jpeg" | "webp")
    {
        return Err("Unsupported comparison format".into());
    }
    let (reference, digest) = read_fingerprint(&state, &original)?;
    let offset = media_duplicates::scan_offset(cursor.as_ref(), &revision, &digest, id, "visual")?;
    let (candidates, items) = lock(&state.db)
        .visual_candidates(id, offset)
        .map_err(estr)?;
    let mut report = DuplicateReport {
        candidates,
        checked: 0,
        unavailable: 0,
        matches: Vec::new(),
        offset,
        next: None,
    };
    let mut remaining = MAX_SCAN_BYTES;
    for item in items {
        if item.size_bytes == 0 || item.size_bytes > MAX_IMAGE_BYTES {
            report.unavailable += 1;
            continue;
        }
        if item.size_bytes > remaining {
            break;
        }
        remaining -= item.size_bytes;
        match read_fingerprint(&state, &item) {
            Ok((candidate, _)) => {
                report.checked += 1;
                if similar(&reference, &candidate) {
                    report.matches.push(DuplicateMatch {
                        id: item.id,
                        name: item.name,
                    });
                }
            }
            Err(_) => report.unavailable += 1,
        }
    }
    media_duplicates::finish_page(&state, &revision, &digest, id, "visual", report)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_resized_pixels_and_rejects_different_color_or_aspect() {
        let original = image::RgbaImage::from_fn(32, 32, |x, _| {
            if x < 16 {
                image::Rgba([24, 90, 160, 255])
            } else {
                image::Rgba([190, 130, 45, 255])
            }
        });
        let resized =
            image::imageops::resize(&original, 64, 64, image::imageops::FilterType::Nearest);
        let reference = fingerprint(&original).unwrap();
        assert!(similar(&reference, &fingerprint(&resized).unwrap()));
        let red = image::RgbaImage::from_pixel(32, 32, image::Rgba([255, 0, 0, 255]));
        assert!(!similar(&reference, &fingerprint(&red).unwrap()));
        let stretched =
            image::imageops::resize(&original, 64, 32, image::imageops::FilterType::Nearest);
        assert!(!similar(&reference, &fingerprint(&stretched).unwrap()));
    }
}
