// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { proGalleryCopy } from "../src/lib/proGalleryCopy.ts";
import { LANGUAGES } from "../src/lib/i18n.ts";
import { BatchStopGate, PRO_BATCH_LIMIT, PRO_LARGE_FILE_BYTES, PRO_MAX_IMAGE_BYTES, PRO_MAX_IMAGE_PIXELS, isProExportPreset, readProExportPreset, writeProExportPreset, incompatibleProImageIds, removeIncompatibleProImages, retainLoadedProSelection, selectProBatch, summarizeProSelection } from "../src/lib/proSelection.ts";
import { summarizeProGallery } from "../src/lib/proInsights.ts";

test("Pro gallery selection/exports have complete translations", () => {
  assert.equal(LANGUAGES.length, 12);
  for (const { code } of LANGUAGES) {
    const copy = proGalleryCopy(code);
    for (const key of ["select","done","selectLoaded","clear","export","exporting","selected","failed","limit","imagesOnly","videosOnly","invert","studioTitle","studioSubtitle","profiles","batchTools","recent","tagged","insightsTitle","insightsImages","insightsVideos","insightsTagged","insightsSize","advancedSelection","lastWeek","largeFiles","untagged","hiddenSelection","keepLoaded","loadedSelectionSize","exportPreset","originalPreset","pngPreset","png1280Preset","webp1920Preset","imagePresetHelp","incompatibleImages","removeIncompatible"]) {
      assert.ok(copy[key].trim(), code + " missing " + key);
    }
    assert.match(copy.png1920Preset, /^PNG · .*1920/);
    assert.match(copy.png3840Preset, /^PNG · .*3840/);
    assert.match(copy.webpPreset, /^WebP · /);
    assert.match(copy.webp1280Preset, /^WebP · .*1280/);
    assert.match(copy.count(3), /3 \/ 100/);
    assert.match(copy.exported(2), /2/);
  }
});

test("Pro selection actions preserve unrelated items and obey 100-item export cap", () => {
  const items = [
    {id:"one", source:"region", format:"png"},
    {id:"two", source:"recording", format:"gif"},
    {id:"three", source:"recording", format:"mp4"},
  ];
  const selected = new Set(["another"]);
  const images = selectProBatch(selected, items, "images");
  assert.deepEqual([...images].sort(), ["another","one"]);
  const videos = selectProBatch(images, items, "videos");
  assert.deepEqual([...videos].sort(), ["another","one","three","two"]);
  const inverted = selectProBatch(videos, items, "invert");
  assert.deepEqual([...inverted], ["another"]);
  assert.deepEqual([...selected], ["another"], "input selection must never be mutated");
  const full = new Set(Array.from({length: PRO_BATCH_LIMIT}, (_, i) => "existing-" + i));
  assert.equal(selectProBatch(full, items, "all").size, PRO_BATCH_LIMIT);
  const almost = new Set(Array.from({length: PRO_BATCH_LIMIT - 1}, (_, i) => "old-" + i));
  assert.equal(selectProBatch(almost, items, "all").size, PRO_BATCH_LIMIT);
});


test("Pro smart selection filters by recent captures and user tags", () => {
  const now = 1_800_000_000_000;
  const gallery = [
    { id: "recent", createdAt: now - 60_000, tags: [] },
    { id: "old", createdAt: now - 2 * 86400000, tags: ["  project alpha  "] },
    { id: "future", createdAt: now + 60000, tags: ["team"] },
    { id: "boundary", createdAt: now - 86400000, tags: [] },
    { id: "bad-date", createdAt: Number.NaN, tags: [""] },
  ];
  const recent = selectProBatch(new Set(), gallery, "recent", now);
  assert.deepEqual([...recent], ["recent"]);
  const tagged = selectProBatch(new Set(), gallery, "tagged", now);
  assert.deepEqual([...tagged], ["old", "future"]);
  assert.deepEqual([...selectProBatch(recent, gallery, "tagged", now)], ["recent","old","future"]);
});

