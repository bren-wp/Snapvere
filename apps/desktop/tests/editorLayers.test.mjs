// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { finishLayerPointer, moveLayers, reorderLayer, opaqueMaskBounds, renderEditorLayers, alignLayers, canAlignLayers } from "../src/lib/editorLayers.ts";
import { emptyProjectHistory, commitProject, undoProject, redoProject } from "../src/lib/editorHistory.ts";
const layer = (id, tool = "rect") => ({ id, tool, color: "#f00", size: 2, points: [{x: 1, y: 1}, {x: 4, y: 4}] });
test("history reverses movement and layer order without mutating original objects", () => {
  const original = [layer("a"), layer("b")];
  const initial = emptyProjectHistory();
  const first = commitProject(initial,{...initial.present,layers:original});
  const second = commitProject(first,{...first.present,layers:moveLayers(original,new Set(["a","b"]),3,5)});
  const third = commitProject(second,{...second.present,layers:reorderLayer(second.present.layers,"a",1)});
  assert.deepEqual(third.present.layers.map(x => x.id), ["b","a"]);
  assert.deepEqual(undoProject(third).present,second.present);
  assert.deepEqual(redoProject(undoProject(third)).present,third.present);
  assert.deepEqual(original[0].points[0],{x:1,y:1});
  const undone = undoProject(third);
  assert.equal(commitProject(undone,{...undone.present,layers:original}).future.length,0);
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

test("six alignment operations preserve order, dimensions, protected masks and original layer objects",()=>{
  const a=layer("a");
  const b={...layer("b"),points:[{x:10,y:20},{x:16,y:26}]};
  const mask=layer("mask","redact");
  const pixel=layer("pixel","blur");
  const hidden={...layer("hidden"),hidden:true};
  const label={...layer("label","text"),text:"private",points:[{x:1,y:1}]};
  const all=[a,mask,b,pixel,hidden,label];
  const ids=new Set(all.map(v=>v.id));
  assert.ok(canAlignLayers(all,ids));
  assert.ok(!canAlignLayers(all,new Set(["a","mask","label"])));
  const expected={
    left:[1,1],centerX:[7,5.5],right:[13,10],
    top:[1,1],centerY:[12,10.5],bottom:[23,20],
  };
  for (const [mode,positions] of Object.entries(expected)) {
    const result=alignLayers(all,ids,mode);
    const axis=["left","centerX","right"].includes(mode)?"x":"y";
    assert.deepEqual([result[0].points[0][axis],result[2].points[0][axis]],positions,mode);
    assert.deepEqual(result.map(v=>v.id),all.map(v=>v.id));
    for (const index of [1,3,4,5]) assert.equal(result[index],all[index]);
    assert.equal(result[0].points[1][axis]-result[0].points[0][axis],3);
    assert.equal(result[2].points[1][axis]-result[2].points[0][axis],6);
  }
  assert.deepEqual(a.points,[{x:1,y:1},{x:4,y:4}]);
  assert.equal(alignLayers(all,new Set(["a","mask"]),"left"),all);
  const aligned=alignLayers(all,ids,"left");
  assert.equal(alignLayers(aligned,ids,"left"),aligned);
  const initial=emptyProjectHistory();
  const before=commitProject(initial,{...initial.present,layers:all});
  const after=commitProject(before,{...before.present,layers:aligned});
  assert.equal(undoProject(after).present.layers,all);
  assert.equal(redoProject(undoProject(after)).present.layers,aligned);
});

test("photographic blur averages neighboring pixels without mixing invisible RGB",async()=>{
  const {blurPixels}=await import("../src/lib/editorBlur.ts");
  const stripe=new Uint8ClampedArray([0,0,0,255,255,255,255,255,0,0,0,255]);
  blurPixels(stripe,3,1,1,1);
  assert.deepEqual([...stripe],[128,128,128,255,85,85,85,255,128,128,128,255]);
  const alpha=new Uint8ClampedArray([255,0,0,0,0,0,255,255]);
  blurPixels(alpha,2,1,1,1);
  assert.deepEqual([...alpha],[0,0,255,128,0,0,255,128]);
  const flat=new Uint8ClampedArray(16).fill(100);
  blurPixels(flat,2,2,112,112);
  assert.deepEqual([...flat],Array(16).fill(100));
  assert.throws(()=>blurPixels(new Uint8ClampedArray(4),2,2,1,1));
  assert.throws(()=>blurPixels(new Uint8ClampedArray(4),1,1,0,1));
});
test("failed photographic effect cannot bypass final opaque masks",()=>{
  const calls=[];
  const ctx={canvas:{width:8,height:8},save(){},restore(){},clearRect(){},drawImage(){},
    fillRect(...rect){calls.push([rect,this.globalAlpha,this.fillStyle]);}};
  const original=Object.getOwnPropertyDescriptor(globalThis,"document");
  Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement(){throw Error("fixture unavailable")}}});
  try {
    assert.throws(()=>renderEditorLayers(ctx,{},[layer("blur","softBlur"),layer("mask","redact")]),/fixture unavailable/);
    assert.deepEqual(calls,[[[1,1,3,3],1,"#000"]]);
  } finally { if(original)Object.defineProperty(globalThis,"document",original);else delete globalThis.document; }
});

test("bounded blur agrees with independent two-dimensional premultiplied reference",async()=>{
  const {blurPixels}=await import("../src/lib/editorBlur.ts");
  let seed=123456;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed>>>24;};
  for(let w=1;w<=9;w++)for(let h=1;h<=9;h++)for(let r=1;r<=5;r++){
    const source=Uint8ClampedArray.from({length:w*h*4},random);
    const actual=source.slice(), expected=new Uint8ClampedArray(source.length);
    blurPixels(actual,w,h,r,6-r);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      let count=0,a=0,pr=0,pg=0,pb=0;
      for(let iy=Math.max(0,y-(6-r));iy<=Math.min(h-1,y+(6-r));iy++)
        for(let ix=Math.max(0,x-r);ix<=Math.min(w-1,x+r);ix++){
          const i=(iy*w+ix)*4;
          count++;a+=source[i+3];pr+=source[i]*source[i+3];
          pg+=source[i+1]*source[i+3];pb+=source[i+2]*source[i+3];
        }
      const i=(y*w+x)*4;
      expected[i+3]=a/count;
      if(expected[i+3]&&a){expected[i]=pr/a;expected[i+1]=pg/a;expected[i+2]=pb/a;}
    }
    for(let i=0;i<expected.length;i++)
      assert.ok(Math.abs(actual[i]-expected[i])<=1,`Reference mismatch at ${w}x${h}, radius ${r}, channel ${i}`);
  }
});
