//! Snapvere by Brendigo — isolated native authentication utility.
//! No network, process launch, installation or embedded production key.
//! The operator must supply an independently trusted public-key fingerprint.
use ed25519_dalek::{Signature, VerifyingKey};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{self, Read};
use std::path::Path;

mod full_release;
pub use full_release::{verify_full_release, verify_full_release_status, FullReleaseSelection};

const DOMAIN: &[u8] = b"Snapvere signed delta v1\n";
const CATALOG_DOMAIN: &[u8] = b"Snapvere signed catalog v1\n";
const DER_PREFIX: &[u8] = &[
    0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
];
const MAX_BYTES: u64 = 512 * 1024 * 1024;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Delta {
    pub target: String,
    pub from: String,
    pub to: String,
    pub base_size: u64,
    pub new_size: u64,
    pub base_sha256: String,
    pub new_sha256: String,
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Descriptor {
    pub schema: String,
    pub patch_size: u64,
    pub patch_sha256: String,
    pub delta: Delta,
}

pub fn invalid(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

fn digest_valid(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn version(value: &str) -> Option<[u32; 3]> {
    let mut parts = value.split('.');
    let mut result = [0; 3];
    for slot in &mut result {
        let p = parts.next()?;
        if p.is_empty()
            || p.len() > 6
            || (p.len() > 1 && p.starts_with('0'))
            || !p.bytes().all(|b| b.is_ascii_digit())
        {
            return None;
        }
        *slot = p.parse().ok()?;
    }
    parts.next().is_none().then_some(result)
}

pub fn read_bounded(path: &Path, limit: u64) -> io::Result<Vec<u8>> {
    let metadata = std::fs::symlink_metadata(path)?;
    if !metadata.is_file() || metadata.len() == 0 || metadata.len() > limit {
        return Err(invalid("Expected a bounded regular file"));
    }
    let file = File::open(path)?;
    if !file.metadata()?.is_file() {
        return Err(invalid("Input must be a regular file"));
    }
    let mut data = Vec::new();
    file.take(limit + 1).read_to_end(&mut data)?;
    if data.is_empty() || data.len() as u64 > limit {
        return Err(invalid("Input exceeds size limit"));
    }
    Ok(data)
}

fn verify_signed_bytes(
    domain: &[u8],
    raw: &[u8],
    signature: &[u8],
    der: &[u8],
    fingerprint: &str,
) -> io::Result<()> {
    if raw.is_empty() || raw.len() > 8192 || der.len() != 44 || !der.starts_with(DER_PREFIX) {
        return Err(invalid("Invalid signed metadata or public key"));
    }
    if !digest_valid(fingerprint) || format!("{:x}", Sha256::digest(der)) != fingerprint {
        return Err(invalid("Untrusted update key"));
    }
    let key_bytes: [u8; 32] = der[DER_PREFIX.len()..]
        .try_into()
        .map_err(|_| invalid("Invalid key length"))?;
    let key = VerifyingKey::from_bytes(&key_bytes).map_err(|_| invalid("Invalid Ed25519 key"))?;
    let signature = Signature::from_slice(signature).map_err(|_| invalid("Invalid signature"))?;
    let mut message = Vec::with_capacity(domain.len() + raw.len());
    message.extend_from_slice(domain);
    message.extend_from_slice(raw);
    key.verify_strict(&message, &signature)
        .map_err(|_| invalid("Signature verification failed"))?;
    Ok(())
}

pub fn authenticate(
    raw: &[u8],
    signature: &[u8],
    der: &[u8],
    fingerprint: &str,
    target: &str,
    from: &str,
    to: &str,
) -> io::Result<Descriptor> {
    verify_signed_bytes(DOMAIN, raw, signature, der, fingerprint)?;
    let descriptor: Descriptor =
        serde_json::from_slice(raw).map_err(|_| invalid("Invalid signed descriptor"))?;
    let d = &descriptor.delta;
    let valid_versions = matches!((version(from), version(to)), (Some(a), Some(b)) if a < b);
    if descriptor.schema != "snapvere-signed-delta-v1"
        || !["windows-free", "windows-pro", "linux-free", "linux-pro"].contains(&target)
        || d.target != target
        || d.from != from
        || d.to != to
        || !valid_versions
        || !(1..=MAX_BYTES).contains(&d.base_size)
        || !(1..=MAX_BYTES).contains(&d.new_size)
        || !(1..d.new_size).contains(&descriptor.patch_size)
        || !digest_valid(&descriptor.patch_sha256)
        || !digest_valid(&d.base_sha256)
        || !digest_valid(&d.new_sha256)
    {
        return Err(invalid("Signed update identity or size mismatch"));
    }
    Ok(descriptor)
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CatalogPackage {
    pub name: String,
    pub size: u64,
    pub sha256: String,
    pub from: String,
    pub kind: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Catalog {
    product: String,
    channel: String,
    version: String,
    notes: Option<String>,
    download_url: Option<String>,
    packages: Vec<CatalogPackage>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    signed: String,
    signature: String,
}

#[derive(Debug)]
pub struct CatalogSelection {
    pub version: String,
    pub package: CatalogPackage,
}

const PACKAGE_NAMES: [&str; 4] = [
    "Snapvere-Update.exe",
    "Snapvere-Pro-Update.exe",
    "Snapvere-Linux-Update.svpatch",
    "Snapvere-Pro-Linux-Update.svpatch",
];

fn decode_signature(value: &str) -> io::Result<[u8; 64]> {
    if value.len() != 128
        || !value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return Err(invalid("Invalid catalog signature encoding"));
    }
    let mut bytes = [0; 64];
    for (index, slot) in bytes.iter_mut().enumerate() {
        *slot = u8::from_str_radix(&value[index * 2..index * 2 + 2], 16)
            .map_err(|_| invalid("Invalid catalog signature encoding"))?;
    }
    Ok(bytes)
}

/// Admit exactly one compatible package from the signed catalog.
/// The DER pin must come from an independent trusted configuration, not the
/// catalog, the renderer, or the same server response. No installation occurs.
pub fn authenticate_catalog(
    envelope: &[u8],
    der: &[u8],
    fingerprint: &str,
    target: &str,
    installed: &str,
) -> io::Result<CatalogSelection> {
    if envelope.is_empty() || envelope.len() > 8192 {
        return Err(invalid("Invalid catalog envelope size"));
    }
    let envelope: Envelope =
        serde_json::from_slice(envelope).map_err(|_| invalid("Invalid signed catalog envelope"))?;
    let signature = decode_signature(&envelope.signature)?;
    verify_signed_bytes(
        CATALOG_DOMAIN,
        envelope.signed.as_bytes(),
        &signature,
        der,
        fingerprint,
    )?;
    let catalog: Catalog = serde_json::from_str(&envelope.signed)
        .map_err(|_| invalid("Invalid signed catalog payload"))?;
    let expected = match target {
        "windows-free" => PACKAGE_NAMES[0],
        "windows-pro" => PACKAGE_NAMES[1],
        "linux-free" => PACKAGE_NAMES[2],
        "linux-pro" => PACKAGE_NAMES[3],
        _ => return Err(invalid("Unsupported update target")),
    };
    let next = version(&catalog.version).ok_or_else(|| invalid("Invalid catalog version"))?;
    let current = version(installed).ok_or_else(|| invalid("Invalid installed version"))?;
    let installer = catalog.product == "snapvere-installed-upgrade-v1";
    if (!installer && catalog.product != "snapvere-installed-delta-v1")
        || (installer && (target != "windows-free" || catalog.packages.len() != 1))
        || catalog.channel != "stable"
        || next <= current
        || catalog.packages.len() > PACKAGE_NAMES.len()
        || catalog
            .notes
            .as_ref()
            .is_some_and(|notes| notes.chars().count() > 800)
        || catalog
            .download_url
            .as_deref()
            .is_some_and(|url| url != "https://snapvere.com/download/tauri/")
    {
        return Err(invalid("Invalid catalog identity or version"));
    }
    let mut seen = [false; 4];
    let mut selected = None;
    for package in catalog.packages {
        let index = PACKAGE_NAMES
            .iter()
            .position(|name| *name == package.name)
            .ok_or_else(|| invalid("Unexpected update package"))?;
        let from = version(&package.from).ok_or_else(|| invalid("Invalid package base version"))?;
        if seen[index]
            || package.kind != if installer { "installer" } else { "delta" }
            || (installer && package.name != PACKAGE_NAMES[0])
            || !(1..=MAX_BYTES).contains(&package.size)
            || !digest_valid(&package.sha256)
            || from >= next
        {
            return Err(invalid("Invalid or duplicate update package"));
        }
        seen[index] = true;
        if package.name == expected
            && (if installer {
                from <= current
            } else {
                from == current
            })
        {
            selected = Some(package);
        }
    }
    Ok(CatalogSelection {
        version: catalog.version,
        package: selected.ok_or_else(|| invalid("No compatible signed package"))?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    #[test]
    fn catalog_signature_pin_and_package_identity() {
        let key = SigningKey::from_bytes(&[13; 32]);
        let mut der = DER_PREFIX.to_vec();
        der.extend_from_slice(key.verifying_key().as_bytes());
        let fingerprint = format!("{:x}", Sha256::digest(&der));
        let package = serde_json::json!({
            "name": "Snapvere-Pro-Update.exe",
            "kind": "delta",
            "from": "1.0.0",
            "size": 32768,
            "sha256": "a".repeat(64)
        });
        let mut catalog = serde_json::json!({
            "product": "snapvere-installed-delta-v1",
            "channel": "stable",
            "version": "1.0.1",
            "notes": "Test only",
            "packages": [package.clone()]
        });
        let signed = |value: &serde_json::Value| {
            let raw = serde_json::to_string(value).unwrap();
            let mut message = CATALOG_DOMAIN.to_vec();
            message.extend_from_slice(raw.as_bytes());
            let signature = key.sign(&message).to_bytes();
            use std::fmt::Write as _;
            let mut hex = String::with_capacity(128);
            for byte in signature {
                write!(&mut hex, "{byte:02x}").unwrap();
            }
            serde_json::to_vec(&serde_json::json!({"signed": raw, "signature": hex})).unwrap()
        };
        let check = |raw: &[u8], pin: &str, target: &str, installed: &str| {
            authenticate_catalog(raw, &der, pin, target, installed)
        };
        let raw = signed(&catalog);
        let admitted = check(&raw, &fingerprint, "windows-pro", "1.0.0").unwrap();
        assert_eq!(admitted.version, "1.0.1");
        assert_eq!(admitted.package.sha256, "a".repeat(64));
        assert!(check(&raw, &fingerprint, "windows-free", "1.0.0").is_err());
        assert!(check(&raw, &fingerprint, "windows-pro", "1.0.1").is_err());
        assert!(check(&raw, &fingerprint, "windows-pro", "0.9.9").is_err());
        assert!(check(&raw, &"0".repeat(64), "windows-pro", "1.0.0").is_err());
        assert!(check(
            &serde_json::to_vec(&catalog).unwrap(),
            &fingerprint,
            "windows-pro",
            "1.0.0"
        )
        .is_err());
        let mut tampered: serde_json::Value = serde_json::from_slice(&raw).unwrap();
        let altered = tampered["signed"]
            .as_str()
            .unwrap()
            .replace("32768", "32769");
        tampered["signed"] = altered.into();
        assert!(check(
            &serde_json::to_vec(&tampered).unwrap(),
            &fingerprint,
            "windows-pro",
            "1.0.0"
        )
        .is_err());
        catalog["packages"] = serde_json::json!([package.clone(), package]);
        assert!(check(&signed(&catalog), &fingerprint, "windows-pro", "1.0.0").is_err());
        catalog["packages"] = serde_json::json!([]);
        assert!(check(&signed(&catalog), &fingerprint, "windows-pro", "1.0.0").is_err());
        catalog["product"] = "snapvere-installed-upgrade-v1".into();
        catalog["version"] = "1.0.10".into();
        catalog["packages"] = serde_json::json!([{
            "name": "Snapvere-Update.exe", "kind": "installer",
            "from": "1.0.2", "size": 32768, "sha256": "a".repeat(64)
        }]);
        let raw = signed(&catalog);
        for installed in ["1.0.2", "1.0.9"] {
            let item = check(&raw, &fingerprint, "windows-free", installed).unwrap();
            assert_eq!(item.package.kind, "installer");
        }
        for installed in ["1.0.1", "1.0.10", "1.0.11"] {
            assert!(check(&raw, &fingerprint, "windows-free", installed).is_err());
        }
        assert!(check(&raw, &fingerprint, "linux-free", "1.0.9").is_err());
        catalog["product"] = "snapvere-installed-delta-v1".into();
        assert!(check(&signed(&catalog), &fingerprint, "windows-free", "1.0.9").is_err());
    }

    #[test]
    fn exact_signature_and_identity() {
        let key = SigningKey::from_bytes(&[7; 32]);
        let mut der = DER_PREFIX.to_vec();
        der.extend_from_slice(key.verifying_key().as_bytes());
        let fingerprint = format!("{:x}", Sha256::digest(&der));
        let raw = serde_json::to_vec(&serde_json::json!({
            "schema": "snapvere-signed-delta-v1",
            "patch_size": 1024,
            "patch_sha256": "a".repeat(64),
            "delta": {
                "target": "windows-pro", "from": "0.2.38", "to": "0.2.39",
                "base_size": 65536, "new_size": 65536,
                "base_sha256": "b".repeat(64), "new_sha256": "c".repeat(64)
            }
        }))
        .unwrap();
        let mut msg = DOMAIN.to_vec();
        msg.extend_from_slice(&raw);
        let sig = key.sign(&msg).to_bytes();
        let check = |data: &[u8], signature: &[u8], pin: &str, target: &str, from: &str| {
            authenticate(data, signature, &der, pin, target, from, "0.2.39")
        };
        assert_eq!(
            check(&raw, &sig, &fingerprint, "windows-pro", "0.2.38")
                .unwrap()
                .patch_sha256,
            "a".repeat(64)
        );
        let mut altered = raw.clone();
        altered.push(b' ');
        assert!(check(&altered, &sig, &fingerprint, "windows-pro", "0.2.38").is_err());
        assert!(check(&raw, &[0; 64], &fingerprint, "windows-pro", "0.2.38").is_err());
        assert!(check(&raw, &sig, &"0".repeat(64), "windows-pro", "0.2.38").is_err());
        assert!(check(&raw, &sig, &fingerprint, "linux-pro", "0.2.38").is_err());
        assert!(check(&raw, &sig, &fingerprint, "windows-pro", "0.2.37").is_err());
    }
}
