// Snapvere by Brendigo
//! Home-scoped, bounded seekable MP4 byte ranges. No network listener or raw path.
use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use crate::media_source::SourceStamp;
use tauri::http::{Request, Response};

const CHUNK: u64 = 2 * 1024 * 1024;
const MAX_BUFFERED_PLAYBACK: u64 = 32 * 1024 * 1024;
const TTL: Duration = Duration::from_secs(900);
const MAX_SESSIONS: usize = 4;
struct Session {
    media_id: String,
    file: File,
    size: u64,
    stamp: SourceStamp,
    expires: Instant,
}
static SESSIONS: LazyLock<Mutex<HashMap<String, Session>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub(crate) fn open(file: File, expected: u64, media_id: &str) -> Result<String, String> {
    if expected == 0 {
        return Err("Empty media".into());
    }
    let stamp = SourceStamp::capture(&file, expected).map_err(|error| error.to_string())?;
    let token = uuid::Uuid::new_v4().to_string();
    let mut sessions = SESSIONS.lock().map_err(|error| error.to_string())?;
    sessions.retain(|_, session| session.expires > Instant::now());
    if sessions.len() >= MAX_SESSIONS {
        return Err("Too many active media streams".into());
    }
    sessions.insert(
        token.clone(),
        Session {
            media_id: media_id.to_owned(),
            file,
            size: expected,
            stamp,
            expires: Instant::now() + TTL,
        },
    );
    Ok(token)
}

/// Review metadata must refer to the same bytes as the active player, not
/// just a newly opened gallery path. Serialize with range reads because a
/// cloned file handle may share its seek position.
pub(crate) fn verify_review_source(
    token: &str,
    media_id: &str,
    digest: &str,
) -> Result<(), String> {
    let mut sessions = SESSIONS.lock().map_err(|error| error.to_string())?;
    sessions.retain(|_, session| session.expires > Instant::now());
    let session = sessions.get_mut(token).ok_or("Video stream expired")?;
    if session.media_id != media_id || session.size > 16 * 1024 * 1024 * 1024 {
        return Err("Video review source mismatch".into());
    }
    let result = (|| {
        session
            .stamp
            .verify(&session.file)
            .map_err(|error| error.to_string())?;
        let mut file = session
            .file
            .try_clone()
            .map_err(|error| error.to_string())?;
        file.seek(SeekFrom::Start(0))
            .map_err(|error| error.to_string())?;
        let (_, actual) =
            crate::media_journal::digest_opened_file(file, session.size, session.size)?;
        session
            .stamp
            .verify(&session.file)
            .map_err(|error| error.to_string())?;
        if actual != digest {
            return Err("Video review source mismatch".into());
        }
        Ok(())
    })();
    if result.is_ok() {
        session.expires = Instant::now() + TTL;
    } else {
        sessions.remove(token);
    }
    result
}

pub(crate) fn close(token: &str) {
    if let Ok(mut sessions) = SESSIONS.lock() {
        sessions.remove(token);
    }
}

/// Bounded fallback for WebViews that cannot consume a custom scheme as media.
/// Uses the same registered file handle and source identity, never a raw path.
pub(crate) fn buffered_playback(token: &str) -> Result<Vec<u8>, String> {
    let mut sessions = SESSIONS.lock().map_err(|error| error.to_string())?;
    sessions.retain(|_, session| session.expires > Instant::now());
    let session = sessions.get_mut(token).ok_or("Video stream expired")?;
    if session.size > MAX_BUFFERED_PLAYBACK {
        return Err(
            "Buffered playback is limited to 32 MiB. Retry streaming or open the video in your default player."
                .into(),
        );
    }
    let result = (|| -> std::io::Result<Vec<u8>> {
        session.stamp.verify(&session.file)?;
        let mut bytes = vec![0; session.size as usize];
        session.file.seek(SeekFrom::Start(0))?;
        session.file.read_exact(&mut bytes)?;
        session.stamp.verify(&session.file)?;
        Ok(bytes)
    })();
    match result {
        Ok(bytes) => {
            session.expires = Instant::now() + TTL;
            Ok(bytes)
        }
        Err(error) => {
            sessions.remove(token);
            Err(format!(
                "Video source changed or could not be read: {error}"
            ))
        }
    }
}

