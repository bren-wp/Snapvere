// Snapvere by Brendigo
//! Explicit native file selection and original-byte-preserving image import.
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
    let selected = app
        .dialog()
        .file()
        .set_parent(window)
        .set_title("Snapvere")
        .add_filter(
            "PNG / JPEG / WebP / GIF",
            &["png", "jpg", "jpeg", "webp", "gif"],
        )
        .blocking_pick_file();
    let Some(selected) = selected else {
        return Ok(None);
    };
    let path = selected.into_path().map_err(estr)?;
    let (file, size) = crate::pinned_directory::open_bounded_source(
        &path,
        gallery_helpers::MAX_CLIPBOARD_FILE_BYTES,
    )?;
    if size == 0 {
        return Err("Empty image".into());
    }
    let bytes = gallery_helpers::read_image_source(file, size)?;
    let ext = extension(&bytes)?;
    let preview = gallery_helpers::decode_image_bytes(&bytes, size)?;
    let state = app.state::<AppState>();
    save_encoded_to_gallery(app, &state, &preview, CaptureSource::Import, ext, &bytes).map(Some)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn import_format_comes_from_content_not_filename() {
        let image = image::RgbaImage::from_pixel(2, 2, image::Rgba([1, 2, 3, 255]));
        let bytes = capture::encode(&image, ImageFormat::Png, 100).unwrap();
        assert_eq!(extension(&bytes).unwrap(), "png");
        assert!(extension(b"not an image").is_err());
        let preview = gallery_helpers::decode_image_bytes(&bytes, bytes.len() as u64).unwrap();
        assert_eq!(preview, image);
    }
}
