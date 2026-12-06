#!/usr/bin/env python3
# Snapvere by Brendigo
"""Capture REAL React UI renders for README (with a stubbed IPC preview bridge)."""
from pathlib import Path
from base64 import b64encode
import json
import os
import subprocess
import tempfile
from shutil import copyfile
from playwright.sync_api import sync_playwright
from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = Path(os.environ["SNAPVERE_PREVIEW_OUTPUT"]).resolve() if "SNAPVERE_PREVIEW_OUTPUT" in os.environ else ROOT / "docs" / "screenshots"
# CI always supplies an isolated path. Never inventory a previous run or tracked preview.
if "SNAPVERE_PREVIEW_OUTPUT" in os.environ and OUTPUT.exists():
    raise RuntimeError(f"Preview output must be a new directory: {OUTPUT}")
OUTPUT.mkdir(parents=True, exist_ok=True)

TAURI_PREVIEW = r"""
(() => {
  // Screenshot fixtures never contact production update.snapvere.com.
  // The explicit ?previewUpdate=1 page exercises the update-available UI.
  const realFetch = window.fetch.bind(window);
  window.fetch = (resource, options) => {
    if (resource === "https://update.snapvere.com/stable.json") {
      window.__SNAPVERE_TEST_UPDATE_REQUESTS = (window.__SNAPVERE_TEST_UPDATE_REQUESTS || 0) + 1;
      const scenario = new URL(window.location.href).searchParams.has("previewUpdate");
      const catalog = scenario ? __SIGNED_UPDATE_CATALOG__ : {
        product: "snapvere-installed-delta-v1", version: "0.0.0", channel: "stable", packages: []
      };
      return Promise.resolve(new Response(JSON.stringify(catalog), { status: 200, headers: { "content-type": "application/json" } }));
    }
    return realFetch(resource, options);
  };
  let nextCallback = 1;
  const callbacks = new Map();
  const eventCallbacks = new Map();
  // In-memory native contract fixtures. These exercise React event handling,
  // not native database durability; Rust integration tests cover that separately.
  let smartCollections = [];
  let importedCollections = false;
  let nameTemplate = "Snapvere_{seq}";
  let manualCollections = [];
  const manualMembers = new Map();
  async function previewRgbaPacket() {
    const img = new Image();
    img.src = window.__SNAPVERE_PREVIEW_FRAME_URL;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const packet = new Uint8Array(8 + rgba.length);
    const hdr = new DataView(packet.buffer);
    hdr.setUint32(0, canvas.width, true);
    hdr.setUint32(4, canvas.height, true);
    packet.set(rgba, 8);
    return packet.buffer;
  }
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "home" }, windows: [{ label: "home" }] },
    convertFileSrc(path) {
      if (String(path).endsWith("parity-broken-thumb.png")) return "data:image/png;base64,broken";
      return window.__SNAPVERE_EDITOR_IMAGE || __EDITOR_IMAGE_FIXTURE__;
    },
    transformCallback(cb) { const id = nextCallback++; callbacks.set(id, cb); return id; },
    unregisterCallback(id) { callbacks.delete(id); },
    previewListenerReady() { return eventCallbacks.has("snapvere:capture"); },
    previewEmitNative(event, payload) {
      const callback = callbacks.get(eventCallbacks.get(event));
      if (!callback) throw new Error("Missing native event listener: " + event);
      callback({ event, id: 1, payload });
    },
    previewEmitCapture(payload) {
      const callback = callbacks.get(eventCallbacks.get("snapvere:capture"));
      if (!callback) throw new Error("Native screenshot event listener not registered");
      window.__SNAPVERE_TEST_CAPTURE_TOKEN = payload.token;
      callback({ event: "snapvere:capture", id: 1, payload });
    },
    async invoke(command, args) {
      // Preview-only sidecar fixture; native file tests prove publication.
      if (command === "export_editor_project") {
        window.__SNAPVERE_TEST_PORTABLE_PROJECT = args.payload;
        return true;
      }
      if (command === "import_editor_project") {
        return window.__SNAPVERE_TEST_PORTABLE_PROJECT ?? null;
      }
      // Preview-only IPC contract fixture; native SQLite tests prove persistence.
      if (command === "store_editor_project" || command === "load_editor_project") {
        if (!/^[a-f0-9]{64}$/.test(args.source)) throw new Error("Invalid project fixture");
        const key = "snapvere-preview-native-project." + args.source + "." + args.recovery;
        if (command === "load_editor_project") return localStorage.getItem(key + (args.previous ? ".previous" : ""));
        const prior = localStorage.getItem(key);
        if (prior !== null && prior !== args.payload) localStorage.setItem(key + ".previous", prior);
        localStorage.setItem(key, args.payload);
        return null;
      }
      if (command === "plugin:event|listen") {
        eventCallbacks.set(args.event, args.handler);
        return 1;
      }
      // Native capabilities were introduced with the Linux preview. The UI
      // must be tested against a realistic Windows contract rather than a
      // missing command that silently disables the Windows-only update feed.
      if (command === "restore_latest_quarantined_capture") {
        window.__SNAPVERE_TEST_RESTORE_ATTEMPTS = (window.__SNAPVERE_TEST_RESTORE_ATTEMPTS || 0) + 1;
        return true;
      }
      if (command === "cloud_session_vault_available") return !new URL(window.location.href).searchParams.has("previewLinux");
      if (command === "revoke_cloud_copy_authority") return null;
      if (command === "get_platform_capabilities") {
        const linux = new URL(window.location.href).searchParams.has("previewLinux");
        return {
          os: linux ? "linux" : "windows",
          mp4: !linux,
          microphone: !linux,
          systemAudio: !linux,
          cursorInRecordings: !linux,
          installedUpdateEligible: !new URL(window.location.href).searchParams.has("previewPortable")
        };
      }
      if (command === "get_app_language") return "en";
      if (command === "take_settings_request") return false;
      if (command === "get_startup_preference") return window.__SNAPVERE_TEST_STARTUP ?? false;
      if (command === "set_startup_preference") { window.__SNAPVERE_TEST_STARTUP = args.enabled; return null; }
      if (command === "open_settings_resource") return null;
      if (command === "get_capture_recording_settings") return window.__SNAPVERE_TEST_EMBEDDED_SETTINGS || {};
      if (command === "set_capture_recording_setting") {
        const settings = window.__SNAPVERE_TEST_EMBEDDED_SETTINGS || {};
        settings[args.key] = args.value;
        window.__SNAPVERE_TEST_EMBEDDED_SETTINGS = settings;
        return null;
      }
      if (command === "choose_capture_destination") return null;
      if (command === "get_recording_profiles") return {
        current: window.__SNAPVERE_TEST_PROFILE_CURRENT || {},
        slots: window.__SNAPVERE_TEST_PROFILE_SLOTS || []
      };
      if (command === "save_recording_profile_slot") {
        const slots = window.__SNAPVERE_TEST_PROFILE_SLOTS || Array(6).fill(null);
        slots[args.index] = args.profile;
        window.__SNAPVERE_TEST_PROFILE_SLOTS = slots;
        return slots;
      }
      if (command === "rename_recording_profile_slot") {
        const slots = window.__SNAPVERE_TEST_PROFILE_SLOTS;
        if (!slots || !slots[args.index]) throw new Error("Missing profile");
        slots[args.index] = {...slots[args.index], name: args.name};
        return slots;
      }
      if (command === "duplicate_recording_profile_slot") {
        const slots = window.__SNAPVERE_TEST_PROFILE_SLOTS;
        const destination = slots.findIndex((slot, index) => index < 6 && slot == null);
        if (!slots[args.index] || destination < 0) throw new Error("Missing or full profile slots");
        slots[destination] = {...slots[args.index]};
        return slots;
      }
      if (command === "apply_recording_profile") {
        window.__SNAPVERE_TEST_PROFILE_CURRENT = args.profile;
        return null;
      }
      if (command === "get_screenshot_cursor") return new URL(window.location.href).searchParams.has("previewLinux") ? null : (window.__SNAPVERE_TEST_SCREENSHOT_CURSOR ?? false);
      if (command === "set_screenshot_cursor") {
        if (window.__SNAPVERE_TEST_CURSOR_ERROR) throw new Error("Cursor preference fixture unavailable");
        window.__SNAPVERE_TEST_SCREENSHOT_CURSOR = args.enabled;
        return null;
      }
      if (command === "get_capture_destination") {
        if (window.__SNAPVERE_TEST_DESTINATION_ERROR) throw new Error("Destination fixture unavailable");
        return window.__SNAPVERE_TEST_DESTINATION ?? "/preview/Pictures/Snapvere";
      }
      if (command === "load_smart_collections") {
        if (!importedCollections) {
          smartCollections = structuredClone(args.legacy);
          importedCollections = true;
        }
        return structuredClone(smartCollections);
      }
      if (command === "save_smart_collection") {
        if (smartCollections.some(item => item.name === args.collection.name)) {
          throw new Error("Duplicate collection");
        }
        smartCollections.push(structuredClone(args.collection));
        return structuredClone(smartCollections);
      }
      if (command === "remove_smart_collection") {
        smartCollections = smartCollections.filter(item => item.name !== args.name);
        return structuredClone(smartCollections);
      }
      if (command === "list_manual_collections") {
        return manualCollections.map(item => ({ ...item, count: manualMembers.get(item.id).size }));
      }
      if (command === "create_manual_collection") {
        const entry = { id: crypto.randomUUID(), name: args.name, count: 0 };
        manualCollections.push(entry);
        manualMembers.set(entry.id, new Set());
        return entry;
      }
      if (command === "remove_manual_collection") {
        manualCollections = manualCollections.filter(item => item.id !== args.id);
        manualMembers.delete(args.id);
        return null;
      }
      if (command === "change_manual_collection_members") {
        const members = manualMembers.get(args.id);
        if (!members) throw new Error("Missing collection fixture");
        for (const id of args.ids) {
          if (args.add) members.add(id); else members.delete(id);
        }
        window.__SNAPVERE_TEST_MANUAL_MEMBERS = [...members];
        return null;
      }
      if (command === "get_media_name_template") return nameTemplate;
      if (command === "set_media_name_template") {
        nameTemplate = args.template;
        return null;
      }
      if (command === "drag_gallery_media") {
        (window.__SNAPVERE_TEST_NATIVE_DRAGS ||= []).push([...args.ids]);
        return null;
      }
      if (command === "list_move_recovery") return [];
      if (command === "index_media_library") {
        const history = window.__SNAPVERE_TEST_INDEX_PAGES ||= [];
        history.push(args?.cursor ?? null);
        if (!args?.cursor) return {total:2, processed:1, observed:1, visual:1, unavailable:0, visualUnavailable:0,
          candidateGroups:null, candidateFiles:null, next:{afterId:"parity-image", revision:"fixture", scanId:"fixture-scan"}};
        if (args.cursor.afterId !== "parity-image" || args.cursor.revision !== "fixture" || args.cursor.scanId !== "fixture-scan") throw new Error("Invalid index fixture cursor");
        return {total:2, processed:2, observed:0, visual:0, unavailable:1, visualUnavailable:0,
          candidateGroups:0, candidateFiles:0, next:null};
      }
      if (command === "cancel_gallery_batch") {
        window.__SNAPVERE_TEST_STOPPED_FILE_BATCH = args.operationId;
        return true;
      }
      if (command === "delete_gallery_batch") {
        const attempts = window.__SNAPVERE_TEST_DELETE_BATCH_ATTEMPTS ||= [];
        attempts.push([...args.ids]);
        if (attempts.length === 1) return { cancelled: true, items: [] };
        return { cancelled: false, items: args.ids.map(id => ({ id, succeeded: true })) };
      }
      if (command === "duplicate_gallery_batch" || command === "move_gallery_batch") {
        const attempts = window.__SNAPVERE_TEST_FILE_BATCH_ATTEMPTS ||= {};
        const history = attempts[command] ||= [];
        history.push([...args.ids]);
        if (command === "move_gallery_batch" && history.length === 1) return { cancelled: true, items: [] };
        return { cancelled: false, items: args.ids.map(id => ({
          id, succeeded: id === "parity-image" || history.length > (command === "move_gallery_batch" ? 2 : 1)
        })) };
      }
      if (command === "change_batch_media_tag") {
        const attempts = window.__SNAPVERE_TEST_METADATA_ATTEMPTS ||= [];
        attempts.push(structuredClone(args));
        return null;
      }
      if (["get_frozen_rgba", "get_frozen_frame", "reveal_overlay", "finish_region_capture", "cancel_capture"].includes(command)) {
        if (args.token !== window.__SNAPVERE_TEST_CAPTURE_TOKEN) throw new Error("Stale capture session");
        if (command === "get_frozen_rgba") return previewRgbaPacket();
        if (command === "get_frozen_frame") return window.__SNAPVERE_PREVIEW_FRAME_URL;
        if (command === "finish_region_capture") {
          (window.__SNAPVERE_TEST_NATIVE_REGION ||= []).push(structuredClone(args));
          if (args.action === "copy") return null;
          return {id:"native-region-fixture", name:"Region capture", filePath:"/preview/region.png",
            thumbPath:null, format:args.format, width:args.region.width, height:args.region.height,
            sizeBytes:1024, source:"region", createdAt:1747300800000, isUploaded:false, tags:[]};
        }
        return null;
      }
      if (command === "import_clipboard_image") {
        throw new Error("Simulated empty clipboard — no OS clipboard is accessed in CI");
      }
      if (command === "plugin:window|scale_factor") return 1;
      if (command === "delete_screenshot" && new URL(window.location.href).searchParams.has("previewDeleteViewer")) {
        const attempts = window.__SNAPVERE_TEST_DELETE_ATTEMPTS ||= [];
        attempts.push(args.id);
        await new Promise(resolve => { window.__SNAPVERE_TEST_RELEASE_DELETE = resolve; });
        (window.__SNAPVERE_TEST_DELETED ||= []).push(args.id);
        return true;
      }
      if (command === "list_screenshots" || command === "search_screenshots") {
        window.__SNAPVERE_TEST_GALLERY_REQUESTS = (window.__SNAPVERE_TEST_GALLERY_REQUESTS || 0) + 1;
        window.__SNAPVERE_TEST_GALLERY_KIND = args?.kind || "all";
        if (!new URL(window.location.href).searchParams.has("previewGalleryParity")) return [];
        return [
          { id:"parity-image", name:"Parity capture", filePath:"/preview/original.png",
            thumbPath:"/preview/parity-broken-thumb.png", format:"png", width:1920, height:1080,
            sizeBytes:1048576, source:"region", createdAt:1747300800000, isUploaded:false, tags:["preview"] },
          { id:"parity-recording", name:"Parity recording", filePath:"/preview/recording.gif",
            thumbPath:null, format:"gif", width:1280, height:720, sizeBytes:2684354560,
            source:"recording", createdAt:1747300800000, isUploaded:false, tags:[] }
        ].filter(item => !(window.__SNAPVERE_TEST_DELETED || []).includes(item.id));
      }
      if (command === "pro_export_batch") {
        const attempts = window.__SNAPVERE_TEST_BATCH_ATTEMPTS ||= [];
        attempts.push([...args.ids]);
        if (attempts.length === 1) return { cancelled: true, items: [] };
        return {
          cancelled: false,
          items: args.ids.map(id => ({
            id, succeeded: attempts.length > 2 || id === "parity-image"
          }))
        };
      }
      if (command === "get_overlay_recording_preferences") {
        if (new URL(window.location.href).searchParams.has("previewMultiDisplay")) {
          await new Promise(resolve => { window.__SNAPVERE_TEST_RELEASE_RECORD_PREFS = resolve; });
        }
        return {recordMic:false, recordSystemAudio:false, recordFormat:"mp4"};
      }
      if (command === "start_recording" && new URL(window.location.href).searchParams.has("previewMultiDisplay")) {
        if (args.token !== window.__SNAPVERE_TEST_CAPTURE_TOKEN) throw new Error("Stale recording setup");
        const attempts = window.__SNAPVERE_TEST_RECORD_STARTS ||= [];
        attempts.push(structuredClone(args));
        if (attempts.length === 1) throw new Error("Native encoder startup failed (fixture)");
        return {sessionId:"preview-recording-session",phase:"recording",frames:0,elapsedMs:0};
      }
      if (command === "list_monitors") {
        if (!new URL(window.location.href).searchParams.has("previewMultiDisplay")) return [];
        return [
          {id: 11, name: "Left display", x: -1280, y: 0, width: 1280, height: 720, scale: 1, isPrimary: false},
          {id: 22, name: "Main display", x: 0, y: 0, width: 1920, height: 1080, scale: 1.5, isPrimary: true}
        ];
      }
      if (command === "capture_fullscreen" && new URL(window.location.href).searchParams.has("previewMultiDisplay")) {
        (window.__SNAPVERE_TEST_FULLSCREEN ||= []).push({
          monitorId: args.monitorId ?? null, allMonitorIds: args.allMonitorIds ?? null,
          expectedMonitors: args.expectedMonitors, format: args.format
        });
        const approvedIds = args.monitorId === 22 ? [22] : [11,22];
        if ((args.monitorId !== 22 && JSON.stringify(args.allMonitorIds) !== "[11,22]") ||
            JSON.stringify(args.expectedMonitors?.map(m => m.id)) !== JSON.stringify(approvedIds) ||
            args.expectedMonitors.some(m => m.id === 11 ? m.x !== -1280 || m.scale !== 1 : m.x !== 0 || m.scale !== 1.5)) {
          throw new Error("Unapproved monitor fixture selection");
        }
        return {id: "display-fixture", name: "Display capture", filePath: "/preview/display.png",
          thumbPath: null, format: "png", width: args.allMonitorIds ? 3200 : 1920,
          height: 1080, sizeBytes: 12345, source: "fullscreen", createdAt: 1747300800000, isUploaded: false, tags: []};
      }
      if (command === "capture_desktop_region" && new URL(window.location.href).searchParams.has("previewMultiDisplay")) {
        const region = args.region;
        if (JSON.stringify(args.expectedMonitors?.map(m => m.id)) !== "[11,22]" ||
            region.x !== -100 || region.y !== 20 || region.width !== 300 || region.height !== 150) {
          throw new Error("Unapproved desktop region fixture");
        }
        window.__SNAPVERE_TEST_DESKTOP_REGION = args;
        return {id: "region-fixture", name: "Desktop region", filePath: "/preview/region.png",
          thumbPath: null, format: "png", width: region.width, height: region.height,
          sizeBytes: 12345, source: "region", createdAt: 1747300800000, isUploaded: false, tags: []};
      }
      if (["plugin:window|hide", "plugin:window|show", "plugin:window|set_focus"].includes(command)) return null;
      if (command === "active_hotkeys") return window.location.search.includes("previewPrintScreenTaken")
        ? ["Ctrl+Shift+1", "Ctrl+Shift+R"] : ["PrintScreen", "Ctrl+Shift+R"];
      if (command === "update_hotkey" && window.location.search.includes("previewPrintScreenTaken")) {
        throw new Error("PrintScreen reserved by Windows Snipping Tool");
      }
      if (command === "plugin:autostart|is_enabled") return false;
      if (command.startsWith("plugin:event|")) return 1;
      if (command.startsWith("plugin:store|")) {
        if (command === "plugin:store|load" || command === "plugin:store|new") return 1;
        // The simulated store must agree with the persisted startup theme.
        // Without this, a light screenshot falsely shows "Dark" as selected.
        // Tauri's Store.get guest JS destructures [value, exists].
        // Returning a bare string or null makes the preview silently reject
        // all preferences (or treat "light" as the one-character value "l").
        if (command === "plugin:store|get") {
          if (args?.key === "theme") {
            return [localStorage.getItem("snapvere-theme") === "light" ? "light" : "dark", true];
          }
          return [null, false];
        }
        return null;
      }
      if (command === "stop_recording") {
        if (args?.sessionId !== "preview-recording-session") throw new Error("Missing session identity");
        window.__SNAPVERE_TEST_STOP_ATTEMPTS = (window.__SNAPVERE_TEST_STOP_ATTEMPTS || 0) + 1;
        if (window.__SNAPVERE_TEST_STOP_ATTEMPTS === 1) throw new Error("Simulated native stop failure");
        return null;
      }
      if (command === "recording_status") return {
        sessionId: "preview-recording-session", phase: "recording", elapsedMs: 1200,
        frames: 30, width: 1280, height: 720, format: "gif", sizeBytes: 0,
        mic: false, systemAudio: false, blurRevision: 0, encodedBlurRevision: 0
      };
      if (command === "set_rec_hud_expanded") {
        window.__SNAPVERE_HUD_EXPANDED = args?.expanded === true;
        return null;
      }
      if (command === "plugin:window|is_visible") return true;
      return null;
    }
  };
})();
"""

