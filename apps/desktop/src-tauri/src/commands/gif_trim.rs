// Snapvere by Brendigo
//! Native, non-destructive indexed GIF segment export. Full-canvas opaque
//! frames only; compositing-dependent GIFs fail closed rather than change pixels.

use super::{batch_control, estr, media_path, pro_batch};
use crate::media_source::SourceStamp;
use crate::state::{lock, AppState};
use gif::{ColorOutput, DecodeOptions, Encoder, Repeat};
use std::io::{BufReader, Read, Seek, SeekFrom, Write};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const MAX_INPUT_BYTES: u64 = 512 * 1024 * 1024;
const MAX_PIXELS: u64 = 4_194_304;
const MAX_FRAMES: usize = 100_000;
const MAX_DURATION_CS: u32 = 24 * 60 * 60 * 100;

fn validate_range(start: u32, end: u32) -> Result<(), String> {
    if end > MAX_DURATION_CS || start >= end || end - start < 2 {
        return Err("Invalid GIF segment".into());
    }
    Ok(())
}

fn trim(
    reader: impl Read,
    writer: impl Write,
    start: u32,
    end: u32,
    stopped: impl Fn() -> bool,
) -> Result<(), String> {
    validate_range(start, end)?;
    let mut options = DecodeOptions::new();
    options.set_color_output(ColorOutput::Indexed);
    options.check_frame_consistency(true);
    options.check_lzw_end_code(true);
    let mut decoder = options.read_info(BufReader::new(reader)).map_err(estr)?;
    let (width, height) = (decoder.width(), decoder.height());
    let pixels = u64::from(width) * u64::from(height);
    if pixels == 0 || pixels > MAX_PIXELS {
        return Err("GIF exceeds safe editing dimensions".into());
    }
    let palette = decoder.global_palette().unwrap_or_default().to_vec();
    let mut encoder = Encoder::new(writer, width, height, &palette).map_err(estr)?;
    encoder.set_repeat(Repeat::Infinite).map_err(estr)?;
    let mut elapsed = 0u32;
    let mut written = 0u32;
    let mut count = 0usize;
    loop {
        if stopped() {
            return Err("GIF export cancelled".into());
        }
        let Some(frame) = decoder.read_next_frame().map_err(estr)? else {
            break;
        };
        count += 1;
        if count > MAX_FRAMES
            || frame.left != 0
            || frame.top != 0
            || frame.width != width
            || frame.height != height
            || frame.transparent.is_some()
            || frame.delay < 2
            || frame.buffer.len() as u64 != pixels
        {
            return Err("GIF requires unsupported frame composition or timing".into());
        }
        let colors = frame.palette.as_deref().unwrap_or(&palette).len() / 3;
        if colors == 0
            || frame
                .buffer
                .iter()
                .any(|index| usize::from(*index) >= colors)
        {
            return Err("Invalid GIF palette index".into());
        }
        let next = elapsed
            .checked_add(u32::from(frame.delay))
            .filter(|value| *value <= MAX_DURATION_CS)
            .ok_or("GIF duration exceeds editing limit")?;
        let overlap = next.min(end).saturating_sub(elapsed.max(start));
        if overlap != 0 {
            // Browsers disagree on 1cs delays; never silently introduce one.
            if overlap < 2 {
                return Err("Select GIF bounds at least two centiseconds into a frame".into());
            }
            let mut selected = frame.clone();
            selected.delay = overlap as u16;
            selected.interlaced = false;
            encoder.write_frame(&selected).map_err(estr)?;
            written += overlap;
        }
        elapsed = next;
    }
    if stopped() || written != end - start {
        return Err("GIF segment is incomplete or cancelled".into());
    }
    encoder.into_inner().map_err(estr)?.flush().map_err(estr)
}

