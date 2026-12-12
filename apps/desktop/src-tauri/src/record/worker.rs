// Snapvere by Brendigo
//! Recorder worker loop. The worker owns frame capture and encoder finalization.

use super::pixels::{allocate_bgra, bgra_to_rgba_image, crop_bgra, validate_source_geometry};
use super::transport::Source;
use super::*;

const FIRST_FRAME_TIMEOUT: Duration = Duration::from_secs(5);

/// Keep only the gallery-sized derivative for the lifetime of a recording.
fn recording_thumbnail(frame: &[u8], width: u32, height: u32) -> image::RgbaImage {
    let image = bgra_to_rgba_image(frame, width, height);
    crate::capture::thumbnail(&image, crate::capture::GALLERY_THUMBNAIL_MAX_DIM)
}

fn missed_slots(lateness: Duration, interval: Duration) -> u64 {
    u64::try_from(lateness.as_nanos() / interval.as_nanos()).unwrap_or(u64::MAX)
}

// High-rate MP4 only: reduce sustained overload, recover gradually with headroom.
// The negotiated encoder rate remains the requested ceiling; timestamps use active time.
fn adaptive_rate(target: u32, current: u32, average_work: Duration, missed: u64) -> u32 {
    if target <= 60 {
        return target;
    }
    let budget = Duration::from_secs_f64(1.0 / f64::from(current));
    if missed >= 2 || average_work > budget.mul_f64(0.85) {
        (current * 3 / 4).max(60)
    } else if missed == 0 && average_work < budget.mul_f64(0.50) {
        (current + (current / 10).max(1)).min(target)
    } else {
        current
    }
}

fn first_frame_timed_out(has_frame: bool, active_time: Duration) -> bool {
    !has_frame && active_time >= FIRST_FRAME_TIMEOUT
}

