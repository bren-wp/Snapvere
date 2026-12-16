// Snapvere by Brendigo
//! Native Pro-only, explicit local folder batch export.
//! Never accept filesystem paths from the renderer or connect to cloud services.
use super::*;
#[cfg(test)]
use crate::pinned_directory::open_bounded_source;
use crate::pinned_directory::PinnedDirectory;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::File;
use std::io::{self, BufWriter, Cursor, Read, Seek, SeekFrom};
use tauri_plugin_dialog::DialogExt;

const MAX_BATCH: usize = 100;
const MAX_FILE_BYTES: u64 = 16 * 1024 * 1024 * 1024;
const MAX_IMAGE_BYTES: u64 = 64 * 1024 * 1024;
const MAX_IMAGE_PIXELS: u64 = 24_000_000;

// Linux stages in an anonymous inode, not a pathname another process could
// replace between writing and publishing. Link the exact opened inode after
// sync, without replacing any existing destination.
#[cfg(target_os = "linux")]
pub(super) fn publish_exclusively(
    destination: &Path,
    write: impl FnOnce(&mut File) -> Result<(), String>,
) -> Result<(), String> {
    use rustix::fs::{linkat, openat, AtFlags, Mode, OFlags, CWD};
    use std::os::fd::AsRawFd;

    let parent = destination.parent().ok_or("Missing export directory")?;
    let name = destination.file_name().ok_or("Missing export filename")?;
    let directory = File::open(parent).map_err(estr)?;
    let flags = OFlags::TMPFILE | OFlags::RDWR | OFlags::CLOEXEC;
    let mut staged = File::from(
        openat(&directory, ".", flags, Mode::RUSR | Mode::WUSR)
            .map_err(|error| format!("Destination does not support secure staging: {error}"))?,
    );
    write(&mut staged)?;
    staged.sync_all().map_err(estr)?;
    let descriptor = format!("/proc/self/fd/{}", staged.as_raw_fd());
    linkat(
        CWD,
        descriptor.as_str(),
        &directory,
        name,
        AtFlags::SYMLINK_FOLLOW,
    )
    .map_err(estr)?;
    // Publication succeeded; do not report a failed copy and induce a duplicate
    // retry just because this filesystem does not support directory fsync.
    if let Err(error) = directory.sync_all() {
        log(&format!(
            "Export published; directory sync unavailable: {error}"
        ));
    }
    Ok(())
}

// Windows uses same-filesystem staging and no-clobber publication. The named
// staging entry is still subject to same-user manipulation; audit separately.
#[cfg(not(target_os = "linux"))]
pub(super) fn publish_exclusively(
    destination: &Path,
    write: impl FnOnce(&mut File) -> Result<(), String>,
) -> Result<(), String> {
    let parent = destination.parent().ok_or("Missing export directory")?;
    let mut staged = tempfile::Builder::new()
        .prefix(".snapvere-")
        .suffix(".partial")
        .tempfile_in(parent)
        .map_err(estr)?;
    write(staged.as_file_mut())?;
    staged.as_file().sync_all().map_err(estr)?;
    staged
        .persist_noclobber(destination)
        .map_err(|error| estr(error.error))?;
    Ok(())
}

fn copy_bounded(
    reader: &mut impl Read,
    writer: &mut impl std::io::Write,
    expected: u64,
) -> io::Result<String> {
    // Hash exactly the bytes written, keeping large recording exports bounded.
    let mut hasher = Sha256::new();
    let mut remaining = expected;
    let mut buffer = [0_u8; 64 * 1024];
    while remaining > 0 {
        let length = remaining.min(buffer.len() as u64) as usize;
        let count = reader.read(&mut buffer[..length])?;
        if count == 0 {
            return Err(io::Error::other("Source changed during export"));
        }
        writer.write_all(&buffer[..count])?;
        hasher.update(&buffer[..count]);
        remaining -= count as u64;
    }
    if reader.read(&mut buffer[..1])? != 0 {
        return Err(io::Error::other("Source changed during export"));
    }
    Ok(format!("{:x}", hasher.finalize()))
}