pub(super) fn export(
    app: &AppHandle,
    window: &WebviewWindow,
    id: &str,
    start: u32,
    end: u32,
    ticket: &batch_control::Ticket,
) -> Result<bool, String> {
    validate_range(start, end)?;
    let state = app.state::<AppState>();
    let shot = lock(&state.db)
        .get(id)
        .map_err(estr)?
        .ok_or("Media unavailable")?;
    if shot.format != "gif" || shot.size_bytes > MAX_INPUT_BYTES {
        return Err("Only supported GIF recordings can be trimmed".into());
    }
    let (_, source) = media_path(app, id)?;
    let stamp = SourceStamp::capture(&source, shot.size_bytes).map_err(estr)?;
    let selected = app
        .dialog()
        .file()
        .set_parent(window)
        .set_title("Export GIF segment")
        .set_file_name("Snapvere segment.gif")
        .add_filter("GIF", &["gif"])
        .blocking_save_file();
    let Some(selected) = selected else {
        return Ok(false);
    };
    if ticket.stopped() {
        return Ok(false);
    }
    // Authenticate the same opened original before decoding or publishing.
    // The native registry permits legacy media without an existing digest.
    stamp.verify(&source).map_err(estr)?;
    let (mut source, digest) =
        crate::media_journal::digest_opened_file(source, shot.size_bytes, shot.size_bytes)?;
    lock(&state.db)
        .check_media_digest(id, &digest)
        .map_err(estr)?;
    stamp.verify(&source).map_err(estr)?;
    source.seek(SeekFrom::Start(0)).map_err(estr)?;
    if ticket.stopped() {
        return Ok(false);
    }
    let target = selected.into_path().map_err(estr)?;
    if !target.is_absolute()
        || !target
            .extension()
            .and_then(|value| value.to_str())
            .is_some_and(|value| value.eq_ignore_ascii_case("gif"))
    {
        return Err("GIF export requires a new GIF file".into());
    }
    let directory = crate::pinned_directory::PinnedDirectory::open(
        target.parent().ok_or("Missing export directory")?,
    )?;
    let destination = directory
        .path
        .join(target.file_name().ok_or("Missing export filename")?);
    let result = pro_batch::publish_exclusively(&destination, |writer| {
        stamp.verify(&source).map_err(estr)?;
        trim(&mut source, writer, start, end, || ticket.stopped())?;
        stamp.verify(&source).map_err(estr)?;
        if ticket.stopped() {
            return Err("GIF export cancelled".into());
        }
        // Recheck the opened bytes before the temporary output can be published.
        source.seek(SeekFrom::Start(0)).map_err(estr)?;
        let (verified, after) =
            crate::media_journal::digest_opened_file(source, shot.size_bytes, shot.size_bytes)?;
        stamp.verify(&verified).map_err(estr)?;
        if after != digest {
            return Err("GIF source changed during export".into());
        }
        if ticket.stopped() {
            return Err("GIF export cancelled".into());
        }
        Ok(())
    });
    match result {
        Ok(()) => Ok(true),
        Err(_) if ticket.stopped() => Ok(false),
        Err(error) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::borrow::Cow;
    use std::io::Cursor;

    fn fixture() -> Vec<u8> {
        let mut bytes = Vec::new();
        let mut encoder = Encoder::new(&mut bytes, 2, 1, &[0, 0, 0, 255, 0, 0]).unwrap();
        for (delay, indices) in [(10, [0, 1]), (20, [1, 0]), (30, [1, 1])] {
            let frame = gif::Frame {
                width: 2,
                height: 1,
                delay,
                buffer: Cow::Borrowed(&indices),
                ..Default::default()
            };
            encoder.write_frame(&frame).unwrap();
        }
        encoder.into_inner().unwrap();
        bytes
    }

    #[test]
    fn native_trim_preserves_pixels_and_exact_encoded_duration() {
        let source = fixture();
        let mut output = Vec::new();
        trim(Cursor::new(&source), &mut output, 5, 35, || false).unwrap();
        let mut decoder = DecodeOptions::new().read_info(Cursor::new(output)).unwrap();
        for (delay, indices) in [(5, [0, 1]), (20, [1, 0]), (5, [1, 1])] {
            let frame = decoder.read_next_frame().unwrap().unwrap();
            assert_eq!(frame.delay, delay);
            assert_eq!(frame.buffer.as_ref(), &indices);
        }
        assert!(decoder.read_next_frame().unwrap().is_none());
        assert_eq!(source, fixture());
    }

    #[test]
    fn incomplete_cancelled_and_unrepresentable_exports_fail() {
        let source = fixture();
        for (start, end) in [(0, 61), (9, 20), (10, 10)] {
            assert!(trim(Cursor::new(&source), Vec::new(), start, end, || false).is_err());
        }
        assert!(trim(Cursor::new(&source), Vec::new(), 0, 20, || true).is_err());
    }
}
