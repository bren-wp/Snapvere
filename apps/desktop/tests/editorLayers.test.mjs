// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { commitLayers, emptyLayerHistory, finishLayerPointer, moveLayers, redoLayers, undoLayers, reorderLayer, opaqueMaskBounds, renderEditorLayers } from "../src/lib/editorLayers.ts";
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

test("final pointer position is included in opaque masks and freehand paths", () => {
  const mask=layer("mask","redact");
  const next=finishLayerPointer(mask,{x:6.8,y:7.1});
  assert.deepEqual(next.points,[{x:1,y:1},{x:6.8,y:7.1}]);
  assert.deepEqual(opaqueMaskBounds(next.points[0],next.points[1],8,8),{x:1,y:1,width:6,height:7});
  assert.deepEqual(mask.points,[{x:1,y:1},{x:4,y:4}]);
  const pen={...layer("pen","pen"),points:Array.from({length:10000},(_,i)=>({x:i,y:i}))};
  const finished=finishLayerPointer(pen,{x:10001,y:10001});
  assert.equal(finished.points.length,10000);
  assert.deepEqual(finished.points.at(-1),{x:10001,y:10001});
  assert.equal(finishLayerPointer(pen,{x:NaN,y:1}),pen);
});
test("degenerate fractional masks and no-op moves do not create misleading edits",()=>{
  assert.equal(opaqueMaskBounds({x:1.5,y:1},{x:1.5,y:5},8,8),null);
  assert.equal(opaqueMaskBounds({x:1,y:2.5},{x:5,y:2.5},8,8),null);
  const original=[layer("mask","redact"),{...layer("hidden"),hidden:true}];
  assert.equal(moveLayers(original,new Set(["mask","hidden"]),5,5),original);
  assert.equal(moveLayers(original,new Set(["missing"]),5,5),original);
});