fn export_results<T>(
    items: impl IntoIterator<Item = (String, T)>,
    mut should_stop: impl FnMut() -> bool,
    mut skip_pending: impl FnMut() -> Result<(), String>,
    mut export_one: impl FnMut(&str, T) -> Result<bool, String>,
) -> Result<crate::models::BatchExportReport, String> {
    let mut report = crate::models::BatchExportReport {
        cancelled: false,
        items: Vec::new(),
    };
    for (id, item) in items {
        let succeeded = if report.cancelled || should_stop() {
            if !report.cancelled {
                skip_pending()?;
                report.cancelled = true;
            }
            false
        } else {
            export_one(&id, item)?
        };
        report
            .items
            .push(crate::models::BatchExportItem { id, succeeded });
    }
    Ok(report)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum BatchPreset {
    Original,
    Png,
    Png1280,
    Png1920,
    Png3840,
    Webp,
    Webp1280,
    Webp1920,
}

impl BatchPreset {
    fn parse(value: &str) -> Result<Self, String> {
        match value {
            "original" => Ok(Self::Original),
            "png" => Ok(Self::Png),
            "png1280" => Ok(Self::Png1280),
            "png1920" => Ok(Self::Png1920),
            "png3840" => Ok(Self::Png3840),
            "webp" => Ok(Self::Webp),
            "webp1280" => Ok(Self::Webp1280),
            "webp1920" => Ok(Self::Webp1920),
            _ => Err("Unsupported Pro export preset".into()),
        }
    }

    fn extension(self, source_format: &str) -> Result<&'static str, String> {
        match self {
            Self::Original => accepted_extension(source_format),
            Self::Png | Self::Png1280 | Self::Png1920 | Self::Png3840 => Ok("png"),
            Self::Webp | Self::Webp1280 | Self::Webp1920 => Ok("webp"),
        }
    }

    fn max_edge(self) -> Option<u32> {
        match self {
            Self::Png1280 | Self::Webp1280 => Some(1280),
            Self::Png1920 | Self::Webp1920 => Some(1920),
            Self::Png3840 => Some(3840),
            _ => None,
        }
    }
}

fn still_format(value: &str) -> Result<image::ImageFormat, String> {
    match value {
        "png" => Ok(image::ImageFormat::Png),
        "jpg" | "jpeg" => Ok(image::ImageFormat::Jpeg),
        "webp" => Ok(image::ImageFormat::WebP),
        _ => Err("Image presets require PNG, JPEG or WebP screenshots".into()),
    }
}

#[derive(Default)]
struct BatchImageScratch {
    bytes: Vec<u8>,
}

impl BatchImageScratch {
    fn clear(&mut self) {
        self.bytes.fill(0);
        self.bytes.clear();
    }

    #[cfg(test)]
    fn decode(
        &mut self,
        source: &Path,
        format: image::ImageFormat,
    ) -> Result<image::DynamicImage, String> {
        let source = open_bounded_source(source, MAX_IMAGE_BYTES)?;
        self.decode_verified(source, format, |_| Ok(()))
    }

    fn decode_verified(
        &mut self,
        source: (File, u64),
        format: image::ImageFormat,
        verify: impl FnOnce(&str) -> Result<(), String>,
    ) -> Result<image::DynamicImage, String> {
        self.clear();
        let result = self.decode_inner(source, format, verify);
        self.clear();
        result
    }

    fn decode_inner(
        &mut self,
        (mut reader, expected): (File, u64),
        format: image::ImageFormat,
        verify: impl FnOnce(&str) -> Result<(), String>,
    ) -> Result<image::DynamicImage, String> {
        if expected == 0 || expected > MAX_IMAGE_BYTES {
            return Err("Source exceeds image export size limit".into());
        }
        let stamp = crate::media_source::SourceStamp::capture(&reader, expected).map_err(estr)?;
        let size = usize::try_from(expected).map_err(estr)?;
        self.bytes
            .try_reserve_exact(size)
            .map_err(|_| "Not enough memory for Pro image export".to_string())?;
        self.bytes.resize(size, 0);
        reader.read_exact(&mut self.bytes).map_err(estr)?;
        let mut extra = [0_u8; 1];
        if reader.read(&mut extra).map_err(estr)? != 0 {
            return Err("Source changed during image export".into());
        }
        stamp.verify(&reader).map_err(estr)?;
        // Verify exactly the immutable bytes passed to the decoder.
        verify(&crate::media_journal::digest_bytes(&self.bytes))?;
        let (width, height) =
            image::ImageReader::with_format(Cursor::new(self.bytes.as_slice()), format)
                .into_dimensions()
                .map_err(estr)?;
        if width == 0 || height == 0 || u64::from(width) * u64::from(height) > MAX_IMAGE_PIXELS {
            return Err("Image exceeds the safe Pro processing dimensions".into());
        }
        let mut reader =
            image::ImageReader::with_format(Cursor::new(self.bytes.as_slice()), format);
        let mut limits = image::Limits::default();
        limits.max_alloc = Some(256 * 1024 * 1024);
        reader.limits(limits);
        reader.decode().map_err(estr)
    }
}

