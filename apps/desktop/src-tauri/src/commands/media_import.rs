// Snapvere by Brendigo
//! Explicit native file selection and original-byte-preserving media import.
use super::*;
use std::io::{BufReader, Read, Seek, SeekFrom};
use tauri_plugin_dialog::DialogExt;

// Encoded-file budget is separate from the decoded pixel/allocation budget.
// JPEG, WebP and GIF retain their existing encoded-byte ceiling until codec peak memory is verified.
const MAX_PNG_IMPORT_BYTES: u64 = 1024 * 1024 * 1024;
const IMPORT_DISK_RESERVE: u64 = 64 * 1024 * 1024;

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

#[cfg(test)]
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
    let (mut file, size) =
        crate::pinned_directory::open_bounded_source(path, MAX_PNG_IMPORT_BYTES)?;
    if size == 0 {
        return Err("Empty media".into());
    }
    let format = probe_format(&mut file, size)?;
    if matches!(
        format,
        Some(
            image::ImageFormat::Png
                | image::ImageFormat::Jpeg
                | image::ImageFormat::WebP
                | image::ImageFormat::Gif
        )
    ) {
        let dir = gallery_dir(app)?;
        fs::create_dir_all(&dir).map_err(estr)?;
        let prepared = prepare_still(file, size, &dir)?;
        return register_still(app, &dir, prepared, size);
    }
    // Preserve the existing MP4 decoder contract and encoded-byte limit
    // until separate streaming native video acceptance is available.
    if size > gallery_helpers::MAX_CLIPBOARD_FILE_BYTES {
        return Err("Media exceeds this format's import limit".into());
    }
    let bytes = gallery_helpers::read_image_source(file, size)?;
    let (ext, preview) = decode_media(&bytes, size)?;
    let state = app.state::<AppState>();
    save_encoded_to_gallery(app, &state, &preview, CaptureSource::Import, ext, &bytes)
}

fn probe_format(file: &mut fs::File, size: u64) -> Result<Option<image::ImageFormat>, String> {
    let mut prefix = [0_u8; 16];
    let count = size.min(prefix.len() as u64) as usize;
    file.read_exact(&mut prefix[..count]).map_err(estr)?;
    file.seek(SeekFrom::Start(0)).map_err(estr)?;
    Ok(image::guess_format(&prefix[..count]).ok())
}

struct PreparedStill {
    snapshot: fs::File,
    digest: String,
    preview: image::RgbaImage,
    extension: &'static str,
}

fn prepare_still(mut source: fs::File, size: u64, dir: &Path) -> Result<PreparedStill, String> {
    let format = probe_format(&mut source, size)?.ok_or("Unsupported image format")?;
    let (ext, limit) = match format {
        image::ImageFormat::Png => ("png", MAX_PNG_IMPORT_BYTES),
        image::ImageFormat::Jpeg => ("jpg", gallery_helpers::MAX_CLIPBOARD_FILE_BYTES),
        image::ImageFormat::WebP => ("webp", gallery_helpers::MAX_CLIPBOARD_FILE_BYTES),
        image::ImageFormat::Gif => ("gif", gallery_helpers::MAX_CLIPBOARD_FILE_BYTES),
        _ => return Err("Unsupported seekable image format".into()),
    };
    if size == 0 || size > limit {
        return Err("Image exceeds import limit".into());
    }
    let directory = crate::pinned_directory::PinnedDirectory::open(dir)?;
    let required = size
        .checked_mul(2)
        .and_then(|bytes| bytes.checked_add(IMPORT_DISK_RESERVE))
        .ok_or("Import size overflow")?;
    if directory.available_bytes()? < required {
        return Err("Not enough disk space for verified image import".into());
    }
    let stamp = crate::media_source::SourceStamp::capture(&source, size).map_err(estr)?;
    let (mut source, digest) = crate::media_journal::digest_opened_file(source, size, size)?;
    source.seek(SeekFrom::Start(0)).map_err(estr)?;
    // An anonymous private file is the only decoder input. The original
    // may change, but cannot change the bytes subsequently registered.
    let mut snapshot = tempfile::tempfile_in(&directory.path).map_err(estr)?;
    crate::streaming::copy_exact(&mut source, &mut snapshot, size, &digest).map_err(estr)?;
    stamp.verify(&source).map_err(estr)?;
    drop(source);
    snapshot.seek(SeekFrom::Start(0)).map_err(estr)?;
    if probe_format(&mut snapshot, size)? != Some(format) {
        return Err("Image format changed during import".into());
    }
    let preview = decode_still(&mut snapshot, format)?;
    snapshot.seek(SeekFrom::Start(0)).map_err(estr)?;
    Ok(PreparedStill {
        snapshot,
        digest,
        preview,
        extension: ext,
    })
}

fn decode_still(
    file: &mut fs::File,
    format: image::ImageFormat,
) -> Result<image::RgbaImage, String> {
    let limits = || {
        let mut limits = image::Limits::default();
        limits.max_alloc = Some(256 * 1024 * 1024);
        limits.max_image_width = Some(32768);
        limits.max_image_height = Some(32768);
        limits
    };
    let mut header = image::ImageReader::with_format(BufReader::new(&mut *file), format);
    header.limits(limits());
    let (width, height) = header.into_dimensions().map_err(estr)?;
    if width == 0 || height == 0 || u64::from(width) * u64::from(height) > MAX_EDITOR_PIXELS {
        return Err("Image exceeds decoded pixel limit".into());
    }
    file.seek(SeekFrom::Start(0)).map_err(estr)?;
    let mut reader = image::ImageReader::with_format(BufReader::new(file), format);
    reader.limits(limits());
    let decoded = reader.decode().map_err(estr)?.into_rgba8();
    if decoded.dimensions() != (width, height) {
        return Err("Decoded image dimensions differ from header".into());
    }
    Ok(decoded)
}

