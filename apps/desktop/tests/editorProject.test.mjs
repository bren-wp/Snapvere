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

test("recovery drafts have a separate source-bound key from explicit saves", async () => {
  const { recoveryStorageKey } = await import("../src/lib/editorProject.ts");
  assert.notEqual(recoveryStorageKey(source), projectStorageKey(source));
  assert.equal(recoveryStorageKey(source), "snapvere.image-recovery.v1." + source);
  assert.throws(() => recoveryStorageKey("../invalid"));
  const slots = new Map([[projectStorageKey(source), writeProject(layers, source, 10, 10)]]);
  slots.set(recoveryStorageKey(source), writeProject([layers[1]], source, 10, 10));
  assert.deepEqual(readProject(slots.get(projectStorageKey(source)), source, 10, 10), layers);
  assert.deepEqual(readProject(slots.get(recoveryStorageKey(source)), source, 10, 10), [layers[1]]);
});

test("persistent editor preferences validate malformed and out-of-range values", async () => {
  const { readEditorPreferences } = await import("../src/lib/editorProject.ts");
  assert.deepEqual(readEditorPreferences("{"), {color:"#ef4444",size:6,zoom:0});
  assert.deepEqual(readEditorPreferences('{"color":"#12ab34","size":12,"zoom":200}'), {color:"#12ab34",size:12,zoom:200});
  assert.deepEqual(readEditorPreferences('{"color":"url(x)","size":1000,"zoom":-1}'), {color:"#ef4444",size:6,zoom:0});
});

test("eyedropper reads a single rendered pixel, including opaque redaction", async () => {
  const { sampleEditorColor } = await import("../src/lib/editorProject.ts");
  let reads = 0;
  const ctx = {canvas:{width:10,height:10},getImageData(x,y,w,h){
    reads++; assert.deepEqual([x,y,w,h],[2,3,1,1]);
    return {data:Uint8ClampedArray.from([0,0,0,255])};
  }};
  assert.equal(sampleEditorColor(ctx,{x:2.9,y:3.1}),"#000000");
  assert.equal(sampleEditorColor(ctx,{x:-1,y:0}),null);
  assert.equal(sampleEditorColor(ctx,{x:10,y:0}),null);
  assert.equal(sampleEditorColor(ctx,{x:Infinity,y:0}),null);
  assert.equal(reads,1);
  ctx.getImageData = () => ({data:Uint8ClampedArray.from([255,0,0,0])});
  assert.equal(sampleEditorColor(ctx,{x:2,y:3}),null);
});

test("output crop, rotation and resize validate exact bounded geometry", async () => {
  const {defaultTransform,outputGeometry} = await import("../src/lib/editorTransform.ts");
  const d=defaultTransform();
  assert.deepEqual(outputGeometry(d,120,80),{x:0,y:0,width:120,height:80,rotation:0,flipX:false,flipY:false,outputWidth:120,outputHeight:80});
  assert.deepEqual(outputGeometry({...d,x:"10",y:"20",width:"50",height:"30",rotation:90,flipX:true},120,80),
    {x:10,y:20,width:50,height:30,rotation:90,flipX:true,flipY:false,outputWidth:30,outputHeight:50});
  assert.equal(outputGeometry({...d,rotation:270,outputWidth:"42",outputHeight:"17"},120,80).outputHeight,17);
  for(const bad of [{x:"121"},{width:"0"},{x:"-1"},{width:"1e2"},{height:"81"},{rotation:45},
    {outputWidth:"32769"},{outputWidth:"10000",outputHeight:"10000"},{outputHeight:"0"}]){
    assert.equal(outputGeometry({...d,...bad},120,80),null);
  }
  assert.equal(outputGeometry(d,0,80),null);
});

