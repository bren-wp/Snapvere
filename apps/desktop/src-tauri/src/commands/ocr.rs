// Snapvere by Brendigo
//! Optional offline OCR on registered local stills. No external process or network.
use super::*;
use crate::models::OcrResult;

pub(super) fn available() -> bool {
    #[cfg(target_os = "linux")]
    {
        unsafe { snapvere_ocr_available() == 1 }
    }
    #[cfg(not(target_os = "linux"))]
    false
}

#[cfg(target_os = "linux")]
extern "C" {
    fn snapvere_ocr_available() -> i32;
    fn snapvere_ocr_model_available(language: *const std::ffi::c_char) -> i32;
    fn snapvere_ocr(
        pixels: *const u8,
        width: i32,
        height: i32,
        language: *const std::ffi::c_char,
        cancel: extern "C" fn(*mut std::ffi::c_void, i32) -> bool,
        context: *mut std::ffi::c_void,
        out: *mut std::ffi::c_char,
        capacity: usize,
        confidence: *mut i32,
    ) -> i32;
}

#[cfg(target_os = "linux")]
extern "C" fn cancelled(context: *mut std::ffi::c_void, _words: i32) -> bool {
    // The synchronous C call cannot outlive this borrowed ticket.
    unsafe { (&*context.cast::<batch_control::Ticket>()).stopped() }
}

pub(super) fn models() -> Result<Vec<String>, String> {
    #[cfg(target_os = "linux")]
    {
        let _guard = image_export::SaveAsGuard::acquire()?;
        let mut installed = Vec::new();
        for code in ["eng", "hrv", "deu", "fra", "ita", "spa"] {
            let language = std::ffi::CString::new(code).map_err(estr)?;
            if unsafe { snapvere_ocr_model_available(language.as_ptr()) } == 1 {
                installed.push(code.to_owned());
            }
        }
        Ok(installed)
    }
    #[cfg(not(target_os = "linux"))]
    Ok(Vec::new())
}

pub(super) fn validate_text_export_path(path: &Path) -> Result<(), String> {
    if !path.is_absolute()
        || !path
            .extension()
            .and_then(|value| value.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("txt"))
    {
        return Err("Choose an absolute .txt destination".into());
    }
    Ok(())
}

#[derive(serde::Deserialize)]
pub(crate) struct OcrRegion {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
}

#[cfg(target_os = "linux")]
fn valid_region(region: Option<OcrRegion>, width: u32, height: u32) -> Result<OcrRegion, String> {
    let area = region.unwrap_or(OcrRegion {
        x: 0,
        y: 0,
        width,
        height,
    });
    if area.width == 0
        || area.height == 0
        || area.x.checked_add(area.width).is_none_or(|end| end > width)
        || area
            .y
            .checked_add(area.height)
            .is_none_or(|end| end > height)
    {
        return Err("OCR region is outside the source image".into());
    }
    Ok(area)
}

#[cfg(target_os = "linux")]
fn source_size(file: &std::fs::File) -> Result<u64, String> {
    let size = file.metadata().map_err(estr)?.len();
    if size == 0 || size > 32 * 1024 * 1024 {
        return Err("OCR supports local images up to 32 MiB".into());
    }
    Ok(size)
}

