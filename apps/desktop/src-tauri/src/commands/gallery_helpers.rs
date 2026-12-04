// Snapvere by Brendigo
//! Scope gallery files strictly by registered id, with bounded image decode.
use super::*;

/// Asset scope iz tauri.conf.json pokriva samo $HOME/$PICTURE/$APPDATA. Galerija
/// spremljena drugdje (npr. `D:\Snimke` iz Settingsa) inače bi u pregledniku
/// pokazala prazan okvir — pa dopustimo upravo mape u kojima su naši zapisi.
pub(super) fn allow_media_dirs(app: &AppHandle, items: &[Screenshot]) {
    let scope = app.asset_protocol_scope();
    for shot in items {
        for path_str in std::iter::once(shot.file_path.as_str()).chain(shot.thumb_path.as_deref()) {
            let path = Path::new(path_str);
            // Never authorize missing, redirected, non-regular or hard-linked
            // files. Keep the read handle during scope registration.
            let Ok((_file, size)) = crate::pinned_directory::open_bounded_source(path, u64::MAX)
            else {
                continue;
            };
            if path_str == shot.file_path.as_str() && size != shot.size_bytes {
                continue;
            }
            if !scope.is_allowed(path) {
                if let Err(e) = scope.allow_file(path) {
                    log(&format!("asset scope {}: {e}", path.display()));
                }
            }
        }
    }
}

// ─────────────────────────────── preglednik ───────────────────────────────
// Komande primaju id zapisa, ne putanju: webview tako ne može otvoriti ni
// kopirati ništa što nije u galeriji.

pub(super) fn media_path(app: &AppHandle, id: &str) -> Result<(PathBuf, fs::File), String> {
    let state = app.state::<AppState>();
    let db = lock(&state.db);
    if db.has_pending_rename(id).map_err(estr)? || db.pending_delete(id).map_err(estr)?.is_some() {
        return Err("Media operation recovery is pending".into());
    }
    let shot = db
        .get(id)
        .map_err(estr)?
        .ok_or("This item is no longer in the gallery")?;
    drop(db);
    let path = PathBuf::from(shot.file_path);
    let file = verified_media_file(&path, shot.size_bytes)?;
    Ok((path, file))
}

fn verified_media_file(path: &Path, expected_size: u64) -> Result<fs::File, String> {
    let (file, size) = crate::pinned_directory::open_bounded_source(path, u64::MAX)?;
    if size != expected_size {
        return Err("Gallery file size changed".into());
    }
    Ok(file)
}

pub(super) const MAX_CLIPBOARD_FILE_BYTES: u64 = 200 * 1024 * 1024;
const MAX_SHARE_BYTES: u64 = 8 * 1024 * 1024 * 1024;
const SHARE_BLOCK: usize = 262_144;
const SESSION_TTL: std::time::Duration = std::time::Duration::from_secs(900);

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareSessionInfo {
    pub token: String,
    pub size: u64,
    pub sha256: String,
}

struct ConfirmedShare {
    token: String,
    path: PathBuf,
    source: ShareSource,
    chunks: Vec<[u8; 32]>,
    expires: std::time::Instant,
    cloud_epoch: Option<u64>,
}

static CONFIRMED_SHARE: std::sync::Mutex<Option<ConfirmedShare>> = std::sync::Mutex::new(None);

pub(super) fn begin_confirmed_share(
    path: PathBuf,
    source: ShareSource,
    cloud_epoch: Option<u64>,
) -> Result<ShareSessionInfo, String> {
    let (mut session, info) = ConfirmedShare::new(path, source)?;
    session.cloud_epoch = cloud_epoch;
    // Hash outside the authority lock; publish only if consent still belongs
    // to the current epoch. Ordinary local/P2P shares have no Cloud epoch.
    let publish = || {
        *lock(&CONFIRMED_SHARE) = Some(session);
        Ok(info)
    };
    match cloud_epoch {
        Some(epoch) => super::cloud_copy::with_authority_epoch(epoch, publish),
        None => publish(),
    }
}