fn range_number(value: &str) -> Option<u64> {
    if value.is_empty() || !value.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    value.parse().ok()
}

fn range(value: Option<&str>, size: u64) -> Option<(u64, u64)> {
    if size == 0 {
        return None;
    }
    let Some(value) = value else {
        return Some((0, (size - 1).min(CHUNK - 1)));
    };
    let (a, b) = value.strip_prefix("bytes=")?.split_once('-')?;
    if a.is_empty() {
        let suffix = range_number(b)?;
        if suffix == 0 {
            return None;
        }
        // A suffix request targets the end of the representation. If the
        // requested suffix exceeds the response budget, retain the actual tail.
        let start = size.saturating_sub(suffix.min(CHUNK));
        return Some((start, size - 1));
    }
    let start = range_number(a)?;
    if start >= size {
        return None;
    }
    let end = if b.is_empty() {
        size - 1
    } else {
        range_number(b)?.min(size - 1)
    };
    if end < start {
        return None;
    }
    Some((start, end.min(start.saturating_add(CHUNK - 1))))
}

fn read(session: &mut Session, start: u64, end: u64) -> std::io::Result<Vec<u8>> {
    session.stamp.verify(&session.file)?;
    if start > end || end >= session.size || end - start >= CHUNK {
        return Err(std::io::Error::other("Invalid range"));
    }
    let count = end - start + 1;
    let mut bytes = vec![0; count as usize];
    session.file.seek(SeekFrom::Start(start))?;
    session.file.read_exact(&mut bytes)?;
    session.stamp.verify(&session.file)?;
    Ok(bytes)
}

fn error(status: u16) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header("Cache-Control", "no-store")
        .body(Vec::new())
        .unwrap_or_default()
}