test("output renderer uses only flattened source and releases temporary canvas", async () => {
  const {defaultTransform,transformedPng}=await import("../src/lib/editorTransform.ts");
  const source={width:120,height:80,toDataURL:()=> "data:image/png;base64,identity"};
  assert.equal(transformedPng(source,defaultTransform()),"data:image/png;base64,identity");
  const calls=[];
  const ctx={translate:(...a)=>calls.push(["translate",...a]),scale:(...a)=>calls.push(["scale",...a]),
    rotate:(...a)=>calls.push(["rotate",...a]),drawImage:(...a)=>calls.push(["draw",...a])};
  const output={width:0,height:0,getContext:()=>ctx,toDataURL:()=> "data:image/png;base64,transformed"};
  const old=Object.getOwnPropertyDescriptor(globalThis,"document");
  Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>output}});
  try {
    assert.equal(transformedPng(source,{...defaultTransform(),x:"10",y:"20",width:"50",height:"30",rotation:90,flipX:true,outputWidth:"60",outputHeight:"100"}),"data:image/png;base64,transformed");
    assert.deepEqual(calls,[["translate",30,50],["scale",-1,1],["rotate",Math.PI/2],["draw",source,10,20,50,30,-50,-30,100,60]]);
    assert.equal(ctx.imageSmoothingEnabled,false);
    assert.equal(output.width,0); assert.equal(output.height,0);
  } finally {
    if(old) Object.defineProperty(globalThis,"document",old); else delete globalThis.document;
  }
});

test("v2 project history round-trips transforms and layers, preserving legacy source-bound slots", async () => {
  const {emptyProjectHistory,commitProject,undoProject,redoProject,readProjectHistory,writeProjectHistory,projectHistoryKey,restoreProject}=await import("../src/lib/editorHistory.ts");
  const h0=emptyProjectHistory();
  const h1=commitProject(h0,{...h0.present,layers});
  const h2=commitProject(h1,{...h1.present,transform:{...h1.present.transform,rotation:90,flipX:true}});
  const undone=undoProject(h2);
  assert.equal(undone.present.transform.rotation,0);
  assert.deepEqual(redoProject(undone),h2);
  const raw=writeProjectHistory(undone,source,10,10);
  assert.deepEqual(readProjectHistory(raw,source,10,10),undone);
  assert.deepEqual(restoreProject(h0,undone),undone);
  assert.deepEqual(undoProject(restoreProject(h2,undone)).present,h2.present);
  assert.deepEqual(readProjectHistory(writeProject(layers,source,10,10),source,10,10).present.layers,layers);
  assert.notEqual(projectHistoryKey(source),projectStorageKey(source));
  assert.notEqual(projectHistoryKey(source,true),projectHistoryKey(source));
  assert.throws(()=>readProjectHistory(raw,"b".repeat(64),10,10));
  const broken=JSON.parse(raw); broken.present.transform.rotation=45;
  assert.throws(()=>readProjectHistory(JSON.stringify(broken),source,10,10));
  assert.throws(()=>writeProjectHistory({...h2,present:{...h2.present,transform:{...h2.present.transform,width:"0"}}},source,10,10));
  const invalid=commitProject(h2,{...h2.present,transform:{...h2.present.transform,width:"0"}});
  const repaired=commitProject(invalid,h2.present);
  assert.equal(readProjectHistory(writeProjectHistory(repaired,source,10,10),source,10,10).past.length,3);
  assert.throws(()=>readProjectHistory(" ".repeat(600000),source,10,10));
});

test("portable fingerprint is independent of path and detects changed original pixels", async () => {
  const {fingerprintPortableSource,fingerprintProjectSource}=await import("../src/lib/editorProject.ts");
  const {emptyProjectHistory,commitProject,writeProjectHistory,readProjectHistory}=await import("../src/lib/editorHistory.ts");
  const old=Object.getOwnPropertyDescriptor(globalThis,"document");
  const canvas={width:0,height:0,getContext(){
    let drawn;
    return {drawImage(image){drawn=image},getImageData(){return {data:drawn.pixels}}};
  }};
  Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>canvas}});
  try {
    const image={naturalWidth:10,naturalHeight:10,pixels:new Uint8ClampedArray(400).fill(42)};
    const matching={...image,pixels:new Uint8ClampedArray(image.pixels)};
    const changed={...image,pixels:new Uint8ClampedArray(image.pixels)};
    changed.pixels[12]=99;
    const portable=await fingerprintPortableSource(image);
    assert.equal(portable,await fingerprintPortableSource(matching));
    assert.notEqual(portable,await fingerprintPortableSource(changed));
    assert.notEqual(await fingerprintProjectSource(image,"C:/original.png"),await fingerprintProjectSource(image,"/home/original.png"));
    const initial=emptyProjectHistory();
    const history=commitProject(initial,{...initial.present,layers,transform:{...initial.present.transform,rotation:90}});
    const file=writeProjectHistory(history,portable,10,10);
    assert.deepEqual(readProjectHistory(file,await fingerprintPortableSource(matching),10,10),history);
    assert.throws(()=>readProjectHistory(file,source,10,10));
    assert.ok(!file.includes("original.png"));
    assert.equal(canvas.width,0);
    assert.equal(canvas.height,0);
  } finally {
    if(old) Object.defineProperty(globalThis,"document",old); else delete globalThis.document;
  }
});