#[cfg(target_os = "linux")]
fn verify_digest(app: &AppHandle, id: &str, digest: &str) -> Result<(), String> {
    let state = app.state::<AppState>();
    let db = lock(&state.db);
    if db.check_media_digest(id, digest).is_err() {
        db.clear_ocr(id).map_err(estr)?;
        return Err("Media differs from its registered fingerprint".into());
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn source(app: &AppHandle, id: &str) -> Result<(Vec<u8>, String), String> {
    let (_, file) = gallery_helpers::media_path(app, id)?;
    let size = source_size(&file)?;
    let bytes = gallery_helpers::read_image_source(file, size)?;
    let digest = crate::media_journal::digest_bytes(&bytes);
    verify_digest(app, id, &digest)?;
    Ok((bytes, digest))
}

#[cfg(target_os = "linux")]
fn streaming_digest(file: std::fs::File) -> Result<String, String> {
    let size = source_size(&file)?;
    let (_, digest) = crate::media_journal::digest_opened_file(file, size, size)?;
    Ok(digest)
}

#[cfg(target_os = "linux")]
fn source_digest(app: &AppHandle, id: &str) -> Result<String, String> {
    let (_, file) = gallery_helpers::media_path(app, id)?;
    let digest = streaming_digest(file)?;
    verify_digest(app, id, &digest)?;
    Ok(digest)
}

pub(super) fn recognize(
    app: &AppHandle,
    id: &str,
    language: &str,
    region: Option<OcrRegion>,
    persist: bool,
    ticket: &batch_control::Ticket,
) -> Result<OcrResult, String> {
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (
            app,
            id,
            language,
            region.map(|r| (r.x, r.y, r.width, r.height)),
            persist,
            ticket,
        );
        Err("Offline OCR is not available on this platform".into())
    }
    #[cfg(target_os = "linux")]
    {
        let _guard = image_export::SaveAsGuard::acquire()?;
        if !available() {
            return Err("Install the system Tesseract 5 library and local language models".into());
        }
        if !matches!(language, "eng" | "hrv" | "deu" | "fra" | "ita" | "spa") {
            return Err("Unsupported OCR language".into());
        }
        if persist && region.is_some() {
            return Err("Only full-image text can be indexed".into());
        }
        if ticket.stopped() {
            return Err("OCR cancelled".into());
        }
        let (bytes, digest) = source(app, id)?;
        let mut header = image::ImageReader::new(std::io::Cursor::new(&bytes))
            .with_guessed_format()
            .map_err(estr)?;
        let mut limits = image::Limits::default();
        limits.max_alloc = Some(128 * 1024 * 1024);
        limits.max_image_width = Some(32768);
        limits.max_image_height = Some(32768);
        header.limits(limits);
        let (width, height) = header.into_dimensions().map_err(estr)?;
        if width == 0
            || height == 0
            || width > 32768
            || height > 32768
            || u64::from(width) * u64::from(height) > 12_000_000
        {
            return Err("OCR supports images up to 12 million pixels".into());
        }
        let area = valid_region(region, width, height)?;
        if ticket.stopped() {
            return Err("OCR cancelled".into());
        }
        let image = gallery_helpers::decode_image_bytes(&bytes, bytes.len() as u64)?;
        drop(bytes);
        if image.dimensions() != (width, height) {
            return Err("Decoded OCR dimensions differ from header".into());
        }
        let mut gray = Vec::with_capacity((area.width * area.height) as usize);
        for y in area.y..area.y + area.height {
            if ticket.stopped() {
                return Err("OCR cancelled".into());
            }
            for x in area.x..area.x + area.width {
                let [r, g, b, a] = image.get_pixel(x, y).0.map(u32::from);
                let luma = (299 * r + 587 * g + 114 * b) / 1000;
                gray.push(((luma * a + 255 * (255 - a)) / 255) as u8);
            }
        }
        drop(image);
        let language_c = std::ffi::CString::new(language).map_err(estr)?;
        let mut output = vec![0_u8; 256 * 1024];
        let mut confidence = -1;
        let status = unsafe {
            snapvere_ocr(
                gray.as_ptr(),
                area.width as i32,
                area.height as i32,
                language_c.as_ptr(),
                cancelled,
                (ticket as *const batch_control::Ticket).cast_mut().cast(),
                output.as_mut_ptr().cast(),
                output.len(),
                &mut confidence,
            )
        };
        drop(gray);
        if ticket.stopped() || status == 3 {
            return Err("OCR cancelled or recognition deadline reached".into());
        }
        match status {
            0 => {}
            2 => return Err("Selected local OCR language model is unavailable".into()),
            _ => return Err("Local OCR could not recognize this image".into()),
        }
        let end = output
            .iter()
            .position(|byte| *byte == 0)
            .ok_or("Invalid OCR result")?;
        output.truncate(end);
        let text = String::from_utf8(output).map_err(estr)?;
        let mean_confidence = match (text.trim().is_empty(), confidence) {
            (true, -1) => None,
            (false, 0..=100) => Some(confidence as u8),
            _ => return Err("Invalid OCR confidence".into()),
        };
        let result = OcrResult {
            text,
            mean_confidence,
        };
        if persist {
            // Verify current bytes without allocating a second image buffer.
            if ticket.stopped() {
                return Err("OCR cancelled".into());
            }
            let current = source_digest(app, id)?;
            if current != digest {
                let state = app.state::<AppState>();
                lock(&state.db).clear_ocr(id).map_err(estr)?;
                return Err("OCR source changed during recognition".into());
            }
            if ticket.stopped() {
                return Err("OCR cancelled".into());
            }
            let state = app.state::<AppState>();
            lock(&state.db)
                .store_ocr(id, &digest, language, &result)
                .map_err(estr)?;
        }
        Ok(result)
    }
}

pub(super) fn read(app: &AppHandle, id: &str) -> Result<Option<OcrResult>, String> {
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (app, id);
        Err("Offline OCR is not available on this platform".into())
    }
    #[cfg(target_os = "linux")]
    {
        let _guard = image_export::SaveAsGuard::acquire()?;
        let digest = source_digest(app, id)?;
        let state = app.state::<AppState>();
        let db = lock(&state.db);
        let result = db.read_ocr(id, &digest).map_err(estr)?;
        if result.is_none() {
            db.clear_ocr(id).map_err(estr)?;
        }
        Ok(result)
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    #[test]
    fn streaming_source_digest_matches_snapshot_and_enforces_size_limit() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ocr-source");
        let bytes = vec![37_u8; 2 * 64 * 1024 + 17];
        std::fs::write(&path, &bytes).unwrap();
        let file = std::fs::File::open(&path).unwrap();
        assert_eq!(
            streaming_digest(file).unwrap(),
            crate::media_journal::digest_bytes(&bytes)
        );
        std::fs::write(&path, []).unwrap();
        assert!(streaming_digest(std::fs::File::open(&path).unwrap()).is_err());
        let file = std::fs::OpenOptions::new()
            .write(true)
            .open(&path)
            .unwrap();
        file.set_len(32 * 1024 * 1024 + 1).unwrap();
        drop(file);
        assert!(streaming_digest(std::fs::File::open(&path).unwrap()).is_err());
    }

    #[test]
    fn region_rejects_empty_overflow_and_outside() {
        assert!(valid_region(None, 40, 30).is_ok());
        assert!(valid_region(
            Some(OcrRegion {
                x: 39,
                y: 0,
                width: 2,
                height: 1,
            }),
            40,
            30
        )
        .is_err());
        assert!(valid_region(
            Some(OcrRegion {
                x: u32::MAX,
                y: 0,
                width: 2,
                height: 1,
            }),
            40,
            30
        )
        .is_err());
        assert!(valid_region(
            Some(OcrRegion {
                x: 0,
                y: 0,
                width: 0,
                height: 1,
            }),
            40,
            30
        )
        .is_err());
    }
}

#[cfg(test)]
mod export_tests {
    use super::*;

    #[test]
    fn text_export_requires_an_absolute_text_destination() {
        let path = std::env::temp_dir().join("Snapvere OCR.txt");
        assert!(validate_text_export_path(&path).is_ok());
        assert!(validate_text_export_path(&path.with_extension("exe")).is_err());
        assert!(validate_text_export_path(Path::new("relative.txt")).is_err());
    }
}
