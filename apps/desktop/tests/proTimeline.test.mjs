// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { setReviewBoundary, validReviewRange, reviewLoopTarget, ReviewOperationGate } from "../src/lib/proTimeline.ts";
import { proTimelineCopy } from "../src/lib/proTimelineCopy.ts";
import { LANGUAGES } from "../src/lib/i18n.ts";

test("review bounds remain ordered, finite and inside actual media", () => {
  const start = setReviewBoundary(null, "start", 2, 10);
  assert.deepEqual(start, { start: 2, end: 10 });
  const range = setReviewBoundary(start, "end", 7, 10);
  assert.deepEqual(range, { start: 2, end: 7 });
  assert.deepEqual(setReviewBoundary(range, "end", 1, 10), range);
  assert.equal(setReviewBoundary(range, "start", NaN, 10), null);
  assert.equal(validReviewRange(range, 6), false);
  assert.equal(validReviewRange({ start: 0, end: Infinity }, 10), false);
});
test("loop targets only valid enabled ranges and never mutates source", () => {
  const range = { start: 2, end: 7 };
  assert.equal(reviewLoopTarget(range, true, 7, 10), 2);
  assert.equal(reviewLoopTarget(range, true, 1, 10), 2);
  assert.equal(reviewLoopTarget(range, true, 3, 10), null);
  assert.equal(reviewLoopTarget(range, false, 9, 10), null);
  assert.equal(reviewLoopTarget(range, true, 7, 6), null);
  assert.deepEqual(range, { start: 2, end: 7 });
});
test("all supported languages contain segment review copy", () => {
  assert.equal(LANGUAGES.length, 12);
  for (const { code } of LANGUAGES) {
    const copy = proTimelineCopy(code);
    assert.equal(copy.length, 6);
    assert.ok(copy.every(value => value.trim().length > 0));
  }
});


test("saved MP4 review ranges survive reopening without storing source bytes or paths", async () => {
  const {saveVideoReview,loadVideoReview}=await import("../src/lib/proTimeline.ts");
  const source={id:"capture-1",sizeBytes:4096,createdAt:1700000000000,width:1920,height:1080,format:"mp4",filePath:"private.mp4"};
  const entries=new Map();
  const store={getItem:key=>entries.get(key)??null,setItem:(key,value)=>entries.set(key,value)};
  assert.equal(loadVideoReview(source,10,store),null);
  const range={start:2,end:7};
  saveVideoReview(source,10,range,store);
  range.start=3;
  assert.deepEqual(loadVideoReview(source,10,store),{start:2,end:7});
  assert.equal(loadVideoReview({...source,id:"capture-2"},10,store),null);
  const [key,raw]=[...entries][0];
  assert.ok(!raw.includes("private.mp4"));
  assert.throws(()=>loadVideoReview({...source,sizeBytes:4097},10,store));
  assert.throws(()=>loadVideoReview(source,9,store));
  assert.throws(()=>saveVideoReview(source,10,{start:7,end:2},store));
  assert.equal(entries.get(key),raw);
  for (const bad of ["null","{}",'{"version":2}',"x".repeat(2049),"{"]) {
    entries.set(key,bad);
    assert.throws(()=>loadVideoReview(source,10,store));
  }
  entries.set(key,raw);
  assert.throws(()=>saveVideoReview(source,10,{start:1,end:3},{setItem(){throw Error("quota");}}),/quota/);
  assert.deepEqual(loadVideoReview(source,10,store),{start:2,end:7});
});
test("all active languages include persistent review controls", async()=>{
  const {savedReviewCopy}=await import("../src/lib/proTimelineCopy.ts");
  for(const {code} of LANGUAGES) assert.ok(Object.values(savedReviewCopy(code)).every(v=>v.trim()));
});