fn register_still(
    app: &AppHandle,
    dir: &Path,
    prepared: PreparedStill,
    size: u64,
) -> Result<Screenshot, String> {
    let PreparedStill {
        mut snapshot,
        digest,
        preview,
        extension: ext,
    } = prepared;
    let state = app.state::<AppState>();
    let (name, destination) = crate::media_journal::reserve_media_path(&lock(&state.db), dir, ext)?;
    let mut shot = Screenshot {
        id: Uuid::new_v4().to_string(),
        file_path: destination.to_str().ok_or("Invalid media path")?.to_owned(),
        thumb_path: None,
        name,
        format: ext.to_owned(),
        width: preview.width(),
        height: preview.height(),
        size_bytes: size,
        source: CaptureSource::Import.as_str().to_owned(),
        created_at: crate::clock::unix_millis(),
        is_uploaded: false,
        tags: Vec::new(),
    };
    let staged = crate::media_journal::capture_write_path(&shot)?;
    lock(&state.db)
        .begin_media_intent(&shot, &digest)
        .map_err(estr)?;
    // Never truncate or overwrite an existing staged or destination file.
    let mut writer = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&staged)
        .map_err(estr)?;
    crate::streaming::copy_exact(&mut snapshot, &mut writer, size, &digest).map_err(estr)?;
    writer.sync_all().map_err(estr)?;
    drop(writer);
    drop(snapshot);
    crate::media_journal::publish_capture(&shot, &digest)?;
    shot.thumb_path = write_thumbnail(app, &shot.id, &preview);
    commit_gallery_registration(
        &shot,
        || lock(&state.db).finish_media_intent(&shot),
        || notify_gallery_registration(app, &shot),
    )?;
    Ok(shot)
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
    fn seekable_import_preserves_png_and_jpeg_original_bytes() {
        let folder = tempfile::tempdir().unwrap();
        let image = image::RgbaImage::from_fn(160, 90, |x, y| {
            image::Rgba([(x % 256) as u8, (y % 256) as u8, 72, 255])
        });
        for (format, expected_extension) in [(ImageFormat::Png, "png"), (ImageFormat::Jpg, "jpg")] {
            let bytes = capture::encode(&image, format, 92).unwrap();
            let path = folder
                .path()
                .join(format!("original-{expected_extension}.bin"));
            fs::write(&path, &bytes).unwrap();
            let (file, size) =
                crate::pinned_directory::open_bounded_source(&path, MAX_PNG_IMPORT_BYTES).unwrap();
            let mut prepared = prepare_still(file, size, folder.path()).unwrap();
            assert_eq!(prepared.extension, expected_extension);
            assert_eq!(prepared.preview.dimensions(), image.dimensions());
            assert_eq!(prepared.digest, crate::media_journal::digest_bytes(&bytes));
            let mut actual = Vec::new();
            prepared.snapshot.read_to_end(&mut actual).unwrap();
            assert_eq!(actual, bytes);
            assert_eq!(fs::read(path).unwrap(), bytes);
        }
    }

    #[test]
    fn seekable_import_preserves_webp_and_animated_gif_original_bytes() {
        let folder = tempfile::tempdir().unwrap();
        let image = image::RgbaImage::from_pixel(32, 24, image::Rgba([48, 96, 144, 255]));
        let webp = capture::encode(&image, ImageFormat::Webp, 90).unwrap();
        let mut gif = Vec::new();
        {
            let mut encoder = image::codecs::gif::GifEncoder::new(&mut gif);
            encoder
                .encode_frame(image::Frame::new(image.clone()))
                .unwrap();
            let second = image::RgbaImage::from_pixel(32, 24, image::Rgba([144, 96, 48, 255]));
            encoder.encode_frame(image::Frame::new(second)).unwrap();
        }
        for (bytes, expected_extension) in [(webp, "webp"), (gif, "gif")] {
            let path = folder
                .path()
                .join(format!("original-{expected_extension}.bin"));
            fs::write(&path, &bytes).unwrap();
            let (file, size) =
                crate::pinned_directory::open_bounded_source(&path, MAX_PNG_IMPORT_BYTES).unwrap();
            let mut prepared = prepare_still(file, size, folder.path()).unwrap();
            let (_, previous_preview) = decode_media(&bytes, size).unwrap();
            assert_eq!(prepared.extension, expected_extension);
            assert_eq!(prepared.preview, previous_preview);
            assert_eq!(prepared.digest, crate::media_journal::digest_bytes(&bytes));
            let mut actual = Vec::new();
            prepared.snapshot.read_to_end(&mut actual).unwrap();
            assert_eq!(actual, bytes);
            assert_eq!(fs::read(path).unwrap(), bytes);
        }
    }

    #[test]
    fn seekable_import_rejects_oversized_gif_before_snapshot() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("oversized.gif");
        fs::write(&path, b"GIF89a").unwrap();
        let file = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(&path)
            .unwrap();
        let size = gallery_helpers::MAX_CLIPBOARD_FILE_BYTES + 1;
        file.set_len(size).unwrap();
        assert!(prepare_still(file, size, folder.path()).is_err());
    }

    #[test]
    fn seekable_import_rejects_truncated_png() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("broken.png");
        fs::write(&path, b"\x89PNG\r\n\x1a\n").unwrap();
        let (file, size) =
            crate::pinned_directory::open_bounded_source(&path, MAX_PNG_IMPORT_BYTES).unwrap();
        assert!(prepare_still(file, size, folder.path()).is_err());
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
