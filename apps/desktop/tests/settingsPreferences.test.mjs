// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, normalizeSettings, reconcileEmbeddedSettings } from "../src/windows/settings/preferences.ts";

test("settings recover safely from corrupt or incomplete persisted data", () => {
  assert.deepEqual(normalizeSettings(null), DEFAULTS);
  const out = normalizeSettings({
    theme: "invalid", format: "exe", recordFormat: "avi",
    quality: Number.NaN, recordQuality: 500, recordFps: -1,
    recordMaxSeconds: 99, recordMic: "true", saveFolder: "a\u0000b",
  });
  assert.equal(out.theme, DEFAULTS.theme);
  assert.equal(out.format, "png");
  assert.equal(out.recordFormat, "mp4");
  assert.equal(out.quality, DEFAULTS.quality);
  assert.equal(out.recordQuality, 100);
  assert.equal(out.recordFps, DEFAULTS.recordFps);
  assert.equal(out.recordMaxSeconds, DEFAULTS.recordMaxSeconds);
  assert.equal(out.recordMic, DEFAULTS.recordMic);
  assert.equal(out.saveFolder, DEFAULTS.saveFolder);
});

test("settings keep explicitly chosen values within supported ranges", () => {
  const out = normalizeSettings({
    theme: "light", format: "webp", recordFormat: "gif",
    quality: 20, recordQuality: 66, recordFps: 60,
    recordMaxSeconds: 7200, recordMic: true, recordCursor: false,
    saveFolder: "D:/Videos/Snapvere",
  });
  assert.deepEqual(
    [out.theme, out.format, out.recordFormat, out.quality, out.recordQuality, out.recordFps,
      out.recordMaxSeconds, out.recordMic, out.recordCursor, out.saveFolder],
    ["dark", "webp", "gif", 50, 66, 50, 7200, true, false, "D:/Videos/Snapvere"],
  );
});

test("Pro audio gains retain explicit silence and reject corrupt or out-of-range values", () => {
  assert.equal(normalizeSettings({ proMicGain: 0, proSystemGain: 200 }).proMicGain, 0);
  assert.equal(normalizeSettings({ proMicGain: 0, proSystemGain: 200 }).proSystemGain, 200);
  for (const value of [-1, 201, 1.5, NaN, Infinity, "50", null]) {
    assert.equal(normalizeSettings({ proMicGain: value }).proMicGain, 100);
  }
});

test("recording duration defaults to manual stop and preserves a saved timer", () => {
  assert.equal(DEFAULTS.recordMaxSeconds, 0);
  assert.equal(normalizeSettings({ recordMaxSeconds: 0 }).recordMaxSeconds, 0);
  assert.equal(normalizeSettings({ recordMaxSeconds: 1800 }).recordMaxSeconds, 1800);
});

test("high frame rate targets survive settings reload; GIF is limited separately", () => {
  for (const fps of [90, 120, 144, 165, 180, 240, 300, 360, 480]) {
    assert.equal(normalizeSettings({ recordFormat: "mp4", recordFps: fps }).recordFps, fps);
    assert.equal(normalizeSettings({ recordFormat: "gif", recordFps: fps }).recordFps, 50);
  }
  assert.equal(normalizeSettings({ recordFps: 481 }).recordFps, DEFAULTS.recordFps);
  assert.equal(normalizeSettings({ recordFps: Infinity }).recordFps, DEFAULTS.recordFps);
});

test("recording duration selector has one manual-stop option and settings sections are delegated", async () => {
  const {readFileSync}=await import("node:fs");
  const source=readFileSync(new URL("../src/windows/Settings.tsx",import.meta.url),"utf8");
  assert.equal([...source.matchAll(/\{ v: "0", l: t\("(?:Never|Until stopped)"\) \}/g)].length,1);
  assert.match(source,/<PrivacySettings /);
  assert.match(source,/<AboutSettings /);
});