test("Pro gallery insights handle mixed media, invalid sizes and private tags locally", () => {
  const captures = [
    { id: "a", source: "region", format: "png", sizeBytes: 256, tags: ["work"] },
    { id: "b", source: "recording", format: "gif", sizeBytes: 768, tags: [""] },
    { id: "c", source: "recording", format: "mp4", sizeBytes: Number.NaN, tags: [] },
    { id: "d", source: "fullscreen", format: "jpg", sizeBytes: -1, tags: [" project "] },
  ];
  const summary = summarizeProGallery(captures);
  assert.deepEqual(summary, { count: 4, images: 2, recordings: 2, tagged: 2, sizeBytes: 1024 });
  assert.deepEqual(summarizeProGallery([]), { count: 0, images: 0, recordings: 0, tagged: 0, sizeBytes: 0 });
});

test("Pro advanced selectors handle age, size and missing tags", () => {
  const now = 1_800_000_000_000;
  const items = [
    {id:"week",createdAt:now-6*86400000,sizeBytes:PRO_LARGE_FILE_BYTES,tags:["work"]},
    {id:"boundary",createdAt:now-7*86400000,sizeBytes:PRO_LARGE_FILE_BYTES-1,tags:[" "]},
    {id:"future",createdAt:now+1,sizeBytes:Infinity,tags:[]},
    {id:"invalid",createdAt:NaN,sizeBytes:-1,tags:null},
  ];
  assert.deepEqual([...selectProBatch(new Set(),items,"week",now)],["week"]);
  assert.deepEqual([...selectProBatch(new Set(),items,"large",now)],["week"]);
  assert.deepEqual([...selectProBatch(new Set(),items,"untagged",now)],["boundary","future","invalid"]);
});

test("Full batch inversion releases old visible slots before adding replacements", () => {
  const hidden = Array.from({length:99},(_,i)=>"hidden-"+i);
  const previous = new Set([...hidden,"old"]);
  const visible = [{id:"new"},{id:"old"},{id:"new"}];
  const next = selectProBatch(previous,visible,"invert");
  assert.deepEqual([...next],[...hidden,"new"]);
  assert.equal(previous.size,100);
  assert.ok(previous.has("old"));
});

test("Pro selection exposes hidden IDs and counts unique loaded bytes only", () => {
  const selected = new Set(["a","b","outside"]);
  const visible = [{id:"a",sizeBytes:256},{id:"a",sizeBytes:256},{id:"b",sizeBytes:NaN},{id:"other",sizeBytes:1024}];
  assert.deepEqual(summarizeProSelection(selected,visible),{loaded:2,hidden:1,sizeBytes:256});
  assert.deepEqual([...retainLoadedProSelection(selected,visible)],["a","b"]);
  assert.equal(selected.size,3);
  assert.deepEqual(summarizeProSelection(new Set(["a","b"]),[{id:"a",sizeBytes:Number.MAX_SAFE_INTEGER},{id:"b",sizeBytes:10}]),{loaded:2,hidden:0,sizeBytes:Number.MAX_SAFE_INTEGER});
});

test("Pro image preset feedback rejects known incompatible selections without dropping hidden IDs", () => {
  const selected = new Set(["png","jpeg","webp","video","gif","unknown","hidden"]);
  const visible = [
    {id:"png",source:"region",format:"png"},
    {id:"jpeg",source:"clipboard",format:"jpeg"},
    {id:"webp",source:"region",format:"webp"},
    {id:"video",source:"recording",format:"png"},
    {id:"gif",source:"recording",format:"gif"},
    {id:"unknown",source:"region",format:"bmp"},
    {id:"unselected",source:"recording",format:"mp4"},
    {id:"video",source:"recording",format:"png"},
  ];
  assert.deepEqual([...incompatibleProImageIds(selected, visible)], ["video","gif","unknown"]);
  assert.deepEqual([...removeIncompatibleProImages(selected, visible)], ["png","jpeg","webp","hidden"]);
  assert.equal(selected.size, 7);
  assert.deepEqual([...removeIncompatibleProImages(selected, [])], [...selected]);
});