impl Drop for BatchImageScratch {
    fn drop(&mut self) {
        self.clear();
    }
}

#[cfg(test)]
fn transform_exclusively(
    source: &Path,
    destination: &Path,
    source_format: image::ImageFormat,
    preset: BatchPreset,
) -> Result<(), String> {
    transform_with_scratch(
        open_bounded_source(source, MAX_IMAGE_BYTES)?,
        destination,
        source_format,
        preset,
        &mut BatchImageScratch::default(),
        |_| Ok(()),
        |_| Ok(()),
    )
}

fn transform_with_scratch(
    source: (File, u64),
    destination: &Path,
    source_format: image::ImageFormat,
    preset: BatchPreset,
    scratch: &mut BatchImageScratch,
    verify: impl FnOnce(&str) -> Result<(), String>,
    record: impl FnOnce(&mut File) -> Result<(), String>,
) -> Result<(), String> {
    let mut decoded = scratch.decode_verified(source, source_format, verify)?;
    if let Some(edge) = preset
        .max_edge()
        .filter(|edge| decoded.width() > *edge || decoded.height() > *edge)
    {
        decoded = decoded.resize(edge, edge, image::imageops::FilterType::Lanczos3);
    }
    let format = match preset {
        BatchPreset::Png | BatchPreset::Png1280 | BatchPreset::Png1920 | BatchPreset::Png3840 => {
            image::ImageFormat::Png
        }
        BatchPreset::Webp | BatchPreset::Webp1280 | BatchPreset::Webp1920 => {
            image::ImageFormat::WebP
        }
        BatchPreset::Original => return Err("Original preset requires byte-for-byte copy".into()),
    };
    // WebP accepts RGB/RGBA8, not grayscale or 16-bit source buffers.
    // Normalize only for WebP so PNG exports retain their original bit depth.
    if format == image::ImageFormat::WebP {
        decoded = image::DynamicImage::ImageRgba8(decoded.into_rgba8());
    }
    publish_exclusively(destination, |file| {
        let mut writer = BufWriter::new(&mut *file);
        decoded.write_to(&mut writer, format).map_err(estr)?;
        writer.flush().map_err(estr)?;
        drop(writer);
        record(file)
    })
}

pub(super) fn validate_ids(ids: &[String]) -> Result<(), String> {
    if ids.is_empty() || ids.len() > MAX_BATCH {
        return Err("Choose between one and 100 gallery items".into());
    }
    let mut seen = HashSet::with_capacity(ids.len());
    for id in ids {
        let canonical = uuid::Uuid::parse_str(id).is_ok_and(|value| value.to_string() == *id);
        if !canonical || !seen.insert(id) {
            return Err("Invalid or duplicate gallery item".into());
        }
    }
    Ok(())
}

fn accepted_extension(format: &str) -> Result<&'static str, String> {
    match format {
        "png" => Ok("png"),
        "jpg" | "jpeg" => Ok("jpg"),
        "webp" => Ok("webp"),
        "gif" => Ok("gif"),
        "mp4" => Ok("mp4"),
        _ => Err("Unsupported media format".into()),
    }
}

fn copy_verified_exclusively(
    mut reader: File,
    expected: u64,
    destination: &Path,
    verify: impl FnOnce(&str) -> Result<(), String>,
    record: impl FnOnce(&mut File) -> Result<(), String>,
) -> Result<(), String> {
    if expected == 0 || expected > MAX_FILE_BYTES {
        return Err("Source exceeds batch export size limit".into());
    }
    let stamp = crate::media_source::SourceStamp::capture(&reader, expected).map_err(estr)?;
    publish_exclusively(destination, |writer| {
        let digest = copy_bounded(&mut reader, writer, expected).map_err(estr)?;
        stamp.verify(&reader).map_err(estr)?;
        verify(&digest)?;
        record(writer)
    })
}

