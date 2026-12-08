// Snapvere by Brendigo
fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        println!("cargo:rerun-if-changed=native/windows_consent.c");
        cc::Build::new()
            .file("native/windows_consent.c")
            .warnings_into_errors(true)
            .compile("snapvere_windows_consent");
        println!("cargo:rustc-link-lib=user32");
        println!("cargo:rustc-link-lib=gdi32");
        println!("cargo:rustc-link-lib=dwmapi");
        println!("cargo:rerun-if-changed=native/windows_update_origin.c");
        cc::Build::new()
            .file("native/windows_update_origin.c")
            .warnings_into_errors(true)
            .compile("snapvere_windows_update_origin");
        println!("cargo:rustc-link-lib=winhttp");
        println!("cargo:rerun-if-changed=native/windows_update_identity.c");
        cc::Build::new()
            .file("native/windows_update_identity.c")
            .warnings_into_errors(true)
            .compile("snapvere_windows_update_identity");
        println!("cargo:rustc-link-lib=advapi32");
    }
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("linux") {
        println!("cargo:rerun-if-changed=native/linux_ocr.c");
        let gio = pkg_config::Config::new()
            .cargo_metadata(false)
            .probe("gio-2.0")
            .expect("GIO development libraries required for Linux OCR integration");
        cc::Build::new()
            .file("native/linux_ocr.c")
            .includes(&gio.include_paths)
            .warnings_into_errors(true)
            .compile("snapvere_linux_ocr");
        pkg_config::Config::new()
            .probe("gio-2.0")
            .expect("GIO link metadata");
        println!("cargo:rustc-link-lib=dl");
        println!("cargo:rerun-if-changed=native/linux_update_origin.c");
        let curl = pkg_config::Config::new()
            .cargo_metadata(false)
            .atleast_version("7.85")
            .probe("libcurl")
            .expect("libcurl development libraries required for Linux update verification");
        cc::Build::new()
            .file("native/linux_update_origin.c")
            .includes(&curl.include_paths)
            .warnings_into_errors(true)
            .compile("snapvere_linux_update_origin");
        pkg_config::Config::new()
            .probe("libcurl")
            .expect("libcurl link metadata");
    }
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("linux")
        && std::env::var_os("CARGO_FEATURE_LINUX_NATIVE_MEDIA").is_some()
    {
        println!("cargo:rerun-if-changed=native/linux_mp4.c");
        println!("cargo:rerun-if-changed=native/linux_audio.c");
        println!("cargo:rerun-if-changed=native/linux_audio_identity.c");
        println!("cargo:rerun-if-changed=native/linux_media.h");
        println!("cargo:rerun-if-changed=native/linux_wayland.c");
        let library = pkg_config::Config::new()
            .cargo_metadata(false)
            .atleast_version("1.20")
            .probe("gstreamer-app-1.0")
            .expect("GStreamer development libraries required for linux-native-media");
        let pipewire = pkg_config::Config::new()
            .cargo_metadata(false)
            .probe("libpipewire-0.3")
            .expect("PipeWire development libraries required for linux-native-media");
        let video = pkg_config::Config::new()
            .cargo_metadata(false)
            .probe("gstreamer-video-1.0")
            .expect("GStreamer video development libraries");
        let gio = pkg_config::Config::new()
            .cargo_metadata(false)
            .probe("gio-unix-2.0")
            .expect("GIO Unix development libraries");
        cc::Build::new()
            .file("native/linux_mp4.c")
            .file("native/linux_audio.c")
            .file("native/linux_audio_identity.c")
            .file("native/linux_wayland.c")
            .includes(&library.include_paths)
            .includes(&pipewire.include_paths)
            .includes(&video.include_paths)
            .includes(&gio.include_paths)
            .warnings_into_errors(true)
            .compile("snapvere_linux_mp4");
        pkg_config::Config::new()
            .probe("gstreamer-app-1.0")
            .expect("GStreamer link metadata");
        pkg_config::Config::new()
            .probe("libpipewire-0.3")
            .expect("PipeWire link metadata");
        pkg_config::Config::new()
            .probe("gstreamer-video-1.0")
            .expect("GStreamer video link metadata");
        pkg_config::Config::new()
            .probe("gio-unix-2.0")
            .expect("GIO Unix link metadata");
    }
    tauri_build::build();
}