def signed_preview_catalog():
    installed=json.loads((ROOT / "apps/desktop/package.json").read_text(encoding="utf-8"))["version"]
    catalog={"product":"snapvere-installed-delta-v1","version":"999.0.0","channel":"stable",
             "packages":[{"name":prefix+suffix,"size":1500000,"sha256":"a"*64,"kind":"delta","from":installed}
                         for prefix in ("Snapvere",) for suffix in ("-Update.exe","-Linux-Update.svpatch")],
             "notes":"Preview of the update-notification design"}
    signed=json.dumps(catalog,separators=(",",":"))
    with tempfile.TemporaryDirectory() as work:
        message=Path(work)/"message"
        message.write_bytes(b"Snapvere signed catalog v1\n"+signed.encode("utf-8"))
        signature=subprocess.check_output(["openssl","pkeyutl","-sign","-rawin","-inkey",
                                           os.environ["SNAPVERE_PREVIEW_PRIVATE_KEY"],"-in",str(message)])
    return json.dumps({"signed":signed,"signature":signature.hex()})

def english_screenshot(page, **kwargs):
    page.wait_for_function("() => document.documentElement.lang === 'en'", timeout=10000)
    return page.screenshot(**kwargs)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, args=["--disable-web-security"])
    app = browser.new_context(viewport={"width": 1120, "height": 740},
                              device_scale_factor=1, color_scheme="dark", reduced_motion="reduce")
    # Re-use an actual SNAPVERE screenshot as the editor's image fixture.
    editor_source = ROOT / "docs/screenshots/v1.0.9/home.png"
    assert editor_source.is_file(), "SNAPVERE editor preview fixture is missing"
    editor_uri = "data:image/png;base64," + b64encode(editor_source.read_bytes()).decode("ascii")
    TAURI_PREVIEW = TAURI_PREVIEW.replace("__EDITOR_IMAGE_FIXTURE__", json.dumps(editor_uri))
    app.add_init_script("window.__SNAPVERE_EDITOR_IMAGE = " + json.dumps(editor_uri))
    app.add_init_script(TAURI_PREVIEW.replace("__SIGNED_UPDATE_CATALOG__", signed_preview_catalog()))
    page = app.new_page()
    page.on("pageerror", lambda error: print(f"Desktop preview page error: {error}", flush=True))
    page.on("console", lambda message: print(f"Desktop preview console error: {message.text}", flush=True) if message.type == "error" else None)
    page.goto("http://127.0.0.1:1420/", wait_until="networkidle")
    page.get_by_role("group", name="Capture actions").get_by_role("button", name="Capture region").wait_for(timeout=30000)
    # Exercise the actual Home renderer against explicit native IPC contracts.
    # This fixture does not establish real multiple-display capture or DPI behavior.
    displays = app.new_page()
    displays.goto("http://127.0.0.1:1420/?previewMultiDisplay=1", wait_until="networkidle")
    display_button = displays.get_by_role("group", name="Capture actions").get_by_role("button", name="Full screen", exact=True)
    display_button.click()
    chooser = displays.get_by_role("group", name="Full screen", exact=True)
    chooser.get_by_role("button", name="All displays", exact=True).wait_for()
    chooser.get_by_role("button", name="Cancel", exact=True).click()
    assert displays.evaluate("window.__SNAPVERE_TEST_FULLSCREEN || []") == []
    display_button.click()
    chooser.get_by_role("button", name="Main display", exact=False).click()
    displays.get_by_text("Full-screen screenshot saved.", exact=True).wait_for()
    selected = displays.evaluate("window.__SNAPVERE_TEST_FULLSCREEN")
    assert len(selected) == 1
    assert selected[0]["monitorId"] == 22 and selected[0]["allMonitorIds"] is None
    assert selected[0]["expectedMonitors"] == [
        {"id": 22, "name": "Main display", "x": 0, "y": 0, "width": 1920, "height": 1080,
         "scale": 1.5, "isPrimary": True}
    ]
    display_button.click()
    chooser.get_by_role("button", name="All displays", exact=True).click()
    # Function predicate avoids Playwright eval of a string under strict CSP.
    displays.wait_for_function("() => window.__SNAPVERE_TEST_FULLSCREEN?.length === 2")
    combined = displays.evaluate("window.__SNAPVERE_TEST_FULLSCREEN")[1]
    assert combined["monitorId"] is None and combined["allMonitorIds"] == [11, 22]
    assert combined["expectedMonitors"] == [
        {"id": 11, "name": "Left display", "x": -1280, "y": 0, "width": 1280, "height": 720,
         "scale": 1, "isPrimary": False},
        selected[0]["expectedMonitors"][0]
    ]
    # Explicit delayed/burst modes exercise the same native command contract.
    displays.locator(".snapvere-quick-options summary").click()
    mode = displays.get_by_label("Full-screen capture mode", exact=True)
    quick_format = displays.get_by_label("Full-screen image format", exact=True)
    quick_format.select_option("webp")
    mode.select_option("delayed")
    display_button.click()
    chooser.get_by_role("button", name="Main display", exact=False).click()
    displays.wait_for_function("() => window.__SNAPVERE_TEST_FULLSCREEN?.length === 3")
    displays.get_by_text("Full-screen screenshot saved.", exact=True).wait_for()
    mode.select_option("burst")
    display_button.click()
    chooser.get_by_role("button", name="Main display", exact=False).click()
    displays.get_by_text("Three screenshots saved.", exact=True).wait_for()
    series = displays.evaluate("window.__SNAPVERE_TEST_FULLSCREEN")
    assert len(series) == 6
    assert all(shot["monitorId"] == 22 and shot["allMonitorIds"] is None
               and shot["expectedMonitors"] == selected[0]["expectedMonitors"]
               for shot in series[2:])
    assert all(shot["format"] == "webp" for shot in series[2:])
    quick_format.select_option("default")
    mode.select_option("delayed5")
    display_button.click()
    chooser.get_by_role("button", name="Main display", exact=False).click()
    displays.wait_for_function("() => window.__SNAPVERE_TEST_FULLSCREEN?.length === 7")
    displays.get_by_text("Full-screen screenshot saved.", exact=True).wait_for()
    mode.select_option("single")
    display_button.click()
    chooser.get_by_role("button", name="Cross-monitor region", exact=True).click()
    region_picker = chooser.get_by_role("group", name="Cross-monitor region", exact=True)
    # Drag across the real monitor map before refining the numeric selection.
    region_map = region_picker.get_by_role("img", name="Cross-monitor region", exact=True)
    region_map.scroll_into_view_if_needed()
    endpoints = region_map.evaluate("""svg => {
        const transform = svg.getScreenCTM();
        return [[980, 100], [1580, 400]].map(([x,y]) => {
            const p = new DOMPoint(x,y).matrixTransform(transform);
            return {x:p.x,y:p.y};
        });
    }""")
    displays.mouse.move(endpoints[0]["x"], endpoints[0]["y"])
    displays.mouse.down()
    displays.mouse.move(endpoints[1]["x"], endpoints[1]["y"], steps=8)
    displays.mouse.up()
    assert abs(int(region_picker.get_by_label("X (px)", exact=True).input_value()) + 300) <= 1
    assert abs(int(region_picker.get_by_label("W (px)", exact=True).input_value()) - 600) <= 2
    assert region_picker.get_by_role("button", name="Capture selected area", exact=True).is_enabled()
    for label, value in (("X (px)", "-100"), ("Y (px)", "20"), ("W (px)", "300"), ("H (px)", "150")):
        region_picker.get_by_label(label, exact=True).fill(value)
    region_picker.get_by_role("button", name="Capture selected area", exact=True).click()
    displays.get_by_text("Region screenshot saved.", exact=True).wait_for()
    selection = displays.evaluate("window.__SNAPVERE_TEST_DESKTOP_REGION")
    assert selection["expectedMonitors"] == combined["expectedMonitors"]
    assert selection["region"] == {"x": -100, "y": 20, "width": 300, "height": 150}
    displays.close()
    # Real rendered guest UI; IPC is the existing preview fixture, not native QA.
    # No account network calls may occur merely by opening or switching surfaces.
    header_account = page.locator(".snapvere-home-account")
    nav = page.get_by_role("navigation", name="Library")
    assert header_account.get_by_text("Free plan", exact=True).count() == 0
    assert nav.get_by_role("button", name="Cloud library", exact=True).count() == 0
    assert page.get_by_role("button", name="Settings", exact=True).count() == 1
    assert page.get_by_text("Professional capture studio", exact=True).count() == 0
    account_requests = []
    def block_account_request(route):
        account_requests.append(route.request.url)
        route.abort()
    page.route("https://snpv.re/cloud/**", block_account_request)
    initial_workspace = nav.locator("button[aria-current=page]").get_attribute("aria-label")
    sign_in = header_account.get_by_role("button", name="Sign in", exact=True)
    sign_in.click()
    cloud = page.locator(".snapvere-account-dialog")
    cloud.get_by_role("heading", name="Sign in", exact=True).wait_for()
    cloud.get_by_label("Password", exact=True).wait_for()
    assert cloud.evaluate("(el) => el.matches(\":modal\")")
    assert cloud.get_by_label("Account ID", exact=True).count() == 0
    assert cloud.get_by_label("Authenticator or one-time recovery code (if enabled)", exact=True).count() == 0
    assert cloud.get_by_role("button", name="Send verification code", exact=True).count() == 0
    assert cloud.get_by_label("Password", exact=True).get_attribute("type") == "password"
    cloud.get_by_role("button", name="Show password", exact=True).click()
    assert cloud.get_by_label("Password", exact=True).get_attribute("type") == "text"
    cloud.get_by_role("button", name="Hide password", exact=True).click()
    assert cloud.get_by_label("Password", exact=True).get_attribute("type") == "password"
    for _ in range(12):
        page.keyboard.press("Tab")
        assert cloud.evaluate("(el) => el.contains(document.activeElement)")
    english_screenshot(page, path=str(OUTPUT / "auth-sign-in.png"))
    cloud.get_by_role("button", name="Create account", exact=True).click()
    cloud.get_by_role("button", name="Send verification code", exact=True).wait_for()
    assert cloud.get_by_label("Account ID", exact=True).count() == 0
    assert cloud.get_by_label("Password", exact=True).is_visible()
    assert cloud.get_by_label("Confirm password", exact=True).is_visible()
    assert cloud.get_by_role("button", name="Send verification code", exact=True).is_disabled()
    assert cloud.get_by_role("heading", name="Create account", exact=True).is_visible()
    english_screenshot(page, path=str(OUTPUT / "auth-registration.png"))
    cloud.get_by_role("button", name="Forgot password?", exact=True).click()
    cloud.get_by_role("button", name="Request code", exact=True).wait_for()
    assert cloud.get_by_label("Account ID", exact=True).count() == 0
    assert cloud.get_by_role("button", name="Send verification code", exact=True).count() == 0
    cloud.get_by_role("button", name="Account recovery", exact=True).click()
    cloud.get_by_role("region", name="Access token", exact=True).get_by_label("Access token", exact=True).wait_for()
    assert cloud.get_by_role("button", name="Request code", exact=True).count() == 0
    cloud.get_by_role("button", name="Sign in with account ID", exact=True).click()
    cloud.get_by_label("Account ID", exact=True).wait_for()
    assert cloud.get_by_role("heading", name="Sign in with account ID", exact=True).is_visible()
    page.keyboard.press("Escape")
    cloud.wait_for(state="hidden")
    assert nav.locator("button[aria-current=page]").get_attribute("aria-label") == initial_workspace
    assert sign_in.evaluate("(el) => document.activeElement === el")
    header_account.get_by_role("button", name="Create account", exact=True).click()
    cloud.get_by_role("heading", name="Create account", exact=True).wait_for()
    cloud.get_by_role("button", name="Close", exact=True).click()
    cloud.wait_for(state="hidden")
    assert not account_requests, "Opening guest authentication triggered a Cloud network request"
    page.unroute("https://snpv.re/cloud/**")
    # Isolated transport fixture tests the real renderer challenge transitions,
    # not production credentials or production MFA delivery.
    sent_login = []
    def challenge_response(route):
        body = route.request.post_data_json
        assert set(body) == {"email", "password", "token"}
        sent_login.append(body)
        route.fulfill(status=200, json={"mfaRequired": True, "challenge": "b"*64})
    page.route("https://snpv.re/cloud/api.php?action=email_device_login", challenge_response)
    sign_in.click()
    cloud.get_by_label("Email", exact=True).fill("preview@example.invalid")
    cloud.get_by_label("Password", exact=True).fill("isolated preview password")
    cloud.locator(".snapvere-signin-form").get_by_role("button", name="Sign in", exact=True).click()
    cloud.get_by_role("heading", name="Two-factor authentication", exact=True).wait_for()
    cloud.get_by_label("Authenticator or recovery code", exact=True).wait_for()
    assert cloud.get_by_label("Password", exact=True).count() == 0
    assert cloud.get_by_label("Account ID", exact=True).count() == 0
    assert len(sent_login) == 1
    page.keyboard.press("Escape")
    cloud.wait_for(state="hidden")
    sign_in.click()
    cloud.get_by_label("Password", exact=True).wait_for()
    assert cloud.get_by_label("Authenticator or recovery code", exact=True).count() == 0
    cloud.get_by_role("button", name="Close", exact=True).click()
    cloud.wait_for(state="hidden")
    page.unroute("https://snpv.re/cloud/api.php?action=email_device_login")
    # Only an isolated test server response supplies legal text; never capture
    # fixture policy or verification details for the marketing README.
    policy_fixture={"version":"preview-test-policy","digest":"c"*64,"terms":"Isolated test terms","privacy":"Isolated test privacy"}
    page.route("https://snpv.re/cloud/api.php?action=registration_policy", lambda route: route.fulfill(status=200,json=policy_fixture))
    registration_requests=[]
    def registration_response(route):
        body=route.request.post_data_json
        assert set(body)=={"email","password","policyVersion","policyDigest","accepted"}
        assert body["policyDigest"]==policy_fixture["digest"] and body["accepted"]=="yes"
        registration_requests.append(body)
        route.fulfill(status=200,json={"sent":True,"registration":"d"*32})
    page.route("https://snpv.re/cloud/api.php?action=email_registration_start", registration_response)
    header_account.get_by_role("button",name="Create account",exact=True).click()
    cloud.get_by_label("Email",exact=True).fill("preview@example.invalid")
    cloud.get_by_label("Password",exact=True).fill("isolated registration password")
    cloud.get_by_label("Confirm password",exact=True).fill("isolated registration password")
    cloud.get_by_role("button",name="Read terms and privacy policy",exact=True).click()
    cloud.get_by_role("checkbox",name="I accept the terms and acknowledge the privacy policy.",exact=True).check()
    cloud.get_by_role("button",name="Send verification code",exact=True).click()
    cloud.get_by_role("heading",name="Verify email",exact=True).wait_for()
    cloud.get_by_label("Verification code",exact=True).wait_for()
    assert cloud.get_by_label("Password",exact=True).count()==0
    assert cloud.get_by_label("Account ID",exact=True).count()==0
    assert cloud.get_by_label("Access token",exact=True).count()==0
    assert len(registration_requests)==1
    page.keyboard.press("Escape")
    cloud.wait_for(state="hidden")
    page.unroute("https://snpv.re/cloud/api.php?action=registration_policy")
    page.unroute("https://snpv.re/cloud/api.php?action=email_registration_start")
    page.route("https://snpv.re/cloud/api.php?action=email_password_reset_request",lambda route:route.fulfill(status=200,json={"sent":True}))
    def reset_response(route):
        assert set(route.request.post_data_json)=={"email","code","password","token"}
        route.fulfill(status=200,json={"mfaRequired":True,"challenge":"e"*64})
    page.route("https://snpv.re/cloud/api.php?action=email_password_reset_finish",reset_response)
    sign_in.click()
    cloud.get_by_role("button",name="Forgot password?",exact=True).click()
    cloud.get_by_label("Verified email",exact=True).fill("preview@example.invalid")
    cloud.get_by_role("button",name="Request code",exact=True).click()
    cloud.get_by_role("heading",name="Reset password",exact=True).wait_for()
    cloud.get_by_label("Recovery code from email",exact=True).fill("f"*64)
    cloud.get_by_label("New password",exact=True).fill("isolated reset password")
    cloud.get_by_label("Confirm password",exact=True).fill("isolated reset password")
    cloud.get_by_role("button",name="Reset password",exact=True).click()
    cloud.get_by_role("heading",name="Two-factor authentication",exact=True).wait_for()
    cloud.get_by_label("Authenticator or recovery code",exact=True).wait_for()
    assert cloud.get_by_label("New password",exact=True).count()==0
    assert cloud.get_by_label("Account ID",exact=True).count()==0
    page.keyboard.press("Escape")
    cloud.wait_for(state="hidden")
    page.unroute("https://snpv.re/cloud/api.php?action=email_password_reset_request")
    page.unroute("https://snpv.re/cloud/api.php?action=email_password_reset_finish")
    # Authenticated renderer navigation, real component projection validation
    # and sign-out while a Cloud list request is deliberately outstanding.
    # These are isolated network fixtures, not production account screenshots.
    import time
    account_fixture={"account":"a"*32,"deviceSession":True,"sessionExpires":int(time.time())+3600}
    profile_fixture={**account_fixture,"email":"preview@example.invalid","emailVerifiedAt":1700000000,"quota":8192,"used":512,"uploadAllowed":True,"hasSubscription":False,"mfaEnabled":True,"recoveryEnabled":False,"consent":{"version":"preview-test-policy","acceptedAt":1700000000}}
    api_url="https://snpv.re/cloud/api.php?action="
    page.route(api_url+"email_device_login",lambda route:route.fulfill(status=200,json={"updated":True}))
    page.route(api_url+"account",lambda route:route.fulfill(status=200,json=account_fixture))
    page.route(api_url+"account_profile",lambda route:route.fulfill(status=200,json=profile_fixture))
    page.route(api_url+"session_logout",lambda route:route.fulfill(status=200,json={"updated":True}))
    unexpected_lists=[]
    page.route(api_url+"list",lambda route:(unexpected_lists.append(route.request.url),route.abort()))
    sign_in.click()
    cloud.get_by_label("Email",exact=True).fill("preview@example.invalid")
    cloud.get_by_label("Password",exact=True).fill("isolated preview password")
    cloud.locator(".snapvere-signin-form").get_by_role("button",name="Sign in",exact=True).click()
    cloud.get_by_role("heading",name="My account",exact=True).wait_for()
    assert cloud.evaluate("(el) => el.open && !el.matches(\":modal\") && !!el.closest(\".snapvere-home-content\")")
    assert page.locator(".snapvere-app-brandbar").count() == 1
    assert header_account.get_by_role("button",name="Sign in",exact=True).count()==0
    assert header_account.get_by_role("button",name="Create account",exact=True).count()==0
    assert nav.get_by_role("button",name="Cloud library",exact=True).count()==0
    for name in ("Overview","Profile","Storage","Subscription","Security","Connected devices","Backup & sync","Privacy"):
        cloud.get_by_role("button",name=name,exact=True).wait_for()
    cloud.get_by_role("button",name="Profile",exact=True).click()
    cloud.get_by_role("button",name="Refresh account details",exact=True).click()
    cloud.get_by_text("preview@example.invalid",exact=True).wait_for()
    cloud.get_by_role("button",name="Storage",exact=True).click()
    cloud.get_by_role("button",name="Refresh account details",exact=True).click()
    cloud.get_by_text("Used storage",exact=True).wait_for()
    cloud.get_by_role("button",name="Privacy",exact=True).click()
    cloud.get_by_role("button",name="Refresh account details",exact=True).click()
    cloud.get_by_text("preview-test-policy",exact=True).wait_for()
    page.get_by_role("navigation", name="Library").get_by_role("button", name="Capture", exact=True).click()
    cloud.wait_for(state="hidden")
    header_account.get_by_role("button", name="Account", exact=True).click()
    cloud.get_by_role("heading", name="My account", exact=True).wait_for()
    assert cloud.evaluate("(el) => el.open && !el.matches(\":modal\")")
    assert cloud.get_by_role("button",name="Cloud library",exact=True).count()==0
    assert cloud.get_by_role("button",name="Load library",exact=True).count()==0
    assert not unexpected_lists, "Account views must not fetch the retired desktop catalog"
    with page.expect_request(api_url+"session_logout"):
        cloud.get_by_role("button",name="Sign out",exact=True).click()
    cloud.get_by_role("heading",name="Sign in",exact=True).wait_for()
    assert cloud.get_by_role("button",name="Cloud library",exact=True).count()==0
    cloud.get_by_role("button",name="Close",exact=True).click()
    cloud.wait_for(state="hidden")
    assert header_account.get_by_role("button",name="Sign in",exact=True).is_visible()
    for action in ("email_device_login","account","account_profile","session_logout","list"):
        page.unroute(api_url+action)
    page.get_by_role("navigation", name="Library").get_by_role("button", name="Capture", exact=True).click()
    capture_actions = page.get_by_role("group", name="Capture actions").get_by_role("button")
    assert capture_actions.count() == 3
    assert [capture_actions.nth(i).get_attribute("aria-label") for i in range(3)] == [
        "Capture region", "Record screen", "Full screen"
    ], "Web-aligned capture workflow/action order drifted"
    filters = page.get_by_role("group", name="Filter gallery").get_by_role("button")
    assert filters.all_text_contents() == ["All", "Images", "Videos", "Favorites"], (
        "Media Manager filters or their ordering drifted"
    )
    for kind, label in (("favorites", "Favorites"), ("images", "Images"), ("videos", "Videos"), ("all", "All")):
        selected_filter = page.get_by_role("group", name="Filter gallery").get_by_role(
            "button", name=label, exact=True
        )
        selected_filter.click()
        page.wait_for_function("(kind) => window.__SNAPVERE_TEST_GALLERY_KIND === kind", arg=kind)
        assert selected_filter.get_attribute("aria-pressed") == "true"
        assert page.get_by_role("group", name="Filter gallery").locator("button[aria-pressed=true]").count() == 1
    assert not page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth + 2"), (
        "Desktop capture workspace overflows horizontally"
    )
    page.wait_for_timeout(1200)
    # Test the actual responsive workspace, not a mockup: every destination
    # remains reachable, and hidden tools do not displace the capture grid.
    nav = page.get_by_role("navigation", name="Library")
    for width, height in ((1920, 1080), (1366, 768), (1120, 740), (880, 560), (640, 480)):
        page.set_viewport_size({"width": width, "height": height})
        for destination in ("Smart collections", "My collections", "Library indexing", "Move recovery copies"):
            nav.get_by_role("button", name=destination, exact=True).click()
            assert nav.get_by_role("button", name=destination, exact=True).get_attribute("aria-current") == "page"
            assert page.locator(".snapvere-home-panel:visible").count() == 1
            assert page.locator(".snapvere-home-gallery:visible").count() == 0
            assert page.evaluate("() => { const el = document.querySelector('.snapvere-home-content'); return el.scrollWidth <= el.clientWidth + 2; }"), destination
        nav.get_by_role("button", name="Library", exact=True).click()
        page.get_by_role("button", name="Import from clipboard", exact=True).scroll_into_view_if_needed()
        assert page.get_by_role("button", name="Import from clipboard", exact=True).is_visible()
        assert page.locator(".snapvere-home-gallery:visible").count() == 1
        overflow = page.evaluate("""() => {
            const el = document.querySelector('.snapvere-home-content');
            const right = el.getBoundingClientRect().left + el.clientWidth;
            return {width: el.clientWidth, scroll: el.scrollWidth,
              offenders: Array.from(el.querySelectorAll('*')).filter(n => n.getBoundingClientRect().right > right + 2 && n.getBoundingClientRect().width > 0).slice(0,12).map(n => [n.tagName, String(n.className), Math.round(n.getBoundingClientRect().right-right)])};
        }""")
        assert overflow["scroll"] <= overflow["width"] + 2, (width, height, overflow)
        nav.get_by_role("button", name="Capture", exact=True).click()
        assert page.get_by_role("group", name="Capture actions").get_by_role("button").count() == 3
        assert nav.get_by_role("button", name="Cloud library", exact=True).count() == 0
        header_account.get_by_role("button", name="Sign in", exact=True).click()
        cloud.get_by_label("Password", exact=True).wait_for()
        assert cloud.evaluate("(el) => {const r=el.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth+2 && r.top>=0 && r.bottom<=innerHeight+2 && el.scrollWidth<=el.clientWidth+2;}"), (width, height)
        cloud.get_by_role("button", name="Close", exact=True).click()
        cloud.wait_for(state="hidden")
    # Fresh wide Chromium evidence for the combined Capture/Library reference.
    # This is a geometry regression, NOT a native reference match.
    wide = app.new_page()
    wide.set_viewport_size({"width": 1586, "height": 950})
    wide.goto("http://127.0.0.1:1420/", wait_until="networkidle")
    empty = wide.locator(".snapvere-empty-gallery")
    empty.get_by_role("heading", name="No captures yet").wait_for()
    assert empty.get_by_role("button").all_text_contents() == ["Capture region", "Record screen", "Full screen"]
    wide_geometry = wide.evaluate("""() => {
      const rect = selector => {
        const r = document.querySelector(selector).getBoundingClientRect();
        return {x:r.x,y:r.y,width:r.width,height:r.height};
      };
      return {sidebar:rect('.snapvere-home-nav'),header:rect('.snapvere-app-brandbar'),
              primary:rect('.snapvere-action-card--primary'),empty:rect('.snapvere-empty-gallery'),
              logo:rect('.snapvere-app-logo'),actions:rect('.snapvere-empty-gallery-actions'),
              quick:rect('.snapvere-quick-options')};
    }""")
    assert wide_geometry["sidebar"]["width"] == 310, wide_geometry
    assert wide_geometry["header"]["height"] >= 84, wide_geometry
    assert wide_geometry["primary"]["height"] >= 116, wide_geometry
    assert wide_geometry["empty"]["width"] > 1000, wide_geometry
    assert wide_geometry["logo"]["width"] == 56 and wide_geometry["logo"]["height"] == 56, wide_geometry
    assert wide_geometry["quick"]["height"] <= 44, wide_geometry
    assert wide_geometry["actions"]["y"] + wide_geometry["actions"]["height"] <= 950, wide_geometry
    assert wide.evaluate("() => {const e=document.querySelector('.snapvere-home-content');return e.scrollWidth<=e.clientWidth+2;}"), wide_geometry
    (OUTPUT / "home-wide-geometry.json").write_text(json.dumps(wide_geometry, indent=2), encoding="utf-8")
    english_screenshot(wide, path=str(OUTPUT / "home-wide-reference-layout.png"))
    wide.locator(".snapvere-quick-options summary").click()
    assert wide.get_by_label("Full-screen capture mode", exact=True).is_visible()
    cursor = wide.get_by_role("switch", name="Include cursor", exact=True)
    cursor.wait_for()
    cursor.check()
    assert cursor.is_checked()
    assert wide.evaluate("() => window.__SNAPVERE_TEST_SCREENSHOT_CURSOR === true")
    cursor.uncheck()
    assert not cursor.is_checked()
    assert wide.evaluate("() => window.__SNAPVERE_TEST_SCREENSHOT_CURSOR === false")
    assert wide.get_by_role("heading", name="Start a capture", exact=True).is_visible()
    assert wide.get_by_role("heading", name="Recent captures", exact=True).is_visible()
    assert wide.get_by_role("button", name="View library", exact=True).is_visible()
    destination = wide.get_by_role("button", name="Save location", exact=True)
    destination.get_by_text("/preview/Pictures/Snapvere", exact=True).wait_for()
    wide.evaluate("() => {window.__SNAPVERE_TEST_DESTINATION='/preview/Custom/Captures';window.dispatchEvent(new Event('focus'));}")
    destination.get_by_text("/preview/Custom/Captures", exact=True).wait_for()
    wide.evaluate("() => {window.__SNAPVERE_TEST_DESTINATION_ERROR=true;window.dispatchEvent(new Event('focus'));}")
    destination.get_by_text("Save location", exact=True).wait_for()
    wide.evaluate("() => {delete window.__SNAPVERE_TEST_DESTINATION_ERROR;delete window.__SNAPVERE_TEST_DESTINATION;window.dispatchEvent(new Event('focus'));}")
    destination.get_by_text("/preview/Pictures/Snapvere", exact=True).wait_for()
    assert wide.locator(".snapvere-quick-options-grid").evaluate("(el) => getComputedStyle(el).gridTemplateColumns.split(' ').length === 4 && el.scrollWidth <= el.clientWidth + 2")
    assert wide.locator(".snapvere-home-gallery").evaluate("(el) => el.querySelector('.snapvere-manager-content').getBoundingClientRect().top < el.querySelector('.snapvere-gallery-controls').getBoundingClientRect().top")
    english_screenshot(wide, path=str(OUTPUT / "home-wide-quick-options.png"))
    wide.get_by_role("button", name="View library", exact=True).click()
    assert wide.locator('.snapvere-home-gallery[data-library="true"]').is_visible()
    # Owner references 09/10: capture real isolated renderer states.
    wide_nav = wide.get_by_role("navigation", name="Library")
    wide_nav.get_by_role("button", name="Library", exact=True).click()
    wide_library = wide.locator('.snapvere-home-gallery[data-library="true"]')
    assert wide_library.get_by_role("button", name="Import media", exact=True).is_visible()
    assert wide_library.locator(".snapvere-library-import").evaluate("(el) => el.getBoundingClientRect().height >= 48")
    english_screenshot(wide, path=str(OUTPUT / "home-wide-library.png"))
    wide_library.get_by_role("button", name="Select captures", exact=True).click()
    compact_batch = wide_library.locator('.snapvere-batch-workspace[data-compact-library="true"]')
    assert compact_batch.is_visible()
    assert compact_batch.get_by_role("button", name="Select loaded", exact=True).is_disabled()
    assert compact_batch.get_by_role("button", name="Export to folder", exact=True).is_disabled()
    assert compact_batch.locator(".snapvere-batch-columns").evaluate("(el) => getComputedStyle(el).gridTemplateColumns.split(' ').length === 2 && el.scrollWidth <= el.clientWidth + 2")
    english_screenshot(wide, path=str(OUTPUT / "home-wide-library-selection.png"))
    wide_library.get_by_role("button", name="Done", exact=True).click()
    wide_nav.get_by_role("button", name="Capture", exact=True).click()
    wide.locator(".snapvere-quick-options summary").click()
    wide.locator(".snapvere-home-account").get_by_role("button", name="Sign in", exact=True).click()
    wide_dialog = wide.get_by_role("dialog")
    wide_dialog.get_by_label("Password", exact=True).wait_for()
    assert wide_dialog.locator(".snapvere-account-tabs").get_by_role("button", name="Sign in", exact=True).get_attribute("aria-current") == "page"
    assert wide_dialog.locator(".snapvere-dialog-identity svg").evaluate("(el) => el.getBoundingClientRect().width === 70")
    assert wide_dialog.evaluate("el => el.querySelector('.snapvere-account-tabs').getBoundingClientRect().bottom <= el.querySelector('.snapvere-auth-entry-title').getBoundingClientRect().top && el.querySelector('.snapvere-auth-entry-title').getBoundingClientRect().bottom <= el.querySelector('.snapvere-signin-form').getBoundingClientRect().top")
    assert wide_dialog.locator(".snapvere-signin-form").get_by_role("button", name="Sign in", exact=True).is_disabled()
    assert wide_dialog.evaluate("(el) => {const r=el.getBoundingClientRect();return Math.abs(r.width-578)<2 && r.top>=0 && r.bottom<=innerHeight+2 && el.scrollWidth<=el.clientWidth+2;}")
    english_screenshot(wide, path=str(OUTPUT / "home-wide-sign-in.png"))
    wide.keyboard.press("Escape")
    wide_dialog.wait_for(state="hidden")
    # Owner references 07/08: capture actual empty workspace states.
    wide_nav.get_by_role("button", name="My collections", exact=True).click()
    wide.get_by_role("heading", name="No collections yet", exact=True).wait_for()
    assert wide.locator(".snapvere-manual-workspace .snapvere-collection-empty").evaluate("(el) => el.getBoundingClientRect().width > 1000")
    english_screenshot(wide, path=str(OUTPUT / "home-wide-manual-collections.png"))
    wide_nav.get_by_role("button", name="Smart collections", exact=True).click()
    wide.get_by_role("heading", name="No smart collections yet", exact=True).wait_for()
    assert wide.get_by_role("region", name="Quick rules").get_by_role("button").count() == 5
    english_screenshot(wide, path=str(OUTPUT / "home-wide-smart-collections.png"))
    wide_nav.get_by_role("button", name="Batch workspace", exact=True).click()
    batch = wide.get_by_role("region", name="Batch workspace", exact=True)
    batch.get_by_text("No items loaded", exact=True).wait_for()
    assert batch.get_by_role("region", name="Select items & scope").is_visible()
    assert batch.get_by_role("region", name="Batch actions").is_visible()
    assert batch.get_by_role("region", name="Export & summary").is_visible()
    assert batch.get_by_role("button", name="Export to folder", exact=True).is_disabled()
    assert batch.get_by_role("region", name="Select items & scope").locator(".snapvere-batch-controls").evaluate("(el) => getComputedStyle(el).display === 'grid' && el.scrollWidth <= el.clientWidth + 2")
    assert batch.locator(".snapvere-batch-columns").evaluate("(el) => getComputedStyle(el).gridTemplateColumns.split(' ').length === 3")
    assert wide_nav.get_by_role("button", name="Batch workspace", exact=True).get_attribute("aria-current") == "page"
    assert wide_nav.get_by_role("button", name="Library", exact=True).get_attribute("aria-current") is None
    scope = batch.get_by_role("region", name="Select items & scope")
    assert scope.get_by_role("button", name="Import media", exact=True).is_visible()
    assert scope.get_by_role("button", name="Open capture folder", exact=True).is_visible()
    assert wide.get_by_role("button", name="Import media", exact=True).count() == 1
    assert batch.evaluate("(el) => el.getBoundingClientRect().top < el.parentElement.querySelector('.snapvere-gallery-controls').getBoundingClientRect().top")
    assert batch.locator(".snapvere-batch-columns").evaluate("(el) => {const r=[...el.children].map(c=>c.getBoundingClientRect());return r.length===3 && r.every(a=>a.height>=600 && Math.abs(a.top-r[0].top)<2 && Math.abs(a.height-r[0].height)<2) && r[0].right<r[1].left && r[1].right<r[2].left && el.scrollWidth<=el.clientWidth+2;}")
    assert scope.locator(".snapvere-batch-import-actions").evaluate("(el) => el.getBoundingClientRect().bottom <= el.parentElement.querySelector('.snapvere-batch-empty').getBoundingClientRect().top")
    english_screenshot(wide, path=str(OUTPUT / "home-wide-batch-workspace.png"))
    wide_nav.get_by_role("button", name="Move recovery copies", exact=True).click()
    recovery = wide.locator("details.snapvere-reference-tools").filter(has=wide.get_by_text("Move recovery copies", exact=True))
    assert recovery.get_by_role("region", name="Loaded recovery copies").get_by_text("—", exact=True).is_visible()
    recovery.get_by_role("button", name="Refresh", exact=True).click()
    recovery.get_by_role("heading", name="No retained recovery copies", exact=True).wait_for()
    assert recovery.get_by_role("region", name="Loaded recovery copies").get_by_text("0", exact=True).is_visible()
    english_screenshot(wide, path=str(OUTPUT / "home-wide-move-recovery.png"))
    wide_nav.get_by_role("button", name="Library indexing", exact=True).click()
    index = wide.locator("details.snapvere-reference-tools").filter(has=wide.get_by_text("Library indexing", exact=True))
    assert index.get_by_text("No scan in this session", exact=True).is_visible()
    index.get_by_role("button", name="Index library", exact=True).click()
    index.get_by_text("Indexing finished", exact=True).wait_for()
    assert index.get_by_text("Processed: 2/2", exact=True).is_visible()
    english_screenshot(wide, path=str(OUTPUT / "home-wide-library-indexing.png"))
    wide.close()
    page.set_viewport_size({"width": 1120, "height": 740})
    english_screenshot(page, path=str(OUTPUT / "home.png"), full_page=False)
    smart = page.locator("details").filter(has=page.get_by_text("Smart collections", exact=False))
    page.get_by_role("navigation", name="Library").get_by_role("button", name="Smart collections", exact=True).click()
    smart.get_by_role("textbox", name="Name", exact=True).fill("Preview collection")
    smart.get_by_role("button", name="Save current", exact=True).click()
    smart.get_by_role("button", name="Preview collection", exact=True).wait_for()
    smart.get_by_role("textbox", name="Name", exact=True).fill("Preview collection")
    smart.get_by_role("button", name="Save current", exact=True).click()
    smart.get_by_role("alert").wait_for()
    assert smart.get_by_role("textbox", name="Name", exact=True).input_value() == "Preview collection"
    smart.get_by_role("button", name="Remove: Preview collection", exact=True).click()
    smart.get_by_role("button", name="Preview collection", exact=True).wait_for(state="hidden")
    smart.get_by_role("region", name="Quick rules").get_by_role("button", name="Images", exact=True).click()
    smart.get_by_role("textbox", name="Name", exact=True).fill("Images rule")
    smart.get_by_role("button", name="Save current", exact=True).click()
    smart.get_by_role("button", name="Images rule", exact=True).click()
    assert page.get_by_role("group", name="Filter gallery").get_by_role("button", name="Images", exact=True).get_attribute("aria-pressed") == "true"
    page.get_by_role("navigation", name="Library").get_by_role("button", name="Smart collections", exact=True).click()
    smart.get_by_role("button", name="Remove: Images rule", exact=True).click()
    smart.get_by_role("button", name="Images rule", exact=True).wait_for(state="hidden")
    page.get_by_role("navigation", name="Library").get_by_role("button", name="Library", exact=True).click()
    page.get_by_role("group", name="Filter gallery").get_by_role("button", name="All", exact=True).click()
    page.get_by_role("navigation", name="Library").get_by_role("button", name="Capture", exact=True).click()
    clipboard_import = page.get_by_role("button", name="Import from clipboard", exact=True)
    clipboard_import.wait_for(timeout=10000)
    bounds = clipboard_import.bounding_box()
    assert bounds and bounds["x"] >= 0 and bounds["y"] >= 0
    assert bounds["x"] + bounds["width"] <= 1122, "Clipboard import button overflows desktop viewport"
    assert bounds["y"] + bounds["height"] <= 742, "Clipboard import button is clipped"
    clipboard_import.click()
    page.get_by_text(
        "Clipboard import failed. Copy a PNG image", exact=False
    ).wait_for(timeout=5000)
    assert clipboard_import.is_enabled(), "Failed clipboard import must release capture controls"
    page.screenshot(path=str(OUTPUT / "home-clipboard-import-error.png"))
    # A new install must never contact the update server automatically.
    assert page.evaluate("() => (window.__SNAPVERE_TEST_UPDATE_REQUESTS || 0) === 0"), (
        "Default desktop startup must not request an update feed"
    )
    update_preview = app.new_page()
    # A version notice is only expected after the user opted in explicitly.
    update_preview.add_init_script(
        "localStorage.setItem('snapvere-auto-update-check', 'true')"
    )
    update_preview.goto("http://127.0.0.1:1420/?previewUpdate=1", wait_until="networkidle")
    update_preview.get_by_text("New Snapvere version available", exact=False).wait_for(timeout=10000)
    update_preview.get_by_role("button", name="View update in Settings").wait_for(timeout=10000)
    update_preview.screenshot(path=str(OUTPUT / "home-update-available.png"))
    update_preview.close()
    # Portable builds may check explicitly, but never offer installed delta packages.
    portable = app.new_page()
    portable.add_init_script("localStorage.setItem('snapvere-auto-update-check', 'false')")
    portable.goto("http://127.0.0.1:1420/?previewPortable=1&previewUpdate=1#settings", wait_until="networkidle")
    portable.get_by_role("navigation").get_by_role("button", name="About settings", exact=True).click()
    assert portable.evaluate("() => (window.__SNAPVERE_TEST_UPDATE_REQUESTS || 0) === 0")
    portable.get_by_role("button", name="Check for updates", exact=True).click()
    portable.get_by_text("New Snapvere version available", exact=False).wait_for(timeout=10000)
    portable.get_by_role("button", name="Official downloads", exact=True).wait_for(timeout=10000)
    assert portable.get_by_role("button", name="Download update", exact=True).count() == 0
    assert portable.evaluate("() => (window.__SNAPVERE_TEST_UPDATE_REQUESTS || 0) >= 1")
    assert not portable.get_by_label("Check automatically on startup").is_checked()
    portable.close()

    # Linux shares the update catalog, but must remain offline by default
    # and must not expose unsupported native recording features.
    linux_settings = app.new_page()
    linux_settings.goto(
        "http://127.0.0.1:1420/?previewLinux=1&previewUpdate=1#settings",
        wait_until="networkidle",
    )
    linux_settings.get_by_role("navigation").get_by_role(
        "button", name="Recording settings", exact=True
    ).click()
    linux_settings.get_by_text("On Linux, silent GIF recording is available.", exact=False).wait_for(timeout=10000)
    assert linux_settings.get_by_role("button", name="MP4", exact=True).is_disabled()
    assert linux_settings.get_by_role("slider", name="Quality", exact=True).is_enabled()
    assert linux_settings.get_by_role("switch", name="Record microphone").is_disabled()
    assert linux_settings.get_by_role("switch", name="Record system audio").is_disabled()
    assert linux_settings.get_by_role("switch", name="Include the mouse cursor").is_disabled()
    assert linux_settings.evaluate(
        "() => (window.__SNAPVERE_TEST_UPDATE_REQUESTS || 0) === 0"
    ), "Linux preview must remain offline until explicit update opt-in"
    linux_settings.screenshot(path=str(OUTPUT / "settings-linux-preview.png"))
    linux_settings.close()

    # Reproducible hover/focus captures; never assert these match native Windows
    # baselines just because the DOM state exists in headless Chromium.
    primary = page.get_by_role("group", name="Capture actions").get_by_role(
        "button", name="Capture region", exact=True
    )
    primary.hover()
    assert primary.evaluate("(el) => el.matches(':hover')"), "Home hover state did not activate"
    page.screenshot(path=str(OUTPUT / "home-hover.png"))
    primary.focus()
    assert primary.evaluate("(el) => document.activeElement === el"), "Home focus was lost"
    page.screenshot(path=str(OUTPUT / "home-focus.png"))
    # Ordinary capture, recording and save settings stay in Home.
    embedded_settings = app.new_page()
    embedded_settings.set_viewport_size({"width": 1120, "height": 740})
    embedded_settings.goto("http://127.0.0.1:1420/", wait_until="networkidle")
    embedded_nav = embedded_settings.locator(".snapvere-home-nav")
    embedded_nav.get_by_role("button", name="Settings", exact=True).click()
    embedded_panel = embedded_settings.locator(".snapvere-home-settings")
    embedded_panel.get_by_role("button", name="JPG", exact=True).click()
    embedded_settings.wait_for_function("() => window.__SNAPVERE_TEST_EMBEDDED_SETTINGS?.format === 'jpg'")
    quality = embedded_panel.get_by_role("slider", name="Quality", exact=True)
    quality.fill("60")
    quality.fill("75")
    quality.fill("95")
    embedded_settings.wait_for_function("() => window.__SNAPVERE_TEST_EMBEDDED_SETTINGS?.quality === 95")
    assert quality.input_value() == "95"
    assert quality.is_enabled()
    embedded_panel.get_by_role("button", name="Recording settings", exact=True).click()
    embedded_panel.get_by_role("region", name="Video output", exact=True).wait_for()
    embedded_panel.get_by_role("combobox", name="Frame rate", exact=True).select_option("30")
    embedded_settings.wait_for_function("() => window.__SNAPVERE_TEST_EMBEDDED_SETTINGS?.recordFps === 30")
    embedded_panel.get_by_role("button", name="Save settings", exact=True).click()
    embedded_panel.get_by_role("button", name="Change", exact=True).wait_for()
    embedded_panel.get_by_role("button", name="General settings", exact=True).click()
    startup = embedded_panel.get_by_role("switch", name="Launch on startup", exact=True)
    startup.click()
    embedded_settings.wait_for_function("() => window.__SNAPVERE_TEST_STARTUP === true")
    embedded_panel.get_by_role("button", name="Hotkeys settings", exact=True).click()
    embedded_panel.get_by_role("textbox", name="Screenshot shortcut", exact=True).wait_for()
    embedded_panel.get_by_role("button", name="Privacy settings", exact=True).click()
    embedded_panel.get_by_role("button", name="Open data folder", exact=True).wait_for()
    embedded_panel.get_by_role("button", name="About settings", exact=True).click()
    embedded_panel.get_by_role("button", name="Open Snapvere website", exact=True).wait_for()
    assert embedded_settings.locator(".snapvere-app-brandbar").count() == 1
    assert embedded_settings.evaluate("() => document.documentElement.scrollWidth <= innerWidth + 2")
    embedded_nav.get_by_role("button", name="Capture", exact=True).click()
    assert not embedded_panel.is_visible()
    embedded_settings.close()

    # Profiles now share the actual Home shell, not a Settings WebView.
    profile_page = app.new_page()
    profile_page.set_viewport_size({"width": 1586, "height": 950})
    profile_page.goto("http://127.0.0.1:1420/", wait_until="networkidle")
    profile_nav = profile_page.locator(".snapvere-home-nav").get_by_role("button", name="Recording profiles", exact=True)
    profile_nav.click()
    profile_region = profile_page.get_by_role("region", name="Recording profiles", exact=True)
    profile_region.get_by_role("button", name="Presentation", exact=False).wait_for()
    assert profile_nav.get_attribute("aria-current") == "page"
    assert profile_page.locator(".snapvere-app-brandbar").count() == 1
    assert profile_page.get_by_role("navigation", name="Settings", exact=True).count() == 0
    assert profile_region.locator(".snapvere-profile-card").count() == 8
    assert profile_region.locator(".snapvere-profile-card[aria-pressed='true'] .snapvere-profile-card-metadata > span").count() == 5
    assert profile_region.locator(".snapvere-profile-columns").evaluate("(el) => {const [left,right]=el.children;const a=left.getBoundingClientRect(),b=right.getBoundingClientRect();return Math.abs(a.top-b.top)<2 && a.width>b.width && a.right<b.left;}")
    assert profile_region.locator(".snapvere-profile-card").first.evaluate("(el) => el.getBoundingClientRect().height >= 148")
    english_screenshot(profile_page, path=str(OUTPUT / "home-wide-recording-profiles.png"))
    for width, height in ((1000, 660), (1120, 740), (860, 560), (640, 480)):
        profile_page.set_viewport_size({"width": width, "height": height})
        assert profile_region.locator(".snapvere-profile-card").count() == 8
        assert profile_region.locator(".snapvere-profile-card").first.evaluate(
            "(el) => getComputedStyle(el).minHeight === '80px'")
        assert profile_region.locator(".snapvere-profile-list").evaluate(
            "(el) => getComputedStyle(el).overflowY === 'visible' && el.scrollWidth <= el.clientWidth + 2")
        assert profile_page.locator(".snapvere-home-content").evaluate(
            "(el) => el.scrollWidth <= el.clientWidth + 2"), (width, height)
        assert profile_page.evaluate(
            "() => document.documentElement.scrollWidth <= innerWidth + 2"), (width, height)
        last_profile = profile_region.locator(".snapvere-profile-card").last
        last_profile.click()
        assert last_profile.get_attribute("aria-pressed") == "true"
    profile_region.get_by_role("button", name="Apply", exact=True).first.click()
    profile_region.get_by_text("Profile applied.", exact=True).wait_for()
    assert profile_page.evaluate("() => !!window.__SNAPVERE_TEST_PROFILE_CURRENT")
    profile_region.get_by_role("button", name="Save current", exact=True).first.click()
    name_input = profile_region.get_by_role("textbox", name="Profile name 1", exact=True)
    name_input.fill("Tutorial project")
    profile_region.get_by_role("button", name="Rename", exact=True).click()
    assert profile_page.evaluate("() => window.__SNAPVERE_TEST_PROFILE_SLOTS[0].name") == "Tutorial project"
    profile_region.get_by_role("button", name="Duplicate 1", exact=True).click()
    profile_page.wait_for_function("() => window.__SNAPVERE_TEST_PROFILE_SLOTS?.[1]?.name === 'Tutorial project'")
    assert profile_region.get_by_role("textbox", name="Profile name 2", exact=True).input_value() == "Tutorial project"
    profile_page.locator(".snapvere-home-nav").get_by_role("button", name="Capture", exact=True).click()
    profile_nav.click()
    assert profile_region.get_by_role("textbox", name="Profile name 1", exact=True).input_value() == "Tutorial project"
    profile_page.locator(".snapvere-home-nav").get_by_role("button", name="Capture", exact=True).click()
    assert not profile_region.is_visible()
    profile_page.close()

    settings = app.new_page()
    settings.goto("http://127.0.0.1:1420/#settings", wait_until="networkidle")
    settings.get_by_role("navigation").get_by_role("button", name="General").wait_for(timeout=30000)
    assert settings.get_by_role("navigation").get_by_role(
        "button", name="Capture settings", exact=True
    ).get_attribute("aria-current") == "page", "Capture should be the default settings page"
    settings.get_by_role("navigation").get_by_role("button", name="Capture settings").focus()
    settings.keyboard.press("ArrowDown")
    assert settings.get_by_role("navigation").get_by_role(
        "button", name="Recording settings", exact=True
    ).get_attribute("aria-current") == "page", "Keyboard sidebar navigation broke"
    settings.get_by_role("navigation").get_by_role("button", name="Capture settings").click()
    settings.wait_for_timeout(1500)
    english_screenshot(settings, path=str(OUTPUT / "settings.png"), full_page=False)
    for tab in ("Hotkeys", "Capture", "Recording", "Save", "Privacy", "About"):
        settings.get_by_role("navigation").get_by_role("button", name=tab + " settings", exact=True).click()
        settings.wait_for_timeout(200)
        english_screenshot(settings, path=str(OUTPUT / ("settings-" + tab.lower() + ".png")))
    # Confirm that Settings reflects native OS registration rather than merely
    # displaying the stored PrintScreen preference.
    settings.get_by_role("navigation").get_by_role(
        "button", name="Hotkeys settings", exact=True
    ).click()
    assert settings.get_by_role("button", name="Use Print Screen", exact=True).is_disabled()
    assert settings.get_by_text(
        "Print Screen opens Snapvere's screen selection.", exact=True
    ).is_visible()

    unavailable = app.new_page()
    unavailable.goto(
        "http://127.0.0.1:1420/?previewPrintScreenTaken=1#settings",
        wait_until="networkidle",
    )
    unavailable.get_by_role("navigation").get_by_role(
        "button", name="Hotkeys settings", exact=True
    ).click()
    retry = unavailable.get_by_role("button", name="Use Print Screen", exact=True)
    retry.wait_for(timeout=20000)
    assert retry.is_enabled(), "Windows-reserved PrintScreen must offer rebind"
    assert unavailable.get_by_text(
        "Print Screen is not registered.", exact=False
    ).is_visible()
    unavailable.screenshot(
        path=str(OUTPUT / "settings-hotkeys-printscreen-unavailable.png")
    )
    retry.click()
    unavailable.get_by_text(
        "PrintScreen reserved by Windows Snipping Tool", exact=False
    ).wait_for(timeout=5000)
    assert retry.is_enabled(), "Failed rebind must leave retry available"
    unavailable.close()

    # Changing Recording to GIF should actually disable microphone/system audio
    # rather than merely drawing grey-looking controls.
    settings.get_by_role("navigation").get_by_role("button", name="Recording settings", exact=True).click()
    assert settings.get_by_role("region", name="Video output", exact=True).is_visible()
    assert settings.get_by_role("region", name="Inputs & options", exact=True).is_visible()
    settings.get_by_role("button", name="GIF", exact=True).click()
    assert settings.get_by_role("slider", name="Quality", exact=True).is_enabled(), (
        "GIF quality slider must control real native GIF output"
    )
    assert settings.get_by_role("switch", name="Record microphone").is_disabled()
    assert settings.get_by_role("switch", name="Record system audio").is_disabled()
    settings.screenshot(path=str(OUTPUT / "settings-recording-gif-disabled.png"))
    settings.get_by_role("button", name="MP4", exact=True).click()
    settings.get_by_role("navigation").get_by_role("button", name="Recording profiles settings", exact=True).click()
    profiles = settings.get_by_role("region", name="Recording profiles", exact=True)
    assert settings.get_by_role("region", name="Video output", exact=True).count() == 0
    profiles.get_by_role("button", name="Presentation", exact=False).click()
    assert profiles.get_by_role("button", name="Presentation", exact=False).get_attribute("aria-pressed") == "true"
    assert profiles.locator(".snapvere-profile-details").get_by_text("Presentation", exact=True).is_visible()
    details = profiles.locator(".snapvere-profile-details")
    details.get_by_role("combobox", name="Frame rate", exact=True).select_option("30")
    details.get_by_role("combobox", name="Format", exact=True).select_option("gif")
    assert details.get_by_role("checkbox", name="Record microphone", exact=True).is_disabled()
    details.get_by_role("combobox", name="Format", exact=True).select_option("mp4")
    details.get_by_role("combobox", name="Frame rate", exact=True).select_option("30")
    profiles.get_by_role("button", name="Apply", exact=True).first.click()
    profiles.get_by_text("Profile applied.", exact=True).wait_for()
    profiles.scroll_into_view_if_needed()
    english_screenshot(settings, path=str(OUTPUT / "settings-recording-profiles.png"))
    settings.get_by_role("navigation").get_by_role("button", name="Recording settings", exact=True).click()
    assert settings.get_by_role("combobox", name="Frame rate", exact=True).input_value() == "30"
    settings.get_by_role("navigation").get_by_role("button", name="About settings", exact=True).click()
    expected_version = json.loads(
        (ROOT / "apps/desktop/package.json").read_text(encoding="utf-8")
    )["version"]
    settings.get_by_text(
        "Snapvere · Version " + expected_version, exact=True
    ).wait_for(timeout=20000)

    # Disabling automatic updates does not mean we verified that the installed
    # version is current. The user must see an idle status until checking.
    automatic = settings.get_by_label("Check automatically on startup")
    automatic.uncheck()
    settings.get_by_text(
        "Automatic checks are off. Use Check for updates to check manually.",
        exact=True,
    ).wait_for(timeout=5000)
    settings.screenshot(path=str(OUTPUT / "settings-updates-automatic-off.png"))
    settings.get_by_role("button", name="Check for updates", exact=True).click()
    settings.get_by_text("You have the latest version.", exact=True).wait_for(timeout=10000)
    assert not automatic.is_checked(), "Manual checks must not re-enable automatic updates"
    automatic.check()

    # Language selector must work across all 12 locales without clipping controls.
    settings.get_by_role("navigation").get_by_role("button", name="General settings").click()
    selector = settings.get_by_role("combobox")  # name changes when the locale changes
    assert selector.locator("option").count() == 12, "Expected 12 selectable languages"
    for language in ("hr", "de", "es", "fr", "it", "pt", "nl", "pl", "cs", "sk", "sl", "en"):
        selector.select_option(language)
        settings.wait_for_function(
            "(code) => document.documentElement.lang === code",
            arg=language,
            timeout=5000,
        )
        assert not settings.evaluate("() => document.documentElement.scrollWidth > window.innerWidth + 2"), (
            f"Settings interface overflows for language {language}"
        )
    settings.screenshot(path=str(OUTPUT / "settings-languages.png"))

    # Dark is invariant, including already-open windows; no obsolete toggle.
    settings.get_by_role("navigation").get_by_role(
        "button", name="General settings", exact=True
    ).click()
    assert settings.get_by_role("button", name="Light", exact=True).count() == 0
    assert settings.evaluate("() => document.documentElement.dataset.theme") == "dark"
    assert page.evaluate("() => document.documentElement.dataset.theme") == "dark"
    settings.screenshot(path=str(OUTPUT / "settings-general-dark.png"))

    # A failed native Stop must not hide the HUD or permanently disable its controls.
    hud = app.new_page()
    hud.goto("http://127.0.0.1:1420/#recbar", wait_until="networkidle")
    stop = hud.get_by_role("button", name="Stop and save", exact=True)
    stop.wait_for(timeout=30000)
    hud.get_by_role("button", name="Colour", exact=True).click()
    assert hud.locator('input[type="range"]').count() == 1, "Recording palette did not expand"
    hud.wait_for_function("() => window.__SNAPVERE_HUD_EXPANDED === true", timeout=5000)
    palette_rect = hud.locator('input[type="range"]').bounding_box()
    assert palette_rect and 0 <= palette_rect["y"] < 740 and (
        palette_rect["y"] + palette_rect["height"] <= 740
    ), "Recording palette is clipped outside the screenshot viewport"
    hud.screenshot(path=str(OUTPUT / "recbar-palette.png"))
    hud.get_by_role("button", name="Colour", exact=True).click()
    stop.click()
    hud.get_by_role("alert").get_by_text("Could not stop recording. Try again.").wait_for(timeout=5000)
    hud.wait_for_function("() => window.__SNAPVERE_HUD_EXPANDED === true", timeout=5000)
    error_rect = hud.get_by_role("alert").bounding_box()
    assert error_rect and 0 <= error_rect["y"] < 740 and (
        error_rect["y"] + error_rect["height"] <= 740
    ), "Recording Stop error alert is clipped outside the screenshot viewport"
    hud.screenshot(path=str(OUTPUT / "recbar-stop-error.png"))
    assert stop.is_enabled(), "Recording HUD must remain usable after Stop IPC fails"
    stop.click()
    hud.wait_for_function("() => window.__SNAPVERE_TEST_STOP_ATTEMPTS === 2", timeout=5000)
    assert hud.get_by_role("alert").count() == 0, "Retry should clear the previous failure"
    hud.close()

    # Deletion refresh must preserve adjacent media navigation, while a
    # completed native operation must not reopen an abandoned workspace.
    deletion = app.new_page()
    deletion.set_viewport_size({"width": 1120, "height": 740})
    deletion.goto("http://127.0.0.1:1420/?previewGalleryParity=1&previewDeleteViewer=1", wait_until="networkidle")
    deletion.get_by_role("button", name="View screenshot: Parity capture", exact=True).click()
    deleting_view = deletion.get_by_role("region", name="Parity capture", exact=True)
    delete_button = deleting_view.get_by_role("button", name="Delete", exact=True)
    delete_button.click()
    deletion.wait_for_function("() => typeof window.__SNAPVERE_TEST_RELEASE_DELETE === 'function'")
    assert delete_button.is_disabled()
    deletion.evaluate("() => window.__SNAPVERE_TEST_RELEASE_DELETE()")
    recording_view = deletion.get_by_role("region", name="Parity recording", exact=True)
    recording_view.wait_for()
    assert deletion.locator(".snapvere-app-brandbar").count() == 1
    recording_view.get_by_role("button", name="Delete", exact=True).click()
    deletion.wait_for_function("() => window.__SNAPVERE_TEST_DELETE_ATTEMPTS?.length === 2")
    deletion.locator(".snapvere-home-nav").get_by_role("button", name="Settings", exact=True).click()
    deletion.locator(".snapvere-home-settings").wait_for()
    deletion.evaluate("() => window.__SNAPVERE_TEST_RELEASE_DELETE()")
    deletion.wait_for_function("() => window.__SNAPVERE_TEST_DELETED?.length === 2")
    assert deletion.locator(".snapvere-home-settings").is_visible()
    assert not recording_view.is_visible()
    deletion.close()

    # The editor shows an existing, real React UI screenshot as its test image.
    # The preview transport is mocked: this is a UI render, not a native capture test.
    editor = app.new_page()
    editor_path = b64encode(b"Snapvere-frontend-preview.png").decode("ascii")
    editor.goto("http://127.0.0.1:1420/#editor?p=" + editor_path, wait_until="networkidle")
    editor.wait_for_function(
        "() => document.querySelector('canvas')?.width >= 900"
        " && !document.body.textContent.includes('could not be loaded')", timeout=20000
    )
    tools = editor.get_by_role("group", name="Annotation tools")
    assert tools.get_by_role("button").count() == 13
    for name in ("Select", "Eyedropper", "Arrow", "Rectangle", "Ellipse", "Numbered step", "Line",
                 "Pen", "Marker", "Pixelation (not secure redaction)", "Blur (not secure redaction)",
                 "Opaque redaction", "Text"):
        assert tools.get_by_role("button", name=name, exact=True).is_visible()
    assert editor.get_by_role("complementary", name="Layers").is_visible()
    assert editor.get_by_role("group", name="Annotation colors").get_by_role("button").count() == 7
    assert editor.get_by_role("button", name="Save image as a new file").is_enabled()
    assert not editor.evaluate("() => document.documentElement.scrollWidth > window.innerWidth + 2"), (
        "Editor overflows horizontally"
    )
    english_screenshot(editor, path=str(OUTPUT / "editor.png"))
    # Exercise the actual canvas, not just mocked draw calls. The project keeps
    # annotations editable but does not embed the original or a preview.
    canvas = editor.locator("canvas")
    box = canvas.bounding_box()
    assert box is not None
    # Inline annotation input must not create another modal or brandbar.
    tools.get_by_role("button", name="Text", exact=True).click()
    editor.mouse.click(box["x"] + box["width"] * .3, box["y"] + box["height"] * .3)
    annotation = editor.get_by_role("region", name="Add annotation text", exact=True)
    annotation.wait_for()
    assert editor.locator("dialog[open]").count() == 0
    assert editor.locator(".snapvere-app-brandbar").count() == 1
    annotation.get_by_role("textbox", name="Text", exact=True).fill("Inline annotation")
    annotation.get_by_role("button", name="Add text", exact=True).click()
    annotation.wait_for(state="hidden")
    editor.get_by_title("Undo (Ctrl+Z)", exact=True).click()
    box = canvas.bounding_box()
    assert box is not None
    # Real photographic blur must alter actual pixels and undo exactly.
    before_blur = canvas.evaluate("(c) => c.toDataURL('image/png')")
    tools.get_by_role("button", name="Blur (not secure redaction)", exact=True).click()
    editor.mouse.move(box["x"] + box["width"] * .10, box["y"] + box["height"] * .10)
    editor.mouse.down()
    editor.mouse.move(box["x"] + box["width"] * .65, box["y"] + box["height"] * .65, steps=3)
    editor.mouse.up()
    editor.wait_for_function("(before) => document.querySelector('canvas').toDataURL('image/png') !== before", arg=before_blur)
    editor.keyboard.press("Control+z")
    editor.wait_for_function("(before) => document.querySelector('canvas').toDataURL('image/png') === before", arg=before_blur)
    tools.get_by_role("button", name="Opaque redaction").click()
    editor.mouse.move(box["x"] + box["width"] * .20, box["y"] + box["height"] * .20)
    editor.mouse.down()
    editor.mouse.move(box["x"] + box["width"] * .45, box["y"] + box["height"] * .45, steps=4)
    editor.mouse.up()
    pixel = """() => {
      const c = document.querySelector('canvas');
      return Array.from(c.getContext('2d').getImageData(Math.floor(c.width*.3), Math.floor(c.height*.3), 1, 1).data);
    }"""
    editor.wait_for_function(pixel.replace("return Array.from", "return JSON.stringify(Array.from").replace(".data);", ".data)) === '[0,0,0,255]';"))
    tools.get_by_role("button", name="Eyedropper", exact=True).click()
    editor.mouse.click(box["x"] + box["width"] * .30, box["y"] + box["height"] * .30)
    assert editor.get_by_label("Color", exact=True).input_value() == "#000000"
    editor.get_by_role("button", name="Save project").click()
    editor.get_by_text("Project saved", exact=True).wait_for()
    editor.get_by_label("Autosave recovery draft (local)", exact=True).check()
    editor.get_by_text("Recovery draft saved", exact=True).wait_for()
    editor.reload(wait_until="networkidle")
    editor.get_by_role("button", name="Open project").wait_for()
    editor.wait_for_function("() => !Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Open project')?.disabled && document.querySelector('canvas')?.width >= 900")
    editor.get_by_role("button", name="Open project").click()
    editor.get_by_text("Project opened", exact=True).wait_for()
    assert editor.get_by_label("Color", exact=True).input_value() == "#000000"
    editor.get_by_role("button", name="Recover draft", exact=True).click()
    editor.get_by_text("Project opened", exact=True).wait_for()
    assert editor.evaluate(pixel) == [0, 0, 0, 255], "Reopened project lost opaque redaction"
    editor.keyboard.press("Control+z")
    editor.keyboard.press("Control+y")
    editor.wait_for_function(pixel.replace("return Array.from", "return JSON.stringify(Array.from").replace(".data);", ".data)) === '[0,0,0,255]';"))
    # Transform the actual flattened canvas, including opaque redaction.
    panel = editor.locator("details").filter(has_text="Output transformations")
    panel.locator("summary").click()
    dims = editor.locator("canvas").evaluate("(c) => ({w:c.width,h:c.height})")
    panel.get_by_role("spinbutton", name="X (px)", exact=True).fill(str(int(dims["w"]*.25)))
    panel.get_by_role("spinbutton", name="Y (px)", exact=True).fill(str(int(dims["h"]*.25)))
    panel.get_by_role("spinbutton", name="W (px)", exact=True).first.fill("20")
    panel.get_by_role("spinbutton", name="H (px)", exact=True).first.fill("10")
    panel.get_by_label("Rotation", exact=True).select_option("90")
    panel.get_by_label("Flip horizontally", exact=True).check()
    panel.get_by_role("spinbutton", name="W (px)", exact=True).last.fill("40")
    panel.get_by_role("spinbutton", name="H (px)", exact=True).last.fill("80")
    panel.get_by_role("button", name="Preview output", exact=True).click()
    rendered = panel.get_by_role("img", name="Preview output", exact=True)
    rendered.wait_for()
    rendered.evaluate("(img) => img.decode()")
    result = rendered.evaluate("""img => {
      const c=document.createElement('canvas'); c.width=img.naturalWidth; c.height=img.naturalHeight;
      const ctx=c.getContext('2d'); ctx.drawImage(img,0,0);
      const data=ctx.getImageData(0,0,c.width,c.height).data;
      return {width:c.width,height:c.height,opaqueBlack:data.every((v,i)=>v===(i%4===3?255:0))};
    }""")
    assert result == {"width":40,"height":80,"opaqueBlack":True}, result
    assert editor.evaluate(pixel) == [0,0,0,255]
    editor.get_by_role("button", name="Save project").click()
    editor.get_by_text("Project saved", exact=True).wait_for()
    panel.get_by_role("button", name="Reset output", exact=True).click()
    rendered.wait_for(state="detached")
    editor.get_by_role("button", name="Open project").click()
    editor.get_by_text("Project opened", exact=True).wait_for()
    assert panel.get_by_label("Rotation", exact=True).input_value() == "90"
    assert panel.get_by_role("spinbutton", name="W (px)", exact=True).last.input_value() == "40"
    editor.get_by_title("Undo (Ctrl+Z)", exact=True).click()
    assert panel.get_by_label("Rotation", exact=True).input_value() == "0"
    editor.get_by_title("Redo (Ctrl+Y)", exact=True).click()
    assert panel.get_by_label("Rotation", exact=True).input_value() == "90"
    editor.get_by_role("button", name="Recover previous saved project", exact=True).click()
    editor.get_by_text("Project opened", exact=True).wait_for()
    assert panel.get_by_label("Rotation", exact=True).input_value() == "0"
    portable = editor.locator("details").filter(has_text="Export editable project / Import editable project")
    portable.locator("summary").click()
    panel.get_by_label("Rotation", exact=True).select_option("270")
    portable.get_by_role("button", name="Export editable project", exact=True).click()
    editor.get_by_text("Project saved", exact=True).wait_for()
    sidecar = editor.evaluate("JSON.parse(window.__SNAPVERE_TEST_PORTABLE_PROJECT)")
    assert sidecar["version"] == 2 and sidecar["present"]["transform"]["rotation"] == 270
    panel.get_by_label("Rotation", exact=True).select_option("0")
    portable.get_by_role("button", name="Import editable project", exact=True).click()
    editor.get_by_text("Project opened", exact=True).wait_for()
    assert panel.get_by_label("Rotation", exact=True).input_value() == "270"
    # Presets use the real flattened export pipeline; no simulated platform upload.
    panel.get_by_role("button", name="Reels / Shorts · 9:16 · 1080 × 1920", exact=True).click()
    assert panel.get_by_label("Rotation", exact=True).input_value() == "0"
    assert panel.get_by_role("spinbutton", name="W (px)", exact=True).last.input_value() == "1080"
    assert panel.get_by_role("spinbutton", name="H (px)", exact=True).last.input_value() == "1920"
    panel.get_by_role("button", name="Preview output", exact=True).click()
    social = panel.get_by_role("img", name="Preview output", exact=True)
    social.wait_for()
    social.evaluate("(img) => img.decode()")
    assert social.evaluate("img => [img.naturalWidth,img.naturalHeight]") == [1080,1920]
    assert editor.evaluate(pixel) == [0,0,0,255], "Social preset altered source redaction"
    editor.get_by_title("Undo (Ctrl+Z)", exact=True).click()
    assert panel.get_by_label("Rotation", exact=True).input_value() == "270"
    editor.get_by_title("Redo (Ctrl+Y)", exact=True).click()
    assert panel.get_by_role("spinbutton", name="H (px)", exact=True).last.input_value() == "1920"
    editor.get_by_role("button", name="Save project").click()
    editor.get_by_text("Project saved", exact=True).wait_for()
    panel.get_by_role("button", name="Reset output", exact=True).click()
    editor.get_by_role("button", name="Open project").click()
    editor.get_by_text("Project opened", exact=True).wait_for()
    assert panel.get_by_role("spinbutton", name="H (px)", exact=True).last.input_value() == "1920"
    # Reuse known wholly-redacted crop to verify actual output effects.
    panel.get_by_role("button", name="Reset output", exact=True).click()
    panel.get_by_role("spinbutton", name="X (px)", exact=True).fill(str(int(dims["w"]*.25)))
    panel.get_by_role("spinbutton", name="Y (px)", exact=True).fill(str(int(dims["h"]*.25)))
    panel.get_by_role("spinbutton", name="W (px)", exact=True).first.fill("20")
    panel.get_by_role("spinbutton", name="H (px)", exact=True).first.fill("10")
    for effect in ("grayscale", "sepia", "contrast"):
        panel.get_by_label("Image effects", exact=True).select_option(effect)
        panel.get_by_role("button", name="Preview output", exact=True).click()
        rendered.wait_for()
        rendered.evaluate("(img) => img.decode()")
        assert rendered.evaluate("""img => {
          const c=document.createElement('canvas'); c.width=img.naturalWidth; c.height=img.naturalHeight;
          const ctx=c.getContext('2d'); ctx.drawImage(img,0,0);
          return ctx.getImageData(0,0,c.width,c.height).data.every((v,i)=>v===(i%4===3?255:0));
        }"""), effect
    panel.get_by_label("Image effects", exact=True).select_option("original")
    editor.evaluate("() => Object.keys(localStorage).filter(k => k.startsWith('snapvere.image-project.v1.') || k.startsWith('snapvere.image-recovery.v1.') || k.startsWith('snapvere-preview-native-project.') || k.startsWith('snapvere.image-project.v2.') || k.startsWith('snapvere.image-recovery.v2.') || k === 'snapvere.editor-preferences.v1').forEach(k => localStorage.removeItem(k))")
    # A light OS preference and legacy light storage must still render the dark app.
    # These are synthetic browser previews, not Windows/WebView2 acceptance.
    light = browser.new_context(viewport={"width": 1120, "height": 740},
                                device_scale_factor=1, color_scheme="light", reduced_motion="reduce")
    light.add_init_script("try { localStorage.setItem('snapvere-theme', 'light'); } catch {}")
    light.add_init_script("window.__SNAPVERE_EDITOR_IMAGE = " + json.dumps(editor_uri))
    light.add_init_script(TAURI_PREVIEW.replace("__SIGNED_UPDATE_CATALOG__", signed_preview_catalog()))
    light_home = light.new_page()
    light_home.goto("http://127.0.0.1:1420/", wait_until="networkidle")
    light_home.get_by_role("group", name="Capture actions").get_by_role(
        "button", name="Capture region", exact=True
    ).wait_for(timeout=30000)
    light_home.wait_for_function("() => document.documentElement.dataset.theme === 'dark'")
    assert light_home.evaluate("() => localStorage.getItem('snapvere-theme')") == "dark"
    style = light_home.evaluate("""() => ({
      border: getComputedStyle(document.documentElement).getPropertyValue('--brand-border').trim(),
      brandbar: getComputedStyle(document.querySelector('.snapvere-app-brandbar')).backgroundColor,
      primaryText: getComputedStyle(document.querySelector('.snapvere-action-card--primary')).color
    })""")
    assert style["border"] == "rgba(164, 141, 255, 0.19)", style
    assert not style["brandbar"].startswith("rgba(255, 255, 255,"), style
    assert style["primaryText"] == "rgb(255, 255, 255)", style
    assert not light_home.evaluate("() => document.documentElement.scrollWidth > innerWidth + 2")
    light_home.screenshot(path=str(OUTPUT / "home-legacy-light-host.png"))
    light_home.locator(".snapvere-home-account").get_by_role("button", name="Sign in", exact=True).click()
    light_dialog = light_home.get_by_role("dialog")
    light_dialog.get_by_label("Password", exact=True).wait_for()
    english_screenshot(light_home, path=str(OUTPUT / "auth-sign-in-legacy-light-host.png"))
    light_dialog.get_by_role("button", name="Close", exact=True).click()
    light_dialog.wait_for(state="hidden")
    light_home.get_by_role("group", name="Capture actions").get_by_role(
        "button", name="Capture region", exact=True
    ).hover()
    light_home.screenshot(path=str(OUTPUT / "home-hover-legacy-light-host.png"))

    light_settings = light.new_page()
    light_settings.goto("http://127.0.0.1:1420/#settings", wait_until="networkidle")
    light_settings.get_by_role("navigation").get_by_role(
        "button", name="Capture settings", exact=True
    ).wait_for(timeout=30000)
    for tab in ("Capture", "Recording", "Save", "Hotkeys", "General", "Privacy", "About"):
        light_settings.get_by_role("navigation").get_by_role(
            "button", name=tab + " settings", exact=True
        ).click()
        light_settings.wait_for_timeout(180)
        if tab == "General":
            assert light_settings.get_by_role("button", name="Light", exact=True).count() == 0
        assert light_settings.evaluate("() => document.documentElement.dataset.theme") == "dark"
        light_settings.screenshot(path=str(OUTPUT / ("settings-" + tab.lower() + "-legacy-light-host.png")))
        assert not light_settings.evaluate(
            "() => document.documentElement.scrollWidth > innerWidth + 2"
        ), f"Legacy light host Settings overflows in {tab}"
    light_settings.get_by_role("navigation").get_by_role(
        "button", name="General settings", exact=True
    ).click()
    assert light_settings.evaluate("() => document.documentElement.dataset.theme") == "dark"
    light_settings.screenshot(path=str(OUTPUT / "settings-legacy-light-host.png"))

    light_editor = light.new_page()
    light_editor.goto("http://127.0.0.1:1420/#editor?p=" + editor_path, wait_until="networkidle")
    light_editor.wait_for_function("() => document.querySelector('canvas')?.width >= 900",
                                   timeout=20000)
    assert light_editor.evaluate("() => document.documentElement.dataset.theme") == "dark"
    light_editor.screenshot(path=str(OUTPUT / "editor-legacy-light-host.png"))
    light.close()
    app.close()
    compact = browser.new_context(viewport={"width": 920, "height": 650},
                                  device_scale_factor=1, color_scheme="dark", reduced_motion="reduce")
    compact.add_init_script(TAURI_PREVIEW.replace("__SIGNED_UPDATE_CATALOG__", signed_preview_catalog()))
    compact_page = compact.new_page()
    compact_page.goto("http://127.0.0.1:1420/", wait_until="networkidle")
    compact_page.get_by_role("group", name="Capture actions").get_by_role("button", name="Capture region").wait_for(timeout=30000)
    english_screenshot(compact_page, path=str(OUTPUT / "home-compact.png"))
    compact.close()
    # Chromium scale fixtures approximate the CSS work area of a 1920x1080
    # display at Windows 125–200% scaling. They do not prove native DPI behavior.
    for scale in (1, 1.25, 1.5, 1.75, 2):
        dpi = browser.new_context(viewport={"width": int(1920/scale), "height": int(1080/scale)},
                                  device_scale_factor=scale, color_scheme="dark", reduced_motion="reduce")
        dpi.add_init_script(TAURI_PREVIEW.replace("__SIGNED_UPDATE_CATALOG__", signed_preview_catalog()))
        dpi_page = dpi.new_page()
        dpi_page.goto("http://127.0.0.1:1420/", wait_until="networkidle")
        dpi_nav = dpi_page.get_by_role("navigation", name="Library")
        dpi_nav.get_by_role("button", name="Library", exact=True).click()
        for control in ("Open capture folder", "Import from clipboard", "Import media"):
            button = dpi_page.get_by_role("button", name=control, exact=True)
            button.scroll_into_view_if_needed()
            assert button.is_visible(), (scale, control)
            assert button.evaluate("(el) => {const r=el.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth+2 && r.top>=0 && r.bottom<=innerHeight+2;}"), (scale, control)
        assert dpi_page.evaluate("() => {const el=document.querySelector('.snapvere-home-content');return el.scrollWidth<=el.clientWidth+2;}"), scale
        dpi_page.locator(".snapvere-home-account").get_by_role("button", name="Sign in", exact=True).click()
        dpi_dialog = dpi_page.get_by_role("dialog")
        dpi_dialog.get_by_label("Password", exact=True).wait_for()
        assert dpi_dialog.evaluate("(el) => {const r=el.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth+2 && r.top>=0 && r.bottom<=innerHeight+2 && el.scrollWidth<=el.clientWidth+2;}"), scale
        dpi_page.keyboard.press("Escape")
        dpi_dialog.wait_for(state="hidden")
        assert dpi_page.evaluate("() => {const el=document.querySelector('.snapvere-home-content');return el.scrollWidth<=el.clientWidth+2;}"), scale
        dpi.close()

    # Compare the unified app with the same platform-specific IPC contract at the
    # same viewport. These are deterministic Chromium fixtures, NOT real OS QA.
    parity_report = []
    for edition, port in (("unified", 1420),):
        for theme in ("dark", "light"):
            card_paths = []
            geometry = []
            card_states = []
            for platform in ("windows", "linux"):
                context = browser.new_context(
                    viewport={"width": 1120, "height": 740},
                    device_scale_factor=1, color_scheme=theme, reduced_motion="reduce",
                    locale="en-GB", timezone_id="UTC",
                )
                context.add_init_script(
                    "localStorage.setItem('snapvere-theme', " + json.dumps(theme) + ")"
                )
                context.add_init_script("window.__SNAPVERE_EDITOR_IMAGE = " + json.dumps(editor_uri))
                context.add_init_script(TAURI_PREVIEW.replace("__SIGNED_UPDATE_CATALOG__", signed_preview_catalog()))
                gallery = context.new_page()
                gallery.goto(
                    f"http://127.0.0.1:{port}/?previewGalleryParity=1"
                    + ("&previewLinux=1" if platform == "linux" else ""),
                    wait_until="networkidle",
                )
                gallery.wait_for_function(
                    "(theme) => document.documentElement.dataset.theme === theme",
                    arg="dark",
                )
                image_card = gallery.get_by_role("group", name="Parity capture", exact=True)
                video_card = gallery.get_by_role("group", name="Parity recording", exact=True)
                image_card.wait_for(timeout=30000)
                video_card.wait_for(timeout=30000)
                gallery.wait_for_function(
                    "() => { const img = document.querySelector('img[alt=\"Parity capture\"]'); "
                    "return img && img.complete && img.naturalWidth > 0; }"
                )
                image = image_card.locator("img")
                assert image.evaluate("(img) => getComputedStyle(img).objectFit") == "contain"
                assert video_card.get_by_role("img", name="Preview unavailable").count() == 1
                assert video_card.get_by_text("2.5 GB", exact=False).count() == 1
                assert not gallery.evaluate("() => document.documentElement.scrollWidth > innerWidth + 2")
                assert gallery.get_by_role("button", name="Batch workspace", exact=True).count() == 1
                # Compare the same resting state and wait for actual decoded
                # image and fonts, rather than assuming networkidle implies paint.
                gallery.mouse.move(0, 0)
                gallery.evaluate("() => document.fonts.ready.then(() => true)")
                image.evaluate("img => img.decode()")
                image_card.scroll_into_view_if_needed()
                gallery.wait_for_function(
                    "() => { const card = document.querySelector('[aria-label=\"Parity capture\"]'); "
                    "return card && !card.matches(':hover') && !card.matches(':focus-within'); }"
                )
                gallery.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
                geometry.append([image_card.bounding_box(), video_card.bounding_box()])
                card_states.append(image_card.evaluate("""card => ({
                  theme: document.documentElement.dataset.theme,
                  language: document.documentElement.lang,
                  text: card.innerText,
                  hover: card.matches(':hover'),
                  focus: card.matches(':focus-within'),
                  fontStatus: document.fonts.status,
                  rect: card.getBoundingClientRect().toJSON(),
                  image: {width: card.querySelector('img').naturalWidth,
                          height: card.querySelector('img').naturalHeight},
                  style: {background: getComputedStyle(card).background,
                          border: getComputedStyle(card).borderColor,
                          transform: getComputedStyle(card).transform}
                })"""))
                gallery.screenshot(path=str(OUTPUT / f"parity-{edition}-{platform}-{theme}.png"), animations="disabled")
                card_path = OUTPUT / f"parity-card-{edition}-{platform}-{theme}.png"
                image_card.screenshot(path=str(card_path), animations="disabled")
                card_paths.append(card_path)
                # Browser fixtures assert real pointer gestures and IPC IDs,
                # not the native Shell/GTK destination transfer.
                if edition == "unified":
                    grip = image_card.get_by_role("button", name="Drag files out (copy): Parity capture", exact=True)
                    grip.wait_for()
                    grip.scroll_into_view_if_needed()
                    rect = grip.bounding_box()
                    assert rect is not None
                    gallery.mouse.move(rect["x"] + rect["width"] / 2, rect["y"] + rect["height"] / 2)
                    gallery.mouse.down()
                    gallery.mouse.move(rect["x"] + rect["width"] / 2 + 12, rect["y"] + rect["height"] / 2, steps=4)
                    gallery.mouse.up()
                    gallery.wait_for_function("() => window.__SNAPVERE_TEST_NATIVE_DRAGS?.length === 1")
                    assert gallery.evaluate("() => window.__SNAPVERE_TEST_NATIVE_DRAGS[0]") == ["parity-image"]
                    gallery.evaluate("() => window.__TAURI_INTERNALS__.previewEmitNative('snapvere:drop-hover', true)")
                    hover = gallery.get_by_role("status", name="Drop files here to import", exact=True)
                    hover.wait_for()
                    gallery.evaluate("() => window.__TAURI_INTERNALS__.previewEmitNative('snapvere:drop-hover', false)")
                    hover.wait_for(state="hidden")
                    gallery.evaluate("() => window.__TAURI_INTERNALS__.previewEmitNative('snapvere:drop-busy', true)")
                    gallery.get_by_text("Importing dropped files…", exact=True).wait_for()
                    gallery.evaluate("() => { window.__TAURI_INTERNALS__.previewEmitNative('snapvere:drop-busy', false); window.__TAURI_INTERNALS__.previewEmitNative('snapvere:drop-result', {imported:1,rejected:1}); }")
                    gallery.get_by_text("Imported: 1 · Rejected: 1", exact=True).wait_for()
                # Exercise actual keyboard dispatch, not just a source-code pattern.
                open_capture = image_card.get_by_role("button", name="View screenshot: Parity capture", exact=True)
                open_capture.focus()
                gallery.keyboard.press("Control+f")
                assert gallery.locator('[aria-keyshortcuts="Control+F Meta+F"]').evaluate(
                    "(element) => document.activeElement === element"
                ), "Global search shortcut failed with a gallery card focused"
                open_capture.focus()
                before_refresh = gallery.evaluate("() => window.__SNAPVERE_TEST_GALLERY_REQUESTS")
                gallery.keyboard.press("F5")
                gallery.wait_for_function(
                    "(before) => window.__SNAPVERE_TEST_GALLERY_REQUESTS > before", arg=before_refresh
                )
                open_capture.wait_for()
                open_capture.focus()
                gallery.keyboard.press("Shift+F10")
                actions_dialog = gallery.get_by_role("dialog")
                actions_dialog.wait_for()
                actions_dialog.get_by_role("button", name="Cancel", exact=True).click()
                actions_dialog.wait_for(state="hidden")
                open_capture.click()
                media_workspace = gallery.get_by_role("region", name="Parity capture", exact=True)
                media_workspace.wait_for()
                assert media_workspace.evaluate("(el) => !!el.closest('.snapvere-home-content') && getComputedStyle(el).position !== 'fixed'")
                assert gallery.locator(".snapvere-app-brandbar").is_visible()
                assert gallery.locator(".snapvere-home-nav").is_visible()
                assert not image_card.is_visible()
                assert media_workspace.get_by_role("button", name="Copy image", exact=True).is_visible()
                gallery.keyboard.press("Escape")
                media_workspace.wait_for(state="hidden")
                open_capture.wait_for()
                open_capture.click()
                media_workspace.wait_for()
                gallery.get_by_role("navigation", name="Library").get_by_role("button", name="Capture", exact=True).click()
                media_workspace.wait_for(state="hidden")
                open_capture.wait_for()
                if edition == "unified":
                    index_panel = gallery.locator("details").filter(has=gallery.get_by_text("Library indexing", exact=True))
                    gallery.get_by_role("navigation", name="Library").get_by_role("button", name="Library indexing", exact=True).click()
                    index_panel.get_by_role("button", name="Index library", exact=True).click()
                    index_panel.get_by_text("Indexing finished", exact=True).wait_for()
                    index_panel.get_by_text("Processed: 2/2", exact=True).wait_for()
                    index_panel.get_by_text("Unavailable files: 1", exact=False).wait_for()
                    assert gallery.evaluate("() => window.__SNAPVERE_TEST_INDEX_PAGES") == [
                        None, {"afterId": "parity-image", "revision": "fixture", "scanId": "fixture-scan"}
                    ]
                    gallery.get_by_role("navigation", name="Library").get_by_role("button", name="Library", exact=True).click()
                    gallery.get_by_role("button", name="Select captures", exact=True).click()
                    gallery.get_by_role("button", name="Select loaded", exact=True).click()
                    metadata = gallery.locator("details").filter(has=gallery.get_by_text("Batch metadata", exact=True))
                    metadata.locator("summary").click()
                    metadata.get_by_role("textbox", name="Tag", exact=True).fill("preview-tag")
                    metadata.get_by_role("button", name="Add tag", exact=True).click()
                    metadata.get_by_text("Selection updated.", exact=True).wait_for()
                    assert gallery.evaluate("() => window.__SNAPVERE_TEST_METADATA_ATTEMPTS[0]") == {
                        "ids": ["parity-image", "parity-recording"], "tag": "preview-tag", "add": True
                    }
                    metadata.locator("summary").click()
                    manual = gallery.locator("details").filter(has=gallery.get_by_text("My collections", exact=False))
                    gallery.get_by_role("navigation", name="Library").get_by_role("button", name="My collections", exact=True).click()
                    manual.get_by_role("textbox", name="Collection name").fill("Preview project")
                    manual.get_by_role("button", name="Create", exact=True).click()
                    manual.get_by_role("button", name="Preview project · 0", exact=True).wait_for()
                    manual.get_by_role("button", name="Add selection", exact=True).click()
                    manual.get_by_role("button", name="Preview project · 2", exact=True).wait_for()
                    assert gallery.evaluate("() => window.__SNAPVERE_TEST_MANUAL_MEMBERS") == [
                        "parity-image", "parity-recording"
                    ]
                    manual.get_by_role("button", name="Remove selection", exact=True).click()
                    manual.get_by_role("button", name="Preview project · 0", exact=True).wait_for()
                    manual.get_by_role("button", name="Delete collection", exact=True).click()
                    manual.get_by_text("Delete collection only? Media files will be retained.", exact=True).wait_for()
                    manual.get_by_role("button", name="Delete collection", exact=True).last.click()
                    manual.get_by_role("button", name="Preview project · 0", exact=True).wait_for(state="hidden")
                    gallery.get_by_role("navigation", name="Library").get_by_role("button", name="Library", exact=True).click()
                    export_button = gallery.get_by_role("button", name="Export to folder", exact=True)
                    export_button.click()
                    gallery.wait_for_function("() => window.__SNAPVERE_TEST_BATCH_ATTEMPTS?.length === 1")
                    gallery.get_by_text("Selected: 2 / 100", exact=True).wait_for()
                    export_button.click()
                    gallery.get_by_text("Selected: 1 / 100", exact=True).wait_for()
                    gallery.locator("details summary").filter(has_text="1/2").click()
                    assert gallery.locator("details[open] li").count() == 2
                    export_button.click()
                    gallery.get_by_text("Selected: 0 / 100", exact=True).wait_for()
                    assert gallery.evaluate("() => window.__SNAPVERE_TEST_BATCH_ATTEMPTS[2]") == [
                        "parity-recording"
                    ], "Only the failed capture must be retried"
                    gallery.get_by_role("button", name="Select loaded", exact=True).click()
                    metadata.locator("summary").click()
                    duplicate = metadata.get_by_role("button", name="Duplicate", exact=True)
                    duplicate.click()
                    gallery.get_by_text("Selected: 1 / 100", exact=True).wait_for()
                    metadata.get_by_text("Duplicate: 1/2", exact=False).wait_for()
                    duplicate.click()
                    gallery.get_by_text("Selected: 0 / 100", exact=True).wait_for()
                    assert gallery.evaluate("() => window.__SNAPVERE_TEST_FILE_BATCH_ATTEMPTS.duplicate_gallery_batch[1]") == ["parity-recording"]
                    gallery.get_by_role("button", name="Select loaded", exact=True).click()
                    move = metadata.get_by_role("button", name="Move to folder", exact=True)
                    move.click()
                    gallery.wait_for_function("() => window.__SNAPVERE_TEST_FILE_BATCH_ATTEMPTS.move_gallery_batch?.length === 1")
                    gallery.get_by_text("Selected: 2 / 100", exact=True).wait_for()
                    move.click()
                    gallery.get_by_text("Selected: 1 / 100", exact=True).wait_for()
                    move.click()
                    gallery.get_by_text("Selected: 0 / 100", exact=True).wait_for()
                    assert gallery.evaluate("() => window.__SNAPVERE_TEST_FILE_BATCH_ATTEMPTS.move_gallery_batch[2]") == ["parity-recording"]
                    gallery.get_by_role("button", name="Select loaded", exact=True).click()
                    delete_selection = metadata.get_by_role("button", name="Delete selection", exact=True)
                    delete_selection.click()
                    gallery.wait_for_function("() => window.__SNAPVERE_TEST_DELETE_BATCH_ATTEMPTS?.length === 1")
                    gallery.get_by_text("Selected: 2 / 100", exact=True).wait_for()
                    delete_selection.click()
                    gallery.get_by_text("Selected: 0 / 100", exact=True).wait_for()
                    metadata.get_by_text("Delete selection: 2/2", exact=True).wait_for()
                    metadata.locator("summary").click()
                restore_button = gallery.get_by_role("button", name="Restore last removed capture", exact=True)
                if platform == "linux":
                    # Recovery must be reachable from both Library and Capture.
                    gallery.get_by_role("navigation", name="Library").get_by_role("button", name="Capture", exact=True).click()
                    assert restore_button.is_visible()
                    gallery.get_by_role("navigation", name="Library").get_by_role("button", name="Library", exact=True).click()
                    assert restore_button.is_visible()
                    restore_button.click()
                    gallery.wait_for_function("() => window.__SNAPVERE_TEST_RESTORE_ATTEMPTS === 1")
                    gallery.get_by_text("Capture restored.", exact=True).wait_for()
                else:
                    assert restore_button.count() == 0
                context.close()
            # Preserve exact mismatch evidence even if this assertion stops
            # the full screenshot workflow. Do not mask pixels or accept drift.
            report_dir = ROOT / "docs" / "visual-audit"
            report_dir.mkdir(parents=True, exist_ok=True)
            with Image.open(card_paths[0]) as first, Image.open(card_paths[1]) as second:
                same_size = first.size == second.size
                delta = ImageChops.difference(first.convert("RGB"), second.convert("RGB")) if same_size else None
                equal_pixels = delta is not None and delta.getbbox() is None
                if geometry[0] != geometry[1] or not equal_pixels:
                    prefix = f"parity-failure-{edition}-{theme}"
                    for platform, path in zip(("windows", "linux"), card_paths):
                        copyfile(path, report_dir / f"{prefix}-{platform}.png")
                    if delta is not None:
                        delta.save(report_dir / f"{prefix}-diff.png")
                    (report_dir / f"{prefix}.json").write_text(json.dumps({
                        "geometry": geometry, "states": card_states,
                        "sizes": [first.size, second.size],
                        "differenceBounds": delta.getbbox() if delta is not None else None,
                    }, indent=2) + "\n", encoding="utf-8")
                assert geometry[0] == geometry[1], (edition, theme, geometry)
                assert same_size, (edition, theme, first.size, second.size)
                assert equal_pixels, f"Shared gallery card differs in {edition}/{theme} platform fixtures"
            parity_report.append({"edition": edition, "theme": theme, "mock_geometry_equal": True,
                                  "mock_card_pixels_equal": True, "native_qa": False})
            # Small cropped evidence is not a full-screen preview; don't mix it
            # with the existing minimum-size screenshot inventory.
            for card_path in card_paths:
                card_path.unlink()
    report_dir = ROOT / "docs" / "visual-audit"
    report_dir.mkdir(parents=True, exist_ok=True)
    (report_dir / "cross-edition-platform-fixtures.json").write_text(
        json.dumps({"kind": "chromium-mocked-platform-contracts", "checks": parity_report}, indent=2) + "\n",
        encoding="utf-8",
    )
    # Exercise the ACTUAL React screenshot overlay using the actual current desktop preview
    # transported through the same in-memory RGBA wire format as the Rust IPC.
    # This verifies a visible, non-black frozen frame without pretending that
    # the preview harness can exercise native Windows display capture.
    frame_context = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1, color_scheme="dark", reduced_motion="reduce")
    frame_context.add_init_script("window.__SNAPVERE_EDITOR_IMAGE = " + json.dumps(editor_uri))
    frame_context.add_init_script(TAURI_PREVIEW.replace("__SIGNED_UPDATE_CATALOG__", signed_preview_catalog()))
    frame_page = frame_context.new_page()
    frame_page.goto("http://127.0.0.1:1420/", wait_until="networkidle")
    frame_page.get_by_role("group", name="Capture actions").get_by_role("button", name="Capture region").wait_for(timeout=30000)
    preview_frame = "data:image/png;base64," + b64encode(english_screenshot(frame_page)).decode("ascii")
    frame_context.close()
    selection = browser.new_context(
        viewport={"width": 1440, "height": 900}, device_scale_factor=1,
        color_scheme="dark"
    )
    selection.add_init_script(TAURI_PREVIEW.replace("__SIGNED_UPDATE_CATALOG__", signed_preview_catalog()))
    selection.add_init_script("window.__SNAPVERE_PREVIEW_FRAME_URL = " + json.dumps(preview_frame))
    capture_page = selection.new_page()
    capture_page.goto("http://127.0.0.1:1420/#overlay", wait_until="networkidle")
    capture_page.wait_for_function(
        "() => window.__TAURI_INTERNALS__?.previewListenerReady()",
        timeout=20000
    )
    capture_page.evaluate("""() => window.__TAURI_INTERNALS__.previewEmitCapture({
        token: Date.now(), id: 0, mode: "shot",
        x: 0, y: 0, width: 1440, height: 900
    })""")
    capture_page.wait_for_function(
        "() => document.querySelector('canvas')?.width === 1440",
        timeout=20000
    )
    capture_page.wait_for_timeout(400)
    lit_pixels = capture_page.evaluate("""() => {
      const c = document.querySelector('canvas');
      const ctx = c.getContext('2d');
      let visible = 0;
      for (let y = 100; y < c.height; y += 125) {
        for (let x = 100; x < c.width; x += 125) {
          const p = ctx.getImageData(x, y, 1, 1).data;
          if (p[3] > 100 && (p[0] + p[1] + p[2]) > 95) visible++;
        }
      }
      return visible;
    }""")
    if lit_pixels < 8:
        raise RuntimeError("Capture overlay rendered black or empty pixels instead of the desktop")
    english_screenshot(capture_page, path=str(OUTPUT / "capture-overlay.png"))
    selection.close()

    # Exercise the actual recording setup component against explicit native
    # IPC fixtures. This is not a physical dual-monitor or encoder test.
    record_setup = browser.new_context(
        viewport={"width": 1440, "height": 900}, device_scale_factor=1,
        color_scheme="dark", locale="en-GB",
    )
    record_setup.add_init_script(TAURI_PREVIEW.replace("__SIGNED_UPDATE_CATALOG__", signed_preview_catalog()))
    recording = record_setup.new_page()
    recording.goto("http://127.0.0.1:1420/?previewMultiDisplay=1#overlay", wait_until="networkidle")
    recording.wait_for_function("() => window.__TAURI_INTERNALS__?.previewListenerReady()")
    recording.evaluate("""() => window.__TAURI_INTERNALS__.previewEmitCapture({
        token: 9001, id: 11, mode: "record",
        x: -1280, y: 0, width: 1280, height: 720
    })""")
    monitor = recording.locator("#record-monitor")
    monitor.locator("option[value='22']").wait_for(state="attached")
    zoom = recording.get_by_role("checkbox", name="2× follow-cursor zoom", exact=True)
    zoom.check()
    monitor.select_option("22")
    start = recording.locator(".snapvere-record-setup").get_by_role(
        "button", name="Record the whole screen", exact=True
    )
    recording.wait_for_function("() => typeof window.__SNAPVERE_TEST_RELEASE_RECORD_PREFS === 'function'")
    assert start.is_disabled(), "Recording enabled before native preference snapshot"
    recording.evaluate("() => window.__SNAPVERE_TEST_RELEASE_RECORD_PREFS()")
    start.click()
    alert = recording.get_by_role("alert")
    alert.wait_for()
    assert "Native encoder startup failed (fixture)" in alert.text_content()
    assert start.is_enabled()
    monitor.select_option("11")
    start.click()
    recording.wait_for_function("() => window.__SNAPVERE_TEST_RECORD_STARTS?.length === 2")
    attempts = recording.evaluate("window.__SNAPVERE_TEST_RECORD_STARTS")
    assert [a["monitorId"] for a in attempts] == [22, 11]
    assert all(a["token"] == 9001 and a["cursorZoom"] is True and a["region"] is None for a in attempts)
    record_setup.close()

    # Synthetic DPR layout sweep: a browser device-scale factor is NOT Windows
    # per-monitor DPI awareness or native WebView2 hardware QA. It does catch
    # obvious scaling/overflow regressions across both host color schemes.
    dpi_results = []
    for dpi in (100, 125, 150, 200):
        scale = dpi / 100.0
        for theme in ("dark", "light"):
            scaled = browser.new_context(
                viewport={"width": 1120, "height": 740},
                device_scale_factor=scale, color_scheme=theme,
                reduced_motion="reduce",
            )
            scaled.add_init_script(
                "localStorage.setItem('snapvere-theme', " + json.dumps(theme) + ")"
            )
            scaled.add_init_script(TAURI_PREVIEW.replace("__SIGNED_UPDATE_CATALOG__", signed_preview_catalog()))
            for screen, address in (("home", "/"), ("settings", "/#settings")):
                view = scaled.new_page()
                view.goto("http://127.0.0.1:1420" + address, wait_until="networkidle")
                if screen == "home":
                    primary = view.get_by_role(
                        "group", name="Capture actions"
                    ).get_by_role("button", name="Capture region", exact=True)
                    primary.wait_for(timeout=30000)
                    rects = view.locator(".snapvere-action-card").evaluate_all(
                        """(nodes) => nodes.map(n => {
                          const r=n.getBoundingClientRect();
                          return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};
                        })"""
                    )
                    assert len(rects) == 3, "Capture action cards missing"
                    assert all(0 <= r["x"] and r["right"] <= 1122 and
                               0 <= r["y"] and r["bottom"] <= 742
                               for r in rects), f"{dpi}% {theme}: capture buttons clipped {rects}"
                else:
                    view.get_by_role("navigation").get_by_role(
                        "button", name="Capture settings", exact=True
                    ).wait_for(timeout=30000)
                view.wait_for_function(
                    "(expected) => document.documentElement.dataset.theme === expected",
                    arg="dark", timeout=10000,
                )
                overflow = view.evaluate(
                    "() => document.documentElement.scrollWidth > innerWidth + 2"
                )
                assert not overflow, f"{dpi}% {theme} {screen}: horizontal UI overflow"
                assert abs(view.evaluate("() => window.devicePixelRatio") - scale) < .001
                filename = f"dpi-{dpi}-{screen}-{theme}.png"
                screenshot = view.screenshot(path=str(OUTPUT / filename))
                import struct
                image_w, image_h = struct.unpack(">II", screenshot[16:24])
                assert (image_w, image_h) == (
                    round(1120 * scale), round(740 * scale)
                ), f"Wrong physical screenshot dimensions for {filename}"
                dpi_results.append({
                    "dpi_simulated_percent": dpi, "theme": theme,
                    "screen": screen, "image": filename,
                    "physical_png_size": [image_w, image_h],
                    "horizontal_overflow": False,
                })
                view.close()
            scaled.close()
    (ROOT / "docs" / "visual-audit").mkdir(parents=True, exist_ok=True)
    (ROOT / "docs" / "visual-audit" / "synthetic-dpi-matrix.json").write_text(
        json.dumps({
            "kind": "chromium-device-scale-factor-not-native-windows-dpi",
            "native_windows_acceptance": False,
            "checks": dpi_results
        }, indent=2) + "\\n", encoding="utf-8"
    )
    browser.close()

