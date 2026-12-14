// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createGalleryReconciler } from "../src/lib/galleryReconciliation.ts";
import { galleryKeyboardShortcut } from "../src/lib/galleryKeyboard.ts";
import { createPreviewRecoveryQueue } from "../src/lib/previewRecoveryQueue.ts";
import {
  createGallerySelectionStore,
  galleryPreviewPaths,
  mergeUniqueById,
  galleryCursor,
  splitGalleryPage,
  latestRegisteredMedia,
  canRecoverGalleryPreview,
  isFavoriteMedia,
  userMediaTags,
  sortedGalleryCursor,
  readGalleryOrder,
  writeGalleryOrder,
  isGalleryOrder,
  readGalleryLayout,
  writeGalleryLayout,
} from "../src/lib/galleryPaging.ts";

test("append new pages without replaying an overlapping capture", () => {
  const current = [{ id: "new" }, { id: "middle" }];
  const incoming = [{ id: "middle" }, { id: "old" }];
  assert.deepEqual(mergeUniqueById(current, incoming).map((item) => item.id), [
    "new", "middle", "old",
  ]);
  assert.deepEqual(current.map((item) => item.id), ["new", "middle"]);
});

test("deduplicates duplicate IDs inside the same incoming page", () => {
  assert.deepEqual(
    mergeUniqueById([], [{ id: "one" }, { id: "one" }, { id: "two" }]),
    [{ id: "one" }, { id: "two" }],
  );
});

test("cursor retains timestamp and ID of the last returned row even after deletion", () => {
  const loaded = [{ id: "latest", createdAt: 200 }, { id: "older", createdAt: 100 }];
  const cursor = galleryCursor(loaded);
  loaded.pop();
  assert.deepEqual(cursor, { id: "older", createdAt: 100 });
  assert.equal(galleryCursor([]), undefined);
});

test("look-ahead pagination shows Load more only when an older row exists", () => {
  const exactlyFull = Array.from({ length: 120 }, (_, id) => ({ id }));
  const first = splitGalleryPage([...exactlyFull, { id: 120 }], 120);
  assert.equal(first.page.length, 120);
  assert.equal(first.hasMore, true);
  assert.equal(first.page[119].id, 119);
  assert.equal(splitGalleryPage(exactlyFull, 120).hasMore, false);
  assert.equal(splitGalleryPage(exactlyFull.slice(0, 15), 120).hasMore, false);
  assert.throws(() => splitGalleryPage(exactlyFull, 0));
  assert.throws(() => splitGalleryPage(exactlyFull, 1.5));
});

test("delayed clipboard and recording callbacks use the latest gallery selection", () => {
  const selection = createGallerySelectionStore();
  const oldSnapshot = selection.snapshot();
  // Simulate a callback created before the user changed the filter.
  const delayedRefreshSelection = () => selection.snapshot();
  selection.setFilter("videos");
  selection.setQuery("meeting");
  assert.deepEqual(delayedRefreshSelection(), { query: "meeting", filter: "videos" });
  assert.deepEqual(oldSnapshot, { query: "", filter: "all" });
  selection.setFilter("images");
  assert.deepEqual(delayedRefreshSelection(), { query: "meeting", filter: "images" });
});

test("Home keyboard shortcuts avoid browser and editor modifier conflicts", () => {
  const get = (key, ctrl = false, meta = false, alt = false, shift = false) =>
    galleryKeyboardShortcut(key, ctrl, meta, alt, shift);
  assert.equal(get("F5"), "refresh");
  assert.equal(get("f", true), "search");
  assert.equal(get("F", false, true), "search");
  assert.equal(get("F5", true), null);
  assert.equal(get("F5", false, true), null);
  assert.equal(get("f", true, false, true), null);
  assert.equal(get("f", true, false, false, true), null);
  assert.equal(get("f"), null);
  assert.equal(get("F5", false, false, false, true), null);
});

