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
SITE = ROOT / "site"
MANIFEST = ROOT / "apps/desktop/package.json"

SUSPICIOUS_NATIVE = re.compile(
    r"\b(?:Command::new|CreateProcess(?:A|W)?|ShellExecute(?:A|W)?|"
    r"LoadLibrary(?:A|W)?|WinHttp(?:Open|SendRequest)|InternetOpen(?:A|W)?|"
    r"TcpStream|UdpSocket|reqwest|ureq|hyper::|curl::|libloading::)\b"
)
# Native C adapters must not bypass the first-party Rust process/network guard.
SUSPICIOUS_C = re.compile(
    r"\b(?:system|popen|fork|exec[lv][pe]?|posix_spawnp?|socket|connect|"
    r"curl_easy_perform|dlopen|dlsym|dlclose|g_spawn_[a-z_]+|gst_uri_get_location)\s*\("
)
SUSPICIOUS_WEBVIEW = re.compile(
    r"\b(?:fetch|WebSocket|EventSource|XMLHttpRequest)\s*\(|"
    r"\bnavigator\.sendBeacon\s*\(|\b(?:importScripts|eval)\s*\("
)
CODE = [*sorted(NATIVE.rglob("*.rs")), *sorted((NATIVE / "native").rglob("*.c")),
        *sorted((NATIVE / "native").rglob("*.h")),
        *sorted(DESKTOP.rglob("*.ts")),
        *sorted(DESKTOP.rglob("*.tsx"))]
# Fixed optional dynamic-library exceptions include the local OS credential
# provider. Its loader and symbol list are fixed, not renderer input. Keep
# process/network primitives prohibited even in this adapter.
KEYRING = NATIVE / "native/linux_cloud_keyring.c"
KEYRING_SYMBOLS = [
    ('schema_new', 'secret_schema_new'),
    ('schema_unref', 'secret_schema_unref'),
    ('store', 'secret_password_store_sync'),
    ('lookup', 'secret_password_lookup_nonpageable_sync'),
    ('clear', 'secret_password_clear_sync'),
    ('password_free', 'secret_password_free'),
    ('service_get', 'secret_service_get_sync'),
]
KEYRING_LOADER_LINES = {
    'void *handle = dlopen("libsecret-1.so.0", RTLD_NOW | RTLD_LOCAL);',
    'void *symbol = dlsym(handle, name); ' + chr(92),
    'if (!ok && handle != NULL) dlclose(handle);',
}
keyring_source = KEYRING.read_text(encoding="utf-8")
keyring_calls = [
    line.strip() for line in keyring_source.splitlines()
    if re.search(r"\b(?:dlopen|dlsym|dlclose)\s*\(", line)
]
assert len(keyring_calls) == len(KEYRING_LOADER_LINES)
assert set(keyring_calls) == KEYRING_LOADER_LINES, "Unreviewed credential provider loader"
assert re.findall(r'^\s*LOAD\((\w+), "([^"]+)"\);$', keyring_source, re.M) == KEYRING_SYMBOLS
assert len(re.findall(r'\bLOAD\s*\(', keyring_source)) == len(KEYRING_SYMBOLS) + 1
assert '#define LOAD(field, name) do {' in keyring_source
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
    ('free_text', 'TessDeleteText'),
    ('monitor', 'TessMonitorCreate'),
    ('free_monitor', 'TessMonitorDelete'),
    ('cancel', 'TessMonitorSetCancelFunc'),
    ('context', 'TessMonitorSetCancelThis'),
    ('deadline', 'TessMonitorSetDeadlineMSecs'),
]
assert len(re.findall(r'\bLOAD\s*\(', ocr_source)) == 15
assert '#define LOAD(field, name) do {' in ocr_source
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
        if path.suffix in {".rs", ".c", ".h"} and re.search(r"https?://", line):
            raise AssertionError(
                f"Native external endpoint requires review: {path}:{number}: {line.strip()}"
            )
        # Only the reviewed update and explicit share operations may use the network.
        official_feed = (
            path == DESKTOP / "lib/updateFeed.ts"
            and line.strip() in {"const response = await fetch(UPDATE_FEED_URL, {", "const response = await fetch(url, {"}
        )
        explicit_share = (
            path == DESKTOP / "lib/shareCapture.ts"
            and line.strip() in {
                'const response = await fetch(SHARE_ENDPOINT + "/" + token, {',
                'const response = await fetch(SHARE_ENDPOINT + "/recover", {',
                'const response=await fetch(SHARE_ENDPOINT + "/resume/abort", {',
            }
        )
        local_keyring = path == KEYRING and line.strip() in KEYRING_LOADER_LINES
        local_ocr = path == OCR and line.strip() in OCR_LOADER_LINES
        if pattern.search(line) and not (official_feed or explicit_share or local_keyring or local_ocr):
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

# The public website may not load third-party analytics or record behavior.
# This check is source-level defense-in-depth, not a proof about host access logs.
assert not (SITE / "analytics.js").exists(), "The removed analytics module must stay deleted"
for path in SITE.rglob("*"):
    if path.suffix not in {".html", ".js", ".css"}:
        continue
    source = path.read_text(encoding="utf-8").lower()
    for marker in ("googletagmanager", "google-analytics", "snapveretrack",
                   "gaid", "data-consent-open", "sendbeacon(",
                   "gtag(", "analytics_storage"):
        assert marker not in source, f"Website telemetry marker {marker} in {path}"
    assert not re.search(r"(?:xmlhttprequest|websocket|eventsource)\s*\(", source), path

