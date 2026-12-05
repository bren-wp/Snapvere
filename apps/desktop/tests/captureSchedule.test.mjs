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
