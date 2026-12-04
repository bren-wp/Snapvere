// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { readProject, writeProject, projectStorageKey } from "../src/lib/editorProject.ts";

const source = "a".repeat(64);
const layers = [
  { id: "a1", tool: "rect", color: "#123456", size: 2, points: [{x: 1, y: 1}, {x: 4, y: 4}], opacity: 0.5 },
  { id: "a2", tool: "redact", color: "#000000", size: 2, points: [{x: 2, y: 2}, {x: 5, y: 5}] },
  { id: "a3", tool: "step", color: "#ffffff", size: 6, points: [{x: 5, y: 5}], text: "7" },
];
const encode = value => JSON.stringify({version: 1, source, width: 10, height: 10, layers: value});
test("private image project round-trips editable layers and masks without source pixels", () => {
  const raw = writeProject(layers, source, 10, 10);
  assert.deepEqual(readProject(raw, source, 10, 10), layers);
  assert.equal(projectStorageKey(source), "snapvere.image-project.v1." + source);
  assert.equal(Object.keys(JSON.parse(raw)).sort().join(","), "height,layers,source,version,width");
});
test("project refuses another source, altered dimensions or unknown version", () => {
  const raw = encode(layers);
  assert.throws(() => readProject(raw, "b".repeat(64), 10, 10));
  assert.throws(() => readProject(raw, source, 11, 10));
  assert.throws(() => readProject(raw.replace('"version":1', '"version":2'), source, 10, 10));
});
test("project rejects corrupt, oversized, duplicate or degenerate mask records", () => {
  assert.throws(() => readProject("x".repeat(600_000), source, 10, 10));
  assert.throws(() => readProject(encode([layers[0], layers[0]]), source, 10, 10));
  assert.throws(() => readProject(encode([{...layers[1], points: [{x: 2, y: 2}, {x: 2, y: 5}]}]), source, 10, 10));
  assert.throws(() => readProject(encode([{...layers[1], points: [{x: 20, y: 20}, {x: 25, y: 25}]}]), source, 10, 10));
  assert.throws(() => readProject(encode([{...layers[0], extra: "unexpected"}]), source, 10, 10));
  assert.throws(() => writeProject([{...layers[0], size: Infinity}], source, 10, 10));
});