test("review operations lock range edits and survive session replacement", () => {
  const gate = new ReviewOperationGate();
  assert.equal(gate.begin(), null);
  const first = gate.openSession();
  assert.equal(gate.canEdit, true);
  const pending = gate.begin();
  assert.ok(pending);
  assert.equal(gate.canEdit, false);
  assert.equal(gate.begin(), null);
  gate.closeSession(first);
  const next = gate.openSession();
  assert.equal(gate.isCurrent(pending), false);
  assert.equal(gate.canEdit, false);
  assert.equal(gate.begin(), null);
  gate.closeSession(first);
  assert.equal(gate.finish(pending), true);
  assert.equal(gate.canEdit, true);
  const operation = gate.begin();
  assert.ok(operation);
  assert.equal(gate.isCurrent(operation), true);
  assert.equal(gate.finish(pending), false);
  assert.equal(gate.busy, true);
  gate.closeSession(next);
  assert.equal(gate.finish(operation), false);
  assert.equal(gate.busy, false);
  assert.equal(gate.canEdit, false);
});


test("native review operations require the active playback token", async () => {
  const { readFileSync } = await import("node:fs");
  const stage = readFileSync(new URL("../src/components/viewer/VideoStage.tsx", import.meta.url), "utf8");
  const ipc = readFileSync(new URL("../src/lib/ipc.ts", import.meta.url), "utf8");
  assert.ok(stage.includes("ipc.loadVideoReview(shot.id, streamToken, previous)"));
  assert.ok(stage.includes("ipc.storeVideoReview(shot.id,streamToken,"));
  assert.ok(ipc.includes('("store_video_review", { id, streamToken, review })'));
  assert.ok(ipc.includes('("load_video_review", { id, streamToken, previous })'));
});


test("timeline append preserves prior clips and rejects changed sources", async () => {
  const { appendTimelineRange, timelineClipRange } = await import("../src/lib/proTimeline.ts");
  const first = appendTimelineRange(null, { start: 2, end: 4 }, 10);
  const second = appendTimelineRange(first, { start: 6, end: 8 }, 10);
  assert.equal(first.clips.length, 1);
  assert.deepEqual(second.clips, [first.clips[0], { startMs: 6000, endMs: 8000, speedPermille: 1000, muted: false }]);
  assert.deepEqual(timelineClipRange(second, 1, 10), { start: 6, end: 8 });
  assert.throws(() => appendTimelineRange(first, { start: 2, end: 4 }, 11));
  assert.throws(() => timelineClipRange(second, 0, 11));
  assert.throws(() => appendTimelineRange(first, { start: 4, end: 2 }, 10));
  assert.throws(() => appendTimelineRange({ ...first, clips: Array(128).fill(first.clips[0]) }, { start: 2, end: 4 }, 10));
});
test("timeline controls have localized labels and use the active native source token", async () => {
  const { videoTimelineCopy } = await import("../src/lib/proTimelineCopy.ts");
  const { readFileSync } = await import("node:fs");
  for (const { code } of LANGUAGES) assert.ok(Object.values(videoTimelineCopy(code)).every(v => v.trim()));
  const stage = readFileSync(new URL("../src/components/viewer/VideoStage.tsx", import.meta.url), "utf8");
  assert.ok(stage.includes("ipc.editVideoTimeline(shot.id, streamToken, request)"));
  for (const action of ["load", "append", "undo", "redo"]) assert.ok(stage.includes('editTimeline("' + action + '")'));
});

test("minimum 100 ms clips survive floating-point timecodes and timeline round trips", async () => {
  const { appendTimelineRange, timelineClipRange } = await import("../src/lib/proTimeline.ts");
  for (const range of [{ start: 0.2, end: 0.3 }, { start: 604799.8, end: 604799.9 }]) {
    const duration = 604800;
    assert.equal(validReviewRange(range, duration), true);
    assert.deepEqual(setReviewBoundary({ start: range.start, end: duration }, "end", range.end, duration), range);
    assert.equal(reviewLoopTarget(range, true, range.end, duration), range.start);
    const timeline = appendTimelineRange(null, range, duration);
    assert.equal(timeline.clips[0].endMs - timeline.clips[0].startMs, 100);
    assert.deepEqual(timelineClipRange(timeline, 0, duration), range);
  }
  assert.equal(validReviewRange({ start: 0.2, end: 0.299999 }, 1), false);
  assert.equal(validReviewRange({ start: 0.3, end: 0.3 }, 1), false);
  assert.equal(validReviewRange({ start: 0.2, end: 0.3 }, 0.299999), false);
});