test("settings expose the store only after loading saved values and serialize hotkey changes", async () => {
  const {readFileSync}=await import("node:fs");
  const source=readFileSync(new URL("../src/windows/Settings.tsx",import.meta.url),"utf8");
  const controls=readFileSync(new URL("../src/windows/settings/SettingsControls.tsx",import.meta.url),"utf8");
  assert.match(source,/setS\(loaded\);\s*setStore\(st\);/);
  assert.equal((source.match(/setStore\(st\)/g)||[]).length,1);
  assert.match(source,/if \(!\(store \|\| embeddedReady\) \|\| hotkeyOperation.current\) return;\s*hotkeyOperation.current = true;/);
  // A requested accelerator is not evidence that the OS registered it.
  const hotkey = source.slice(source.indexOf("const applyHotkey = async"), source.indexOf("  useEffect(() => {", source.indexOf("const applyHotkey = async")));
  assert.match(hotkey,/if \(key === "hotkey"\) await ipc\.updateHotkey\(accelerator\);\s*else await ipc\.updateRecordHotkey\(accelerator\);\s*const \[capture, recording\] = await ipc\.activeHotkeys\(\);/);
  assert.match(hotkey,/setS\(prev => \(\{\s*\.\.\.prev,\s*hotkey: capture \? prettyAccel\(capture\) : "—",\s*recordHotkey: recording \? prettyAccel\(recording\) : "—",\s*\}\)\);/);
  assert.match(hotkey,/const active = key === "hotkey" \? capture : recording;/);
  assert.match(hotkey,/if \(!active \|\| prettyAccel\(active\)\.toLowerCase\(\) !== prettyAccel\(accelerator\)\.toLowerCase\(\)\) \{\s*setNotice\([^;]+\);\s*return;\s*\}\s*\/\/ Both native entrypoints have already persisted the accepted binding\.\s*setNotice\(null\);\s*setStatus\(t\(key === "hotkey" \? "Screenshot shortcut updated\." : "Recording shortcut updated\."\)\);/);
  assert.doesNotMatch(hotkey,/active \?\? accelerator/);
  assert.doesNotMatch(hotkey,/\bset\(key,|\bstore\.set\(/);
  const native = readFileSync(new URL("../src-tauri/src/shortcuts.rs",import.meta.url),"utf8");
  for (const [command, key] of [["update_hotkey", "hotkey"], ["update_record_hotkey", "recordHotkey"]]) {
    const start = native.indexOf("pub fn " + command + "(");
    assert.ok(start >= 0);
    const handler = native.slice(start, native.indexOf("\n}", start));
    assert.ok(handler.includes('persist_binding(&app, "' + key + '", &accelerator, previous)'));
    assert.doesNotMatch(handler, /if window\.label\(\)/);
  }
  assert.match(hotkey,/const current = await ipc\.activeHotkeys\(\)\.catch\(\(\) => null\);/);
  assert.match(hotkey,/hotkey: current\[0\] \? prettyAccel\(current\[0\]\) : "—",\s*recordHotkey: current\[1\] \? prettyAccel\(current\[1\]\) : "—"/);
  assert.match(hotkey,/setCaptureHotkeyActive\(null\);\s*setHotkeyRegistrationChecked\(false\);\s*setS\(state => \(\{ \.\.\.state, hotkey: "—", recordHotkey: "—" \}\)\);/);
  assert.match(source,/finally \{\s*hotkeyOperation.current = false;\s*setHotkeyBusy\(false\);/);
  assert.match(controls,/if \(e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey\) return;/);
  assert.match(controls,/if \(e.key === "Escape"/);
});


test("shared settings controls wrap narrow layouts and expose shortcut diagnostics", async () => {
  const {readFileSync}=await import("node:fs");
  const controls=readFileSync(new URL("../src/windows/settings/SettingsControls.tsx",import.meta.url),"utf8");
  const styles=readFileSync(new URL("../src/styles.css",import.meta.url),"utf8");
  assert.match(controls,/min-w-0 max-w-full shrink-0/);
  assert.match(controls,/flex max-w-full flex-wrap rounded-lg/);
  assert.match(controls,/role="status" aria-live="polite"/);
  assert.match(styles,/\.snapvere-preference-row > div:first-child \{ flex: 1 1 160px; min-width: 0; overflow-wrap: anywhere; \}/);
  assert.match(styles,/:where\(button, input, select, textarea, a\[href\], summary, \[role="button"\]\):focus-visible/);
});

test("legacy appearance preferences cannot re-enable light mode", async () => {
  const { readFileSync } = await import("node:fs");
  for (const theme of ["light", "dark", null, undefined, "system"]) {
    assert.equal(normalizeSettings({ theme, hotkey: "Ctrl+F9" }).theme, "dark");
    assert.equal(normalizeSettings({ theme, hotkey: "Ctrl+F9" }).hotkey, "Ctrl+F9");
  }
  const main = readFileSync(new URL("../src/main.tsx", import.meta.url), "utf8");
  const settings = readFileSync(new URL("../src/windows/Settings.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(main, /setAttribute\("data-theme", "dark"\)/);
  assert.doesNotMatch(main, /snapvere:theme-changed/);
  assert.doesNotMatch(settings, /applyTheme|t\("Light"\)/);
  assert.doesNotMatch(css, /\[data-theme="light"\]/);
});

test("ordinary Settings navigation does not create another native WebView", async () => {
  const { readFileSync } = await import("node:fs");
  const home = readFileSync(new URL("../src/windows/Home.tsx", import.meta.url), "utf8");
  const settings = readFileSync(new URL("../src/windows/Settings.tsx", import.meta.url), "utf8");
  const capabilities = JSON.parse(readFileSync(new URL("../src-tauri/capabilities/home-privileged.json", import.meta.url), "utf8"));
  assert.doesNotMatch(home, /new WebviewWindow|WebviewWindow\.getByLabel/);
  assert.match(home, /setWorkspace\("settings"\)/);
  assert.match(home, /ipc\.takeSettingsRequest\(\)/);
  assert.match(settings, /ipc\.getCaptureRecordingSettings\(\)/);
  assert.match(settings, /ipc\.setStartupPreference\(on\)/);
  assert.ok(!capabilities.permissions.includes("core:webview:allow-create-webview-window"));
});

test("embedded settings serialize writes, keep the latest slider value and preserve format ordering", async () => {
  const { createSettingWriteQueue } = await import("../src/windows/settings/settingWriteQueue.ts");
  const calls = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const queue = createSettingWriteQueue(async (key, value) => {
    calls.push([key, value]);
    if (calls.length === 1) await gate;
    if (key === "recordQuality" && value === 30) throw new Error("save failed");
  });
  const first = queue.enqueue("quality", 50);
  const old = queue.enqueue("quality", 65);
  const last = queue.enqueue("quality", 98);
  const format = queue.enqueue("recordFormat", "gif");
  const fps = queue.enqueue("recordFps", 50);
  const failed = queue.enqueue("recordQuality", 30);
  const rejection = assert.rejects(failed, /save failed/);
  const recovery = queue.enqueue("recordMaxSeconds", 300);
  release();
  await Promise.all([first, old, last, format, fps, rejection, recovery, queue.idle()]);
  assert.deepEqual(calls, [
    ["quality", 50], ["quality", 98], ["recordFormat", "gif"],
    ["recordFps", 50], ["recordQuality", 30], ["recordMaxSeconds", 300],
  ]);
});
test("embedded settings use ordered writes without locking all controls for each slider event", async () => {
  const {readFileSync} = await import("node:fs");
  const source = readFileSync(new URL("../src/windows/Settings.tsx", import.meta.url), "utf8");
  assert.match(source, /embeddedSettingsWriter\.enqueue\(key, val\)/);
  assert.match(source, /await embeddedSettingsWriter\.idle\(\)/);
  assert.match(source, /revision !== embeddedRevision\.current/);
});

test("failed first-time settings writes restore defaults rather than retain optimistic values", () => {
  const optimistic = {...DEFAULTS, quality: 95, recordFormat: "gif", hotkey: "Ctrl+F9", saveFolder: "D:/Captures"};
  const recovered = reconcileEmbeddedSettings({format:"jpg"}, optimistic);
  assert.equal(recovered.quality, DEFAULTS.quality);
  assert.equal(recovered.recordFormat, DEFAULTS.recordFormat);
  assert.equal(recovered.format, "jpg");
  assert.equal(recovered.hotkey, "Ctrl+F9");
  assert.equal(recovered.saveFolder, "D:/Captures");
});

test("recording profile operations are barriers across settings writes and survive failure", async () => {
  const { createSettingWriteQueue } = await import("../src/windows/settings/settingWriteQueue.ts");
  const calls = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const queue = createSettingWriteQueue(async (key, value) => {
    calls.push([key, value]);
    if (calls.length === 1) await gate;
  });
  const first = queue.enqueue("recordFps", 24);
  const old = queue.enqueue("recordFps", 30);
  const latest = queue.enqueue("recordFps", 60);
  const apply = queue.run(async () => { calls.push(["apply", 120]); return "applied"; });
  const after = queue.enqueue("recordFps", 90);
  const failed = queue.run(async () => { calls.push(["failed"]); throw new Error("profile failure"); });
  const rejection = assert.rejects(failed, /profile failure/);
  const snapshot = queue.run(async () => { calls.push(["snapshot"]); return 90; });
  release();
  assert.equal(await apply, "applied");
  assert.equal(await snapshot, 90);
  await Promise.all([first, old, latest, after, rejection, queue.idle()]);
  assert.deepEqual(calls, [
    ["recordFps", 24], ["recordFps", 60], ["apply", 120],
    ["recordFps", 90], ["failed"], ["snapshot"],
  ]);
});

test("integrated profile and settings workspaces share their preference operation queue", async () => {
  const { readFileSync } = await import("node:fs");
  const settings = readFileSync(new URL("../src/windows/Settings.tsx", import.meta.url), "utf8");
  const profiles = readFileSync(new URL("../src/components/ProRecordingProfiles.tsx", import.meta.url), "utf8");
  assert.ok(settings.includes('from "../lib/recordingPreferenceQueue"'));
  assert.ok(profiles.includes('from "../lib/recordingPreferenceQueue"'));
  assert.ok(profiles.includes("embeddedSettingsWriter.run(fn)"));
  assert.ok(profiles.includes("embeddedSettingsWriter.run(() => ipc.getRecordingProfiles())"));
});
