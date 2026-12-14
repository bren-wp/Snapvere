#!/usr/bin/env python3
# Snapvere by Brendigo
"""Source-level defense-in-depth against common outbound/backdoor primitives.

This is an allowlist guard for first-party app code, not a proof that a binary
or its transitive dependencies cannot communicate or execute external code.
"""
from pathlib import Path
import json
import re

ROOT = Path(__file__).resolve().parents[1]
NATIVE = ROOT / "apps/desktop/src-tauri"
DESKTOP = ROOT / "apps/desktop/src"
SHARING = ROOT / "services/sharing"
MANIFEST = ROOT / "apps/desktop/package.json"

SUSPICIOUS_NATIVE = re.compile(
    r"\b(?:Command::new|CreateProcess(?:A|W)?|ShellExecute(?:A|W)?|"
    r"LoadLibrary(?:A|W)?|WinHttp(?:Open|SendRequest)|InternetOpen(?:A|W)?|"
    r"TcpStream|UdpSocket|reqwest|ureq|hyper::|curl::|libloading::)\b"
)
# Native C adapters must not bypass the first-party Rust process/network guard.
SUSPICIOUS_C = re.compile(
    r"\b(?:system|popen|fork|exec[lv][pe]?|posix_spawnp?|socket|connect|"
    r"curl_easy_perform|dlopen|dlsym|dlclose|g_spawn_[a-z_]+|gst_uri_get_location|"
    r"WinHttp(?:Open|Connect|OpenRequest|SendRequest|ReceiveResponse|ReadData))\s*\("
)
SUSPICIOUS_WEBVIEW = re.compile(
    r"\b(?:fetch|WebSocket|EventSource|XMLHttpRequest)\s*\(|"
    r"\bnavigator\.sendBeacon\s*\(|\b(?:importScripts|eval)\s*\("
)
CODE = [*sorted(NATIVE.rglob("*.rs")), *sorted((NATIVE / "native").rglob("*.c")),
        *sorted((NATIVE / "native").rglob("*.h")),
        *sorted(DESKTOP.rglob("*.ts")),
        *sorted(DESKTOP.rglob("*.tsx"))]
OCR = NATIVE / "native/linux_ocr.c"
OCR_LOADER_LINES = {
    'void *handle = dlopen("libtesseract.so.5", RTLD_NOW | RTLD_LOCAL);',
    'void *symbol = dlsym(handle, name); ' + chr(92),
    'if (!ok && handle != NULL) dlclose(handle);',
}
ocr_source = OCR.read_text(encoding="utf-8")
ocr_calls = [line.strip() for line in ocr_source.splitlines()
             if re.search(r"\b(?:dlopen|dlsym|dlclose)\s*\(", line)]
