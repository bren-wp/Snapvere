// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { LANGUAGES } from "../src/lib/i18n.ts";
import { captureScheduleCopy, isCaptureSchedule, runCaptureSchedule } from "../src/lib/captureSchedule.ts";

test("single and delayed captures invoke the real capture callback once", async () => {
  for (const mode of ["single", "delayed"]) {
    const events = [];
    await runCaptureSchedule(mode, async () => { events.push("capture"); return 1; },
      shot => events.push("saved:" + shot), async ms => events.push(ms));
    assert.deepEqual(events, mode === "single" ? ["capture","saved:1"] : [3000,"capture","saved:1"]);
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
