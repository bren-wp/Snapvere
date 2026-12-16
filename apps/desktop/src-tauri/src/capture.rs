// Snapvere by Brendigo
//! Hvatanje ekrana i obrada slike.
//!
//! ⚠️ NAPOMENA o `xcap`: API se mijenja između verzija. Ako u tvojoj pinanoj verziji
//! getteri (`id()`, `width()`, …) vraćaju `XCapResult<T>` umjesto `T`, dodaj `?` na njih.
//! Logika i pipeline ostaju isti — ovo je jedina točka koju treba uskladiti s verzijom.

use std::io::Cursor;

use anyhow::{anyhow, Result};
use base64::Engine;
use image::codecs::png::{CompressionType, FilterType as PngFilterType, PngEncoder};
use image::{imageops::FilterType, ImageEncoder, Rgb, RgbImage, RgbaImage};
use xcap::Monitor;

mod desktop_layout;
pub(crate) use desktop_layout::DesktopRegion;
mod window_capture;

pub(crate) use window_capture::{capture_window, list_capture_windows, WindowSnapshot};

use crate::models::{ImageFormat, MonitorInfo, Region};

fn monitor_info(m: &Monitor) -> Result<MonitorInfo> {
    Ok(MonitorInfo {
        id: m.id()?,
        name: m.name()?,
        x: m.x()?,
        y: m.y()?,
        width: m.width()?,
        height: m.height()?,
        scale: m.scale_factor()?,
        is_primary: m.is_primary()?,
    })
}

/// Popis svih monitora (bez hvatanja slike).
pub fn list_monitors() -> Result<Vec<MonitorInfo>> {
    let monitors = Monitor::all().map_err(|e| anyhow!("xcap monitors: {e}"))?;
    monitors.iter().map(monitor_info).collect()
}

/// Compare in i64: negative virtual origins are valid, and drivers may
/// report u32 dimensions too large to fit in i32.
pub(crate) fn contains_desktop_point(x: i32, y: i32, mx: i32, my: i32, w: u32, h: u32) -> bool {
    let (x, y, mx, my) = (i64::from(x), i64::from(y), i64::from(mx), i64::from(my));
    w > 0 && h > 0 && x >= mx && x < mx + i64::from(w) && y >= my && y < my + i64::from(h)
}

#[cfg(test)]
#[test]
fn monitor_contains_negative_coordinates_without_overflow() {
    assert!(contains_desktop_point(-1900, 200, -1920, 0, 1920, 1080));
    assert!(!contains_desktop_point(0, 200, -1920, 0, 1920, 1080));
    assert!(contains_desktop_point(
        i32::MAX,
        0,
        i32::MAX,
        0,
        u32::MAX,
        100
    ));
    assert!(!contains_desktop_point(
        i32::MIN,
        0,
        i32::MAX,
        0,
        u32::MAX,
        100
    ));
    assert!(!contains_desktop_point(0, 0, 0, 0, 0, 0));
}

/// Monitor koji sadrži točku (x,y) (poziciju miša). Fallback: primarni, pa prvi.
fn monitor_containing(x: i32, y: i32) -> Result<Monitor> {
    let monitors = Monitor::all().map_err(|e| anyhow!("xcap monitors: {e}"))?;
    monitors
        .iter()
        .find(|m| {
            let mx = m.x().unwrap_or(0);
            let my = m.y().unwrap_or(0);
            let mw = m.width().unwrap_or(0);
            let mh = m.height().unwrap_or(0);
            contains_desktop_point(x, y, mx, my, mw, mh)
        })
        .or_else(|| monitors.iter().find(|m| m.is_primary().unwrap_or(false)))
        .or_else(|| monitors.first())
        .cloned()
        .ok_or_else(|| anyhow!("nema dostupnog monitora"))
}

/// Samo geometrija monitora pod mišem — bez hvatanja slike. Record-mode overlay
/// pokazuje živi desktop, pa mu screenshot ne treba (a to je ~300 ms uštede).
pub fn monitor_at(x: i32, y: i32) -> Result<MonitorInfo> {
    monitor_info(&monitor_containing(x, y)?)
}

/// Uhvati JEDAN monitor — onaj koji sadrži točku (x,y) (poziciju miša). Fallback: primarni, pa prvi.
/// Jedan monitor = jedan capture + jedan transfer = brzo i malo RAM-a, bez paralelnih dretvi.
pub fn capture_at(x: i32, y: i32, include_cursor: bool) -> Result<(MonitorInfo, RgbaImage)> {
    let m = monitor_containing(x, y)?;
    let info = monitor_info(&m)?;
    let img = capture_checked(&m, &info, include_cursor)?;
    Ok((info, img))
}