assert len(ocr_calls) == len(OCR_LOADER_LINES) and set(ocr_calls) == OCR_LOADER_LINES
assert re.findall(r'^\s*LOAD\((\w+), "([^"]+)"\);$', ocr_source, re.M) == [
    ('version', 'TessVersion'),
    ('create', 'TessBaseAPICreate'),
    ('destroy', 'TessBaseAPIDelete'),
    ('init', 'TessBaseAPIInit3'),
    ('variable', 'TessBaseAPISetVariable'),
    ('image', 'TessBaseAPISetImage'),
    ('recognize', 'TessBaseAPIRecognize'),
    ('text', 'TessBaseAPIGetUTF8Text'),
    ('mean_confidence', 'TessBaseAPIMeanTextConf'),
    ('free_text', 'TessDeleteText'),
    ('monitor', 'TessMonitorCreate'),
    ('free_monitor', 'TessMonitorDelete'),
    ('cancel', 'TessMonitorSetCancelFunc'),
    ('context', 'TessMonitorSetCancelThis'),
    ('deadline', 'TessMonitorSetDeadlineMSecs'),
]
assert len(re.findall(r'\bLOAD\s*\(', ocr_source)) == 16
assert '#define LOAD(field, name) do {' in ocr_source
# The Settings workspace opens only these three fixed, user-selected official
# resources in the external system browser. No renderer-supplied URL, native
# HTTP client, background request or general-purpose exception is admitted.
SETTINGS_COMMANDS = NATIVE / "src/commands.rs"
SETTINGS_URL_LINES = {
    '"website" => "https://snapvere.com/",',
    '"license" => "https://snapvere.com/license/",',
    '"download" => "https://snapvere.com/download/tauri/",',
}
settings_source = SETTINGS_COMMANDS.read_text(encoding="utf-8")
settings_resource = settings_source.split("pub fn open_settings_resource(", 1)[1].split("\n}\n", 1)[0]
assert 'require_window_label(window.label(), &["home"])?;' in settings_resource
assert 'let url = match resource.as_str() {' in settings_resource
assert '_ => return Err("Unknown settings resource".into()),' in settings_resource
assert 'app.opener().open_url(url, None::<&str>).map_err(estr)' in settings_resource
assert {line.strip() for line in settings_resource.splitlines() if re.search(r"https?://", line)} == SETTINGS_URL_LINES
assert all(settings_source.count(line) == 1 for line in SETTINGS_URL_LINES)
count = 0
for path in CODE:
    if "target" in path.parts or "node_modules" in path.parts:
        continue
    count += 1
    pattern = {
        ".rs": SUSPICIOUS_NATIVE,
        ".c": SUSPICIOUS_C,
        ".h": SUSPICIOUS_C,
    }.get(path.suffix, SUSPICIOUS_WEBVIEW)
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if line.lstrip().startswith(("//", "*", "/*")):
            continue
        # Raw external endpoints in native code are unusual for an offline
        # capture app; public site analytics is separately reviewed below.
        settings_resource_url = path == SETTINGS_COMMANDS and line.strip() in SETTINGS_URL_LINES
        linux_release_url = path == NATIVE / "native/linux_update_origin.c" and line.strip() in {
            'url = "https://update.snapvere.com/release-assets.json";',
            'url = "https://api.github.com/repos/bren-wp/Snapvere/releases/latest";',
        }
        if path.suffix in {".rs", ".c", ".h"} and re.search(r"https?://", line) and not (settings_resource_url or linux_release_url):
            raise AssertionError(
                f"Native external endpoint requires review: {path}:{number}: {line.strip()}"
            )
        # Only the reviewed update and explicit share operations may use the network.
        official_feed = (
            path == DESKTOP / "lib/updateFeed.ts"
            and line.strip() in {"const response = await fetch(UPDATE_FEED_URL, {", "const response = await fetch(url, {",
                                 "const responseFull = await fetch(FULL_RELEASE_URL, {"}
        )
        explicit_share = (
            path == DESKTOP / "lib/shareCapture.ts"
            and line.strip() in {
                'const response = await fetch(SHARE_ENDPOINT + "/" + token, {',
                'const response = await fetch(SHARE_ENDPOINT + "/recover", {',
                'const response=await fetch(SHARE_ENDPOINT + "/resume/abort", {',
            }
        )
        local_ocr = path == OCR and line.strip() in OCR_LOADER_LINES
        fixed_update_origin = path == NATIVE / "native/windows_update_origin.c" and line.strip() in {
            'session = WinHttpOpen(L"Snapvere-Update/1", WINHTTP_ACCESS_TYPE_NO_PROXY,',
            'connection = WinHttpConnect(session, L"api.github.com", INTERNET_DEFAULT_HTTPS_PORT, 0);',
            'request = WinHttpOpenRequest(connection, L"GET", L"/repos/bren-wp/Snapvere/releases/latest",',
            'if (!WinHttpSendRequest(request, L"Accept: application/vnd.github+json\\r\\nCache-Control: no-cache\\r\\n",',
            '!WinHttpReceiveResponse(request, NULL) ||',
            'if (!WinHttpReadData(request, buffer + used, capacity - used, &count)) goto done;',
        }
        linux_update_origin = path == NATIVE / "native/linux_update_origin.c" and line.strip() == "if (curl_easy_perform(handle) != CURLE_OK ||"
        # Only the native, independently admitted and hash-locked installer handoff.
        verified_installer = (
            path == NATIVE / "src/update_download.rs"
            and line.strip() in {"let status = std::process::Command::new(&path)", "std::process::Command::new(&path)"}
        )
        # Exact test-harness self-launch, never a production process primitive.
        recovery_probe = (
            path == NATIVE / "src/recovery_lock.rs"
            and line.strip() == "let result = Command::new(std::env::current_exe().unwrap())"
        )
        if recovery_probe:
            source = path.read_text(encoding="utf-8")
            boundary = "#[cfg(test)]\nmod tests {"
            assert source.count(boundary) == 1
            production, tests = source.split(boundary)
            assert not SUSPICIOUS_NATIVE.search(production)
            # Exactly two reviewed self-launches, with fixed test filters,
            # temporary roots and no caller-selected program or arguments.
            assert len(SUSPICIOUS_NATIVE.findall(tests)) == 2
            assert tests.count("Command::new(std::env::current_exe().unwrap())") == 2
            compact = re.sub(r"\s+", "", tests)
            for invocation in (
                'letresult=Command::new(std::env::current_exe().unwrap())'
                '.args(["--exact","recovery_lock::tests::exclusive_lock_survives_process_contention",'
                '"--nocapture",]).env(ROOT,root).env(BUSY,busy).output().unwrap();',
                'letresult=Command::new(std::env::current_exe().unwrap())'
                '.args(["--exact","recovery_lock::tests::process_exit_releases_lock_without_unlinking",'
                '"--nocapture",]).env(ROOT,root).output().unwrap();',
            ):
                assert compact.count(invocation) == 1
            assert 'const ROOT: &str = "SNAPVERE_TEST_RECOVERY_LOCK_ROOT";' in tests
            assert 'const ROOT: &str = "SNAPVERE_TEST_ABRUPT_RECOVERY_ROOT";' in tests
            assert 'const BUSY: &str = "SNAPVERE_TEST_RECOVERY_LOCK_BUSY";' in tests
            assert tests.count("let workspace = tempfile::tempdir().unwrap();") >= 2
            assert tests.count("let root = workspace.path();") == 2
            assert "std::process::exit(73);" in tests
            assert "assert_eq!(result.status.code(), Some(73));" in tests
        # The preference crash fixture can only spawn the current test executable
        # with a fixed test filter and a temporary database path. No production
        # command, external executable or arbitrary caller arguments are allowed.
        preference_crash_probe = (
            path == NATIVE / "src/db/recording_preferences.rs"
            and line.strip() == "let mut child = std::process::Command::new(std::env::current_exe()?);"
        )
        if preference_crash_probe:
            source = path.read_text(encoding="utf-8")
            boundary = "#[cfg(test)]\nmod tests {"
            assert source.count(boundary) == 1
            production, tests = source.split(boundary)
            assert not SUSPICIOUS_NATIVE.search(production)
            assert len(SUSPICIOUS_NATIVE.findall(tests)) == 1
            assert tests.count("std::process::Command::new(std::env::current_exe()?)") == 1
            invocation = tests.split("let mut child = std::process::Command::new(std::env::current_exe()?);", 1)[1]
            invocation = invocation.split("assert_eq!(child.status()?.code(), Some(73));", 1)
            assert len(invocation) == 2
            assert re.sub(r"\s+", "", invocation[0]) == (
                'child.args(["--exact","db::recording_preferences::tests::abrupt_exit_fixture",'
                '"--nocapture",]).env("SNAPVERE_TEST_PREFERENCES_DB",&path)'
                '.env_remove("SNAPVERE_TEST_PREFERENCES_COMMIT");'
                'ifcommit{child.env("SNAPVERE_TEST_PREFERENCES_COMMIT","1");}'
            )
            assert 'let path = dir.path().join("preferences.sqlite");' in tests
            assert "std::process::exit(73);" in tests
        if pattern.search(line) and not (official_feed or explicit_share or local_ocr or verified_installer or recovery_probe or preference_crash_probe or fixed_update_origin or linux_update_origin):
            raise AssertionError(
                f"Unreviewed network/process primitive: {path}:{number}: {line.strip()}"
            )

manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
dangerous_scripts = {
    "preinstall", "install", "postinstall", "prepare", "prepublish",
    "prepack", "postpack", "prepublishOnly",
} & set(manifest["scripts"])
assert not dangerous_scripts, f"Unreviewed install lifecycle scripts: {dangerous_scripts}"
assert not manifest.get("optionalDependencies"), "Unexpected optional native packages"

# The retained public sharing interface may not load third-party analytics or record behavior.
# This check is source-level defense-in-depth, not a proof about host access logs.
assert not (SHARING / "analytics.js").exists(), "The removed analytics module must stay deleted"
for path in (SHARING / name for name in ("index.html", "direct.html", "share.js", "share-history.js", "direct.mjs", "share.css", "direct.css")):
    if path.suffix not in {".html", ".js", ".mjs", ".css"}:
        continue
    source = path.read_text(encoding="utf-8").lower()
    for marker in ("googletagmanager", "google-analytics", "snapveretrack",
                   "gaid", "data-consent-open", "sendbeacon(",
                   "gtag(", "analytics_storage"):
        assert marker not in source, f"Sharing telemetry marker {marker} in {path}"
    assert not re.search(r"(?:xmlhttprequest|websocket|eventsource)\s*\(", source), path

assert count >= 40, f"Native/frontend scan unexpectedly covered only {count} files"
print(f"Source backdoor-pattern guard: {count} native/frontend source files checked")
origin = (NATIVE / "native/windows_update_origin.c").read_text(encoding="utf-8")
assert "WINHTTP_DISABLE_REDIRECTS" in origin and "WINHTTP_DISABLE_AUTHENTICATION" in origin
assert "WINHTTP_FLAG_SECURE" in origin and "WINHTTP_OPTION_SECURITY_FLAGS" not in origin
assert "WINHTTP_ACCESS_TYPE_NO_PROXY" in origin and "capacity != 131072" in origin
assert "WinHttpSetTimeouts" in origin and "GetTickCount64" in origin
linux_origin = (NATIVE / "native/linux_update_origin.c").read_text(encoding="utf-8")
for option in ('CURLOPT_FOLLOWLOCATION, 0L', 'CURLOPT_SSL_VERIFYPEER, 1L',
               'CURLOPT_SSL_VERIFYHOST, 2L', 'CURLOPT_PROXY, ""',
               'CURLOPT_PROTOCOLS_STR, "https"', 'CURLOPT_TIMEOUT_MS, 15000L'):
    assert option in linux_origin
