// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createGeneration, createGenerationFromPaths, createIncrementalGeneration, listGenerations, previewGeneration, requireRecoveryCapacity, restoreGeneration, verifyRestoreReceipt } from "../recovery_catalog.mjs";

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),"snapvere-catalog-"));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const store=join(root,"store"),authority=join(root,"authority");
 await mkdir(store,{mode:0o700});await mkdir(authority,{mode:0o700});
 return {root,store,authority,key:randomBytes(32)};
}
const posix={skip:process.platform==="win32"};
test("encrypted generations are independently anchored and restore without overwriting",posix,async t=>{
 const f=await fixture(t),secret=Buffer.from("private gallery data");
 const first=await createGeneration({...f,files:[{name:"gallery.sqlite",data:secret}]});
 const second=await createGeneration({...f,files:[{name:"gallery.sqlite",data:Buffer.from("new gallery")}]});
 assert.deepEqual(await listGenerations(f),[first,second]);
 for(const name of await readdir(join(f.store,first.id))){
  assert.equal((await readFile(join(f.store,first.id,name))).includes(secret),false);
 }
 const destination=join(f.root,"restored");
 await restoreGeneration({...f,id:first.id,destination});
 assert.deepEqual(await readFile(join(destination,"gallery.sqlite")),secret);
 assert.equal(JSON.parse(await readFile(join(destination,".restore-complete"),"utf8")).id,first.id);
 await assert.rejects(restoreGeneration({...f,id:second.id,destination}),/EEXIST/);
 assert.deepEqual(await readFile(join(destination,"gallery.sqlite")),secret);
});
test("tampering, wrong key and missing generation fail closed",posix,async t=>{
 const f=await fixture(t),entry=await createGeneration({...f,files:[{name:"capture.png",data:Buffer.from("original")}]});
 const blob=join(f.store,entry.id,"000.enc"),raw=await readFile(blob),modified=Buffer.from(raw);
 modified[modified.length-1]^=1;await writeFile(blob,modified);
 const destination=join(f.root,"restored");
 await assert.rejects(restoreGeneration({...f,id:entry.id,destination}),/hash mismatch/);
 assert.equal((await readdir(f.root)).includes("restored"),false);
 await writeFile(blob,raw);
 await assert.rejects(listGenerations({...f,key:randomBytes(32)}),/Invalid recovery anchor/);
 await rename(join(f.store,entry.id),join(f.root,"preserved"));
 await assert.rejects(listGenerations(f),/disagree/);
 await assert.rejects(createGeneration({...f,files:[{name:"x",data:Buffer.from("x") }]}),/disagree/);
 assert.equal((await readdir(f.authority)).length,1);
});
test("lost authority and unanchored interrupted generations cannot be silently adopted",posix,async t=>{
 const f=await fixture(t),entry=await createGeneration({...f,files:[{name:"capture.png",data:Buffer.from("original")}]});
 const anchor=join(f.authority,"00000001.anchor");
 await rename(anchor,join(f.root,"preserved-anchor"));
 await assert.rejects(listGenerations(f),/disagree/);
 await assert.rejects(createGeneration({...f,files:[{name:"x",data:Buffer.from("x")}]}),/disagree/);
 assert.ok((await readdir(f.store)).includes(entry.id));
});
test("unsafe names, duplicate names and authority overlap are rejected",posix,async t=>{
 const f=await fixture(t);
 await assert.rejects(createGeneration({...f,files:[{name:"../outside",data:Buffer.alloc(1)}]}),/Invalid recovery entry/);
 await assert.rejects(createGeneration({...f,files:[{name:"File",data:Buffer.alloc(1)},{name:"file",data:Buffer.alloc(1)}]}),/Invalid recovery entry/);
 await assert.rejects(createGeneration({...f,authority:f.store,files:[{name:"file",data:Buffer.alloc(1)}]}),/outside recovery store/);
 assert.deepEqual(await readdir(f.store),[]);
});

