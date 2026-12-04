// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { acceptedFrameRate, matchesRecordingSession, runRecordingAction } from "../src/lib/recordingControls.ts";

test("a failed stop action releases the lock so a user can retry", async () => {
  const lock = { current: false };
  await assert.rejects(
    runRecordingAction(lock, () => Promise.reject(new Error("IPC unavailable"))),
    /IPC unavailable/,
  );
  assert.equal(lock.current, false);
  let calls = 0;
  assert.equal(await runRecordingAction(lock, async () => { calls++; }), true);
  assert.equal(calls, 1);
  assert.equal(lock.current, true);
});

test("parallel stop and discard requests never overlap", async () => {
  const lock = { current: false };
  let resume;
  let calls = 0;
  const first = runRecordingAction(lock, () => {
    calls++;
    return new Promise((resolve) => { resume = resolve; });
  });
  assert.equal(await runRecordingAction(lock, async () => { calls++; }), false);
  assert.equal(calls, 1);
  resume();
  assert.equal(await first, true);
  assert.equal(lock.current, true);
});

test("synchronous action exceptions also permit a retry", async () => {
  const lock = { current: false };
  await assert.rejects(
    runRecordingAction(lock, () => { throw new Error("native failure"); }),
    /native failure/,
  );
  assert.equal(lock.current, false);
});

test("a previous session's rejected action does not release a new session lock", async () => {
  const previous = { current: false };
  let rejectOld;
  const oldAction = runRecordingAction(previous, () =>
    new Promise((_, reject) => { rejectOld = reject; }),
  );
  const current = { current: false };
  assert.equal(await runRecordingAction(current, async () => {}), true);
  rejectOld(new Error("Previous session ended"));
  await assert.rejects(oldAction, /Previous session ended/);
  assert.equal(previous.current, false);
  assert.equal(current.current, true);
});

test("terminal HUD events require the latest nonempty recording session", () => {
  assert.equal(matchesRecordingSession("new", "old"), false);
  assert.equal(matchesRecordingSession("new", null), false);
  assert.equal(matchesRecordingSession("new", undefined), false);
  assert.equal(matchesRecordingSession(null, "old"), false);
  assert.equal(matchesRecordingSession("", ""), false);
  assert.equal(matchesRecordingSession("new", "new"), true);
});

test("accepted FPS uses measured active time, not the requested target", () => {
  assert.equal(acceptedFrameRate({frames: 360, elapsedMs: 2000, targetFps: 480}), 180);
  assert.equal(acceptedFrameRate({frames: 0, elapsedMs: 2000}), 0);
  assert.equal(acceptedFrameRate({frames: 10, elapsedMs: 100}), null);
  assert.equal(acceptedFrameRate({frames: -1, elapsedMs: 2000}), null);
  assert.equal(acceptedFrameRate({frames: 10, elapsedMs: Infinity}), null);
});

test("recording setup waits for confirmed preferences and blocks overlapping audio writes",async()=>{
  const {readFileSync}=await import("node:fs");
  const source=readFileSync(new URL("../src/windows/Overlay.tsx",import.meta.url),"utf8");
  assert.match(source,/await audioWrite.current\?\.catch\(\(\) => undefined\);/);
  assert.match(source,/if \(recordingLock.current \|\| !preferencesReady.current \|\| audioWrite.current\) return;/);
  assert.match(source,/await request;\s*if \(latestToken.current !== token\) return;\s*if \(key === "recordMic"\) setMic\(v\)/);
  assert.match(source,/preferencesReady.current = false;\s*setRecordPreferencesReady\(false\);\s*setRecordingError/);
  assert.equal((source.match(/disabled=\{starting \|\| !recordPreferencesReady \|\| audioBusy\}/g)||[]).length,3);
});