assert count >= 40, f"Native/frontend scan unexpectedly covered only {count} files"
print(f"Source backdoor-pattern guard: {count} native/frontend source files checked")
feed = (DESKTOP / "lib/updateFeed.ts").read_text(encoding="utf-8")
assert 'https://update.snapvere.com/stable.json' in feed
assert 'https://snapvere.com/download/' in feed
assert 'credentials: "omit"' in feed and 'redirect: "error"' in feed
share = (DESKTOP / "lib/shareCapture.ts").read_text(encoding="utf-8")
assert 'https://snpv.re/api/v1/shares' in share
assert 'credentials: "omit"' in share and 'redirect: "error"' in share
print("No unreviewed process spawning or network calls; explicit sharing, update feed and fixed OS credential provider reviewed")
print("No third-party analytics or website interaction telemetry is permitted")

# The reviewed desktop sender imports the same direct-only protocol as the
# public viewer. Its sole network request is encrypted rendezvous JSON.
direct_sender = (DESKTOP / "lib/directShare.ts").read_text(encoding="utf-8")
direct_protocol = (ROOT / "snpv.re/direct.mjs").read_text(encoding="utf-8")
assert 'from "../../../../snpv.re/direct.mjs"' in direct_sender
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
, ocr_source, re.M) == [
    ('version', 'TessVersion'),
    ('create', 'TessBaseAPICreate'),
    ('destroy', 'TessBaseAPIDelete'),
    ('init', 'TessBaseAPIInit3'),
    ('variable', 'TessBaseAPISetVariable'),
    ('image', 'TessBaseAPISetImage'),
    ('recognize', 'TessBaseAPIRecognize'),
    ('text', 'TessBaseAPIGetUTF8Text'),
    ('free_text', 'TessDeleteText'),
    ('monitor', 'TessMonitorCreate'),
    ('free_monitor', 'TessMonitorDelete'),
    ('cancel', 'TessMonitorSetCancelFunc'),
    ('context', 'TessMonitorSetCancelThis'),
    ('deadline', 'TessMonitorSetDeadlineMSecs'),
]
assert len(re.findall(r'\bLOAD\s*\(', ocr_source)) == 15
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
        if path.suffix in {".rs", ".c", ".h"} and re.search(r"https?://", line):
            raise AssertionError(
                f"Native external endpoint requires review: {path}:{number}: {line.strip()}"
            )
        # Only the reviewed update and explicit share operations may use the network.
        official_feed = (
            path == DESKTOP / "lib/updateFeed.ts"
            and line.strip() in {"const response = await fetch(UPDATE_FEED_URL, {", "const response = await fetch(url, {"}
        )
        explicit_share = (
            path == DESKTOP / "lib/shareCapture.ts"
            and line.strip() in {
                'const response = await fetch(SHARE_ENDPOINT + "/" + token, {',
                'const response = await fetch(SHARE_ENDPOINT + "/recover", {',
                'const response=await fetch(SHARE_ENDPOINT + "/resume/abort", {',
            }
        )
        local_keyring = path == KEYRING and line.strip() in KEYRING_LOADER_LINES
        if pattern.search(line) and not (official_feed or explicit_share or local_keyring):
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

# The public website may not load third-party analytics or record behavior.
# This check is source-level defense-in-depth, not a proof about host access logs.
assert not (SITE / "analytics.js").exists(), "The removed analytics module must stay deleted"
for path in SITE.rglob("*"):
    if path.suffix not in {".html", ".js", ".css"}:
        continue
    source = path.read_text(encoding="utf-8").lower()
    for marker in ("googletagmanager", "google-analytics", "snapveretrack",
                   "gaid", "data-consent-open", "sendbeacon(",
                   "gtag(", "analytics_storage"):
        assert marker not in source, f"Website telemetry marker {marker} in {path}"
    assert not re.search(r"(?:xmlhttprequest|websocket|eventsource)\s*\(", source), path

assert count >= 40, f"Native/frontend scan unexpectedly covered only {count} files"
print(f"Source backdoor-pattern guard: {count} native/frontend source files checked")
feed = (DESKTOP / "lib/updateFeed.ts").read_text(encoding="utf-8")
assert 'https://update.snapvere.com/stable.json' in feed
assert 'https://snapvere.com/download/' in feed
assert 'credentials: "omit"' in feed and 'redirect: "error"' in feed
share = (DESKTOP / "lib/shareCapture.ts").read_text(encoding="utf-8")
assert 'https://snpv.re/api/v1/shares' in share
assert 'credentials: "omit"' in share and 'redirect: "error"' in share
print("No unreviewed process spawning or network calls; explicit sharing, update feed and fixed OS credential provider reviewed")
print("No third-party analytics or website interaction telemetry is permitted")

# The reviewed desktop sender imports the same direct-only protocol as the
# public viewer. Its sole network request is encrypted rendezvous JSON.
direct_sender = (DESKTOP / "lib/directShare.ts").read_text(encoding="utf-8")
direct_protocol = (ROOT / "snpv.re/direct.mjs").read_text(encoding="utf-8")
assert 'from "../../../../snpv.re/direct.mjs"' in direct_sender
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