test("Home captures global shortcuts while card context-menu keys remain local", () => {
  const home = readFileSync(new URL("../src/windows/Home.tsx", import.meta.url), "utf8");
  const card = readFileSync(new URL("../src/components/home/CaptureCard.tsx", import.meta.url), "utf8");
  assert.match(card, /onKeyDown=\{event => \{\s*if \(event\.key === "ContextMenu" \|\| \(event\.shiftKey && event\.key === "F10"\)\) \{\s*event\.preventDefault\(\); event\.stopPropagation\(\); onOpenMenu\(\);/);
  assert.match(home, /window\.addEventListener\("keydown", onShortcut, true\)/);
  assert.match(home, /window\.removeEventListener\("keydown", onShortcut, true\)/);
  assert.match(home, /aria-keyshortcuts="Control\+F Meta\+F"/);
  assert.match(home, /aria-keyshortcuts="F5"/);
});

test("gallery thumbnails fall back only to registered still-image originals", () => {
  assert.deepEqual(galleryPreviewPaths("thumb.png", "shot.png", false), ["thumb.png", "shot.png"]);
  assert.deepEqual(galleryPreviewPaths("shot.png", "shot.png", false), ["shot.png"]);
  assert.deepEqual(galleryPreviewPaths(null, "shot.png", false), ["shot.png"]);
  assert.deepEqual(galleryPreviewPaths(" ", "shot.png", false), ["shot.png"]);
  assert.deepEqual(galleryPreviewPaths("poster.png", "recording.mp4", true), ["poster.png"]);
  assert.deepEqual(galleryPreviewPaths(null, "recording.gif", true), []);
});

test("focus and periodic checks preserve loaded gallery pages when revision is unchanged", async () => {
  let refreshes = 0;
  let revision = "r1";
  const reconcile = createGalleryReconciler({
    readRevision: async () => revision,
    loadedRevision: () => "r1",
    requestGeneration: () => 1,
    refresh: async () => { refreshes++; },
    needsRefresh: () => false,
  });
  await reconcile.check();
  assert.equal(refreshes, 0);
  revision = "r2";
  await reconcile.check();
  assert.equal(refreshes, 1);
});

test("reconciliation coalesces concurrent checks and ignores superseded or disposed responses", async () => {
  let generation = 1;
  let resolve;
  let reads = 0;
  let refreshes = 0;
  const reconcile = createGalleryReconciler({
    readRevision: () => { reads++; return new Promise(done => { resolve = done; }); },
    loadedRevision: () => "r1",
    requestGeneration: () => generation,
    refresh: async () => { refreshes++; },
    needsRefresh: () => false,
  });
  const first = reconcile.check();
  await reconcile.check();
  assert.equal(reads, 1);
  generation++;
  resolve("r2");
  await first;
  assert.equal(refreshes, 0);
  const second = reconcile.check();
  reconcile.dispose();
  resolve("r2");
  await second;
  await reconcile.check();
  assert.equal(reads, 2);
  assert.equal(refreshes, 0);
});

test("reconciliation retries transient errors and failed initial loads", async () => {
  let reads = 0;
  let refreshes = 0;
  const reconcile = createGalleryReconciler({
    readRevision: async () => {
      if (++reads === 1) throw new Error("temporary IPC failure");
      return "r1";
    },
    loadedRevision: () => "r1",
    requestGeneration: () => 1,
    refresh: async () => { refreshes++; },
    needsRefresh: () => true,
  });
  await reconcile.check();
  assert.equal(refreshes, 0);
  await reconcile.check();
  assert.equal(refreshes, 1);
});

test("manager remembers a valid layout and tolerates unavailable storage", () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  assert.equal(readGalleryLayout(storage), "grid");
  writeGalleryLayout("list", storage);
  assert.equal(readGalleryLayout(storage), "list");
  writeGalleryLayout("details", storage);
  assert.equal(readGalleryLayout(storage), "details");
  writeGalleryLayout("grid", storage);
  assert.equal(readGalleryLayout(storage), "grid");
  assert.equal(readGalleryLayout({ getItem: () => "invalid" }), "grid");
  assert.equal(readGalleryLayout({ getItem: () => { throw Error("unavailable"); } }), "grid");
  assert.doesNotThrow(() => writeGalleryLayout("list", { setItem: () => { throw Error("unavailable"); } }));
});
test("saved media notifications prefer the newest registered capture and coalesce the same ID", () => {
  const image = { id: "image", createdAt: 10, format: "png" };
  const video = { id: "video", createdAt: 20, format: "mp4" };
  assert.equal(latestRegisteredMedia(null, image), image);
  assert.equal(latestRegisteredMedia(image, video), video);
  assert.equal(latestRegisteredMedia(video, image), video);
  assert.equal(latestRegisteredMedia(video, { ...video, thumbPath: "poster.webp" }).thumbPath, "poster.webp");
});

test("preview recovery is available only for bounded supported image and GIF sources", () => {
  for (const format of ["png", "jpg", "jpeg", "webp", "gif"]) {
    assert.equal(canRecoverGalleryPreview(format, 4096), true);
  }
  assert.equal(canRecoverGalleryPreview("mp4", 4096), false);
  assert.equal(canRecoverGalleryPreview("mp4", 4096, true), true);
  assert.equal(canRecoverGalleryPreview("mp4", 64 * 1024 * 1024 + 1, true), false);
  assert.equal(canRecoverGalleryPreview("png", 64 * 1024 * 1024 + 1), false);
  assert.equal(canRecoverGalleryPreview("png", 0), false);
  assert.equal(canRecoverGalleryPreview("png", NaN), false);
});

test("sorted gallery cursor retains the exact timestamp, size and id of the boundary", () => {
  const page = [{ id: "a", createdAt: 20, sizeBytes: 300 }, { id: "b", createdAt: 10, sizeBytes: 100 }];
  assert.deepEqual(sortedGalleryCursor(page), { id: "b", createdAt: 10, sizeBytes: 100 });
  assert.equal(sortedGalleryCursor([]), undefined);
});
test("gallery sort preference rejects unsupported values and survives storage errors", () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  assert.equal(readGalleryOrder(storage), "newest");
  writeGalleryOrder("largest", storage);
  assert.equal(readGalleryOrder(storage), "largest");
  assert.equal(isGalleryOrder("DROP TABLE"), false);
  assert.equal(readGalleryOrder({ getItem: () => "invalid" }), "newest");
  assert.doesNotThrow(() => writeGalleryOrder("smallest", { setItem: () => { throw Error("unavailable"); } }));
});

test("preview recovery queue serializes native work and skips cancelled pending cards", async () => {
  const queue = createPreviewRecoveryQueue(2);
  const controller = new AbortController();
  const cancelled = new AbortController();
  let release;
  const calls = [];
  const first = queue.run(() => new Promise(resolve => { release = resolve; calls.push("first"); }), controller.signal);
  const second = queue.run(async () => { calls.push("cancelled"); }, cancelled.signal);
  const third = queue.run(async () => { calls.push("third"); return "ok"; }, controller.signal);
  await assert.rejects(queue.run(async () => "overflow", controller.signal), /full/);
  cancelled.abort();
  await assert.rejects(second, /cancelled/);
  assert.deepEqual(calls, ["first"]);
  release("done");
  assert.equal(await first, "done");
  assert.equal(await third, "ok");
  assert.deepEqual(calls, ["first", "third"]);
});

test("preview recovery continues after native rejection", async () => {
  const queue = createPreviewRecoveryQueue();
  const { signal } = new AbortController();
  const failing = queue.run(async () => { throw Error("decode"); }, signal);
  const next = queue.run(async () => 42, signal);
  await assert.rejects(failing, /decode/);
  assert.equal(await next, 42);
});


test("preview cancellation before the first microtask skips native decoding", async () => {
  const queue = createPreviewRecoveryQueue();
  const controller = new AbortController();
  const calls = [];
  const first = queue.run(async () => { calls.push("cancelled"); }, controller.signal);
  const next = queue.run(async () => { calls.push("next"); return 42; }, new AbortController().signal);
  controller.abort();
  await assert.rejects(first, /cancelled/);
  assert.equal(await next, 42);
  assert.deepEqual(calls, ["next"]);
});

test("active preview cancellation rejects the caller without overlapping native work", async () => {
  const queue = createPreviewRecoveryQueue(1);
  const controller = new AbortController();
  const calls = [];
  let release;
  const first = queue.run(() => new Promise(resolve => {
    calls.push("first");
    release = resolve;
  }), controller.signal);
  await Promise.resolve();
  assert.deepEqual(calls, ["first"]);
  const next = queue.run(async () => { calls.push("next"); return "ok"; }, new AbortController().signal);
  controller.abort();
  await assert.rejects(first, /cancelled/);
  assert.deepEqual(calls, ["first"]);
  await assert.rejects(queue.run(async () => "overflow", new AbortController().signal), /full/);
  release("late preview");
  assert.equal(await next, "ok");
  assert.deepEqual(calls, ["first", "next"]);
});

test("cancelled native preview failures do not strand the next request", async () => {
  const queue = createPreviewRecoveryQueue();
  const controller = new AbortController();
  let fail;
  const first = queue.run(() => new Promise((_, reject) => { fail = reject; }), controller.signal);
  await Promise.resolve();
  controller.abort();
  await assert.rejects(first, /cancelled/);
  const next = queue.run(async () => 7, new AbortController().signal);
  fail(new Error("native decode failed after cancellation"));
  assert.equal(await next, 7);
});

test("favorite marker is separate from user-facing tags and favorite filter persists in selection", () => {
  const tags = ["work", "snapvere:favorite"];
  assert.equal(isFavoriteMedia(tags), true);
  assert.deepEqual(userMediaTags(tags), ["work"]);
  assert.deepEqual(tags, ["work", "snapvere:favorite"]);
  const selection = createGallerySelectionStore();
  selection.setFilter("favorites");
  assert.equal(selection.snapshot().filter, "favorites");
});

test("confirmed deletion refreshes current gallery even for a row outside the visible page", async()=>{
  const {readFileSync}=await import("node:fs");
  const home=readFileSync(new URL("../src/windows/Home.tsx",import.meta.url),"utf8");
  const deletion=home.slice(home.indexOf("  const onDelete ="),home.indexOf("  const copyPath"));
  assert.match(deletion,/if \(!await ipc.deleteScreenshot\(s.id\)\) return false;/);
  assert.match(deletion,/loadedItems.current.filter\(\(item\) => item.id !== s.id\)/);
  assert.match(deletion,/setItems\(remaining\);\s*await load\(\);/);
  assert.doesNotMatch(deletion,/currentlyLoaded.some/);
});