pub(super) fn revoke_cloud_share() {
    revoke_cloud_share_in(&CONFIRMED_SHARE);
}

fn revoke_cloud_share_in(shares: &std::sync::Mutex<Option<ConfirmedShare>>) {
    let mut slot = lock(shares);
    if slot
        .as_ref()
        .is_some_and(|share| share.cloud_epoch.is_some())
    {
        *slot = None;
    }
}

pub(super) fn read_confirmed_chunk(token: &str, offset: u64) -> Result<Vec<u8>, String> {
    let mut slot = lock(&CONFIRMED_SHARE);
    let session = slot.as_mut().ok_or("Share session unavailable")?;
    if session.token != token {
        return Err("Share session unavailable".into());
    }
    if session
        .cloud_epoch
        .is_some_and(|epoch| epoch != super::cloud_copy::authority_epoch())
        || std::time::Instant::now() >= session.expires
    {
        *slot = None;
        return Err("Share session expired".into());
    }
    let result = session.read_chunk(offset);
    if result.is_err() {
        *slot = None;
    } else {
        session.expires = std::time::Instant::now() + SESSION_TTL;
    }
    result
}

pub(super) fn close_confirmed_share(token: &str) {
    let mut slot = lock(&CONFIRMED_SHARE);
    if slot.as_ref().is_some_and(|session| session.token == token) {
        *slot = None;
    }
}

impl ConfirmedShare {
    fn new(path: PathBuf, mut source: ShareSource) -> Result<(Self, ShareSessionInfo), String> {
        use sha2::{Digest, Sha256};
        use std::io::{Read, Seek, SeekFrom};

        source.verify_path(&path)?;
        if source.size == 0 {
            return Err("Empty capture".into());
        }
        let mut whole = Sha256::new();
        let mut chunks = Vec::new();
        let mut remaining = source.size;
        let mut buffer = vec![0_u8; SHARE_BLOCK];
        while remaining != 0 {
            let count = remaining.min(SHARE_BLOCK as u64) as usize;
            source.file.read_exact(&mut buffer[..count]).map_err(estr)?;
            whole.update(&buffer[..count]);
            chunks.push(Sha256::digest(&buffer[..count]).into());
            remaining -= count as u64;
        }
        let mut extra = [0_u8; 1];
        if source.file.read(&mut extra).map_err(estr)? != 0 {
            return Err("Share source changed size".into());
        }
        source.verify_path(&path)?;
        source.file.seek(SeekFrom::Start(0)).map_err(estr)?;
        let token = Uuid::new_v4().simple().to_string();
        let info = ShareSessionInfo {
            token: token.clone(),
            size: source.size,
            sha256: format!("{:x}", whole.finalize()),
        };
        Ok((
            Self {
                token,
                path,
                source,
                chunks,
                expires: std::time::Instant::now() + SESSION_TTL,
                cloud_epoch: None,
            },
            info,
        ))
    }

    fn read_chunk(&mut self, offset: u64) -> Result<Vec<u8>, String> {
        use sha2::{Digest, Sha256};
        use std::io::{Read, Seek, SeekFrom};

        if !offset.is_multiple_of(SHARE_BLOCK as u64) || offset >= self.source.size {
            return Err("Invalid share chunk offset".into());
        }
        self.source.verify_path(&self.path)?;
        let count = (self.source.size - offset).min(SHARE_BLOCK as u64) as usize;
        let mut bytes = vec![0_u8; count];
        self.source
            .file
            .seek(SeekFrom::Start(offset))
            .map_err(estr)?;
        self.source.file.read_exact(&mut bytes).map_err(estr)?;
        let digest: [u8; 32] = Sha256::digest(&bytes).into();
        if self.chunks.get((offset / SHARE_BLOCK as u64) as usize) != Some(&digest) {
            return Err("Share content changed after confirmation".into());
        }
        self.source.verify_path(&self.path)?;
        Ok(bytes)
    }
}

/// Retain a read handle across native consent and recheck the selected path.
/// This is a bounded snapshot, not a persisted capture-authenticity proof.
pub(super) struct ShareSource {
    file: fs::File,
    identity: String,
    metadata: fs::Metadata,
    size: u64,
}

