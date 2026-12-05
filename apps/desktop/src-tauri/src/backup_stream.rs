// Snapvere by Brendigo
//! Native bounded authenticated recovery-member codec.
//! Callers must bind an authenticated catalog identity, provide a consistent
//! source, and own private staging. A member is not a full application backup.

use aes_gcm::aead::AeadInPlace;
use aes_gcm::{Aes256Gcm, KeyInit, Nonce, Tag};
use hkdf::Hkdf;
use sha2::{Digest, Sha256};
use std::io::{self, Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use zeroize::Zeroizing;

const MAGIC: &[u8; 8] = b"SVRUST01";
const HEADER_SIZE: usize = 48;
const BLOCK: usize = 1024 * 1024;
const TAG_SIZE: usize = 16;
pub const MAX_MEMBER_BYTES: u64 = 64 * 1024 * 1024 * 1024;

/// A random 256-bit portable recovery secret, not a human password.
pub struct RecoveryKey(Zeroizing<[u8; 32]>);

impl RecoveryKey {
    pub fn generate() -> io::Result<Self> {
        let mut key = Zeroizing::new([0; 32]);
        getrandom::fill(&mut key[..]).map_err(|_| invalid("Recovery entropy unavailable"))?;
        Ok(Self(key))
    }

    pub fn import_hex(encoded: &str) -> io::Result<Self> {
        if encoded.len() != 64
            || !encoded
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err(invalid("Invalid portable recovery key"));
        }
        let mut key = Zeroizing::new([0; 32]);
        for (index, byte) in key.iter_mut().enumerate() {
            *byte = u8::from_str_radix(&encoded[index * 2..index * 2 + 2], 16)
                .map_err(|_| invalid("Invalid portable recovery key"))?;
        }
        Ok(Self(key))
    }

    /// Never log or store the exported secret alongside encrypted members.
    pub fn export_hex(&self) -> Zeroizing<String> {
        use std::fmt::Write as _;
        let mut text = Zeroizing::new(String::with_capacity(64));
        for byte in self.0.iter() {
            let _ = write!(&mut *text, "{byte:02x}");
        }
        text
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct MemberReceipt {
    pub bytes: u64,
    pub sha256: [u8; 32],
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

fn check_cancel(cancel: &AtomicBool) -> io::Result<()> {
    if cancel.load(Ordering::Acquire) {
        return Err(io::Error::new(
            io::ErrorKind::Interrupted,
            "Recovery operation cancelled",
        ));
    }
    Ok(())
}

pub fn encrypted_size(size: u64) -> io::Result<u64> {
    if size > MAX_MEMBER_BYTES {
        return Err(invalid("Recovery member exceeds size limit"));
    }
    Ok(HEADER_SIZE as u64 + size + size.div_ceil(BLOCK as u64).max(1) * TAG_SIZE as u64)
}

fn cipher(key: &RecoveryKey, header: &[u8; HEADER_SIZE]) -> io::Result<Aes256Gcm> {
    let derived = Hkdf::<Sha256>::new(Some(&header[8..40]), &key.0[..]);
    let mut secret = Zeroizing::new([0; 32]);
    derived
        .expand(b"Snapvere native recovery member v1", &mut secret[..])
        .map_err(|_| invalid("Recovery key derivation failed"))?;
    Aes256Gcm::new_from_slice(&secret[..]).map_err(|_| invalid("Invalid recovery cipher key"))
}

fn frame_context(
    header: &[u8; HEADER_SIZE],
    context: &[u8; 32],
    index: u64,
) -> ([u8; 12], [u8; 88]) {
    let mut nonce = [0; 12];
    nonce[4..].copy_from_slice(&index.to_be_bytes());
    let mut aad = [0; 88];
    aad[..HEADER_SIZE].copy_from_slice(header);
    aad[HEADER_SIZE..80].copy_from_slice(context);
    aad[80..].copy_from_slice(&index.to_be_bytes());
    (nonce, aad)
}

fn require_eof(reader: &mut impl Read) -> io::Result<()> {
    let mut extra = [0; 1];
    loop {
        match reader.read(&mut extra) {
            Ok(0) => return Ok(()),
            Ok(_) => return Err(invalid("Unexpected trailing recovery data")),
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        }
    }
}

/// Encrypt exactly the declared bytes. Stage output and discard on any error.
pub fn encrypt(
    reader: &mut impl Read,
    writer: &mut impl Write,
    size: u64,
    key: &RecoveryKey,
    context: &[u8; 32],
    cancel: &AtomicBool,
    mut progress: impl FnMut(u64),
) -> io::Result<MemberReceipt> {
    encrypted_size(size)?;
    check_cancel(cancel)?;
    let mut header = [0; HEADER_SIZE];
    header[..8].copy_from_slice(MAGIC);
    getrandom::fill(&mut header[8..40]).map_err(|_| invalid("Recovery entropy unavailable"))?;
    header[40..].copy_from_slice(&size.to_be_bytes());
    let cipher = cipher(key, &header)?;
    writer.write_all(&header)?;
    let mut block = Zeroizing::new(vec![0; BLOCK]);
    let mut digest = Sha256::new();
    let mut done = 0;
    for index in 0..size.div_ceil(BLOCK as u64).max(1) {
        check_cancel(cancel)?;
        let len = (size - done).min(BLOCK as u64) as usize;
        let bytes = &mut block[..len];
        reader.read_exact(bytes)?;
        digest.update(&*bytes);
        let (nonce, aad) = frame_context(&header, context, index);
        let tag = cipher
            .encrypt_in_place_detached(Nonce::from_slice(&nonce), &aad, bytes)
            .map_err(|_| invalid("Recovery encryption failed"))?;
        writer.write_all(bytes)?;
        writer.write_all(&tag)?;
        done += len as u64;
        progress(done);
    }
    require_eof(reader)?;
    check_cancel(cancel)?;
    writer.flush()?;
    Ok(MemberReceipt {
        bytes: done,
        sha256: digest.finalize().into(),
    })
}

/// Authenticate each frame before emitting it to PRIVATE staging only.
/// A late authentication failure must never publish a partial restore.
pub fn decrypt_to_staging(
    reader: &mut impl Read,
    writer: &mut impl Write,
    expected_size: u64,
    key: &RecoveryKey,
    context: &[u8; 32],
    cancel: &AtomicBool,
    mut progress: impl FnMut(u64),
) -> io::Result<MemberReceipt> {
    encrypted_size(expected_size)?;
    check_cancel(cancel)?;
    let mut header = [0; HEADER_SIZE];
    reader.read_exact(&mut header)?;
    if &header[..8] != MAGIC || header[40..] != expected_size.to_be_bytes() {
        return Err(invalid("Invalid recovery member header"));
    }
    let cipher = cipher(key, &header)?;
    let mut block = Zeroizing::new(vec![0; BLOCK]);
    let mut digest = Sha256::new();
    let mut done = 0;
    for index in 0..expected_size.div_ceil(BLOCK as u64).max(1) {
        check_cancel(cancel)?;
        let len = (expected_size - done).min(BLOCK as u64) as usize;
        let bytes = &mut block[..len];
        reader.read_exact(bytes)?;
        let mut tag = [0; TAG_SIZE];
        reader.read_exact(&mut tag)?;
        let (nonce, aad) = frame_context(&header, context, index);
        cipher
            .decrypt_in_place_detached(
                Nonce::from_slice(&nonce),
                &aad,
                bytes,
                Tag::from_slice(&tag),
            )
            .map_err(|_| invalid("Recovery authentication failed"))?;
        digest.update(&*bytes);
        writer.write_all(bytes)?;
        done += len as u64;
        progress(done);
    }
    require_eof(reader)?;
    check_cancel(cancel)?;
    writer.flush()?;
    Ok(MemberReceipt {
        bytes: done,
        sha256: digest.finalize().into(),
    })
}

/// Authenticate a complete member without retaining plaintext.
pub fn verify(
    reader: &mut impl Read,
    size: u64,
    key: &RecoveryKey,
    context: &[u8; 32],
    cancel: &AtomicBool,
) -> io::Result<MemberReceipt> {
    decrypt_to_staging(reader, &mut io::sink(), size, key, context, cancel, |_| {})
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn portable_key_and_multiframe_round_trip() -> io::Result<()> {
        let key = RecoveryKey::generate()?;
        let imported = RecoveryKey::import_hex(&key.export_hex())?;
        assert!(RecoveryKey::import_hex("not a key").is_err());
        let cancel = AtomicBool::new(false);
        let source = vec![0x5a; BLOCK * 2 + 7];
        let size = source.len() as u64;
        let mut encrypted = Vec::new();
        let mut progress = Vec::new();
        let receipt = encrypt(
            &mut Cursor::new(&source),
            &mut encrypted,
            size,
            &key,
            &[1; 32],
            &cancel,
            |bytes| progress.push(bytes),
        )?;
        assert_eq!(progress, vec![BLOCK as u64, 2 * BLOCK as u64, size]);
        assert_eq!(encrypted.len() as u64, encrypted_size(size)?);
        let mut output = Vec::new();
        assert_eq!(
            decrypt_to_staging(
                &mut Cursor::new(&encrypted),
                &mut output,
                size,
                &imported,
                &[1; 32],
                &cancel,
                |_| {},
            )?,
            receipt
        );
        assert_eq!(output, source);
        let mut second = Vec::new();
        encrypt(
            &mut Cursor::new(&source),
            &mut second,
            size,
            &key,
            &[1; 32],
            &cancel,
            |_| {},
        )?;
        assert_ne!(second, encrypted);
        Ok(())
    }

    #[test]
    fn wrong_key_context_tamper_truncation_and_trailing_data_fail() -> io::Result<()> {
        let key = RecoveryKey::generate()?;
        let wrong = RecoveryKey::generate()?;
        let cancel = AtomicBool::new(false);
        let context = [2; 32];
        let size = BLOCK as u64 + 9;
        let mut encrypted = Vec::new();
        encrypt(
            &mut io::repeat(7).take(size),
            &mut encrypted,
            size,
            &key,
            &context,
            &cancel,
            |_| {},
        )?;
        let check = |data: &[u8], key: &RecoveryKey, context: &[u8; 32]| {
            verify(&mut Cursor::new(data), size, key, context, &cancel)
        };
        assert!(check(&encrypted, &wrong, &context).is_err());
        assert!(check(&encrypted, &key, &[3; 32]).is_err());
        for index in [0, 8, 40, HEADER_SIZE, encrypted.len() - 1] {
            let mut damaged = encrypted.clone();
            damaged[index] ^= 1;
            assert!(check(&damaged, &key, &context).is_err());
        }
        assert!(check(&encrypted[..encrypted.len() - 1], &key, &context).is_err());
        encrypted.push(0);
        assert!(check(&encrypted, &key, &context).is_err());
        Ok(())
    }

    #[test]
    fn empty_member_has_authenticated_tag_and_cancellation_fails() -> io::Result<()> {
        let key = RecoveryKey::generate()?;
        let cancel = AtomicBool::new(false);
        let context = [4; 32];
        let mut encrypted = Vec::new();
        encrypt(
            &mut io::empty(),
            &mut encrypted,
            0,
            &key,
            &context,
            &cancel,
            |_| {},
        )?;
        assert_eq!(encrypted.len(), HEADER_SIZE + TAG_SIZE);
        assert!(verify(&mut Cursor::new(&encrypted), 0, &key, &context, &cancel).is_ok());
        encrypted[HEADER_SIZE] ^= 1;
        assert!(verify(&mut Cursor::new(&encrypted), 0, &key, &context, &cancel).is_err());
        let mut output = Vec::new();
        let size = BLOCK as u64 + 1;
        assert!(encrypt(
            &mut io::repeat(0).take(size),
            &mut output,
            size,
            &key,
            &context,
            &cancel,
            |_| cancel.store(true, Ordering::Release),
        )
        .is_err());
        assert!(output.len() < encrypted_size(size)? as usize);
        assert!(encrypted_size(MAX_MEMBER_BYTES + 1).is_err());
        Ok(())
    }
}