/// Uhvati cijeli primarni ekran (Capture Full Screen).
pub fn capture_primary(include_cursor: bool) -> Result<RgbaImage> {
    let monitors = Monitor::all().map_err(|e| anyhow!("xcap monitors: {e}"))?;
    let primary = monitors
        .into_iter()
        .find(|m| m.is_primary().unwrap_or(false))
        .ok_or_else(|| anyhow!("nema primarnog monitora"))?;
    capture_checked(&primary, &monitor_info(&primary)?, include_cursor)
}

/// A selected native monitor ID must resolve to exactly one candidate.
fn unique_monitor<T>(
    monitors: impl IntoIterator<Item = T>,
    id: u32,
    mut monitor_id: impl FnMut(&T) -> Result<u32>,
) -> Result<T> {
    let mut selected = None;
    for monitor in monitors {
        if monitor_id(&monitor)? == id {
            anyhow::ensure!(selected.is_none(), "Selected monitor identity is ambiguous");
            selected = Some(monitor);
        }
    }
    selected.ok_or_else(|| anyhow!("Selected monitor is no longer available"))
}

/// Resolve the exact user-selected monitor. Never substitute the primary display.
pub fn capture_monitor(expected: &MonitorInfo, include_cursor: bool) -> Result<RgbaImage> {
    let monitors = Monitor::all().map_err(|e| anyhow!("xcap monitors: {e}"))?;
    let monitor = unique_monitor(monitors, expected.id, |monitor| {
        monitor.id().map_err(Into::into)
    })?;
    let current = monitor_info(&monitor)?;
    validate_capture_geometry(expected, &current, (current.width, current.height))?;
    capture_checked(&monitor, &current, include_cursor)
}

/// Capture the explicitly selected set of all displays. Never include a
/// newly attached screen without another user selection.
pub fn capture_all(expected: &[MonitorInfo], include_cursor: bool) -> Result<RgbaImage> {
    capture_desktop(expected, None, include_cursor)
}

pub(crate) fn capture_desktop_region(
    expected: &[MonitorInfo],
    region: DesktopRegion,
    include_cursor: bool,
) -> Result<RgbaImage> {
    capture_desktop(expected, Some(region), include_cursor)
}

fn capture_desktop(
    expected: &[MonitorInfo],
    region: Option<DesktopRegion>,
    include_cursor: bool,
) -> Result<RgbaImage> {
    let monitors = Monitor::all().map_err(|error| anyhow!("xcap monitors: {error}"))?;
    let infos: Vec<_> = monitors.iter().map(monitor_info).collect::<Result<_>>()?;
    let expected_ids: Vec<_> = expected.iter().map(|monitor| monitor.id).collect();
    let layout = match region {
        Some(region) => desktop_layout::Layout::region(&infos, &expected_ids, region)?,
        None => desktop_layout::Layout::new(&infos, &expected_ids)?,
    };
    desktop_layout::validate_topology(expected, &infos)?;
    let mut image = layout.allocate()?;
    for (monitor, info) in monitors.iter().zip(&infos) {
        if !layout.intersects(info)? {
            continue;
        }
        let frame = capture_checked(monitor, info, include_cursor)?;
        layout.place(&mut image, info, &frame)?;
    }
    desktop_layout::validate_topology(&infos, &list_monitors()?)?;
    Ok(image)
}

fn validate_capture_geometry(
    before: &MonitorInfo,
    after: &MonitorInfo,
    size: (u32, u32),
) -> Result<()> {
    anyhow::ensure!(
        before.id == after.id
            && before.name == after.name
            && before.x == after.x
            && before.y == after.y
            && before.width == after.width
            && before.height == after.height
            && before.scale.is_finite()
            && before.scale > 0.0
            && before.scale == after.scale
            && size == (before.width, before.height)
            && size.0 > 0
            && size.1 > 0,
        "Display geometry changed or captured pixels do not match the monitor"
    );
    Ok(())
}

fn capture_checked(
    monitor: &Monitor,
    before: &MonitorInfo,
    include_cursor: bool,
) -> Result<RgbaImage> {
    desktop_layout::validate_monitor_capture(before)?;
    let image = monitor
        .capture_image()
        .map_err(|e| anyhow!("capture: {e}"))?;
    // Re-enumerate the platform; the original Monitor can cache geometry.
    let after = unique_monitor(list_monitors()?, before.id, |monitor| Ok(monitor.id))?;
    validate_capture_geometry(before, &after, image.dimensions())?;
    #[cfg(windows)]
    let image = if include_cursor {
        let mut image = image;
        crate::record::cursor::CursorPainter::new().draw_rgba(
            image.as_mut(),
            before.width,
            before.height,
            before.x,
            before.y,
        );
        image
    } else {
        image
    };
    #[cfg(not(windows))]
    let _ = include_cursor;
    Ok(image)
}

