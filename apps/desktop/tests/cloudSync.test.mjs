// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import {syncCloudCapture} from "../src/lib/cloudSync.ts";
test("Cloud client resumes partial native block and checks server completion", async()=>{
 const bytes=new Uint8Array(262147), hash="a".repeat(64), id="b".repeat(32);
 let offset=16,complete=false,calls=[];
 const transport=async(url,options)=>{
   assert.equal(new URL(url).origin,"https://snpv.re");
   assert.equal(options.headers.Authorization,"Bearer "+"c".repeat(64));
   assert.equal(options.redirect,"error");
   const action=new URL(url).searchParams.get("action");calls.push(action);
   if(action==="sync_chunk"){assert.equal(Number(options.headers["X-Sync-Offset"]),offset);offset+=options.body.byteLength;}
   if(action==="sync_finish")complete=true;
   return new Response(JSON.stringify({id,offset,complete,sha256:hash}),{headers:{"Content-Type":"application/json"}});
 };
 const progress=[];
 assert.equal(await syncCloudCapture("c".repeat(64),{name:"capture.png",size:bytes.length,sha256:hash,read:async start=>bytes.slice(start,start+262144).buffer},new AbortController().signal,value=>progress.push(value),transport),id);
 assert.deepEqual(calls,["sync_begin","sync_chunk","sync_chunk","sync_finish"]);
 assert.deepEqual(progress,[16,262144,262147]);
});
test("Cloud client rejects dishonest completed response",async()=>{
 const source={name:"capture.png",size:10,sha256:"a".repeat(64),read:async()=>new ArrayBuffer(10)};
 await assert.rejects(syncCloudCapture("c".repeat(64),source,new AbortController().signal,()=>{},async()=>new Response(JSON.stringify({id:"b".repeat(32),offset:1,complete:true,sha256:source.sha256}),{headers:{"Content-Type":"application/json"}})),/Invalid Cloud status/);
});
