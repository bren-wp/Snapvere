// Snapvere by Brendigo
//! Home-scoped, bounded seekable MP4 byte ranges. No network listener or raw path.
use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant, SystemTime};
use tauri::http::{Request, Response};

const CHUNK: u64 = 2 * 1024 * 1024;
const TTL: Duration = Duration::from_secs(900);
const MAX_SESSIONS: usize = 4;
struct Session {
    file: File,
    size: u64,
    modified: SystemTime,
    expires: Instant,
}
static SESSIONS: LazyLock<Mutex<HashMap<String, Session>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub(crate) fn open(file: File, expected: u64) -> Result<String, String> {
    let metadata = file.metadata().map_err(|error| error.to_string())?;
    if expected == 0 || metadata.len() != expected {
        return Err("Media size changed".into());
    }
    let modified = metadata.modified().map_err(|error| error.to_string())?;
    let token = uuid::Uuid::new_v4().to_string();
    let mut sessions = SESSIONS.lock().map_err(|error| error.to_string())?;
    sessions.retain(|_, session| session.expires > Instant::now());
    if sessions.len() >= MAX_SESSIONS {
        return Err("Too many active media streams".into());
    }
    sessions.insert(
        token.clone(),
        Session {
            file,
            size: expected,
            modified,
            expires: Instant::now() + TTL,
        },
    );
    Ok(token)
}

pub(crate) fn close(token: &str) {
    if let Ok(mut sessions) = SESSIONS.lock() {
        sessions.remove(token);
    }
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
        let suffix: u64 = b.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = size.saturating_sub(suffix);
        return Some((start, (size - 1).min(start.saturating_add(CHUNK - 1))));
    }
    let start: u64 = a.parse().ok()?;
    if start >= size {
        return None;
    }
    let end = if b.is_empty() {
        size - 1
    } else {
        b.parse::<u64>().ok()?.min(size - 1)
    };
    if end < start {
        return None;
    }
    Some((start, end.min(start.saturating_add(CHUNK - 1))))
}

fn read(session: &mut Session, start: u64, end: u64) -> std::io::Result<Vec<u8>> {
    let metadata = session.file.metadata()?;
    if metadata.len() != session.size || metadata.modified()? != session.modified {
        return Err(std::io::Error::other("Media changed"));
    }
    let count = end - start + 1;
    if count > CHUNK || end >= session.size {
        return Err(std::io::Error::other("Invalid range"));
    }
    let mut bytes = vec![0; count as usize];
    session.file.seek(SeekFrom::Start(start))?;
    session.file.read_exact(&mut bytes)?;
    let metadata = session.file.metadata()?;
    if metadata.len() != session.size || metadata.modified()? != session.modified {
        return Err(std::io::Error::other("Media changed"));
    }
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
    let size = session.size;
    let header = request.headers().get("Range");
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
    fn bounded_ranges_reject_invalid_and_support_large_offsets() {
        let size = 5 * 1024 * 1024 * 1024;
        assert_eq!(
            range(Some("bytes=4294967296-"), size),
            Some((4294967296, 4294967296 + CHUNK - 1))
        );
        assert_eq!(range(Some("bytes=-32"), size), Some((size - 32, size - 1)));
        assert_eq!(range(Some("bytes=0-0"), size), Some((0, 0)));
        assert!(range(Some("bytes=0-1,4-5"), size).is_none());
        assert!(range(Some("bytes=5-3"), size).is_none());
        assert!(range(Some("bytes=-0"), size).is_none());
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
        let token = open(file, size).unwrap();
        let request = Request::builder()
            .uri(format!("/{token}"))
            .header("Range", "bytes=-4")
            .body(Vec::new())
            .unwrap();
        assert_eq!(respond(false, &request).status(), 403);
        let response = respond(true, &request);
        assert_eq!(response.status(), 206);
        assert_eq!(response.body(), b"TEST");
        close(&token);
        assert_eq!(respond(true, &request).status(), 404);
    }
}
