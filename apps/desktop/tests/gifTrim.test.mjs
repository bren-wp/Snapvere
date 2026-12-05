// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { gifTrimCopy, gifTrimRange } from "../src/lib/gifTrimCopy.ts";

test("GIF export range validates exact centiseconds", () => {
  assert.deepEqual(gifTrimRange("1.23", "2.45"), {startCs:123,endCs:245});
  for (const [start,end] of [["","3"],["0",""],["-1","2"],["1","1.01"],["2","1"],["0","86401"],["0","1.001"],["1e2","3"]]) {
    assert.equal(gifTrimRange(start,end), null);
  }
});

test("GIF trim copy has all eight strings in the 24 target languages", () => {
  const languages = ["en","hr","de","es","fr","it","pt","nl","pl","cs","sk","sl","sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"];
  for (const language of languages) {
    const copy = gifTrimCopy(language);
    assert.equal(copy.length, 8);
    assert.ok(copy.every(value => value.trim()));
    if (language !== "en") assert.notDeepEqual(copy, gifTrimCopy("en"));
  }
});
