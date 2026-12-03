// Snapvere by Brendigo
//! Bounded streaming I/O with exact-length and digest verification.
use sha2::{Digest, Sha256};
use std::io::{Read, Write};

pub(crate) mod video;

pub(crate) fn copy_exact(
    reader: &mut impl Read,
    writer: &mut impl Write,
    expected: u64,
    digest: &str,
) -> anyhow::Result<()> {
    let mut buffer = [0_u8; 64 * 1024];
    let mut hash = Sha256::new();
    let mut remaining = expected;
    while remaining != 0 {
        let count = remaining.min(buffer.len() as u64) as usize;
        reader.read_exact(&mut buffer[..count])?;
        writer.write_all(&buffer[..count])?;
        hash.update(&buffer[..count]);
        remaining -= count as u64;
    }
    anyhow::ensure!(
        reader.read(&mut buffer[..1])? == 0,
        "Media grew during copy"
    );
    anyhow::ensure!(
        format!("{:x}", hash.finalize()) == digest,
        "Media digest changed during copy"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_stream_rejects_truncation_growth_and_tampering() {
        let bytes = vec![37_u8; 200_000];
        let digest = crate::media_journal::digest_bytes(&bytes);
        let mut output = Vec::new();
        copy_exact(
            &mut bytes.as_slice(),
            &mut output,
            bytes.len() as u64,
            &digest,
        )
        .unwrap();
        assert_eq!(output, bytes);
        assert!(copy_exact(
            &mut bytes.as_slice(),
            &mut std::io::sink(),
            200_001,
            &digest
        )
        .is_err());
        assert!(copy_exact(
            &mut bytes.as_slice(),
            &mut std::io::sink(),
            199_999,
            &digest
        )
        .is_err());
        assert!(copy_exact(
            &mut bytes.as_slice(),
            &mut std::io::sink(),
            200_000,
            &"0".repeat(64)
        )
        .is_err());
    }
}
