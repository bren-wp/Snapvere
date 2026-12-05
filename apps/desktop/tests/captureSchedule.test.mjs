// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { LANGUAGES } from "../src/lib/i18n.ts";
import { captureScheduleCopy, isCaptureSchedule, runCaptureSchedule, isQuickCaptureFormat, resolveQuickCaptureFormat, quickCaptureCopy } from "../src/lib/captureSchedule.ts";

test("single and delayed captures invoke the real capture callback once", async () => {
  for (const mode of ["single", "delayed", "delayed5"]) {
    const events = [];
    await runCaptureSchedule(mode, async () => { events.push("capture"); return 1; },
      shot => events.push("saved:" + shot), async ms => events.push(ms));
    assert.deepEqual(events, mode === "single" ? ["capture","saved:1"] : [mode === "delayed5" ? 5000 : 3000,"capture","saved:1"]);
  }
});

test("burst serializes three native registrations with bounded gaps", async () => {
  const events = [];
  let count = 0;
  await runCaptureSchedule("burst", async () => {
    events.push("capture");
    await Promise.resolve();
    return ++count;
  }, shot => events.push("saved:" + shot), async ms => events.push(ms));
  assert.deepEqual(events, ["capture","saved:1",350,"capture","saved:2",350,"capture","saved:3"]);
});

test("failed burst preserves completed shots and never attempts subsequent captures", async () => {
  const saved = [];
  let attempts = 0;
  await assert.rejects(runCaptureSchedule("burst", async () => {
    if (++attempts === 2) throw new Error("Display changed");
    return attempts;
  }, shot => saved.push(shot), async () => {}), /Display changed/);
  assert.deepEqual(saved, [1]);
  assert.equal(attempts, 2);
});

test("invalid schedule fails before capture and all active locales have copy", async () => {
  assert.equal(isCaptureSchedule("constructor"), false);
  let called = false;
  await assert.rejects(runCaptureSchedule("constructor", async () => { called = true; }, () => {}), /Invalid capture schedule/);
  assert.equal(called, false);
  for (const {code} of LANGUAGES) {
    const copy = captureScheduleCopy(code);
    assert.ok(Object.values(copy).every(value => typeof value === "string" && value.trim()));
    assert.match(copy.delayed, /3/);
    assert.match(copy.burst, /3/);
    assert.match(copy.delayed5, /5/);
    assert.ok(Object.values(quickCaptureCopy(code)).every(value => value.trim()));
  }
});

test("cross-monitor selection validates physical coordinates and preserves negative origins", async () => {
  const { desktopBounds, parseDesktopRegion, regionDraft, desktopRegionCopy } = await import("../src/lib/desktopRegion.ts");
  const displays = [
    {id: 11, x: -1280, y: 0, width: 1280, height: 720, scale: 1},
    {id: 22, x: 0, y: -360, width: 1080, height: 1920, scale: 1.5},
  ];
  assert.deepEqual(desktopBounds(displays), {x: -1280, y: -360, width: 2360, height: 1920});
  const rect = {x: -100, y: 20, width: 300, height: 150};
  assert.deepEqual(parseDesktopRegion(regionDraft(rect), displays), rect);
  for (const invalid of [
    {...rect, x: -1281}, {...rect, width: 100}, {...rect, width: 0},
    {...rect, width: 4294967295}, {...rect, y: -361},
  ]) assert.equal(parseDesktopRegion(regionDraft(invalid), displays), null);
  assert.equal(parseDesktopRegion({...regionDraft(rect), width: ""}, displays), null);
  assert.equal(parseDesktopRegion({...regionDraft(rect), x: "1e2"}, displays), null);
  assert.equal(desktopBounds([displays[0], {...displays[1], x: -1}]), null);
  assert.equal(desktopBounds([displays[0], {...displays[1], id: 11}]), null);
  for (const {code} of LANGUAGES) assert.ok(Object.values(desktopRegionCopy(code)).every(v => v.trim()));
});

test("display map pointer conversion handles letterboxing, negative origins and reverse drag", async () => {
  const { desktopPointer, desktopDragRegion } = await import("../src/lib/desktopRegion.ts");
  const bounds = {x: -1280, y: -360, width: 2360, height: 1920};
  const viewport = {x: 100, y: 50, width: 590, height: 600};
  assert.deepEqual(desktopPointer(bounds, viewport, {x: 100, y: 110}), {x: -1280, y: -360});
  assert.deepEqual(desktopPointer(bounds, viewport, {x: 395, y: 350}), {x: -100, y: 600});
  assert.deepEqual(desktopPointer(bounds, viewport, {x: 800, y: 900}), {x: 1080, y: 1560});
  assert.deepEqual(desktopPointer(bounds, viewport, {x: -100, y: -100}), {x: -1280, y: -360});
  const first = {x: -100, y: 20};
  const last = {x: 200, y: 170};
  assert.deepEqual(desktopDragRegion(last, first), {x: -100, y: 20, width: 300, height: 150});
  assert.deepEqual(desktopDragRegion(first, last), desktopDragRegion(last, first));
  assert.equal(desktopPointer(bounds, {...viewport, width: 0}, first), null);
  assert.equal(desktopPointer(bounds, viewport, {x: Infinity, y: 0}), null);
  const narrow = {x: 20, y: 10, width: 100, height: 192};
  assert.deepEqual(desktopPointer(bounds, narrow, {x: 70, y: 106}), {x: -100, y: 600});
});

test("full-screen format override does not replace persisted defaults", () => {
  for (const format of ["png", "jpg", "webp"]) {
    assert.equal(resolveQuickCaptureFormat("default", format), format);
    assert.equal(resolveQuickCaptureFormat(format, "png"), format);
  }
  assert.equal(isQuickCaptureFormat("constructor"), false);
  assert.throws(() => resolveQuickCaptureFormat("bmp", "png"), /Invalid capture format/);
});
