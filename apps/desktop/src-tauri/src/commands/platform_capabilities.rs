//! Snapvere by Brendigo — platform capabilities and installed-update eligibility.

use std::fs;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformCapabilities {
    os: &'static str,
    mp4: bool,
    microphone: bool,
    system_audio: bool,
    cursor_in_recordings: bool,
    linux_audio_picker: bool,
    installed_update_eligible: bool,
}

/// Native platform contract; a shared React UI must not promise unsupported
/// Linux recorder features while the Windows encoder remains Media Foundation.
fn platform_capabilities() -> PlatformCapabilities {
    PlatformCapabilities {
        os: if cfg!(windows) { "windows" } else { "linux" },
        mp4: cfg!(windows),
        microphone: cfg!(windows),
        system_audio: cfg!(windows),
        cursor_in_recordings: cfg!(windows),
        linux_audio_picker: cfg!(all(target_os = "linux", feature = "linux-native-media")),
        installed_update_eligible: false,
    }
}

pub(super) fn capabilities_for(app: &AppHandle) -> PlatformCapabilities {
    let mut capabilities = platform_capabilities();
    capabilities.installed_update_eligible = installed_update_eligible(app);
    capabilities
}

/// The installer includes a resource marker; standalone EXEs do not.
/// Linux AppImages are explicitly excluded even though they contain resources.
/// This is distribution classification, not authentication of an updater.
pub(super) fn installed_update_eligible(app: &AppHandle) -> bool {
    if !cfg!(any(windows, target_os = "linux")) {
        return false;
    }
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };
    #[cfg(windows)]
    if !exe
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.eq_ignore_ascii_case("snapvere.exe"))
    {
        return false;
    }
    #[cfg(target_os = "linux")]
    if std::env::var_os("APPIMAGE").is_some()
        || std::env::var_os("APPDIR").is_some()
        || !matches!(
            exe.to_str(),
            Some("/usr/bin/snapvere" | "/usr/bin/snapvere-pro")
        )
    {
        return false;
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    let _ = exe;
    let Ok(resources) = app.path().resource_dir() else {
        return false;
    };
    let marker = resources.join("update-install.marker");
    let Ok(metadata) = fs::symlink_metadata(&marker) else {
        return false;
    };
    metadata.is_file()
        && !metadata.file_type().is_symlink()
        && metadata.len() == 22
        && fs::read(marker).is_ok_and(|bytes| bytes == b"snapvere-installed-v1\n")
}

#[cfg(test)]
#[test]
fn native_capabilities_never_advertise_missing_linux_features() {
    let capabilities = platform_capabilities();
    assert_eq!(capabilities.mp4, cfg!(windows));
    assert_eq!(capabilities.microphone, cfg!(windows));
    assert_eq!(capabilities.system_audio, cfg!(windows));
    assert_eq!(capabilities.cursor_in_recordings, cfg!(windows));
    assert_eq!(
        capabilities.linux_audio_picker,
        cfg!(all(target_os = "linux", feature = "linux-native-media"))
    );
}