test("streamed generations preserve v1 compatibility and restore files above the old limit",posix,async t=>{
 const f=await fixture(t),source=join(f.root,"snapshot.bin"),data=randomBytes(17*1024*1024+31);
 await writeFile(source,data,{mode:0o600});
 const legacy=await createGeneration({...f,files:[{name:"legacy.txt",data:Buffer.from("keep")}]});
 const streamed=await createGenerationFromPaths({...f,files:[{name:"capture.mp4",path:source}]});
 assert.deepEqual(await listGenerations(f),[legacy,streamed]);
 const output=join(f.root,"stream-output");
 await restoreGeneration({...f,id:streamed.id,destination:output});
 assert.deepEqual(await readFile(join(output,"capture.mp4")),data);
 assert.equal(JSON.parse(await readFile(join(output,".restore-complete"),"utf8")).id,streamed.id);
 await restoreGeneration({...f,id:legacy.id,destination:join(f.root,"legacy-output")});
 assert.equal(await readFile(join(f.root,"legacy-output","legacy.txt"),"utf8"),"keep");
});
test("tampered streaming frame never authorizes restored generation",posix,async t=>{
 const f=await fixture(t),source=join(f.root,"snapshot.bin");
 await writeFile(source,randomBytes(1024*1024+7),{mode:0o600});
 const entry=await createGenerationFromPaths({...f,files:[{name:"capture.mp4",path:source}]});
 const blob=join(f.store,entry.id,"000.enc"),bytes=await readFile(blob);
 bytes[bytes.length-1]^=1;await writeFile(blob,bytes);
 const output=join(f.root,"tampered-output");
 await assert.rejects(restoreGeneration({...f,id:entry.id,destination:output}));
 assert.equal((await readdir(f.root)).includes("tampered-output"),false);
 assert.ok((await readdir(f.store)).includes(entry.id));
});
test("zero length streaming file is authenticated and restored",posix,async t=>{
 const f=await fixture(t),source=join(f.root,"empty");
 await writeFile(source,Buffer.alloc(0),{mode:0o600});
 const entry=await createGenerationFromPaths({...f,files:[{name:"empty",path:source}]});
 const output=join(f.root,"empty-output");
 await restoreGeneration({...f,id:entry.id,destination:output});
 assert.equal((await readFile(join(output,"empty"))).length,0);
});

test("preview and selective recovery work for v1 and v2 without overwriting",posix,async t=>{
 const f=await fixture(t),first=Buffer.from("gallery fixture"),second=Buffer.from("media fixture");
 const legacy=await createGeneration({...f,files:[{name:"gallery.sqlite",data:first},{name:"capture.png",data:second}]});
 const a=join(f.root,"snapshot-a"),b=join(f.root,"snapshot-b");
 await writeFile(a,first,{mode:0o600});await writeFile(b,second,{mode:0o600});
 const streamed=await createGenerationFromPaths({...f,files:[{name:"gallery.sqlite",path:a},{name:"capture.png",path:b}]});
 for(const entry of [legacy,streamed]){
  const preview=await previewGeneration({...f,id:entry.id});
  assert.equal(preview.totalBytes,first.length+second.length);
  assert.deepEqual(preview.files.map(file=>file.name),["gallery.sqlite","capture.png"]);
  const destination=join(f.root,"select-"+entry.sequence);
  for(const names of [[],["unknown"],["gallery.sqlite","gallery.sqlite"],["../outside"]]){
   await assert.rejects(restoreGeneration({...f,id:entry.id,destination,names}),/Invalid recovery selection/);
   assert.ok(!(await readdir(f.root)).includes("select-"+entry.sequence));
  }
  await restoreGeneration({...f,id:entry.id,destination,names:["gallery.sqlite"]});
  assert.deepEqual((await readdir(destination)).sort(),[".restore-complete","gallery.sqlite"]);
  assert.deepEqual(await readFile(join(destination,"gallery.sqlite")),first);
  const receipt=JSON.parse(await readFile(join(destination,".restore-complete"),"utf8"));
  assert.deepEqual(receipt.files,[preview.files[0]]);
  assert.match(receipt.mac,/^[a-f0-9]{64}$/);
  await assert.rejects(restoreGeneration({...f,id:entry.id,destination}),/EEXIST/);
 }
});
test("tampering with an unselected file blocks preview and selective restore",posix,async t=>{
 const f=await fixture(t),entry=await createGeneration({...f,files:[{name:"keep",data:Buffer.from("good")},{name:"other",data:Buffer.from("bad")}]});
 const blob=join(f.store,entry.id,"001.enc"),data=await readFile(blob);data[data.length-1]^=1;await writeFile(blob,data);
 await assert.rejects(previewGeneration({...f,id:entry.id}),/hash mismatch/);
 await assert.rejects(restoreGeneration({...f,id:entry.id,destination:join(f.root,"never"),names:["keep"]}),/hash mismatch/);
 assert.ok(!(await readdir(f.root)).includes("never"));
});
test("capacity preflight preserves a 64 MiB reserve",()=>{
 const reserve=64n*1024n*1024n;
 assert.doesNotThrow(()=>requireRecoveryCapacity(reserve+100n,100n));
 assert.throws(()=>requireRecoveryCapacity(reserve+99n,100n),/Insufficient/);
 assert.throws(()=>requireRecoveryCapacity(0n,0n),/Insufficient/);
 assert.throws(()=>requireRecoveryCapacity(reserve,-1n),/Insufficient/);
});