test("Pro preflight includes native size and pixel thresholds, without rejecting unknown metadata", () => {
  const items = [
    {id:"valid",format:"png",sizeBytes:PRO_MAX_IMAGE_BYTES,width:6000,height:4000},
    {id:"big",format:"png",sizeBytes:PRO_MAX_IMAGE_BYTES+1,width:100,height:100},
    {id:"wide",format:"png",sizeBytes:100,width:6001,height:4000},
    {id:"unknown",format:"png",sizeBytes:NaN,width:0,height:0},
  ];
  assert.equal(PRO_MAX_IMAGE_PIXELS, 24_000_000);
  assert.deepEqual([...incompatibleProImageIds(new Set(items.map(x=>x.id)),items)],["big","wide"]);
});
test("Pro remembers only valid local export presets and tolerates storage failures", () => {
  const data = new Map();
  const store = {getItem: key => data.get(key) ?? null, setItem: (key,value) => data.set(key,value)};
  assert.equal(readProExportPreset(store),"original");
  writeProExportPreset("webp1920",store);
  assert.equal(readProExportPreset(store),"webp1920");
  writeProExportPreset("../untrusted",store);
  assert.equal(readProExportPreset(store),"webp1920");
  assert.equal(isProExportPreset("png1280"),true);
  assert.equal(isProExportPreset({preset:"png"}),false);
  assert.equal(readProExportPreset({getItem:()=> "invalid"}),"original");
  assert.equal(readProExportPreset({getItem:()=> { throw Error("unavailable"); }}),"original");
  assert.doesNotThrow(()=>writeProExportPreset("png",{setItem:()=>{throw Error("unavailable");}}));
});

test("Expanded Pro presets are valid and persist independently", () => {
  for (const preset of ["png1920", "png3840", "webp", "webp1280"]) {
    assert.equal(isProExportPreset(preset), true);
    const data = new Map();
    const store = {getItem: key => data.get(key) ?? null, setItem: (key,value) => data.set(key,value)};
    writeProExportPreset(preset, store);
    assert.equal(readProExportPreset(store), preset);
  }
});

test("batch stop admission rejects duplicate requests and retries a refused stop", () => {
  const gate = new BatchStopGate();
  assert.equal(gate.claim(), null);
  const token = gate.begin();
  assert.equal(gate.claim(), token);
  assert.equal(gate.claim(), null);
  assert.equal(gate.settle(token, false), true);
  assert.equal(gate.claim(), token);
  assert.equal(gate.settle(token, true), true);
  assert.equal(gate.claim(), null);
  gate.finish(token);
  assert.equal(gate.claim(), null);
});

test("late batch stop acknowledgements cannot change a subsequent operation", () => {
  const gate = new BatchStopGate();
  const first = gate.begin();
  assert.equal(gate.claim(), first);
  gate.finish(first);
  const second = gate.begin();
  assert.equal(gate.claim(), second);
  assert.equal(gate.settle(first, true), false);
  assert.equal(gate.settle(first, false), false);
  gate.finish(first);
  assert.equal(gate.claim(), null);
  assert.equal(gate.settle(second, false), true);
  assert.equal(gate.claim(), second);
  gate.finish(second);
  assert.equal(gate.settle(second, true), false);
});

test("Gallery insights and smart selection agree on user tags independently of favorites", () => {
  const items = [
    {id:"favorite", tags:["snapvere:favorite"]},
    {id:"blank", tags:["snapvere:favorite","  "]},
    {id:"mixed", tags:["snapvere:favorite","project"]},
    {id:"tagged", tags:["team"]},
    {id:"empty", tags:[]},
    {id:"missing", tags:null},
    {id:"malformed", tags:[42,{},null]},
    {id:"invalid", tags:"project"},
    {id:"valid-among-invalid", tags:[42,"work"]},
  ];
  const tagged = selectProBatch(new Set(), items, "tagged");
  const untagged = selectProBatch(new Set(), items, "untagged");
  assert.deepEqual([...tagged], ["mixed","tagged","valid-among-invalid"]);
  assert.deepEqual([...untagged], ["favorite","blank","empty","missing","malformed","invalid"]);
  assert.equal(summarizeProGallery(items).tagged, tagged.size);
  assert.equal(tagged.size + untagged.size, items.length);
  assert.deepEqual(items[0].tags, ["snapvere:favorite"]);
});