fn export_evidence(file: &mut File) -> Result<(u64, String, String), String> {
    file.sync_all().map_err(estr)?;
    let size = file.metadata().map_err(estr)?.len();
    if size == 0 || size > MAX_FILE_BYTES {
        return Err("Invalid export output size".into());
    }
    file.seek(SeekFrom::Start(0)).map_err(estr)?;
    let digest = copy_bounded(file, &mut io::sink(), size).map_err(estr)?;
    let identity = crate::pinned_directory::file_identity(file)?;
    Ok((size, digest, identity))
}

#[cfg(test)]
fn copy_exclusively(source: &Path, destination: &Path) -> Result<(), String> {
    let (reader, expected) = open_bounded_source(source, MAX_FILE_BYTES)?;
    copy_verified_exclusively(reader, expected, destination, |_| Ok(()), |_| Ok(()))
}

pub(super) async fn export(
    app: AppHandle,
    window: tauri::WebviewWindow,
    ids: Vec<String>,
    preset: String,
    operation: String,
) -> Result<crate::models::BatchExportReport, String> {
    validate_ids(&ids)?;
    let preset_name = preset;
    let preset = BatchPreset::parse(&preset_name)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = image_export::SaveAsGuard::acquire()?;
        let ticket = batch_control::begin(&operation)?;
        let state = app.state::<AppState>();
        let items = {
            let db = lock(&state.db);
            ids.into_iter()
                .map(|id| {
                    let shot = db.get(&id).map_err(estr)?;
                    Ok((id, shot))
                })
                .collect::<Result<Vec<_>, String>>()?
        };
        let selected = app
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Export selected Snapvere Pro captures")
            .blocking_pick_folder();
        let Some(folder) = selected else {
            return Ok(crate::models::BatchExportReport {
                cancelled: true,
                items: Vec::new(),
            });
        };
        let selected_path = folder.into_path().map_err(estr)?;
        // Native picker decides the directory; don't accept a renderer path.
        let destination = PinnedDirectory::open(&selected_path)?;
        let ids: Vec<_> = items.iter().map(|(id, _)| id.clone()).collect();
        lock(&state.db)
            .begin_export_batch(&operation, &preset_name, &ids)
            .map_err(estr)?;
        let directory_identity = destination.identity()?;
        let mut scratch = BatchImageScratch::default();
        export_results(
            items,
            || ticket.stopped(),
            || {
                lock(&state.db)
                    .skip_pending_file_batch_items(&operation)
                    .map_err(estr)?;
                Ok(())
            },
            |id, shot| {
                lock(&state.db)
                    .start_export_item(&operation, id)
                    .map_err(estr)?;
                let outcome = (|| -> Result<(), String> {
                    let shot = shot.ok_or_else(|| "Gallery item no longer exists".to_string())?;
                    if preset != BatchPreset::Original && shot.source == "recording" {
                        return Err("Image presets do not convert recordings".into());
                    }
                    let ext = preset.extension(&shot.format)?;
                    let result = uuid::Uuid::new_v4();
                    let file = destination
                        .path
                        .join(format!("Snapvere-Pro-{}.{ext}", result.simple()));
                    lock(&state.db)
                        .reserve_export_result(
                            &operation,
                            id,
                            &result.to_string(),
                            selected_path
                                .join(file.file_name().ok_or("Missing export filename")?)
                                .to_str()
                                .ok_or("Invalid export path")?,
                            &directory_identity,
                        )
                        .map_err(estr)?;
                    let mut evidence = None;
                    let record = |staged: &mut File| {
                        let proof = export_evidence(staged)?;
                        lock(&state.db)
                            .record_export_stage(&operation, id, &proof.1, proof.0, &proof.2)
                            .map_err(estr)?;
                        evidence = Some(proof);
                        Ok(())
                    };
                    if preset == BatchPreset::Original {
                        let (_, reader) = media_path(&app, &shot.id)?;
                        copy_verified_exclusively(
                            reader,
                            shot.size_bytes,
                            &file,
                            |digest| {
                                lock(&state.db)
                                    .check_media_digest(&shot.id, digest)
                                    .map_err(estr)
                            },
                            record,
                        )?;
                    } else {
                        let (_, reader) = media_path(&app, &shot.id)?;
                        transform_with_scratch(
                            (reader, shot.size_bytes),
                            &file,
                            still_format(&shot.format)?,
                            preset,
                            &mut scratch,
                            |digest| {
                                lock(&state.db)
                                    .check_media_digest(&shot.id, digest)
                                    .map_err(estr)
                            },
                            record,
                        )?;
                    }
                    let (size, digest, identity) = evidence.ok_or("Missing export evidence")?;
                    let (file, actual) = crate::pinned_directory::open_pinned_child(
                        &destination,
                        file.file_name().ok_or("Missing export filename")?,
                        MAX_FILE_BYTES,
                        false,
                    )?;
                    let (file, actual_digest) =
                        crate::media_journal::digest_opened_file(file, actual, size)?;
                    if actual_digest != digest
                        || crate::pinned_directory::file_identity(&file)? != identity
                    {
                        return Err("Published export identity differs from journal".into());
                    }
                    destination.sync_entries()?;
                    Ok(())
                })();
                let succeeded = outcome.is_ok();
                lock(&state.db)
                    .finish_export_item(&operation, id, succeeded)
                    .map_err(estr)?;
                Ok(succeeded)
            },
        )
    })
    .await
    .map_err(|error| format!("Local export task failed: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn partial_results_preserve_order_and_continue_after_failure() {
        let report = export_results(
            [
                ("first".into(), true),
                ("second".into(), false),
                ("third".into(), true),
            ],
            || false,
            || panic!("Unexpected cancellation"),
            |_, success| Ok(success),
        )
        .unwrap();
        assert!(!report.cancelled);
        assert_eq!(report.items.len(), 3);
        assert_eq!(report.items[1].id, "second");
        assert!(report.items[0].succeeded);
        assert!(!report.items[1].succeeded);
        assert!(report.items[2].succeeded);
    }

    #[test]
    fn fatal_journal_failure_stops_later_exports() {
        let mut visited = Vec::new();
        let result = export_results(
            [
                ("first".into(), 1),
                ("second".into(), 2),
                ("third".into(), 3),
            ],
            || false,
            || panic!("Unexpected cancellation"),
            |_, item| {
                visited.push(item);
                if item == 2 {
                    Err("Journal write failed".into())
                } else {
                    Ok(true)
                }
            },
        );
        assert!(result.is_err());
        assert_eq!(visited, [1, 2]);
    }

    #[test]
    fn cancellation_skips_only_unstarted_exports_and_retains_order() {
        let stop = std::cell::Cell::new(false);
        let mut skipped = 0;
        let mut visited = Vec::new();
        let report = export_results(
            [
                ("first".into(), 1),
                ("second".into(), 2),
                ("third".into(), 3),
            ],
            || stop.get(),
            || {
                skipped += 1;
                Ok(())
            },
            |_, item| {
                visited.push(item);
                stop.set(true);
                Ok(true)
            },
        )
        .unwrap();
        assert!(report.cancelled);
        assert_eq!(skipped, 1);
        assert_eq!(visited, [1]);
        assert_eq!(report.items.len(), 3);
        assert!(report.items[0].succeeded);
        assert!(!report.items[1].succeeded);
        assert!(!report.items[2].succeeded);
        assert_eq!(report.items[2].id, "third");
    }

    #[test]
    fn staged_output_evidence_precedes_publication_and_matches_result() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("source.png");
        let target = dir.path().join("output.png");
        fs::write(&source, b"original").unwrap();
        let (reader, size) = open_bounded_source(&source, MAX_FILE_BYTES).unwrap();
        let mut evidence = None;
        copy_verified_exclusively(
            reader,
            size,
            &target,
            |_| Ok(()),
            |staged| {
                assert!(!target.exists());
                evidence = Some(export_evidence(staged)?);
                Ok(())
            },
        )
        .unwrap();
        let (size, digest, identity) = evidence.unwrap();
        let (published, actual) = crate::media_journal::digest_file(&target, size).unwrap();
        assert_eq!(actual, digest);
        assert_eq!(
            crate::pinned_directory::file_identity(&published).unwrap(),
            identity
        );
        assert_eq!(fs::read(&source).unwrap(), b"original");
        let rejected = dir.path().join("rejected.png");
        let (reader, size) = open_bounded_source(&source, MAX_FILE_BYTES).unwrap();
        assert!(copy_verified_exclusively(
            reader,
            size,
            &rejected,
            |_| Ok(()),
            |_| Err("Journal write failed".into()),
        )
        .is_err());
        assert!(!rejected.exists());
    }

    #[test]
    fn bounded_copy_detects_growth_and_truncation() {
        let mut output = Vec::new();
        assert!(copy_bounded(&mut Cursor::new(b"abcd"), &mut output, 3).is_err());
        assert_eq!(output, b"abc");
        output.clear();
        assert!(copy_bounded(&mut Cursor::new(b"a"), &mut output, 3).is_err());
        assert_eq!(output, b"a");
        output.clear();
        let digest = copy_bounded(&mut Cursor::new(b"abc"), &mut output, 3).unwrap();
        assert_eq!(digest, crate::media_journal::digest_bytes(b"abc"));
        assert_eq!(output, b"abc");
    }

    #[test]
    fn original_export_rejects_same_size_changed_source_without_publication() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("source.png");
        let target = dir.path().join("export.png");
        let expected = crate::media_journal::digest_bytes(b"original");
        fs::write(&source, b"modified").unwrap();
        let (reader, size) = open_bounded_source(&source, MAX_FILE_BYTES).unwrap();
        let verify = |digest: &str| {
            if digest == expected {
                Ok(())
            } else {
                Err("Registered original changed".into())
            }
        };
        assert!(copy_verified_exclusively(reader, size, &target, verify, |_| Ok(())).is_err());
        assert!(!target.exists());
        fs::write(&source, b"original").unwrap();
        let (reader, size) = open_bounded_source(&source, MAX_FILE_BYTES).unwrap();
        copy_verified_exclusively(reader, size, &target, verify, |_| Ok(())).unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"original");
        assert_eq!(fs::read(&source).unwrap(), b"original");
    }

    #[test]
    fn image_conversion_rejects_unverified_bytes_before_publication() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("source.png");
        let target = dir.path().join("converted.webp");
        image::RgbaImage::from_pixel(8, 4, image::Rgba([1, 2, 3, 255]))
            .save(&source)
            .unwrap();
        let original = fs::read(&source).unwrap();
        let mut scratch = BatchImageScratch::default();
        let verify = |digest: &str| {
            if digest == crate::media_journal::digest_bytes(&original) {
                Ok(())
            } else {
                Err("Registered original changed".into())
            }
        };
        image::RgbaImage::from_pixel(8, 4, image::Rgba([4, 5, 6, 255]))
            .save(&source)
            .unwrap();
        assert!(transform_with_scratch(
            open_bounded_source(&source, MAX_IMAGE_BYTES).unwrap(),
            &target,
            image::ImageFormat::Png,
            BatchPreset::Webp,
            &mut scratch,
            verify,
            |_| Ok(()),
        )
        .is_err());
        assert!(!target.exists());
        assert!(scratch.bytes.is_empty());
        fs::write(&source, &original).unwrap();
        transform_with_scratch(
            open_bounded_source(&source, MAX_IMAGE_BYTES).unwrap(),
            &target,
            image::ImageFormat::Png,
            BatchPreset::Webp,
            &mut scratch,
            verify,
            |_| Ok(()),
        )
        .unwrap();
        assert_eq!(
            image::open(&target).unwrap().to_rgba8().get_pixel(0, 0).0,
            [1, 2, 3, 255]
        );
        assert_eq!(fs::read(&source).unwrap(), original);
    }

    #[test]
    fn rejects_duplicate_invalid_and_oversized_batch_requests() {
        let id = uuid::Uuid::new_v4().to_string();
        assert!(validate_ids(std::slice::from_ref(&id)).is_ok());
        assert!(validate_ids(&[]).is_err());
        assert!(validate_ids(&["ABCDEF12-3456-7890-ABCD-EF1234567890".into()]).is_err());
        assert!(validate_ids(&[id.clone(), id]).is_err());
        assert!(validate_ids(&["../secrets.txt".into()]).is_err());
        let too_many = (0..101)
            .map(|_| uuid::Uuid::new_v4().to_string())
            .collect::<Vec<_>>();
        assert!(validate_ids(&too_many).is_err());
    }

    #[test]
    fn image_presets_resize_without_upscaling_or_overwriting_sources() {
        let dir =
            std::env::temp_dir().join(format!("snapvere-pro-images-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).expect("create fixture");
        let source = dir.join("source.png");
        let target = dir.join("resized.png");
        let webp = dir.join("compact.webp");
        let pixels = image::RgbaImage::from_pixel(1600, 800, image::Rgba([25, 50, 75, 128]));
        pixels.save(&source).expect("write source");
        let before = fs::read(&source).expect("source bytes");
        transform_exclusively(
            &source,
            &target,
            image::ImageFormat::Png,
            BatchPreset::Png1280,
        )
        .expect("resize PNG");
        assert_eq!(image::image_dimensions(&target).unwrap(), (1280, 640));
        transform_exclusively(
            &source,
            &webp,
            image::ImageFormat::Png,
            BatchPreset::Webp1920,
        )
        .expect("convert WebP");
        let decoded = image::open(&webp).unwrap().to_rgba8();
        assert_eq!(decoded.dimensions(), (1600, 800));
        assert_eq!(*decoded.get_pixel(0, 0), image::Rgba([25, 50, 75, 128]));
        assert!(
            transform_exclusively(&source, &target, image::ImageFormat::Png, BatchPreset::Png,)
                .is_err()
        );
        assert_eq!(fs::read(&source).unwrap(), before);
        assert!(BatchPreset::parse("arbitrary-path").is_err());
        assert!(still_format("gif").is_err());
        fs::remove_dir_all(dir).expect("cleanup");
    }

    #[test]
    fn expanded_presets_preserve_originals_and_do_not_enlarge() {
        let dir = tempfile::tempdir().expect("fixture directory");
        let source = dir.path().join("source.png");
        image::RgbaImage::from_pixel(2000, 20, image::Rgba([12, 34, 56, 128]))
            .save(&source)
            .unwrap();
        let before = fs::read(&source).unwrap();
        for (name, extension, dimensions) in [
            ("png1920", "png", (1920, 19)),
            ("png3840", "png", (2000, 20)),
            ("webp", "webp", (2000, 20)),
            ("webp1280", "webp", (1280, 13)),
        ] {
            let preset = BatchPreset::parse(name).unwrap();
            assert_eq!(preset.extension("png").unwrap(), extension);
            let output = dir.path().join(format!("{name}.{extension}"));
            transform_exclusively(&source, &output, image::ImageFormat::Png, preset).unwrap();
            assert_eq!(image::image_dimensions(&output).unwrap(), dimensions);
            assert_eq!(
                image::open(&output).unwrap().to_rgba8().get_pixel(0, 0).0[3],
                128
            );
            assert!(
                transform_exclusively(&source, &output, image::ImageFormat::Png, preset).is_err()
            );
        }
        assert_eq!(fs::read(&source).unwrap(), before);
    }

    #[test]
    fn batch_scratch_reuses_allocation_and_clears_after_failure() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("image.png");
        let broken = dir.path().join("broken.png");
        image::RgbaImage::from_pixel(32, 32, image::Rgba([12, 34, 56, 128]))
            .save(&source)
            .unwrap();
        fs::write(&broken, b"not a png").unwrap();
        let mut scratch = BatchImageScratch::default();
        assert!(scratch.decode(&source, image::ImageFormat::Png).is_ok());
        assert!(scratch.bytes.is_empty());
        let capacity = scratch.bytes.capacity();
        let address = scratch.bytes.as_ptr();
        assert!(scratch.decode(&broken, image::ImageFormat::Png).is_err());
        assert!(scratch.bytes.is_empty());
        assert!(scratch.decode(&source, image::ImageFormat::Png).is_ok());
        assert_eq!(scratch.bytes.capacity(), capacity);
        assert_eq!(scratch.bytes.as_ptr(), address);
    }

    #[test]
    fn grayscale_png_is_supported_by_the_webp_preset() {
        let dir = std::env::temp_dir().join(format!("snapvere-pro-gray-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).expect("create fixture");
        let source = dir.join("gray.png");
        let output = dir.join("gray.webp");
        image::GrayImage::from_pixel(8, 4, image::Luma([123]))
            .save(&source)
            .expect("create grayscale source");
        transform_exclusively(
            &source,
            &output,
            image::ImageFormat::Png,
            BatchPreset::Webp1920,
        )
        .expect("convert grayscale");
        let decoded = image::open(&output).unwrap().to_rgba8();
        assert_eq!(decoded.dimensions(), (8, 4));
        assert_eq!(*decoded.get_pixel(0, 0), image::Rgba([123, 123, 123, 255]));
        fs::remove_dir_all(dir).expect("cleanup");
    }

    #[cfg(unix)]
    #[test]
    fn symbolic_links_cannot_be_batch_exported() {
        use std::os::unix::fs::symlink;
        let dir = std::env::temp_dir().join(format!("snapvere-pro-links-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).expect("create test directory");
        let secret = dir.join("secret.png");
        let link = dir.join("gallery.png");
        let dest = dir.join("export.png");
        fs::write(&secret, b"private data").expect("seed secret");
        symlink(&secret, &link).expect("symlink fixture");
        assert!(copy_exclusively(&link, &dest).is_err());
        assert!(!dest.exists());
        assert!(BatchImageScratch::default()
            .decode(&link, image::ImageFormat::Png)
            .is_err());
        fs::remove_dir_all(dir).expect("cleanup");
    }

    #[test]
    fn failed_staging_never_publishes_a_partial_file() {
        let dir = tempfile::tempdir().expect("fixture");
        let target = dir.path().join("capture.png");
        let result = publish_exclusively(&target, |file| {
            file.write_all(b"partial").map_err(estr)?;
            Err("simulated disk failure".into())
        });
        assert!(result.is_err());
        assert!(!target.exists());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn multiply_linked_sources_are_rejected() {
        let dir = tempfile::tempdir().expect("fixture");
        let source = dir.path().join("original.png");
        let linked = dir.path().join("linked.png");
        fs::write(&source, b"private").expect("source");
        fs::hard_link(&source, &linked).expect("hard link");
        assert!(open_bounded_source(&linked, MAX_FILE_BYTES).is_err());
        assert!(open_bounded_source(&source, MAX_FILE_BYTES).is_err());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn staged_inode_has_no_name_and_collision_never_replaces_user_data() {
        let dir = tempfile::tempdir().expect("fixture");
        let target = dir.path().join("capture.png");
        let result = publish_exclusively(&target, |file| {
            assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
            file.write_all(b"private capture").map_err(estr)?;
            // Simulate a competing creator during export.
            fs::write(&target, b"existing user data").map_err(estr)
        });
        assert!(result.is_err());
        assert_eq!(fs::read(&target).unwrap(), b"existing user data");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn pinned_directory_survives_path_replacement_without_redirecting_output() {
        let dir = tempfile::tempdir().expect("fixture");
        let selected = dir.path().join("selected");
        let moved = dir.path().join("moved");
        fs::create_dir(&selected).unwrap();
        let pinned = PinnedDirectory::open(&selected).unwrap();
        fs::rename(&selected, &moved).unwrap();
        fs::create_dir(&selected).unwrap();
        publish_exclusively(&pinned.path.join("capture.png"), |file| {
            file.write_all(b"complete").map_err(estr)
        })
        .unwrap();
        assert!(!selected.join("capture.png").exists());
        assert_eq!(fs::read(moved.join("capture.png")).unwrap(), b"complete");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn symlinked_parent_is_rejected() {
        use std::os::unix::fs::symlink;
        let dir = tempfile::tempdir().expect("fixture");
        let real = dir.path().join("real");
        let link = dir.path().join("link");
        fs::create_dir(&real).unwrap();
        fs::write(real.join("capture.png"), b"private").unwrap();
        symlink(&real, &link).unwrap();
        assert!(PinnedDirectory::open(&link).is_err());
        assert!(open_bounded_source(&link.join("capture.png"), MAX_FILE_BYTES).is_err());
    }

    #[test]
    fn source_overwrite_is_rejected_and_only_whitelisted_media_exports() {
        let dir = std::env::temp_dir().join(format!("snapvere-pro-batch-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).expect("create fixture");
        let source = dir.join("capture.png");
        let target = dir.join("existing.png");
        fs::write(&source, b"private capture").expect("create source");
        fs::write(&target, b"existing user file").expect("create target");
        assert!(copy_exclusively(&source, &target).is_err());
        assert_eq!(
            fs::read(&target).expect("original intact"),
            b"existing user file"
        );
        assert_eq!(accepted_extension("png").unwrap(), "png");
        assert_eq!(accepted_extension("jpeg").unwrap(), "jpg");
        assert!(accepted_extension("exe").is_err());
        let good = dir.join("export.png");
        copy_exclusively(&source, &good).expect("copy selected capture");
        assert_eq!(fs::read(&good).expect("copied bytes"), b"private capture");
        fs::remove_dir_all(dir).expect("cleanup");
    }
}