fn share_metadata_matches(before: &fs::Metadata, after: &fs::Metadata) -> Result<bool, String> {
    let same = before.is_file()
        && after.is_file()
        && before.len() == after.len()
        && before.modified().map_err(estr)? == after.modified().map_err(estr)?;
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    {
        use std::os::unix::fs::MetadataExt;
        Ok(same
            && after.nlink() == 1
            && before.ctime() == after.ctime()
            && before.ctime_nsec() == after.ctime_nsec())
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    Ok(same)
}

impl ShareSource {
    pub(super) fn open(path: &Path, gallery_size: u64) -> Result<Self, String> {
        let (file, size) = crate::pinned_directory::open_bounded_source(path, MAX_SHARE_BYTES)?;
        if size != gallery_size {
            return Err("Gallery file size changed".into());
        }
        let identity = crate::pinned_directory::file_identity(&file)?;
        let metadata = file.metadata().map_err(estr)?;
        Ok(Self {
            file,
            identity,
            metadata,
            size,
        })
    }

    fn verify_path(&self, path: &Path) -> Result<(), String> {
        let (current, size) = crate::pinned_directory::open_bounded_source(path, MAX_SHARE_BYTES)?;
        if size != self.size
            || crate::pinned_directory::file_identity(&current)? != self.identity
            || !share_metadata_matches(&self.metadata, &current.metadata().map_err(estr)?)?
            || !share_metadata_matches(&self.metadata, &self.file.metadata().map_err(estr)?)?
        {
            return Err("Share source changed".into());
        }
        Ok(())
    }

    #[cfg(test)]
    pub(super) fn read_confirmed(mut self, path: &Path) -> Result<Vec<u8>, String> {
        use std::io::Read;

        self.verify_path(path)?;
        let size = usize::try_from(self.size).map_err(estr)?;
        let mut bytes = Vec::new();
        bytes
            .try_reserve_exact(size)
            .map_err(|_| "Not enough memory to share capture".to_string())?;
        bytes.resize(size, 0);
        self.file.read_exact(&mut bytes).map_err(estr)?;
        let mut extra = [0_u8; 1];
        if self.file.read(&mut extra).map_err(estr)? != 0 {
            return Err("Share source changed size".into());
        }
        self.verify_path(path)?;
        Ok(bytes)
    }
}

pub(super) fn can_copy_image(file_bytes: u64, width: u32, height: u32) -> bool {
    file_bytes <= MAX_CLIPBOARD_FILE_BYTES
        && width > 0
        && height > 0
        && u64::from(width) * u64::from(height) <= MAX_EDITOR_PIXELS
}

/// Read once from a bounded source. Header validation and decoding
/// consume the same bytes rather than reopening a mutable pathname.
#[cfg(test)]
fn decode_copy_image(path: &Path) -> Result<image::RgbaImage, String> {
    let (file, _) = crate::pinned_directory::open_bounded_source(path, MAX_CLIPBOARD_FILE_BYTES)?;
    decode_copy_image_file(file)
}

pub(super) fn decode_copy_image_file(file: fs::File) -> Result<image::RgbaImage, String> {
    let expected = file.metadata().map_err(estr)?.len();
    if expected == 0 || expected > MAX_CLIPBOARD_FILE_BYTES {
        return Err("Clipboard image exceeds supported size".into());
    }
    let bytes = read_image_source(file, expected)?;
    decode_image_bytes(&bytes, expected)
}

pub(super) fn read_image_source(mut file: fs::File, expected: u64) -> Result<Vec<u8>, String> {
    use std::io::Read;

    let stamp = crate::media_source::SourceStamp::capture(&file, expected).map_err(estr)?;
    let size = usize::try_from(expected).map_err(estr)?;
    let mut bytes = Vec::new();
    bytes
        .try_reserve_exact(size)
        .map_err(|_| "Not enough memory for clipboard image".to_string())?;
    bytes.resize(size, 0);
    file.read_exact(&mut bytes).map_err(estr)?;
    let mut extra = [0_u8; 1];
    if file.read(&mut extra).map_err(estr)? != 0 {
        return Err("Clipboard source changed size".into());
    }
    stamp.verify(&file).map_err(estr)?;
    Ok(bytes)
}

pub(super) fn decode_image_bytes(bytes: &[u8], expected: u64) -> Result<image::RgbaImage, String> {
    use std::io::Cursor;

    let mut header = image::ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(estr)?;
    let format = header
        .format()
        .ok_or("Unsupported clipboard image format")?;
    if !matches!(
        format,
        image::ImageFormat::Png
            | image::ImageFormat::Jpeg
            | image::ImageFormat::WebP
            | image::ImageFormat::Gif
    ) {
        return Err("Unsupported clipboard image format".into());
    }
    let mut header_limits = image::Limits::default();
    header_limits.max_alloc = Some(256 * 1024 * 1024);
    header.limits(header_limits);
    let (width, height) = header.into_dimensions().map_err(estr)?;
    if !can_copy_image(expected, width, height) {
        return Err("Clipboard image exceeds supported dimensions".into());
    }
    let mut reader = image::ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(256 * 1024 * 1024);
    reader.limits(limits);
    Ok(reader.decode().map_err(estr)?.into_rgba8())
}

// Obnova pretpregleda čita isti verificirani handle. Samo izvedena WebP
// minijatura ulazi u ograničenu SQLite predmemoriju, bez izmjene izvornika.
const MAX_THUMBNAIL_SOURCE_BYTES: u64 = 64 * 1024 * 1024;
static THUMBNAIL_RECOVERY: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub(super) fn recover_preview(app: &AppHandle, id: &str) -> Result<String, String> {
    let _guard = THUMBNAIL_RECOVERY
        .try_lock()
        .map_err(|_| "Another preview recovery is active")?;
    let _operation = image_export::SaveAsGuard::acquire()?;
    let (path, file) = media_path(app, id)?;
    let size = file.metadata().map_err(estr)?.len();
    let source = read_preview_source(file, size)?;
    let digest = crate::media_journal::digest_bytes(&source);
    let path = path.to_str().ok_or("Invalid gallery path")?;
    let state = app.state::<AppState>();
    lock(&state.db)
        .check_media_digest(id, &digest)
        .map_err(estr)?;
    let cached = lock(&state.db)
        .cached_preview(id, path, size, &digest)
        .map_err(estr)?;
    if let Some(bytes) = cached.filter(|bytes| valid_preview(bytes)) {
        return Ok(base64::engine::general_purpose::STANDARD.encode(bytes));
    }
    let bytes = if path.to_ascii_lowercase().ends_with(".mp4") {
        #[cfg(windows)]
        {
            encode_preview(&crate::record::decode_mp4_preview(&source)?)?
        }
        #[cfg(not(windows))]
        {
            return Err("Native MP4 preview recovery is unavailable on this platform".into());
        }
    } else {
        preview_from_bytes(&source, size)?
    };
    if !lock(&state.db)
        .cache_preview(id, path, size, &digest, &bytes)
        .map_err(estr)?
    {
        return Err("Gallery item changed during preview recovery".into());
    }
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

fn read_preview_source(file: fs::File, size: u64) -> Result<Vec<u8>, String> {
    if size == 0 || size > MAX_THUMBNAIL_SOURCE_BYTES {
        return Err("Preview source exceeds the recovery limit".into());
    }
    read_image_source(file, size)
}

fn valid_preview(bytes: &[u8]) -> bool {
    if !(12..=2 * 1024 * 1024).contains(&bytes.len())
        || !bytes.starts_with(b"RIFF")
        || &bytes[8..12] != b"WEBP"
    {
        return false;
    }
    let mut reader =
        image::ImageReader::with_format(std::io::Cursor::new(bytes), image::ImageFormat::WebP);
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(480);
    limits.max_image_height = Some(480);
    limits.max_alloc = Some(8 * 1024 * 1024);
    reader.limits(limits);
    reader.decode().is_ok_and(|image| {
        image.width() > 0 && image.height() > 0 && image.width() <= 480 && image.height() <= 480
    })
}

fn preview_from_bytes(source: &[u8], size: u64) -> Result<Vec<u8>, String> {
    let image = decode_image_bytes(source, size)?;
    encode_preview(&image)
}

fn encode_preview(image: &image::RgbaImage) -> Result<Vec<u8>, String> {
    let thumb = capture::thumbnail(image, 480);
    let bytes = capture::encode(&thumb, ImageFormat::Webp, 80).map_err(estr)?;
    if !valid_preview(&bytes) {
        return Err("Invalid recovered preview".into());
    }
    Ok(bytes)
}

#[cfg(test)]
fn preview_from_source(file: fs::File, size: u64) -> Result<String, String> {
    let source = read_preview_source(file, size)?;
    Ok(base64::engine::general_purpose::STANDARD.encode(preview_from_bytes(&source, size)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_recovery_generates_webp_without_changing_original() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("capture.png");
        image::RgbaImage::from_pixel(800, 400, image::Rgba([1, 2, 3, 255]))
            .save(&path)
            .unwrap();
        let original = fs::read(&path).unwrap();
        let file = verified_media_file(&path, original.len() as u64).unwrap();
        let encoded = preview_from_source(file, original.len() as u64).unwrap();
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .unwrap();
        let decoded =
            image::load_from_memory_with_format(&bytes, image::ImageFormat::WebP).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (480, 240));
        assert_eq!(fs::read(&path).unwrap(), original);
    }

    #[test]
    fn preview_cache_rejects_truncated_webp_and_oversized_dimensions() {
        assert!(!valid_preview(b"RIFF1234WEBP"));
        let image = image::RgbaImage::from_pixel(481, 1, image::Rgba([1, 2, 3, 255]));
        let encoded = capture::encode(&image, ImageFormat::Webp, 80).unwrap();
        assert!(!valid_preview(&encoded));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn clipboard_decodes_the_verified_handle_after_path_replacement() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("capture.png");
        let saved = dir.path().join("original.png");
        image::RgbaImage::from_pixel(2, 2, image::Rgba([1, 2, 3, 255]))
            .save(&path)
            .unwrap();
        let file = verified_media_file(&path, fs::metadata(&path).unwrap().len()).unwrap();
        fs::rename(&path, &saved).unwrap();
        image::RgbaImage::from_pixel(2, 2, image::Rgba([9, 8, 7, 255]))
            .save(&path)
            .unwrap();
        assert_eq!(
            *decode_copy_image_file(file).unwrap().get_pixel(0, 0),
            image::Rgba([1, 2, 3, 255])
        );
    }

    #[test]
    fn preview_recovery_refuses_invalid_and_oversized_sources() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("invalid.png");
        fs::write(&path, b"not an image").unwrap();
        assert!(preview_from_source(fs::File::open(&path).unwrap(), 12).is_err());
        assert!(preview_from_source(
            fs::File::open(&path).unwrap(),
            MAX_THUMBNAIL_SOURCE_BYTES + 1
        )
        .is_err());
    }

    #[cfg(any(windows, target_os = "linux"))]
    #[test]
    fn share_snapshot_checks_registered_size_and_returns_exact_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("capture.png");
        fs::write(&path, b"capture data").unwrap();
        assert!(ShareSource::open(&path, 1).is_err());
        let source = ShareSource::open(&path, 12).unwrap();
        assert_eq!(source.read_confirmed(&path).unwrap(), b"capture data");
    }

    #[cfg(any(windows, target_os = "linux"))]
    #[test]
    fn share_snapshot_rejects_different_same_size_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("capture.png");
        let other = dir.path().join("other.png");
        fs::write(&path, b"original").unwrap();
        fs::write(&other, b"replaced").unwrap();
        let source = ShareSource::open(&path, 8).unwrap();
        assert!(source.read_confirmed(&other).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"original");
        assert_eq!(fs::read(&other).unwrap(), b"replaced");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn share_snapshot_rejects_path_replacement_during_consent() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("capture.png");
        let saved = dir.path().join("original.png");
        fs::write(&path, b"original").unwrap();
        let source = ShareSource::open(&path, 8).unwrap();
        fs::rename(&path, &saved).unwrap();
        fs::write(&path, b"replaced").unwrap();
        assert!(source.read_confirmed(&path).is_err());
        assert_eq!(fs::read(&saved).unwrap(), b"original");
        assert_eq!(fs::read(&path).unwrap(), b"replaced");
    }

    #[test]
    fn cloud_logout_revokes_only_cloud_share_handles() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("capture.png");
        fs::write(&path, b"capture").unwrap();
        let source = ShareSource::open(&path, 7).unwrap();
        let (session, _) = ConfirmedShare::new(path, source).unwrap();
        let shares = std::sync::Mutex::new(Some(session));
        revoke_cloud_share_in(&shares);
        assert!(lock(&shares).is_some());
        lock(&shares).as_mut().unwrap().cloud_epoch = Some(7);
        revoke_cloud_share_in(&shares);
        assert!(lock(&shares).is_none());
    }

    #[test]
    fn confirmed_session_returns_only_aligned_verified_chunks() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("capture.mp4");
        let bytes = vec![42_u8; 17 * 1024 * 1024 + 7];
        fs::write(&path, &bytes).unwrap();
        let source = ShareSource::open(&path, bytes.len() as u64).unwrap();
        let (mut session, info) = ConfirmedShare::new(path, source).unwrap();
        assert_eq!(info.size, bytes.len() as u64);
        assert_eq!(info.sha256.len(), 64);
        assert_eq!(session.read_chunk(0).unwrap(), bytes[..SHARE_BLOCK]);
        assert_eq!(
            session.read_chunk(17 * 1024 * 1024).unwrap(),
            bytes[17 * 1024 * 1024..]
        );
        assert!(session.read_chunk(1).is_err());
        assert!(session.read_chunk(bytes.len() as u64).is_err());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn confirmed_session_rejects_mutated_source_before_chunk_release() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("capture.mp4");
        fs::write(&path, b"original").unwrap();
        let source = ShareSource::open(&path, 8).unwrap();
        let (mut session, _) = ConfirmedShare::new(path.clone(), source).unwrap();
        fs::write(&path, b"modified").unwrap();
        assert!(session.read_chunk(0).is_err());
        assert_eq!(fs::read(path).unwrap(), b"modified");
    }

    #[test]
    fn gallery_open_rejects_changed_size_and_hard_link() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("capture.png");
        fs::write(&path, b"original").unwrap();
        assert!(verified_media_file(&path, 8).is_ok());
        assert!(verified_media_file(&path, 9).is_err());
        let alias = dir.path().join("alias.png");
        fs::hard_link(&path, &alias).unwrap();
        assert!(verified_media_file(&path, 8).is_err());
        assert!(verified_media_file(&alias, 8).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"original");
    }

    #[test]
    fn clipboard_decodes_regular_image_and_rejects_hard_links() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("capture.png");
        image::RgbaImage::from_pixel(2, 2, image::Rgba([1, 2, 3, 255]))
            .save(&path)
            .unwrap();
        let decoded = decode_copy_image(&path).unwrap();
        assert_eq!(decoded.dimensions(), (2, 2));
        assert_eq!(*decoded.get_pixel(0, 0), image::Rgba([1, 2, 3, 255]));
        let alias = dir.path().join("alias.png");
        fs::hard_link(&path, &alias).unwrap();
        assert!(decode_copy_image(&path).is_err());
        assert!(decode_copy_image(&alias).is_err());
    }

    #[test]
    fn clipboard_rejects_invalid_and_oversized_sources() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("invalid.png");
        fs::write(&path, b"not an image").unwrap();
        assert!(decode_copy_image(&path).is_err());
        let file = fs::File::create(&path).unwrap();
        file.set_len(MAX_CLIPBOARD_FILE_BYTES + 1).unwrap();
        drop(file);
        assert!(decode_copy_image(&path).is_err());
    }
}