test("restored staging is reverified before any later activation",posix,async t=>{
 const f=await fixture(t),data=Buffer.from("protected backup"),entry=await createGeneration({...f,files:[{name:"gallery.sqlite",data},{name:"settings.json",data:Buffer.from("{}")}]});
 const destination=join(f.root,"verified-stage"),args={...f,id:entry.id,destination,names:["gallery.sqlite"]};
 await restoreGeneration(args);
 assert.equal((await verifyRestoreReceipt(args)).files.length,1);
 await assert.rejects(verifyRestoreReceipt({...args,names:["settings.json"]}),/Invalid restore receipt/);
 const file=join(destination,"gallery.sqlite"),marker=join(destination,".restore-complete");
 await writeFile(file,Buffer.alloc(data.length));
 await assert.rejects(verifyRestoreReceipt(args),/Restored file mismatch/);
 await writeFile(file,data);
 const receipt=await readFile(marker);
 await writeFile(marker,Buffer.from("{}"));
 await assert.rejects(verifyRestoreReceipt(args),/Invalid restore receipt/);
 await writeFile(marker,receipt);
 await writeFile(join(destination,"extra"),"untrusted");
 await assert.rejects(verifyRestoreReceipt(args),/Unexpected restored directory content/);
});

test("incremental snapshots reuse only verified original ciphertext across generations",posix,async t=>{
 const f=await fixture(t),media=join(f.root,"source.mp4"),settings=join(f.root,"source.json");
 const data=randomBytes(2*1024*1024+13);
 await writeFile(media,data,{mode:0o600});await writeFile(settings,"first",{mode:0o600});
 const files=[{name:"capture.mp4",path:media},{name:"settings.json",path:settings}];
 const full=await createGenerationFromPaths({...f,files});
 await writeFile(settings,"other");
 const second=await createIncrementalGeneration({...f,files});
 assert.deepEqual((await readdir(join(f.store,second.id))).sort(),["001.enc","manifest.enc"]);
 const third=await createIncrementalGeneration({...f,files:[files[0]]});
 assert.deepEqual(await readdir(join(f.store,third.id)),["manifest.enc"]);
 assert.deepEqual(await listGenerations(f),[full,second,third]);
 const output=join(f.root,"incremental-output");
 await restoreGeneration({...f,id:second.id,destination:output});
 assert.deepEqual(await readFile(join(output,"capture.mp4")),data);
 assert.equal(await readFile(join(output,"settings.json"),"utf8"),"other");
 await verifyRestoreReceipt({...f,id:second.id,destination:output});
 const last=join(f.root,"flattened-output");
 await restoreGeneration({...f,id:third.id,destination:last});
 assert.deepEqual(await readFile(join(last,"capture.mp4")),data);
 assert.deepEqual((await readdir(last)).sort(),[".restore-complete","capture.mp4"]);
 const blob=join(f.store,full.id,"000.enc"),bytes=await readFile(blob);
 bytes[bytes.length-1]^=1;await writeFile(blob,bytes);
 await assert.rejects(previewGeneration({...f,id:third.id}));
 await assert.rejects(createIncrementalGeneration({...f,files:[files[0]]}));
 assert.deepEqual(await listGenerations(f),[full,second,third]);
 assert.deepEqual(await readFile(join(last,"capture.mp4")),data);
});
test("incremental catalog keeps old v1 generations and rejects missing origin",posix,async t=>{
 const f=await fixture(t),source=join(f.root,"data"),data=Buffer.from("legacy bytes");
 await writeFile(source,data,{mode:0o600});
 const old=await createGeneration({...f,files:[{name:"data",data}]});
 const full=await createIncrementalGeneration({...f,files:[{name:"data",path:source}]});
 assert.deepEqual((await readdir(join(f.store,full.id))).sort(),["000.enc","manifest.enc"]);
 const next=await createIncrementalGeneration({...f,files:[{name:"data",path:source}]});
 assert.deepEqual(await readdir(join(f.store,next.id)),["manifest.enc"]);
 const output=join(f.root,"legacy");
 await restoreGeneration({...f,id:old.id,destination:output});
 assert.deepEqual(await readFile(join(output,"data")),data);
 await rename(join(f.store,full.id),join(f.root,"preserved-origin"));
 await assert.rejects(restoreGeneration({...f,id:next.id,destination:join(f.root,"blocked")}),/disagree/);
 assert.ok(!(await readdir(f.root)).includes("blocked"));
});