pub(crate) fn respond(home: bool, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    if !home {
        return error(403);
    }
    let head = request.method() == tauri::http::Method::HEAD;
    if !head && request.method() != tauri::http::Method::GET {
        return error(405);
    }
    let token = request.uri().path().trim_start_matches('/');
    if token.len() != 36 || request.uri().query().is_some() {
        return error(404);
    }
    let Ok(mut sessions) = SESSIONS.lock() else {
        return error(503);
    };
    sessions.retain(|_, session| session.expires > Instant::now());
    let Some(session) = sessions.get_mut(token) else {
        return error(404);
    };
    if session.stamp.verify(&session.file).is_err() {
        sessions.remove(token);
        return error(409);
    }
    let size = session.size;
    let ranges = request.headers().get_all("Range");
    let mut headers = ranges.iter();
    let header = headers.next();
    // Reject ambiguous repeated range headers just as comma-separated
    // multi-range requests are rejected by the bounded range parser.
    if headers.next().is_some() {
        return error(400);
    }
    let range_header = match header {
        Some(value) => match value.to_str() {
            Ok(value) => Some(value),
            Err(_) => return error(400),
        },
        None => None,
    };
    let Some((start, end)) = range(range_header, size) else {
        return Response::builder()
            .status(416)
            .header("Content-Range", format!("bytes */{size}"))
            .header("Cache-Control", "no-store")
            .body(Vec::new())
            .unwrap_or_default();
    };
    let partial = range_header.is_some() || (!head && end + 1 != size);
    let mut builder = Response::builder()
        .status(if partial { 206 } else { 200 })
        .header("Content-Type", "video/mp4")
        .header("Accept-Ranges", "bytes")
        .header("Cache-Control", "no-store")
        .header("X-Content-Type-Options", "nosniff");
    if partial {
        builder = builder.header("Content-Range", format!("bytes {start}-{end}/{size}"));
    }
    let length = if head && range_header.is_none() {
        size
    } else {
        end - start + 1
    };
    builder = builder.header("Content-Length", length.to_string());
    let bytes = if head {
        Vec::new()
    } else {
        match read(session, start, end) {
            Ok(bytes) => bytes,
            Err(_) => {
                sessions.remove(token);
                return error(409);
            }
        }
    };
    session.expires = Instant::now() + TTL;
    builder.body(bytes).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn buffered_playback_is_token_bound_and_size_limited() {
        let mut file = tempfile::tempfile().unwrap();
        file.write_all(b"registered video").unwrap();
        let token = open(file, 16, "registered").unwrap();
        assert_eq!(buffered_playback(&token).unwrap(), b"registered video");
        let digest = crate::media_journal::digest_bytes(b"registered video");
        assert!(verify_review_source(&token, "other", &digest).is_err());
        assert!(verify_review_source(&token, "registered", &digest).is_ok());
        assert_eq!(buffered_playback(&token).unwrap(), b"registered video");
        assert!(verify_review_source(&token, "registered", &"0".repeat(64)).is_err());
        assert!(buffered_playback(&token).is_err());
        close(&token);
        assert!(verify_review_source(&token, "registered", &digest).is_err());
        let large = tempfile::tempfile().unwrap();
        large.set_len(MAX_BUFFERED_PLAYBACK + 1).unwrap();
        let token = open(large, MAX_BUFFERED_PLAYBACK + 1, "large").unwrap();
        assert!(buffered_playback(&token).is_err());
        close(&token);
    }

    #[test]
    fn bounded_ranges_reject_invalid_and_support_large_offsets() {
        let size = 5 * 1024 * 1024 * 1024;
        assert_eq!(
            range(Some("bytes=4294967296-"), size),
            Some((4294967296, 4294967296 + CHUNK - 1))
        );
        assert_eq!(range(Some("bytes=-32"), size), Some((size - 32, size - 1)));
        assert_eq!(
            range(Some("bytes=-18446744073709551615"), size),
            Some((size - CHUNK, size - 1))
        );
        assert_eq!(range(Some("bytes=-32"), 4), Some((0, 3)));
        assert_eq!(range(Some("bytes=0-0"), size), Some((0, 0)));
        assert!(range(Some("bytes=0-1,4-5"), size).is_none());
        assert!(range(Some("bytes=5-3"), size).is_none());
        assert!(range(Some("bytes=-0"), size).is_none());
        for malformed in ["bytes=+1-2", "bytes=0-+2", "bytes=-+2", "bytes= 0-1"] {
            assert!(range(Some(malformed), size).is_none());
        }
        assert!(range(Some("bytes=18446744073709551616-"), size).is_none());
    }

    #[test]
    fn head_rejects_changed_media_and_revokes_stream() {
        use std::time::UNIX_EPOCH;

        let mut file = tempfile::tempfile().unwrap();
        file.write_all(b"original").unwrap();
        file.set_modified(UNIX_EPOCH + Duration::from_secs(1_600_000_000))
            .unwrap();
        let writer = file.try_clone().unwrap();
        let token = open(file, 8, "original").unwrap();
        let request = Request::builder()
            .method("HEAD")
            .uri(format!("/{token}"))
            .body(Vec::new())
            .unwrap();
        assert_eq!(respond(true, &request).status(), 200);
        writer
            .set_modified(UNIX_EPOCH + Duration::from_secs(1_700_000_000))
            .unwrap();
        assert_eq!(respond(true, &request).status(), 409);
        assert_eq!(respond(true, &request).status(), 404);
    }

    #[test]
    #[ignore = "requires independently generated sparse MP4 fixture"]
    fn native_large_mp4_ranges_preserve_real_container_bytes() {
        let path = std::env::var_os("SNAPVERE_LARGE_MP4_PATH").expect("large fixture path");
        let file = File::open(&path).unwrap();
        let size = file.metadata().unwrap().len();
        let mut reference = File::open(path).unwrap();
        assert!(size > 1_u64 << 32);
        let token = open(file, size, "fixture").unwrap();
        let request = Request::builder()
            .method("HEAD")
            .uri(format!("/{token}"))
            .body(Vec::new())
            .unwrap();
        let response = respond(true, &request);
        assert_eq!(response.status(), 200);
        assert_eq!(
            response.headers()["Content-Length"].to_str().unwrap(),
            size.to_string()
        );
        assert!(response.body().is_empty());
        for start in [0, (1_u64 << 32) + 4096, size - 4] {
            let end = (start + 4095).min(size - 1);
            let mut expected = vec![0; (end - start + 1) as usize];
            reference.seek(SeekFrom::Start(start)).unwrap();
            reference.read_exact(&mut expected).unwrap();
            let request = Request::builder()
                .uri(format!("/{token}"))
                .header("Range", format!("bytes={start}-{end}"))
                .body(Vec::new())
                .unwrap();
            assert_eq!(respond(false, &request).status(), 403);
            let response = respond(true, &request);
            assert_eq!(response.status(), 206);
            assert_eq!(
                response.headers()["Content-Range"].to_str().unwrap(),
                format!("bytes {start}-{end}/{size}")
            );
            assert_eq!(response.body(), &expected);
        }
        let request = Request::builder()
            .uri(format!("/{token}"))
            .header("Range", format!("bytes={size}-"))
            .body(Vec::new())
            .unwrap();
        let response = respond(true, &request);
        assert_eq!(response.status(), 416);
        assert_eq!(
            response.headers()["Content-Range"].to_str().unwrap(),
            format!("bytes */{size}")
        );
        close(&token);
        assert_eq!(respond(true, &request).status(), 404);
    }

    #[test]
    fn native_range_reads_registered_handle_and_enforces_capability() {
        let mut file = tempfile::tempfile().unwrap();
        let size = 5_u64 * 1024 * 1024 * 1024;
        // A sparse file on Linux; do not allocate multi-GiB storage in Windows CI.
        #[cfg(windows)]
        let size = size.min(5 * CHUNK);
        file.set_len(size).unwrap();
        file.seek(SeekFrom::Start(size - 4)).unwrap();
        file.write_all(b"TEST").unwrap();
        file.sync_all().unwrap();
        let token = open(file, size, "fixture").unwrap();
        let request = Request::builder()
            .uri(format!("/{token}"))
            .header("Range", "bytes=-4")
            .body(Vec::new())
            .unwrap();
        assert_eq!(respond(false, &request).status(), 403);
        let response = respond(true, &request);
        assert_eq!(response.status(), 206);
        assert_eq!(response.body(), b"TEST");
        let oversized = Request::builder()
            .uri(format!("/{token}"))
            .header("Range", format!("bytes=-{}", CHUNK + 4096))
            .body(Vec::new())
            .unwrap();
        let response = respond(true, &oversized);
        assert_eq!(response.status(), 206);
        assert_eq!(
            response.headers()["Content-Range"].to_str().unwrap(),
            format!("bytes {}-{}/{size}", size - CHUNK, size - 1)
        );
        assert_eq!(response.body().len(), CHUNK as usize);
        assert!(response.body().ends_with(b"TEST"));
        let mut ambiguous = Request::builder()
            .uri(format!("/{token}"))
            .header("Range", "bytes=0-0")
            .body(Vec::new())
            .unwrap();
        ambiguous
            .headers_mut()
            .append("Range", tauri::http::HeaderValue::from_static("bytes=-4"));
        let response = respond(true, &ambiguous);
        assert_eq!(response.status(), 400);
        assert!(response.body().is_empty());
        // A malformed request must not revoke an otherwise valid stream.
        assert_eq!(respond(true, &request).body(), b"TEST");
        close(&token);
        assert_eq!(respond(true, &request).status(), 404);
    }
}
