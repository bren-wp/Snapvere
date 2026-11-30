// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createGeneration, listGenerations, restoreGeneration } from "../recovery_catalog.mjs";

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