/// Izreži pravokutnik iz slike (clamp na granice slike).
pub fn crop(img: &RgbaImage, region: &Region) -> Result<RgbaImage> {
    if region.width == 0 || region.height == 0 {
        return Err(anyhow!("Cannot capture an empty region"));
    }
    // Intersect in i64: negative virtual-desktop coordinates must not
    // expand the selected rectangle or overflow 32-bit arithmetic.
    let x0 = i64::from(region.x).clamp(0, i64::from(img.width()));
    let y0 = i64::from(region.y).clamp(0, i64::from(img.height()));
    let x1 = (i64::from(region.x) + i64::from(region.width)).clamp(0, i64::from(img.width()));
    let y1 = (i64::from(region.y) + i64::from(region.height)).clamp(0, i64::from(img.height()));
    if x1 <= x0 || y1 <= y0 {
        return Err(anyhow!("Capture region is outside the screen"));
    }
    Ok(image::imageops::crop_imm(
        img,
        x0 as u32,
        y0 as u32,
        (x1 - x0) as u32,
        (y1 - y0) as u32,
    )
    .to_image())
}

/// Encode slike u traženi format. `quality` 1..=100 (ignorira se za PNG).
pub fn encode(img: &RgbaImage, format: ImageFormat, quality: u8) -> Result<Vec<u8>> {
    anyhow::ensure!(
        img.width() > 0 && img.height() > 0,
        "Cannot encode an empty capture"
    );
    match format {
        ImageFormat::Png => {
            let mut buf = Cursor::new(Vec::new());
            // Avoid cloning potentially hundreds of megabytes of RGBA pixels.
            PngEncoder::new(&mut buf).write_image(
                img.as_raw(),
                img.width(),
                img.height(),
                image::ExtendedColorType::Rgba8,
            )?;
            Ok(buf.into_inner())
        }
        ImageFormat::Jpg => {
            // Allocate only the RGB destination, not an extra full RGBA clone.
            let rgb = RgbImage::from_fn(img.width(), img.height(), |x, y| {
                let [r, g, b, _] = img.get_pixel(x, y).0;
                Rgb([r, g, b])
            });
            let mut buf = Cursor::new(Vec::new());
            let enc =
                image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, quality.clamp(1, 100));
            enc.write_image(
                rgb.as_raw(),
                rgb.width(),
                rgb.height(),
                image::ExtendedColorType::Rgb8,
            )?;
            Ok(buf.into_inner())
        }
        ImageFormat::Webp => {
            // webp crate: lossy s zadanom kvalitetom.
            let encoder = webp::Encoder::from_rgba(img.as_raw(), img.width(), img.height());
            let mem = encoder.encode(quality.clamp(1, 100) as f32);
            anyhow::ensure!(!mem.is_empty(), "WebP encoder returned no data");
            Ok(mem.to_vec())
        }
    }
}

pub(crate) const GALLERY_THUMBNAIL_MAX_DIM: u32 = 480;

/// Smanji sliku zadržavajući omjer (za thumbnaile galerije).
pub fn thumbnail(img: &RgbaImage, max_dim: u32) -> RgbaImage {
    let (w, h) = (img.width(), img.height());
    if w <= max_dim && h <= max_dim {
        return img.clone();
    }
    let scale = max_dim as f32 / w.max(h) as f32;
    let nw = ((w as f32 * scale).round() as u32).max(1);
    let nh = ((h as f32 * scale).round() as u32).max(1);
    image::imageops::resize(img, nw, nh, FilterType::Triangle)
}

/// Brzi (lossless) PNG encode — minimalna kompresija, za frozen frame koji mora
/// nastati što prije. Pikseli su identični originalu (PNG je lossless), pa export ostaje točan.
pub fn encode_png_fast(img: &RgbaImage) -> Result<Vec<u8>> {
    anyhow::ensure!(
        img.width() > 0 && img.height() > 0,
        "Cannot encode an empty capture"
    );
    let mut buf = Cursor::new(Vec::new());
    PngEncoder::new_with_quality(&mut buf, CompressionType::Fast, PngFilterType::NoFilter)
        .write_image(
            img.as_raw(),
            img.width(),
            img.height(),
            image::ExtendedColorType::Rgba8,
        )?;
    Ok(buf.into_inner())
}

/// PNG data-URL frozen frame-a (za prikaz u overlay web viewu). Data URL je CORS-clean
/// pa canvas getImageData (export, eyedropper/lupa HEX) radi bez taintanja.
pub fn to_png_data_url(img: &RgbaImage) -> Result<String> {
    let png = encode_png_fast(img)?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(png);
    Ok(format!("data:image/png;base64,{b64}"))
}

