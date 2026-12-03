// Snapvere by Brendigo
//! Explicit native file selection and original-byte-preserving media import.
use super::*;
use tauri_plugin_dialog::DialogExt;

fn extension(bytes: &[u8]) -> Result<&'static str, String> {
    match image::guess_format(bytes).map_err(estr)? {
        image::ImageFormat::Png => Ok("png"),
        image::ImageFormat::Jpeg => Ok("jpg"),
        image::ImageFormat::WebP => Ok("webp"),
        image::ImageFormat::Gif => Ok("gif"),
        _ => Err("Unsupported local image format".into()),
    }
}

pub(super) fn pick_image(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
) -> Result<Option<Screenshot>, String> {
    let picker = app
        .dialog()
        .file()
        .set_parent(window)
        .set_title("Snapvere")
        .add_filter(
            "PNG / JPEG / WebP / GIF",
            &["png", "jpg", "jpeg", "webp", "gif"],
        );
    #[cfg(windows)]
    let picker = picker.add_filter("MP4 (64 MiB)", &["mp4"]);
    let Some(selected) = picker.blocking_pick_file() else {
        return Ok(None);
    };
    let path = selected.into_path().map_err(estr)?;
    import_path(app, &path).map(Some)
}

fn read_media(path: &Path) -> Result<Vec<u8>, String> {
    let (file, size) = crate::pinned_directory::open_bounded_source(
        path,
        gallery_helpers::MAX_CLIPBOARD_FILE_BYTES,
    )?;
    if size == 0 {
        return Err("Empty image".into());
    }
    gallery_helpers::read_image_source(file, size)
}

pub(super) fn import_path(app: &AppHandle, path: &Path) -> Result<Screenshot, String> {
    let bytes = read_media(path)?;
    let (ext, preview) = decode_media(&bytes, bytes.len() as u64)?;
    let state = app.state::<AppState>();
    save_encoded_to_gallery(app, &state, &preview, CaptureSource::Import, ext, &bytes)
}

fn decode_media(bytes: &[u8], size: u64) -> Result<(&'static str, image::RgbaImage), String> {
    #[cfg(windows)]
    if bytes.get(4..8) == Some(b"ftyp") {
        // Media Foundation verifies the actual video stream and returns its
        // first decoded frame at its native dimensions. Never fabricate metadata.
        return crate::record::decode_mp4_preview(bytes).map(|preview| ("mp4", preview));
    }
    let ext = extension(bytes)?;
    let preview = gallery_helpers::decode_image_bytes(bytes, size)?;
    Ok((ext, preview))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_import_reads_physical_media_and_rejects_nonfiles() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("renamed.jpg");
        let image = image::RgbaImage::from_pixel(3, 2, image::Rgba([1, 2, 3, 255]));
        let bytes = capture::encode(&image, ImageFormat::Png, 100).unwrap();
        fs::write(&path, &bytes).unwrap();
        let original = read_media(&path).unwrap();
        assert_eq!(original, bytes);
        let (ext, decoded) = decode_media(&original, original.len() as u64).unwrap();
        assert_eq!(ext, "png");
        assert_eq!(decoded, image);
        assert!(read_media(folder.path()).is_err());
        assert!(read_media(&folder.path().join("missing.png")).is_err());
        let empty = folder.path().join("empty.png");
        fs::write(&empty, []).unwrap();
        assert!(read_media(&empty).is_err());
    }

    #[test]
    fn import_format_comes_from_content_not_filename() {
        let image = image::RgbaImage::from_pixel(2, 2, image::Rgba([1, 2, 3, 255]));
        let bytes = capture::encode(&image, ImageFormat::Png, 100).unwrap();
        assert_eq!(extension(&bytes).unwrap(), "png");
        assert!(extension(b"not an image").is_err());
        let (ext, preview) = decode_media(&bytes, bytes.len() as u64).unwrap();
        assert_eq!(ext, "png");
        assert_eq!(preview, image);
        assert!(decode_media(b"\x00\x00\x00\x18ftypisom", 12).is_err());
    }
}
