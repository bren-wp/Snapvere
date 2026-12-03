// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { commitLayers, emptyLayerHistory, moveLayers, redoLayers, undoLayers, reorderLayer, opaqueMaskBounds, renderEditorLayers } from "../src/lib/editorLayers.ts";
const layer = (id, tool = "rect") => ({ id, tool, color: "#f00", size: 2, points: [{x: 1, y: 1}, {x: 4, y: 4}] });
test("history reverses movement and layer order without mutating original objects", () => {
  const original = [layer("a"), layer("b")];
  const first = commitLayers(emptyLayerHistory(), original);
  const second = commitLayers(first, moveLayers(original, new Set(["a", "b"]), 3, 5));
  const third = commitLayers(second, reorderLayer(second.present, "a", 1));
  assert.deepEqual(third.present.map(x => x.id), ["b", "a"]);
  assert.deepEqual(undoLayers(third).present, second.present);
  assert.deepEqual(redoLayers(undoLayers(third)).present, third.present);
  assert.deepEqual(original[0].points[0], {x:1,y:1});
  assert.equal(commitLayers(undoLayers(third), original).future.length, 0);
});
test("opaque masks are clipped, rounded outward and not movable", () => {
  assert.deepEqual(opaqueMaskBounds({x:-2,y:1.7},{x:4.1,y:9},5,6),{x:0,y:1,width:5,height:5});
  const mask = layer("mask", "redact");
  assert.deepEqual(moveLayers([mask], new Set(["mask"]), 5, 5), [mask]);
  assert.equal(opaqueMaskBounds({x:NaN,y:0},{x:5,y:5},10,10),null);
});
test("opaque masking runs after all ordinary layers and ignores transparency or hidden flags", () => {
  const calls = [];
  const ctx = { canvas: {width:8,height:8}, globalAlpha: 1, save(){}, restore(){},
    clearRect(){}, drawImage(){calls.push("base");}, beginPath(){}, roundRect(){}, stroke(){calls.push("stroke");},
    fillRect(...rect){calls.push([rect,this.globalAlpha,this.fillStyle,this.globalCompositeOperation]);} };
  renderEditorLayers(ctx, {}, [{...layer("mask","redact"), hidden:true,opacity:0},layer("top")]);
  assert.deepEqual(calls, ["base","stroke",[[1,1,3,3],1,"#000","source-over"]]);
});