#[cfg(test)]
mod crop_tests {
    use super::*;
    #[test]
    fn rejects_changed_monitor_and_mismatched_physical_pixels() {
        let monitor = |id, x, scale| MonitorInfo {
            id,
            name: "Test display".into(),
            x,
            y: 0,
            width: 1920,
            height: 1080,
            scale,
            is_primary: false,
        };
        let before = monitor(2, -1920, 1.5);
        assert!(validate_capture_geometry(&before, &monitor(2, -1920, 1.5), (1920, 1080)).is_ok());
        assert!(validate_capture_geometry(&before, &monitor(3, -1920, 1.5), (1920, 1080)).is_err());
        assert!(validate_capture_geometry(&before, &monitor(2, 0, 1.5), (1920, 1080)).is_err());
        assert!(validate_capture_geometry(&before, &monitor(2, -1920, 2.0), (1920, 1080)).is_err());
        assert!(validate_capture_geometry(&before, &before, (1280, 720)).is_err());
        let mut renamed = before.clone();
        renamed.name = "Replacement display".into();
        assert!(validate_capture_geometry(&before, &renamed, (1920, 1080)).is_err());
    }

    #[test]
    fn selected_monitor_must_resolve_uniquely_before_and_after_capture() {
        let monitor = |id, x| MonitorInfo {
            id,
            name: "Test display".into(),
            x,
            y: 0,
            width: 1920,
            height: 1080,
            scale: 1.0,
            is_primary: false,
        };
        let expected = monitor(2, -1920);
        let other = monitor(1, 0);
        let by_id = |candidate: &MonitorInfo| Ok(candidate.id);
        let actual = unique_monitor([other.clone(), expected.clone()], 2, by_id).unwrap();
        assert_eq!(actual.x, -1920);
        assert!(unique_monitor([other.clone()], 2, by_id).is_err());
        assert!(unique_monitor([expected.clone(), monitor(2, 0)], 2, by_id).is_err());
        assert!(unique_monitor([expected.clone(), expected], 2, by_id).is_err());
        // Other native IDs cannot supply a substitute when the selection is lost.
        assert!(unique_monitor([other.clone(), other], 2, by_id).is_err());
    }

    fn region(x: i32, y: i32, w: u32, h: u32) -> Region {
        Region {
            monitor_id: 0,
            x,
            y,
            width: w,
            height: h,
        }
    }
    #[test]
    fn crop_clamps_outside_edges() {
        let img = RgbaImage::new(10, 6);
        let res = crop(&img, &region(8, 4, 100, 100)).expect("valid crop");
        assert_eq!((res.width(), res.height()), (2, 2));
    }
    #[test]
    fn invalid_region_is_an_error_not_a_panic() {
        let img = RgbaImage::new(10, 6);
        assert!(crop(&img, &region(0, 0, 0, 1)).is_err());
        assert!(crop(&img, &region(0, 0, 1, 0)).is_err());
        assert!(crop(&img, &region(10, 0, 1, 1)).is_err());
        assert!(crop(&img, &region(0, 6, 1, 1)).is_err());
        assert!(crop(&img, &region(-30, 0, 5, 4)).is_err());
    }

    #[test]
    fn all_image_encoders_reject_empty_capture() {
        for format in [ImageFormat::Png, ImageFormat::Jpg, ImageFormat::Webp] {
            assert!(encode(&RgbaImage::new(0, 1), format, 95).is_err());
            assert!(encode(&RgbaImage::new(1, 0), format, 95).is_err());
        }
    }

    #[test]
    fn frozen_png_rejects_empty_capture_and_preserves_rgba() {
        assert!(encode_png_fast(&RgbaImage::new(0, 1)).is_err());
        assert!(encode_png_fast(&RgbaImage::new(1, 0)).is_err());
        let original = RgbaImage::from_pixel(2, 3, image::Rgba([2, 3, 5, 7]));
        let bytes = encode_png_fast(&original).expect("encode frozen PNG");
        assert_eq!(
            image::load_from_memory(&bytes).unwrap().to_rgba8(),
            original
        );
    }

    #[test]
    fn saved_png_preserves_rgba_without_cloning() {
        let mut original = RgbaImage::new(2, 2);
        original.put_pixel(0, 0, image::Rgba([2, 3, 5, 7]));
        original.put_pixel(1, 1, image::Rgba([97, 42, 128, 255]));
        let bytes = encode(&original, ImageFormat::Png, 92).expect("encode PNG");
        let decoded = image::load_from_memory(&bytes)
            .expect("decode PNG")
            .to_rgba8();
        assert_eq!(original, decoded);
    }

    #[test]
    fn negative_origin_clips_to_visible_overlap() {
        let img = RgbaImage::new(10, 6);
        let res = crop(&img, &region(-3, -2, 5, 4)).expect("visible overlap");
        assert_eq!((res.width(), res.height()), (2, 2));
    }
}