test("editor source and output share dimension and allocation limits",async()=>{
  const {validImageDimensions,defaultTransform,outputGeometry}=await import("../src/lib/editorTransform.ts");
  for (const [w,h] of [[0,1],[1,0],[32769,1],[1,32769],[10000,10000],[NaN,1],[1,Infinity],[2.5,2]]) {
    assert.equal(validImageDimensions(w,h),false);
    assert.equal(outputGeometry(defaultTransform(),w,h),null);
    assert.throws(()=>writeProject([],source,w,h));
  }
  assert.ok(validImageDimensions(7680,4320));
  assert.ok(validImageDimensions(32768,1));
  assert.ok(validImageDimensions(10000,5000));
});

test("photographic blur is distinct from legacy pixelation in persisted projects",()=>{
  const pixel={...layers[0],tool:"blur"};
  const soft={...layers[0],id:"a4",tool:"softBlur",size:12};
  assert.deepEqual(readProject(writeProject([pixel,soft],source,10,10),source,10,10),[pixel,soft]);
  assert.throws(()=>writeProject([{...soft,points:[{x:2,y:2},{x:2,y:5}]}],source,10,10));
});

test("social image presets center crop exact aspect ratios without stretching", async () => {
  const {SOCIAL_IMAGE_PRESETS, socialImageTransform, outputGeometry}=await import("../src/lib/editorTransform.ts");
  for (const [w,h] of [[1920,1080],[1080,1920],[1237,957],[320,240]]) {
    for (const preset of SOCIAL_IMAGE_PRESETS) {
      const draft=socialImageTransform(preset.id,w,h);
      const g=outputGeometry(draft,w,h);
      assert.equal(g.width*preset.height,g.height*preset.width);
      assert.equal(g.outputWidth,preset.width);
      assert.equal(g.outputHeight,preset.height);
      assert.equal(g.x,Math.floor((w-g.width)/2));
      assert.equal(g.y,Math.floor((h-g.height)/2));
      assert.ok(g.width+preset.ratioWidth>w || g.height+preset.ratioHeight>h);
      assert.equal(g.rotation,0);
    }
  }
  for(const [id,w,h] of [["invalid",1920,1080],["vertical",1,1],["vertical",Infinity,1080],["vertical",50000,50000]]) {
    assert.equal(socialImageTransform(id,w,h),null);
  }
});
test("social output geometry is persisted, undoable and never replaces redaction layers", async () => {
  const {socialImageTransform}=await import("../src/lib/editorTransform.ts");
  const {emptyProjectHistory,commitProject,undoProject,redoProject,writeProjectHistory,readProjectHistory}=await import("../src/lib/editorHistory.ts");
  const initial=emptyProjectHistory();
  const annotated=commitProject(initial,{...initial.present,layers});
  const social=commitProject(annotated,{...annotated.present,transform:socialImageTransform("vertical",1920,1080)});
  assert.equal(social.present.layers,annotated.present.layers);
  assert.deepEqual(undoProject(social).present,annotated.present);
  assert.deepEqual(redoProject(undoProject(social)).present,social.present);
  assert.deepEqual(readProjectHistory(writeProjectHistory(social,source,1920,1080),source,1920,1080).present,social.present);
});