#[allow(clippy::too_many_arguments)]
pub(super) fn run(
    app: &AppHandle,
    ctl: &Arc<Ctl>,
    final_path: &Path,
    target: RecordTarget,
    opts: RecordOptions,
    audio_gains: [u32; 2],
    #[cfg(windows)] endpoints: Vec<(audio::Kind, Vec<u16>)>,
    #[cfg(all(target_os = "linux", feature = "linux-native-media"))] endpoints: Option<
        linux_audio::Selection,
    >,
    fps: u32,
    cursor_zoom: bool,
    crop: (u32, u32, u32, u32),
    ready: std::sync::mpsc::Sender<Result<(), String>>,
    #[cfg(all(target_os = "linux", feature = "linux-native-media"))] portal: Option<
        wayland::OutputGeometry,
    >,
) -> Result<Recorded, String> {
    #[cfg(not(any(windows, all(target_os = "linux", feature = "linux-native-media"))))]
    let _ = audio_gains;
    let (ox, oy, ow, oh) = crop;
    let t0 = Instant::now();
    let staged = crate::media_journal::recording_write_path(final_path, &ctl.session_id)?;
    let path = &staged;
    match std::fs::symlink_metadata(path) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error.to_string()),
        Ok(_) => return Err("Recording staging destination already exists".into()),
    }

    let mut disk = super::disk::DiskGuard::open(path)?;

    #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
    let mut source = match portal {
        Some(output) => Source::Wayland(Box::new(wayland::PortalSource::open(&target, output)?)),
        None => Source::open(&target)?,
    };
    #[cfg(not(all(target_os = "linux", feature = "linux-native-media")))]
    let mut source = Source::open(&target)?;
    if ctl.cancel.load(Ordering::Acquire) {
        return Err("Recording initialization was cancelled".into());
    }
    let (src_w, src_h) = source.size();
    let source_bytes = validate_source_geometry((src_w, src_h), &target, crop)?;
    let t_source = t0.elapsed();

    // MF sesija mora živjeti dulje od enkodera (Drop redoslijed je obrnut od deklaracije).
    #[cfg(windows)]
    let _mf = if matches!(opts.format, RecordFormat::Mp4) {
        let session = mp4::MfSession::start()?;
        match mp4::hardware_h264_candidates() {
            Ok(count) => log(&format!("Registered hardware H.264 candidates: {count}")),
            Err(error) => log(&format!("Hardware H.264 inventory unavailable: {error}")),
        }
        Some(session)
    } else {
        None
    };

    // Zvuk samo uz MP4 (GIF nema audio). Izvor koji se ne da otvoriti se preskače.
    #[cfg(windows)]
    let mixer = {
        let mut kinds = Vec::new();
        if matches!(opts.format, RecordFormat::Mp4) {
            if opts.mic {
                kinds.push(audio::Kind::Microphone);
            }
            if opts.system_audio {
                kinds.push(audio::Kind::SystemLoopback);
            }
        }
        if kinds.is_empty() {
            None
        } else {
            let m = audio::Mixer::start(endpoints).with_gains(audio_gains);
            // Never start a video-only/single-source recording when the user
            // explicitly selected more audio inputs than WASAPI could open.
            ensure_audio_sources(&kinds, &m.kinds)?;
            ctl.mic.store(
                m.kinds.contains(&audio::Kind::Microphone),
                Ordering::Relaxed,
            );
            ctl.system_audio.store(
                m.kinds.contains(&audio::Kind::SystemLoopback),
                Ordering::Relaxed,
            );
            if m.is_empty() {
                None
            } else {
                Some(m)
            }
        }
    };
    #[cfg(not(any(windows, all(target_os = "linux", feature = "linux-native-media"))))]
    let mixer: Option<()> = None;
    #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
    let mut mixer = linux_audio::Mixer::selected(&opts, audio_gains, endpoints)?;

    let mut encoder = open_encoder(
        path,
        opts.format,
        ow,
        oh,
        fps,
        opts.quality,
        mixer.is_some(),
    )?;
    let (output_w, output_h) = encoder.output_dimensions((ow, oh));
    // Linux experimental MP4 owns an anonymous inode until successful publication.
    let delayed_publication = cfg!(all(target_os = "linux", feature = "linux-native-media"))
        && opts.format == RecordFormat::Mp4;
    ctl.output_owned
        .store(!delayed_publication, Ordering::Release);

    #[cfg(windows)]
    let mut painter = cursor::CursorPainter::new();
    log(&format!(
        "snimanje krenulo: {ow}x{oh} @ {fps}fps, format {:?}, izvor {src_w}x{src_h} (izvor {:?}, enkoder {:?})",
        opts.format,
        t_source,
        t0.elapsed() - t_source
    ));

    let mut scheduled_fps = fps;
    let mut interval = Duration::from_secs_f64(1.0 / fps as f64);
    // Keep sample duration at the negotiated nominal rate. Presentation timestamps
    // are based on active time, so adaptive pacing does not speed up the recording.
    let dur_100ns = (interval.as_nanos() / 100) as i64;
    let adaptive = opts.format == RecordFormat::Mp4 && fps > 60;
    #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
    if let Some(mixer) = &mut mixer {
        mixer.resume()?;
        ctl.mic.store(opts.mic, Ordering::Relaxed);
        ctl.system_audio.store(opts.system_audio, Ordering::Relaxed);
    }
    let started = Instant::now();
    // Audio i video dijele sat od ovog trenutka: sve što je mikrofon uhvatio prije
    // starta bi inače stajalo ispred prvog framea kao konstantan zaostatak.
    #[cfg(windows)]
    if let Some(m) = &mixer {
        m.clear();
        m.check_health()?;
    }
    // Zvuk se vuče s ~120 ms zakašnjenja za satom videa — toliko WASAPI-ju treba da
    // paket stigne; bez margine bismo rupu popunili tišinom pa pravi zvuk gurnuli kasnije.
    #[cfg(windows)]
    const AUDIO_LAG: Duration = Duration::from_millis(120);
    #[cfg(windows)]
    let mut audio_written: i64 = 0; // frameova @ 48 kHz
    let mut paused_total = Duration::ZERO;
    let mut pause_started: Option<Instant> = None;
    let mut next_due = Instant::now();
    let mut last_tick = Instant::now();
    let mut last_preview: Option<Instant> = None;
    let mut last_accepted: Option<preview::FrameStamp> = None;
    let mut last_time_100ns = -1i64;

    let mut frame_buf = allocate_bgra(ow, oh)?;
    #[cfg(windows)]
    let mut zoom_buffer = if cursor_zoom {
        Some(allocate_bgra(ow, oh)?)
    } else {
        None
    };
    #[cfg(windows)]
    let mut zoom_tracker = cursor_zoom::CursorTracker::default();
    #[cfg(windows)]
    let mut zoom_updated = Instant::now();
    #[cfg(not(windows))]
    let _ = cursor_zoom;
    // Do not report READY before DXGI, Media Foundation, mixer, encoder and
    // frame buffers exist. A timed-out caller must not leave a live session.
    if ctl.cancel.load(Ordering::Acquire) {
        return Err("snimanje: inicijalizacija je otkazana".into());
    }
    ready
        .send(Ok(()))
        .map_err(|_| "snimanje: pozivatelj više ne čeka inicijalizaciju".to_string())?;
    let mut thumb: Option<image::RgbaImage> = None;
    let mut cancelled = false;
    let mut stopped_for_disk = false;
    let mut recording_error: Option<String> = None;
    // Dijagnostika: koliko obrada framea (grab+crop+kursor+blur+encode) stvarno traje.
    let mut work_total = Duration::ZERO;
    let mut rate_window = Instant::now();
    let mut rate_work = Duration::ZERO;
    let mut rate_frames = 0_u32;
    let mut rate_missed = 0_u64;
    #[cfg(any(windows, all(target_os = "linux", feature = "linux-native-media")))]
    let mut audio_window_peak = 0_u16;

    loop {
        if ctl.cancel.load(Ordering::Acquire) {
            cancelled = true;
            break;
        }
        if ctl.stop.load(Ordering::Acquire) {
            // Discard publishes cancel before stop; recheck after acquiring stop.
            cancelled = ctl.cancel.load(Ordering::Acquire);
            break;
        }
        // Check even while paused. A low-capacity stop goes through the normal
        // encoder finalization and journal; it is not cancellation or failure.
        match disk.should_finish(Instant::now()) {
            Ok(false) => {}
            Ok(true) => {
                stopped_for_disk = true;
                log("Recording stopped to preserve disk space for finalization");
                break;
            }
            Err(error) => {
                recording_error = Some(format!("Recording disk capacity unavailable: {error}"));
                break;
            }
        }

        #[cfg(windows)]
        if let Some(m) = &mixer {
            if let Err(e) = m.check_health() {
                let error = format!("Recording stopped because requested audio failed: {e}");
                log(&error);
                recording_error = Some(error);
                break;
            }
        }

        // ── pauza ──
        if ctl.phase.load(Ordering::Relaxed) == PHASE_PAUSED {
            if pause_started.is_none() {
                pause_started = Some(Instant::now());
                ctl.audio_peak_permille.store(0, Ordering::Relaxed);
                #[cfg(windows)]
                {
                    zoom_tracker = cursor_zoom::CursorTracker::default();
                }
                #[cfg(any(windows, all(target_os = "linux", feature = "linux-native-media")))]
                {
                    audio_window_peak = 0;
                }
                #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
                if let Some(mixer) = &mut mixer {
                    mixer.pause();
                }
            }
            #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
            if let Err(error) = source.discard_paused() {
                recording_error = Some(error);
                break;
            }
            if !ctl.pause_ack.load(Ordering::Acquire) {
                if let Some(preview) = &ctl.preview {
                    let mut preview = crate::state::lock(preview);
                    // The worker still owns the most recent accepted frame.
                    // Freeze that exact frame, not a throttled older sample.
                    let pending = last_accepted.filter(|stamp| preview.needs_sample(stamp.id));
                    if let Some(stamp) = pending {
                        if let Err(error) = preview.remember(&frame_buf, stamp) {
                            recording_error = Some(error);
                            break;
                        }
                    }
                    preview.begin_pause();
                }
                ctl.pause_ack.store(true, Ordering::Release);
                if ctl.preview.is_some() {
                    offer_preview(app, ctl);
                }
            }
            std::thread::sleep(Duration::from_millis(40));
            continue;
        }
        if let Some(p) = pause_started.take() {
            // The ordinary preview is hidden before resume. Allow compositor
            // presentation to settle, then drain the bounded video queue.
            if ctl.preview.is_some() {
                std::thread::sleep(Duration::from_millis(250));
            }
            #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
            if let Err(error) = source.discard_paused() {
                recording_error = Some(error);
                break;
            }
            #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
            if let Some(mixer) = &mut mixer {
                if let Err(error) = mixer.resume() {
                    recording_error = Some(error);
                    break;
                }
            }
            paused_total += p.elapsed();
            next_due = Instant::now();
            rate_window = next_due;
            rate_work = Duration::ZERO;
            rate_frames = 0;
            rate_missed = 0;
            #[cfg(windows)]
            if let Some(m) = &mixer {
                m.clear();
            }
        }

        // ── tempo ──
        let now = Instant::now();
        if now < next_due {
            let wait = (next_due - now).min(Duration::from_millis(10));
            std::thread::sleep(wait);
            continue;
        }
        let missed = missed_slots(now.duration_since(next_due), interval);
        if missed > 0 {
            ctl.missed_frame_slots.fetch_add(missed, Ordering::Relaxed);
            rate_missed = rate_missed.saturating_add(missed);
            // Do not burst-capture old deadlines or count intentional pauses.
            next_due = now + interval;
        } else {
            next_due += interval;
        }

        // ── hvatanje ──
        let work_started = Instant::now();
        // Timeout ~0: tempo diktira sleep iznad, ne čekanje na novi frame. Ako se ekran
        // nije promijenio, DXGI vrati zadnji poznati frame — točno što želimo.
        // At high target rates the old 2 ms wait consumes most of a slot.
        // Never block waiting for a refresh when the budget is below 5 ms.
        let capture_wait_ms = if scheduled_fps > 200 { 0 } else { 2 };
        let full = match source.grab(capture_wait_ms) {
            Ok(f) => f,
            Err(e) => {
                let error = format!("snimanje: greška pri hvatanju framea — {e}");
                log(&error);
                recording_error = Some(error);
                break;
            }
        };
        if full.len() != source_bytes {
            recording_error = Some("Invalid capture frame byte length".into());
            break;
        }
        crop_bgra(full, src_w, src_h, ox, oy, ow, oh, &mut frame_buf);
        let has_frame = source.has_frame();
        let freshness = source.freshness();
        let active_time = started.elapsed().saturating_sub(paused_total);
        if first_frame_timed_out(has_frame, active_time) {
            recording_error = Some(
                "No screen frame received within five active seconds. Restart recording or select another monitor."
                    .into(),
            );
            break;
        }
        if !has_frame {
            // Ne šalji crne zamjenske kadrove prije stvarne slike.
            ctl.missed_frame_slots.fetch_add(1, Ordering::Relaxed);
            rate_missed = rate_missed.saturating_add(1);
            continue;
        }

        #[cfg(windows)]
        if opts.capture_cursor {
            painter.draw(
                &mut frame_buf,
                ow,
                oh,
                target.monitor_x + ox as i32,
                target.monitor_y + oy as i32,
            );
        }

        // Apply the captured mask revision after cursor composition and before encoding.
        let mask_revision = ctl.apply_frame_masks(&mut frame_buf);

        if let Some(preview) = &ctl.preview {
            if let Err(error) = crate::state::lock(preview).compose(&mut frame_buf) {
                recording_error = Some(error);
                break;
            }
        }

        // Zumiranje čita samo već maskirane piksele, nikad sirovi izvor.
        #[cfg(windows)]
        if let Some(buffer) = zoom_buffer.as_mut() {
            let point = cursor_zoom::local_cursor(&target, ox, oy, ow, oh);
            let elapsed = zoom_updated.elapsed();
            zoom_updated = Instant::now();
            if let Some(point) = zoom_tracker.update(point, elapsed) {
                if let Err(error) = cursor_zoom::zoom2x(&frame_buf, buffer, ow, oh, point) {
                    recording_error = Some(error);
                    break;
                }
                std::mem::swap(&mut frame_buf, buffer);
            }
        }

        // ── zapis ──
        let media = now.duration_since(started).saturating_sub(paused_total);
        let mut time_100ns = (media.as_nanos() / 100) as i64;
        // MF traži strogo rastuće timestampove.
        if time_100ns <= last_time_100ns {
            time_100ns = last_time_100ns + 1;
        }
        last_time_100ns = time_100ns;

        if let Err(e) = encoder.write(&frame_buf, time_100ns, dur_100ns) {
            let error = format!("snimanje: enkoder je odbio frame — {e}");
            log(&error);
            recording_error = Some(error);
            break;
        }

        ctl.acknowledge_encoded_masks(mask_revision);
        ctl.count_accepted_source(freshness);
        let frames = ctl.frames.fetch_add(1, Ordering::Relaxed) + 1;

        // Only an encoder-accepted frame can supply the gallery thumbnail.
        // Release the full-size RGBA conversion immediately after resizing.
        if thumb.is_none() {
            thumb = Some(recording_thumbnail(&frame_buf, ow, oh));
        }

        if let Some(preview) = &ctl.preview {
            let id = frames;
            let stamp = preview::FrameStamp {
                id,
                timestamp_100ns: encoder.preview_pts_100ns(id, time_100ns as u64),
                capture_started: work_started,
                encoder_accepted: Instant::now(),
            };
            last_accepted = Some(stamp);
            if last_preview.is_none_or(|last| last.elapsed() >= Duration::from_millis(100)) {
                if let Err(error) = crate::state::lock(preview).remember(&frame_buf, stamp) {
                    recording_error = Some(error);
                    break;
                }
                last_preview = Some(Instant::now());
            }
        }

        #[cfg(windows)]
        if let Some(m) = &mixer {
            let due = ((media.saturating_sub(AUDIO_LAG)).as_secs_f64() * audio::RATE as f64) as i64;
            match write_audio_until(&mut encoder, m, &mut audio_written, due) {
                Ok(peak) => audio_window_peak = audio_window_peak.max(peak),
                Err(e) => {
                    let error = format!("snimanje: audio je odbijen — {e}");
                    log(&error);
                    recording_error = Some(error);
                    break;
                }
            }
        }

        #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
        if let Some(mixer) = &mut mixer {
            match mixer.pump(&mut encoder, time_100ns + dur_100ns) {
                Ok(peak) => audio_window_peak = audio_window_peak.max(peak),
                Err(error) => {
                    recording_error = Some(error);
                    break;
                }
            }
        }

        ctl.elapsed_ms
            .store(media.as_millis() as u64, Ordering::Relaxed);
        let work = work_started.elapsed();
        work_total += work;
        if adaptive {
            rate_work += work;
            rate_frames += 1;
            if rate_window.elapsed() >= Duration::from_secs(1) {
                let next = adaptive_rate(fps, scheduled_fps, rate_work / rate_frames, rate_missed);
                if next != scheduled_fps {
                    scheduled_fps = next;
                    interval = Duration::from_secs_f64(1.0 / f64::from(next));
                    ctl.scheduled_fps.store(u64::from(next), Ordering::Relaxed);
                    next_due = now + interval;
                }
                rate_window = Instant::now();
                rate_work = Duration::ZERO;
                rate_frames = 0;
                rate_missed = 0;
            }
        }

        // ── HUD tick ~4x/s ──
        if last_tick.elapsed() >= Duration::from_millis(250) {
            last_tick = Instant::now();
            #[cfg(any(windows, all(target_os = "linux", feature = "linux-native-media")))]
            {
                ctl.audio_peak_permille
                    .store(u64::from(audio_window_peak), Ordering::Relaxed);
                audio_window_peak = 0;
            }
            if let Ok(size) = encoder.output_size(path) {
                ctl.size_bytes.store(size, Ordering::Relaxed);
            }
            let _ = app.emit("snapvere:rec-tick", ctl.status());
        }

        // ── tvrdi limit trajanja ──
        if opts.max_seconds > 0 && media.as_secs() >= opts.max_seconds as u64 {
            log(&format!(
                "snimanje: dosegnut limit od {}s ({frames} frameova)",
                opts.max_seconds
            ));
            break;
        }
    }

    // Release the screen source and portal consent before potentially slow
    // encoder finalization, even on cancellation or device loss.
    drop(source);
    #[cfg(windows)]
    let paused_at_finish = pause_started.is_some()
        || ctl.phase.load(Ordering::Acquire) == PHASE_PAUSED
        || ctl.finish_while_paused.load(Ordering::Acquire);
    ctl.phase.store(PHASE_FINISHING, Ordering::SeqCst);
    let _ = app.emit("snapvere:rec-state", ctl.status());
    #[cfg(windows)]
    if let Some(m) = &mixer {
        if !cancelled && recording_error.is_none() {
            if let Err(e) = m.check_health() {
                recording_error = Some(format!("Requested WASAPI audio failed: {e}"));
            }
        }
        // WASAPI continues collecting during pause. Never pull that queue
        // into the file when stopping from a paused state. The unflushed
        // audio latency tail is intentionally omitted rather than replaced.
        if !cancelled && !paused_at_finish && recording_error.is_none() {
            // Treat even the final audio write as a recording failure.
            let end = ((last_time_100ns.max(0) as f64 / 1e7) * audio::RATE as f64) as i64;
            if let Err(e) = write_audio_until(&mut encoder, m, &mut audio_written, end) {
                recording_error = Some(format!("snimanje: završni audio zapis nije uspio — {e}"));
            }
        }
    }
    #[cfg(all(target_os = "linux", feature = "linux-native-media"))]
    if let Some(mixer) = &mut mixer {
        // Stop collecting before finalization; do not capture after Stop.
        mixer.pause();
    }
    let frames = ctl.frames.load(Ordering::Relaxed).max(1);
    log(&format!(
        "snimanje: prosječna obrada framea {:.1} ms (budžet {:.1} ms @ {fps} fps)",
        work_total.as_secs_f64() * 1000.0 / frames as f64,
        1000.0 / fps as f64
    ));
    log(&format!(
        "Recording diagnostics: {} accepted frames; {} new source; {} reused source; {} unknown source freshness; {} missed scheduled capture slots",
        ctl.frames.load(Ordering::Relaxed),
        ctl.fresh_source_frames.load(Ordering::Relaxed),
        ctl.reused_source_frames.load(Ordering::Relaxed),
        ctl.unknown_source_frames.load(Ordering::Relaxed),
        ctl.missed_frame_slots.load(Ordering::Relaxed)
    ));
    // An unpublished Linux MP4 is discarded on cancellation or runtime error.
    if delayed_publication && (cancelled || recording_error.is_some()) {
        drop(encoder);
        if let Some(error) = recording_error {
            return Err(error);
        }
        return Ok(Recorded {
            cancelled,
            stopped_for_disk: false,
            width: output_w,
            height: output_h,
            thumb,
        });
    }
    // Finalize to release native file handles, but never commit a partial recording.
    let finalize_result = encoder.finish();
    if delayed_publication && finalize_result.is_ok() {
        ctl.output_owned.store(true, Ordering::Release);
    }
    drop(encoder);
    // The encoder's close/flush does not guarantee its bytes reached the
    // filesystem. Persist the finalized MP4/GIF before it is indexed in the
    // gallery; disk-full or interrupted writes must not report success.
    // Open with write access for Windows FlushFileBuffers compatibility.
    let durable_result = if delayed_publication {
        // The native encoder synced its exact opened inode before linking it.
        finalize_result
    } else {
        finalize_result.and_then(|()| {
            std::fs::OpenOptions::new()
                .write(true)
                .open(path)
                .and_then(|file| file.sync_all())
                .map_err(|error| format!("Could not persist recording: {error}"))
        })
    };
    recording_completion(recording_error, durable_result)?;
    if !cancelled && ctl.frames.load(Ordering::Relaxed) > 0 {
        // Persist the verified finalization before returning to the session
        // handler. A crash before gallery registration can now replay it.
        crate::commands::journal_finalized_recording(
            app,
            final_path,
            &ctl.session_id,
            output_w,
            output_h,
            opts.format.ext(),
        )?;
    }

    Ok(Recorded {
        cancelled,
        stopped_for_disk,
        width: output_w,
        height: output_h,
        thumb,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retained_recording_thumbnail_matches_gallery_resize() {
        for (width, height) in [(960, 540), (540, 960), (100, 80)] {
            let frame: Vec<u8> = (0..width * height * 4)
                .map(|index| (index % 251) as u8)
                .collect();
            let original = bgra_to_rgba_image(&frame, width, height);
            let expected =
                crate::capture::thumbnail(&original, crate::capture::GALLERY_THUMBNAIL_MAX_DIM);
            let actual = recording_thumbnail(&frame, width, height);
            assert_eq!(actual, expected);
            assert!(
                actual.width().max(actual.height()) <= crate::capture::GALLERY_THUMBNAIL_MAX_DIM
            );
            assert!(actual.pixels().all(|pixel| pixel[3] == 255));
        }
    }

    #[test]
    fn late_capture_counts_missed_slots_without_a_catchup_burst() {
        let interval = Duration::from_millis(20);
        assert_eq!(missed_slots(Duration::ZERO, interval), 0);
        assert_eq!(missed_slots(Duration::from_millis(19), interval), 0);
        assert_eq!(missed_slots(Duration::from_millis(20), interval), 1);
        assert_eq!(missed_slots(Duration::from_millis(99), interval), 4);
    }

    #[test]
    fn adaptive_high_rate_backs_off_and_recovers_within_bounds() {
        let fast = Duration::from_micros(100);
        let slow = Duration::from_millis(12);
        assert_eq!(adaptive_rate(480, 480, slow, 0), 360);
        assert_eq!(adaptive_rate(480, 480, fast, 2), 360);
        assert_eq!(adaptive_rate(480, 60, slow, 10), 60);
        assert_eq!(adaptive_rate(480, 240, fast, 0), 264);
        assert_eq!(adaptive_rate(480, 475, fast, 0), 480);
        assert_eq!(adaptive_rate(60, 60, slow, 10), 60);
    }

    #[test]
    fn first_frame_deadline_rejects_empty_source_but_not_static_valid_frames() {
        assert!(!first_frame_timed_out(false, Duration::ZERO));
        assert!(!first_frame_timed_out(
            false,
            FIRST_FRAME_TIMEOUT - Duration::from_millis(1)
        ));
        assert!(first_frame_timed_out(false, FIRST_FRAME_TIMEOUT));
        assert!(!first_frame_timed_out(true, Duration::from_secs(3600)));
    }
}
