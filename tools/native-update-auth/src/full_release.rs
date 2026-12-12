//! Cross-check the web inventory against separately retrieved GitHub release metadata.
//! The caller MUST obtain GitHub metadata via trusted native HTTPS, never IPC.
use super::{digest_valid, invalid, version, MAX_BYTES};
use serde::Deserialize;
use std::io;

const FORMATS: [(&str, &str); 6] = [
    ("windows-nsis", "Snapvere-Setup.exe"),
    ("windows-msi", "Snapvere-Setup.msi"),
    ("windows-portable", "Snapvere-Portable.exe"),
    ("linux-deb-amd64", "Snapvere-Linux-amd64.deb"),
    ("linux-appimage-x86_64", "Snapvere-Linux-x86_64.AppImage"),
    ("windows-nsis-upgrade", "Snapvere-Update.exe"),
];
const MSI_RETIREMENT: [u32; 3] = [1, 0, 17];
const PROVENANCE: &str = "Snapvere-build-provenance.json";
const EXTRA: [&str; 3] = [
    "SHA256SUMS.txt",
    "Snapvere-SBOM.cdx.json",
    "Snapvere-update-stable.json",
];

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct WebInventory {
    product: String,
    channel: String,
    version: String,
    release_id: u64,
    source_sha: String,
    packages: Vec<WebPackage>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct WebPackage {
    name: String,
    distribution: String,
    path: String,
    size: u64,
    sha256: String,
}

#[derive(Deserialize)]
struct GitHubRelease {
    id: u64,
    tag_name: String,
    target_commitish: String,
    draft: bool,
    prerelease: bool,
    assets: Vec<GitHubAsset>,
}

#[derive(Deserialize)]
struct GitHubAsset {
    name: String,
    size: u64,
    digest: String,
    state: String,
    browser_download_url: String,
}

#[derive(Debug)]
pub struct FullReleaseSelection {
    pub version: String,
    pub name: String,
    pub size: u64,
    pub sha256: String,
}

/// Validate every package and select exactly one distribution. This does not
/// fetch network data, establish TLS trust, stage or execute any file.
pub fn verify_full_release(
    web: &[u8],
    github: &[u8],
    distribution: &str,
    installed: &str,
) -> io::Result<FullReleaseSelection> {
    verify_full_release_status(web, github, distribution, installed)?
        .ok_or_else(|| invalid("Release is not newer than the installed version"))
}

/// Verify the complete inventory even when no newer release exists.
pub fn verify_full_release_status(
    web: &[u8],
    github: &[u8],
    distribution: &str,
    installed: &str,
) -> io::Result<Option<FullReleaseSelection>> {
    if web.is_empty() || web.len() > 8192 || github.is_empty() || github.len() > 131072 {
        return Err(invalid("Invalid full release metadata length"));
    }
    let inventory: WebInventory =
        serde_json::from_slice(web).map_err(|_| invalid("Invalid web inventory"))?;
    let release: GitHubRelease =
        serde_json::from_slice(github).map_err(|_| invalid("Invalid GitHub release"))?;
    let current = version(installed).ok_or_else(|| invalid("Invalid installed version"))?;
    let next = version(&inventory.version).ok_or_else(|| invalid("Invalid release version"))?;
    let tag = format!("v{}", inventory.version);
    let retired_msi = next >= MSI_RETIREMENT;
    let formats: Vec<_> = FORMATS
        .iter()
        .filter(|(kind, _)| !retired_msi || *kind != "windows-msi")
        .collect();
    let extra_count = EXTRA.len() + if retired_msi { 1 } else { 0 };
    if inventory.product != "snapvere-full-release-v1"
        || inventory.channel != "stable"
        || inventory.release_id == 0
        || inventory.release_id != release.id
        || inventory.source_sha.len() != 40
        || !inventory
            .source_sha
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        || inventory.source_sha != release.target_commitish
        || release.tag_name != tag
        || release.draft
        || release.prerelease
        || inventory.packages.len() != formats.len()
        || release.assets.len() != formats.len() + extra_count
    {
        return Err(invalid("Release identity or version mismatch"));
    }
    let mut seen = std::collections::BTreeSet::new();
    for asset in &release.assets {
        let known = formats.iter().any(|(_, name)| *name == asset.name)
            || EXTRA.contains(&asset.name.as_str())
            || (retired_msi && asset.name == PROVENANCE);
        if !known
            || !seen.insert(asset.name.as_str())
            || asset.state != "uploaded"
            || !(1..=MAX_BYTES).contains(&asset.size)
            || !asset
                .digest
                .strip_prefix("sha256:")
                .is_some_and(digest_valid)
            || asset.browser_download_url
                != format!(
                    "https://github.com/bren-wp/Snapvere/releases/download/{tag}/{}",
                    asset.name
                )
        {
            return Err(invalid("Unexpected GitHub release asset"));
        }
    }
    let mut seen = vec![false; formats.len()];
    let mut selected = None;
    for package in inventory.packages {
        let index = formats
            .iter()
            .position(|(kind, name)| *kind == package.distribution && *name == package.name)
            .ok_or_else(|| invalid("Unknown distribution or package"))?;
        if seen[index]
            || package.path != format!("/releases/{tag}/{}", package.name)
            || !(1_000_000..=MAX_BYTES).contains(&package.size)
            || !digest_valid(&package.sha256)
        {
            return Err(invalid("Invalid web package metadata"));
        }
        seen[index] = true;
        let official = release
            .assets
            .iter()
            .find(|asset| asset.name == package.name)
            .ok_or_else(|| invalid("Official asset missing"))?;
        if official.size != package.size || official.digest != format!("sha256:{}", package.sha256)
        {
            return Err(invalid("Web package differs from official release"));
        }
        if package.distribution == distribution {
            selected = Some(FullReleaseSelection {
                version: inventory.version.clone(),
                name: package.name,
                size: package.size,
                sha256: package.sha256,
            });
        }
    }
    let selected = selected.ok_or_else(|| invalid("No compatible full package"))?;
    Ok((next > current).then_some(selected))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn fixture() -> (Value, Value) {
        let packages: Vec<_> = FORMATS
            .iter()
            .map(|(kind, name)| {
                json!({"distribution":kind,"name":name,
                    "path":format!("/releases/v1.0.14/{name}"),
                    "size":2000000,"sha256":"a".repeat(64)})
            })
            .collect();
        let assets: Vec<_> = FORMATS
            .iter()
            .map(|(_, name)| *name)
            .chain(EXTRA)
            .map(|name| {
                json!({"name":name,"size":2000000,"digest":format!("sha256:{}", "a".repeat(64)),
                    "state":"uploaded","browser_download_url":format!("https://github.com/bren-wp/Snapvere/releases/download/v1.0.14/{name}")})
            })
            .collect();
        (
            json!({"product":"snapvere-full-release-v1","channel":"stable","version":"1.0.14",
                "release_id":123,"source_sha":"b".repeat(40),"packages":packages}),
            json!({"id":123,"tag_name":"v1.0.14","target_commitish":"b".repeat(40),
                "draft":false,"prerelease":false,"assets":assets}),
        )
    }

    fn verify(
        web: &Value,
        github: &Value,
        kind: &str,
        from: &str,
    ) -> io::Result<FullReleaseSelection> {
        verify_full_release(
            &serde_json::to_vec(web).unwrap(),
            &serde_json::to_vec(github).unwrap(),
            kind,
            from,
        )
    }

    #[test]
    fn exact_release_selects_every_format_without_a_key() {
        let (web, github) = fixture();
        for (kind, name) in FORMATS {
            let item = verify(&web, &github, kind, "1.0.13").unwrap();
            assert_eq!(item.name, name);
            assert_eq!(item.version, "1.0.14");
            assert_eq!(item.size, 2000000);
            assert_eq!(item.sha256, "a".repeat(64));
        }
        assert!(verify(&web, &github, "unknown", "1.0.13").is_err());
        assert!(verify(&web, &github, FORMATS[0].0, "1.0.14").is_err());
        assert!(verify(&web, &github, FORMATS[0].0, "1.0.15").is_err());
    }

    #[test]
    fn new_release_rejects_msi_and_requires_provenance() {
        let (mut web, mut github) = fixture();
        web["version"] = json!("1.0.17");
        github["tag_name"] = json!("v1.0.17");
        let packages = web["packages"].as_array_mut().unwrap();
        packages.retain(|p| p["distribution"] != "windows-msi");
        for package in packages {
            let name = package["name"].as_str().unwrap();
            package["path"] = json!(format!("/releases/v1.0.17/{name}"));
        }
        let assets = github["assets"].as_array_mut().unwrap();
        for asset in assets.iter_mut() {
            if asset["name"] == "Snapvere-Setup.msi" {
                asset["name"] = json!(PROVENANCE);
            }
            let name = asset["name"].as_str().unwrap();
            asset["browser_download_url"] = json!(format!(
                "https://github.com/bren-wp/Snapvere/releases/download/v1.0.17/{name}"
            ));
        }
        assert!(verify(&web, &github, "windows-nsis", "1.0.16").is_ok());
        assert!(verify(&web, &github, "windows-msi", "1.0.16").is_err());
        github["assets"]
            .as_array_mut()
            .unwrap()
            .retain(|a| a["name"] != PROVENANCE);
        assert!(verify(&web, &github, "windows-nsis", "1.0.16").is_err());
    }

    #[test]
    fn status_checks_identity_even_when_current_or_newer() {
        let (web, mut github) = fixture();
        let raw = serde_json::to_vec(&web).unwrap();
        let official = serde_json::to_vec(&github).unwrap();
        for installed in ["1.0.14", "1.0.15"] {
            assert!(
                verify_full_release_status(&raw, &official, FORMATS[3].0, installed)
                    .unwrap()
                    .is_none()
            );
        }
        let item = verify_full_release_status(&raw, &official, FORMATS[4].0, "1.0.13")
            .unwrap()
            .unwrap();
        assert_eq!(item.name, "Snapvere-Linux-x86_64.AppImage");
        github["id"] = json!(999);
        assert!(verify_full_release_status(
            &raw,
            &serde_json::to_vec(&github).unwrap(),
            FORMATS[3].0,
            "1.0.14",
        )
        .is_err());
    }

    #[test]
    fn rejects_tampering_wrong_release_and_wrong_distribution() {
        let (web, github) = fixture();
        for (field, value) in [
            ("release_id", json!(124)),
            ("source_sha", json!("c".repeat(40))),
            ("version", json!("1.0.15")),
        ] {
            let mut changed = web.clone();
            changed[field] = value;
            assert!(verify(&changed, &github, FORMATS[0].0, "1.0.13").is_err());
        }
        for (field, value) in [
            ("path", json!("/evil.exe")),
            ("size", json!(2000001)),
            ("sha256", json!("c".repeat(64))),
            ("distribution", json!("windows-msi")),
        ] {
            let mut changed = web.clone();
            changed["packages"][0][field] = value;
            assert!(verify(&changed, &github, FORMATS[0].0, "1.0.13").is_err());
        }
        for field in ["draft", "prerelease"] {
            let mut changed = github.clone();
            changed[field] = json!(true);
            assert!(verify(&web, &changed, FORMATS[0].0, "1.0.13").is_err());
        }
        let mut changed = github.clone();
        changed["assets"][0]["digest"] = json!(format!("sha256:{}", "d".repeat(64)));
        assert!(verify(&web, &changed, FORMATS[0].0, "1.0.13").is_err());
        let mut changed = web.clone();
        changed["packages"][1] = changed["packages"][0].clone();
        assert!(verify(&changed, &github, FORMATS[0].0, "1.0.13").is_err());
        let mut changed = github.clone();
        changed["assets"][1] = changed["assets"][0].clone();
        assert!(verify(&web, &changed, FORMATS[0].0, "1.0.13").is_err());
    }
}
