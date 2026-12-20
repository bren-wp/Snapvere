// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { clampRect, applyResize, physicalSelection, physicalPixel, pointerSelection } from "../src/lib/selectionGeometry.ts";

test("selection clamps negative, oversized and nonfinite geometry", () => {
  assert.deepEqual(clampRect({x:-20,y:-10,w:200,h:90},{width:100,height:70}),
    {x:0,y:0,w:100,h:70});
  assert.deepEqual(clampRect({x:Number.NaN,y:5,w:0,h:0},{width:10,height:8}),
    {x:0,y:0,w:10,h:8});
});

test("northwest resize clamps to minimum and preserves right/bottom anchors", () => {
  const before = {x:10,y:20,w:100,h:70};
  assert.deepEqual(applyResize("nw",before,150,150,{width:400,height:300}),
    {x:98,y:78,w:12,h:12});
  assert.deepEqual(applyResize("se",before,30,20,{width:400,height:300}),
    {x:10,y:20,w:130,h:90});
});

test("keyboard nudging clamps to viewport edges", () => {
  const source = {x:10,y:10,w:70,h:70};
  assert.deepEqual(clampRect({...source,x:110,y:110},{width:100,height:100}),
    {x:30,y:30,w:70,h:70});
});

test("fractional DPI crop rounds each edge and preserves independent axes", () => {
  const viewport = {width: 800, height: 600}, frame = {width: 1001, height: 901};
  const crop = physicalSelection({x: 1.2, y: 1.2, w: 1.2, h: 2}, viewport, frame);
  assert.deepEqual(crop, {x: 2, y: 2, width: 1, height: 3, scaleX: 1001/800, scaleY: 901/600});
  const first = physicalSelection({x:0,y:0,w:401.25,h:600},viewport,frame);
  const second = physicalSelection({x:401.25,y:0,w:398.75,h:600},viewport,frame);
  assert.equal(first.x + first.width, second.x);
  assert.equal(first.width + second.width, frame.width);
  assert.equal(second.height, frame.height);
});

test("physical crop rejects invalid geometry and clips without extending it", () => {
  const viewport = {width:100,height:100}, frame = {width:125,height:150};
  assert.deepEqual(physicalSelection({x:-10,y:-10,w:20,h:20},viewport,frame),
    {x:0,y:0,width:13,height:15,scaleX:1.25,scaleY:1.5});
  for (const rect of [{x:100,y:0,w:1,h:1},{x:0,y:0,w:0,h:1},{x:0,y:0,w:NaN,h:1},{x:0,y:0,w:.01,h:.01}])
    assert.equal(physicalSelection(rect,viewport,frame),null);
  assert.equal(physicalSelection({x:0,y:0,w:1,h:1},{width:0,height:100},frame),null);
});

test("eyedropper and magnifier select the containing physical pixel on both axes", () => {
  const viewport = {width:800,height:600}, frame = {width:1001,height:901};
  assert.deepEqual(physicalPixel(1.2,1.2,viewport,frame),{x:1,y:1});
  assert.deepEqual(physicalPixel(800,600,viewport,frame),{x:1000,y:900});
  assert.deepEqual(physicalPixel(-20,-2,viewport,frame),{x:0,y:0});
  assert.equal(physicalPixel(NaN,0,viewport,frame),null);
});

test("pointer selection uses final endpoints, clips all edges and preserves zero-area clicks",()=>{
  const viewport={width:100,height:80};
  assert.deepEqual(pointerSelection({x:90,y:70},{x:-5,y:95},viewport),{x:0,y:70,w:90,h:10});
  assert.deepEqual(pointerSelection({x:3,y:7},{x:3,y:7},viewport),{x:3,y:7,w:0,h:0});
  assert.deepEqual(pointerSelection({x:130,y:10},{x:140,y:30},viewport),{x:100,y:10,w:0,h:20});
  assert.equal(pointerSelection({x:NaN,y:1},{x:2,y:3},viewport),null);
  assert.equal(pointerSelection({x:0,y:0},{x:1,y:1},{width:0,height:80}),null);
});

test("resizing beyond each viewport edge keeps the opposite edge fixed", () => {
  const viewport = {width: 400, height: 300};
  const source = {x: 100, y: 80, w: 100, h: 70};
  assert.deepEqual(applyResize("nw", source, -200, -200, viewport), {x: 0, y: 0, w: 200, h: 150});
  assert.deepEqual(applyResize("se", source, 500, 500, viewport), {x: 100, y: 80, w: 300, h: 220});
  assert.deepEqual(applyResize("w", source, 500, 0, viewport), {x: 188, y: 80, w: 12, h: 70});
  assert.deepEqual(applyResize("n", source, 0, 500, viewport), {x: 100, y: 138, w: 100, h: 12});
  assert.deepEqual(applyResize("nw", source, NaN, Infinity, viewport), source);
});