test("RGB effects retain black redaction pixels, alpha, and deterministic color output", async () => {
  const {applyImageEffect}=await import("../src/lib/editorTransform.ts");
  for (const [effect,expected] of [
    ["grayscale",[84,84,84,128]],["sepia",[112,100,78,128]],["contrast",[93,68,43,128]]
  ]) {
    const pixels=new Uint8ClampedArray([0,0,0,255,100,80,60,128]);
    applyImageEffect(pixels,effect);
    assert.deepEqual([...pixels],[0,0,0,255,...expected]);
  }
  assert.throws(()=>applyImageEffect(new Uint8ClampedArray(3),"sepia"));
  assert.throws(()=>applyImageEffect(new Uint8ClampedArray(4),"invert"));
});
test("optional image effects persist with legacy geometry and reject unknown effects", async () => {
  const {emptyProjectHistory,commitProject,undoProject,writeProjectHistory,readProjectHistory}=await import("../src/lib/editorHistory.ts");
  const initial=emptyProjectHistory();
  const next=commitProject(initial,{...initial.present,transform:{...initial.present.transform,effect:"sepia"}});
  const raw=writeProjectHistory(next,source,10,10);
  assert.deepEqual(readProjectHistory(raw,source,10,10),next);
  assert.deepEqual(undoProject(next).present,initial.present);
  const old=writeProjectHistory(initial,source,10,10);
  assert.deepEqual(readProjectHistory(old,source,10,10),initial);
  const bad=JSON.parse(raw); bad.present.transform.effect="invert";
  assert.throws(()=>readProjectHistory(JSON.stringify(bad),source,10,10));
});

test("editor project queue skips invalidated sources and survives failed native operations", async () => {
  const {createEditorProjectQueue} = await import("../src/lib/editorProject.ts");
  const enqueue = createEditorProjectQueue();
  let release;
  let source = "first";
  const calls = [];
  const first = enqueue(() => source === "first", async () => {
    calls.push("first");
    await new Promise(resolve => { release = resolve; });
    return "committed";
  });
  const stale = enqueue(() => source === "first", async () => {
    calls.push("stale");
    throw Error("Must not dispatch");
  });
  await Promise.resolve();
  assert.deepEqual(calls, ["first"]);
  source = "second";
  const failed = enqueue(() => source === "second", async () => {
    calls.push("failed");
    throw Error("Native failure");
  });
  const failure = assert.rejects(failed, /Native failure/);
  const next = enqueue(() => source === "second", async () => {
    calls.push("next");
    return "new project";
  });
  release();
  assert.equal(await first, "committed");
  assert.equal(await stale, undefined);
  await failure;
  assert.equal(await next, "new project");
  assert.deepEqual(calls, ["first", "failed", "next"]);
  source = null;
  assert.equal(await enqueue(() => source !== null, async () => { throw Error("Closed editor"); }), undefined);
});

test("reopened maximum annotation identities and step labels wrap without collisions", async () => {
  const {nextEditorNumber} = await import("../src/lib/editorProject.ts");
  const {emptyProjectHistory,commitProject,writeProjectHistory,readProjectHistory} = await import("../src/lib/editorHistory.ts");
  const max = 999_999_999;
  const initial = emptyProjectHistory();
  const highest = {...layers[2], id: "a999999999", text: String(max)};
  const saved = commitProject(initial, {...initial.present, layers: [layers[0], layers[1], highest]});
  const restored = readProjectHistory(writeProjectHistory(saved, source, 10, 10), source, 10, 10);
  const occupied = new Set(restored.present.layers.map(layer => Number(layer.id.slice(1))));
  const id = nextEditorNumber(max, occupied);
  assert.equal(id, 3);
  const step = nextEditorNumber(max, new Set([1, 2, max]));
  assert.equal(step, 3);
  const next = commitProject(restored, {...restored.present, layers: [...restored.present.layers, {...highest, id: `a${id}`, text: String(step)}]});
  assert.deepEqual(readProjectHistory(writeProjectHistory(next, source, 10, 10), source, 10, 10), next);
  assert.equal(nextEditorNumber(0, new Set()), 1);
  assert.equal(nextEditorNumber(3, new Set([4, 5])), 6);
  assert.equal(nextEditorNumber(max, new Set()), 1);
});
