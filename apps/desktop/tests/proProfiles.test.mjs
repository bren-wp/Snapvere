// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { safeProfile, profileSlots, presetProfile, profileSlotNames, profileSlotStates, validProfileName, PRO_PRESET_NAMES } from "../src/lib/proProfiles.ts";
import { proProfileCopy } from "../src/lib/proProfileCopy.ts";
import { LANGUAGES } from "../src/lib/i18n.ts";
test("Pro slots reject malformed data and never load untrusted format", () => {
  assert.equal(profileSlots([{recordFormat:"avi"},null,{},{}]).length,6);
  assert.ok(profileSlots([{recordFormat:"avi"},null,{},{}]).every(x=>x===null));
});
test("Linux presets cannot enable MP4 or audio and Free profiles remain unchanged", () => {
  const w=presetProfile("tutorial",false);
  assert.equal(PRO_PRESET_NAMES.length, 8);
  for (const preset of PRO_PRESET_NAMES) {
    const windows = presetProfile(preset, false);
    const linux = presetProfile(preset, true);
    assert.ok(windows);
    assert.equal(linux.recordFormat, "gif");
    assert.equal(linux.recordMic, false);
    assert.equal(linux.recordSystemAudio, false);
    assert.equal(linux.recordCursor, false);
  }
  const migrated = profileSlots([presetProfile("compact"), presetProfile("archive")]);
  assert.equal(migrated.length, 6);
  assert.equal(migrated[0].recordFormat, "gif");
  assert.equal(migrated[1].recordQuality, 100);
  assert.ok(migrated.slice(2).every(slot => slot === null));
  assert.equal(w.recordFormat,"mp4");assert.equal(w.recordMic,true);
  const l=presetProfile("tutorial",true);
  assert.equal(l.recordFormat,"gif");assert.equal(l.recordMic,false);assert.equal(l.recordCursor,false);
  assert.equal(w.recordFormat,"mp4");
  assert.equal(safeProfile({...w,recordFps:99}),null);
  assert.equal(safeProfile({...w,recordMic:"true"}),null);
  assert.equal(safeProfile({...w,recordQuality:Number.NaN}),null);
});
test("Pro messages are translated in all twelve locales", () => {
  assert.equal(LANGUAGES.length,12);
  const keys=Object.keys(proProfileCopy("en"));
  for(const locale of LANGUAGES){
    const copy=proProfileCopy(locale.code);
    assert.deepEqual(Object.keys(copy),keys);
    for(const key of keys)assert.ok(copy[key].trim(),locale.code+" "+key);
  }
});

test("high rate MP4 profiles preserve requested cadence and safe GIF conversion", () => {
  const base = presetProfile("smooth");
  for (const fps of [120, 240, 360, 480]) {
    assert.equal(safeProfile({...base, recordFps:fps}).recordFps, fps);
    assert.equal(safeProfile({...base, recordFps:fps}, true).recordFps, 50);
  }
  assert.equal(safeProfile({...base, recordFps:481}), null);
});

test("profile names are bounded and preserve unnamed legacy slots", () => {
  const original = presetProfile("tutorial");
  assert.deepEqual(profileSlotNames([original, {...original, name: "My tutorial"}, {...original, name: " "}]), ["", "My tutorial", "", "", "", ""]);
  assert.equal(validProfileName("Ž".repeat(80)), true);
  assert.equal(validProfileName("a".repeat(81)), false);
  assert.equal(validProfileName("bad\nname"), false);
});

test("unknown profile slots are occupied and read-only, not empty", () => {
  const valid = presetProfile("tutorial");
  assert.deepEqual(profileSlotStates([valid, {version:2}, null, {...valid, future:true}, {...valid,name:" "}]), ["ready","unsupported","empty","unsupported","unsupported","empty"]);
  assert.ok(profileSlotStates({version:2}).every(state => state === "unsupported"));
});