# Synthetic UI layout parity: Linux and Windows share exact component geometry.
# Differences are expected only inside recording controls (disabled vs enabled).
# The layout/header/sidebar and unchanged text must remain identical, pixel-for-pixel.
# This is a deterministic Chromium frontend comparison, NOT native Linux/Windows QA.
with Image.open(OUTPUT / "settings-recording.png") as windows_image, Image.open(
    OUTPUT / "settings-linux-preview.png"
) as linux_image:
    assert windows_image.size == linux_image.size == (1120, 740), (
        "Linux/Windows Settings previews must use identical viewport geometry"
    )
    # Only compare invariant UI geometry. Linux genuinely has a different
    # format, contextual GIF quality guidance and disabled native audio.
    # Comparing their dynamic option labels would make a functional fix
    # incorrectly fail a pixel-parity test.
    invariant_regions = (
        (0, 0, 1120, 75),      # shared application title bar
        (0, 75, 190, 740),    # shared settings navigation/sidebar
        (190, 75, 1120, 215), # shared title, breadcrumb and heading
        (925, 215, 1120, 740) # common right-side layout/margin
    )
    for unchanged in invariant_regions:
        left = windows_image.convert("RGB").crop(unchanged)
        right = linux_image.convert("RGB").crop(unchanged)
        assert ImageChops.difference(left, right).getbbox() is None, (
            f"Shared Windows/Linux invariant UI region changed at {unchanged}"
        )

for path in OUTPUT.glob("*.png"):
    if path.stat().st_size < 5000:
        raise RuntimeError(f"Screenshot output seems invalid: {path}")
    print(f"Screenshot: {path.name} ({path.stat().st_size} bytes)")

