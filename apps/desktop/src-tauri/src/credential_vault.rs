// Snapvere by Brendigo
//! Optional current-user DPAPI wrapping of existing share vault passphrases.
//! No machine-wide protection, automatic unlock, or plaintext disk fallback.

const MAX_SECRET: usize = 1024;
const MAX_BLOB: usize = 16384;

fn entropy(scope: &str) -> Result<&'static [u8], String> {
    // These are protocol constants, not product labels. Keep the existing
    // standard installation's DPAPI entropy so saved credentials remain usable.
    match scope {
        "history" => Ok(b"Snapvere Free share history DPAPI v1"),
        "transfer" => Ok(b"Snapvere Free transfer checkpoint DPAPI v1"),
        "cloud-session" => Ok(b"Snapvere Cloud device session DPAPI v1"),
        _ => Err("Invalid vault scope".into()),
    }
}

fn valid_secret(secret: &str) -> bool {
    secret.len() <= MAX_SECRET && (12..=256).contains(&secret.encode_utf16().count())
}

#[cfg(windows)]
mod platform {
    use super::{MAX_BLOB, MAX_SECRET};
    use std::{ffi::c_void, ptr, slice};

    #[repr(C)]
    struct Blob {
        size: u32,
        data: *mut u8,
    }

    #[link(name = "crypt32")]
    unsafe extern "system" {
        fn CryptProtectData(
            input: *const Blob,
            description: *const u16,
            entropy: *const Blob,
            reserved: *mut c_void,
            prompt: *mut c_void,
            flags: u32,
            output: *mut Blob,
        ) -> i32;
        fn CryptUnprotectData(
            input: *const Blob,
            description: *mut *mut u16,
            entropy: *const Blob,
            reserved: *mut c_void,
            prompt: *mut c_void,
            flags: u32,
            output: *mut Blob,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn LocalFree(memory: *mut c_void) -> *mut c_void;
    }

    struct Output(Blob);
    impl Drop for Output {
        fn drop(&mut self) {
            if !self.0.data.is_null() {
                // DPAPI owns this allocation until LocalFree. Best-effort
                // clearing of the native output, including recovered plaintext.
                if self.0.size as usize <= MAX_BLOB {
                    for i in 0..self.0.size as usize {
                        unsafe { ptr::write_volatile(self.0.data.add(i), 0) };
                    }
                }
                unsafe { LocalFree(self.0.data.cast()) };
            }
        }
    }

    pub(super) fn transform(
        input: &[u8],
        entropy: &[u8],
        decrypt: bool,
    ) -> Result<Vec<u8>, String> {
        let input = Blob {
            size: input.len() as u32,
            data: input.as_ptr().cast_mut(),
        };
        let entropy = Blob {
            size: entropy.len() as u32,
            data: entropy.as_ptr().cast_mut(),
        };
        let mut output = Output(Blob {
            size: 0,
            data: ptr::null_mut(),
        });
        // CRYPTPROTECT_UI_FORBIDDEN: no OS dialogs or machine-wide flag.
        // The application owns the explicit native consent on retrieval.
        let ok = unsafe {
            if decrypt {
                CryptUnprotectData(
                    &input,
                    ptr::null_mut(),
                    &entropy,
                    ptr::null_mut(),
                    ptr::null_mut(),
                    1,
                    &mut output.0,
                )
            } else {
                CryptProtectData(
                    &input,
                    ptr::null(),
                    &entropy,
                    ptr::null_mut(),
                    ptr::null_mut(),
                    1,
                    &mut output.0,
                )
            }
        };
        let limit = if decrypt { MAX_SECRET } else { MAX_BLOB };
        if ok == 0
            || output.0.data.is_null()
            || output.0.size == 0
            || output.0.size as usize > limit
        {
            return Err("Windows credential protection unavailable".into());
        }
        Ok(unsafe { slice::from_raw_parts(output.0.data, output.0.size as usize) }.to_vec())
    }
}

#[cfg(windows)]
fn clear(bytes: &mut [u8]) {
    for byte in bytes {
        unsafe { std::ptr::write_volatile(byte, 0) };
    }
}

pub fn protect(scope: &str, secret: String) -> Result<String, String> {
    let entropy = entropy(scope)?;
    if !valid_secret(&secret) {
        return Err("Invalid vault passphrase".into());
    }
    #[cfg(windows)]
    {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let mut bytes = secret.into_bytes();
        let protected = platform::transform(&bytes, entropy, false);
        clear(&mut bytes);
        protected.map(|blob| STANDARD.encode(blob))
    }
    #[cfg(not(windows))]
    {
        let _ = (entropy, secret, MAX_BLOB);
        Err("Windows credential protection unavailable".into())
    }
}

pub fn unprotect(scope: &str, wrapped: &str) -> Result<String, String> {
    let entropy = entropy(scope)?;
    if wrapped.is_empty() || wrapped.len() > MAX_BLOB.div_ceil(3) * 4 {
        return Err("Invalid protected passphrase".into());
    }
    #[cfg(windows)]
    {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let blob = STANDARD
            .decode(wrapped)
            .map_err(|_| "Invalid protected passphrase")?;
        if blob.is_empty() || blob.len() > MAX_BLOB || STANDARD.encode(&blob) != wrapped {
            return Err("Invalid protected passphrase".into());
        }
        let mut plain = platform::transform(&blob, entropy, true)?;
        let result = std::str::from_utf8(&plain)
            .ok()
            .filter(|secret| valid_secret(secret))
            .map(str::to_owned)
            .ok_or_else(|| "Invalid recovered passphrase".into());
        clear(&mut plain);
        result
    }
    #[cfg(not(windows))]
    {
        let _ = entropy;
        Err("Windows credential protection unavailable".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unified_entropy_preserves_standard_vault_and_scope_separation() -> Result<(), String> {
        assert_eq!(entropy("history")?, b"Snapvere Free share history DPAPI v1");
        assert_eq!(
            entropy("transfer")?,
            b"Snapvere Free transfer checkpoint DPAPI v1"
        );
        assert_ne!(entropy("history")?, entropy("transfer")?);
        assert_ne!(entropy("history")?, entropy("cloud-session")?);
        assert_ne!(entropy("transfer")?, entropy("cloud-session")?);
        assert!(entropy("other").is_err());
        Ok(())
    }

    #[test]
    fn invalid_scope_and_short_secret_fail_closed() {
        assert!(protect("other", "private-test-passphrase".into()).is_err());
        assert!(protect("history", "short".into()).is_err());
        assert!(unprotect("history", "").is_err());
        assert!(unprotect("transfer", &"A".repeat(MAX_BLOB * 2)).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_round_trip_scope_and_tamper() -> Result<(), String> {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let secret = "private-test-passphrase";
        let wrapped = protect("history", secret.into())?;
        assert!(!wrapped.contains(secret));
        assert_eq!(unprotect("history", &wrapped)?, secret);
        assert!(unprotect("transfer", &wrapped).is_err());
        assert!(unprotect("cloud-session", &wrapped).is_err());
        let token = "a".repeat(64);
        let protected = protect("cloud-session", token.clone())?;
        assert_eq!(unprotect("cloud-session", &protected)?, token);
        assert!(unprotect("history", &protected).is_err());
        let mut blob = STANDARD.decode(&wrapped).map_err(|e| e.to_string())?;
        let index = blob.len() / 2;
        blob[index] ^= 1;
        assert!(unprotect("history", &STANDARD.encode(blob)).is_err());
        Ok(())
    }

    #[cfg(not(windows))]
    #[test]
    fn unsupported_platform_never_falls_back_to_plaintext() {
        assert!(protect("history", "private-test-passphrase".into()).is_err());
        assert!(unprotect("history", "QUJD").is_err());
        assert!(protect("cloud-session", "a".repeat(64)).is_err());
    }
}