assert linux_origin.count("curl_easy_perform(") == 1
assert set(re.findall(r'https://[^"]+', linux_origin)) == {
    "https://update.snapvere.com/release-assets.json",
    "https://api.github.com/repos/bren-wp/Snapvere/releases/latest",
}
feed = (DESKTOP / "lib/updateFeed.ts").read_text(encoding="utf-8")
assert 'https://update.snapvere.com/release-assets.json' in feed
assert 'https://update.snapvere.com/stable.json' in feed
assert 'https://snapvere.com/download/' in feed
assert 'credentials: "omit"' in feed and 'redirect: "error"' in feed
share = (DESKTOP / "lib/shareCapture.ts").read_text(encoding="utf-8")
assert 'https://snpv.re/api/v1/shares' in share
assert 'credentials: "omit"' in share and 'redirect: "error"' in share
print("No unreviewed process spawning or network calls; explicit sharing, update feed and fixed OCR adapter reviewed")
print("No third-party analytics or sharing interaction telemetry is permitted")

# The reviewed desktop sender imports the same direct-only protocol as the
# public viewer. Its sole network request is encrypted rendezvous JSON.
direct_sender = (DESKTOP / "lib/directShare.ts").read_text(encoding="utf-8")
direct_protocol = (ROOT / "services/sharing/direct.mjs").read_text(encoding="utf-8")
assert 'from "../../../../services/sharing/direct.mjs"' in direct_sender
assert len(re.findall(r"\bfetch\s*\(", direct_protocol)) == 1
assert 'fetch(desktop?"https://snpv.re/api/v1/direct-signal":"/api/v1/direct-signal"' in direct_protocol
assert "body:JSON.stringify(payload)" in direct_protocol
assert "credentials:\"omit\"" in direct_protocol and "redirect:\"error\"" in direct_protocol
assert "channel.send(block)" in direct_sender and "source.read(base)" in direct_sender
print("Direct media sender: fixed encrypted signaling endpoint and peer data channel reviewed")

# Test-only legacy hosted upload helpers must not re-enter desktop production.
retired = re.compile(r"\b(?:requestShareGrant|uploadCapture|uploadOrRecoverCapture|uploadResumableCapture|uploadResumableSource|ShareChunkSource|openDirectShare|open_direct_share)\b")
for path in CODE:
    if "target" in path.parts or "node_modules" in path.parts:
        continue
    assert not retired.search(path.read_text(encoding="utf-8")), f"Retired hosted upload path: {path}"
assert "body:" not in share, "Legacy desktop management must never send media bodies"
print("Retired desktop hosted upload and browser-launch paths absent")
