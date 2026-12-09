// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { createViewerFullscreenController } from "../src/lib/viewerFullscreen.ts";

test("closing during native fullscreen entry releases before the next viewer enters", async () => {
  const calls = [];
  let release;
  const controller = createViewerFullscreenController(async on => {
    calls.push(on);
    if (calls.length === 1) await new Promise(resolve => { release = resolve; });
  });
  const first = controller.open();
  const entry = first.set(true);
  await Promise.resolve();
  assert.deepEqual(calls, [true]);
  const cleanup = first.close();
  const second = controller.open();
  const next = second.set(true);
  release();
  assert.equal(await entry, false);
  await cleanup;
  assert.equal(await next, true);
  assert.deepEqual(calls, [true, false, true]);
  await first.close();
  assert.deepEqual(calls, [true, false, true]);
  await second.close();
  assert.deepEqual(calls, [true, false, true, false]);
});

test("stale cleanup cannot exit fullscreen owned by a newer viewer", async () => {
  const calls = [];
  const controller = createViewerFullscreenController(async on => { calls.push(on); });
  const first = controller.open();
  const second = controller.open();
  await first.set(true);
  await second.set(true);
  await first.close();
  assert.deepEqual(calls, [true, true]);
  assert.equal(await first.set(true), false);
  await second.set(false);
  await second.close();
  assert.deepEqual(calls, [true, true, false]);
});

test("failed native writes do not poison later fullscreen operations", async () => {
  const calls = [];
  const controller = createViewerFullscreenController(async on => {
    calls.push(on);
    if (calls.length === 1) throw new Error("native failure");
  });
  const first = controller.open();
  await assert.rejects(first.set(true), /native failure/);
  await first.close();
  const second = controller.open();
  assert.equal(await second.set(true), true);
  await second.close();
  assert.deepEqual(calls, [true, true, false]);
});

test("integrated editor can release viewer fullscreen without destroying its session", async () => {
  const calls = [];
  const controller = createViewerFullscreenController(async on => { calls.push(on); });
  const viewer = controller.open();
  assert.equal(await viewer.set(true), true);
  assert.equal(await viewer.set(false), true);
  assert.equal(await viewer.set(true), true);
  await viewer.close();
  assert.deepEqual(calls, [true, false, true, false]);
});
