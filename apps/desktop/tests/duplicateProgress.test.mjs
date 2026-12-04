// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { advanceDuplicateProgress } from "../src/lib/duplicateProgress.ts";

const first = {
  candidates: 4, offset: 0, checked: 1, unavailable: 1,
  matches: [{ id: "a", name: "a.png" }],
  next: { offset: 2, revision: "1", referenceDigest: "digest", referenceId: "ref", comparison: "exact" },
};
const last = {
  candidates: 4, offset: 2, checked: 2, unavailable: 0,
  matches: [{ id: "b", name: "b.png" }], next: null,
};

test("duplicate progress retains unavailable and matching counts across batches", () => {
  const progress = advanceDuplicateProgress(null, first);
  assert.deepEqual(progress, { candidates: 4, checked: 1, unavailable: 1, matches: 1 });
  assert.deepEqual(advanceDuplicateProgress(progress, last), {
    candidates: 4, checked: 3, unavailable: 1, matches: 2,
  });
});

test("duplicate progress rejects skipped, repeated, inconsistent or premature terminal pages", () => {
  const progress = advanceDuplicateProgress(null, first);
  assert.throws(() => advanceDuplicateProgress(null, last));
  assert.throws(() => advanceDuplicateProgress(progress, first));
  assert.throws(() => advanceDuplicateProgress(progress, { ...last, candidates: 5 }));
  assert.throws(() => advanceDuplicateProgress(null, { ...first, next: null }));
  assert.throws(() => advanceDuplicateProgress(null, { ...first, next: { ...first.next, offset: 3 } }));
  assert.throws(() => advanceDuplicateProgress(progress, { ...last, checked: -1 }));
});

test("empty duplicate search is complete", () => {
  assert.deepEqual(advanceDuplicateProgress(null, {
    candidates: 0, offset: 0, checked: 0, unavailable: 0, matches: [], next: null,
  }), { candidates: 0, checked: 0, unavailable: 0, matches: 0 });
});
