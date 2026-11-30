// Snapvere by Brendigo
import assert from "node:assert/strict";
import test from "node:test";
import { shareToken, shareMime, revokeCapture, recoverCapture, requestShareGrant, uploadOrRecoverCapture, uploadResumableCapture, uploadResumableSource, abortResumableCapture } from "../src/lib/shareCapture.ts";
const token="a".repeat(43), link="https://snpv.re/"+token;
test("share URLs cannot select an external host, credentials, query or path",()=>{
 assert.equal(shareToken(link),token);
 for(const invalid of ["https://other.invalid/"+token,"https://snpv.re.other.invalid/"+token,"https://user@snpv.re/"+token,link+"?x=1",link+"#x",link+"/media","http://snpv.re/"+token,"https://snpv.re/short"]){assert.throws(()=>shareToken(invalid));}
 assert.equal(shareMime("MP4"),"video/mp4");
 assert.equal(shareMime("constructor"),undefined);
 assert.equal(shareMime("__proto__"),undefined);
});
test("revocation is explicit, fixed-origin and requires server acknowledgement",async(t)=>{
 const signal=new AbortController().signal;
 const mock=t.mock.method(globalThis,"fetch",async(url,options)=>{
  assert.equal(url,"https://snpv.re/api/v1/shares/"+token);
  assert.equal(options.method,"DELETE");
  assert.equal(options.credentials,"omit");
  assert.equal(options.redirect,"error");
  assert.equal(options.headers.Authorization,"Bearer "+token);
  assert.equal(options.signal,signal);
  return new Response(null,{status:204});
 });
 await assert.rejects(revokeCapture("https://other.invalid/"+token,token,signal));
 await assert.rejects(revokeCapture(link,"invalid",signal));
 assert.equal(mock.mock.callCount(),0);
 await revokeCapture(link,token,signal);
 assert.equal(mock.mock.callCount(),1);
 mock.mock.mockImplementation(async()=>new Response(null,{status:404}));
 await assert.rejects(revokeCapture(link,token,signal),/not confirmed/);
});

test("recovery sends only the grant, not local media, and rejects untrusted links",async(t)=>{
 const grant="1700003600000."+"a".repeat(32)+"."+"b".repeat(43),signal=new AbortController().signal;
 const mock=t.mock.method(globalThis,"fetch",async(url,options)=>{
  assert.equal(url,"https://snpv.re/api/v1/shares/recover");
  assert.equal(options.method,"POST");
  assert.equal(options.body,undefined);
  assert.equal(options.credentials,"omit");
  assert.equal(options.redirect,"error");
  assert.equal(options.headers.Authorization,"Bearer "+grant);
  return Response.json({url:link,expiresAt:1700003600000,revocation:token});
 });
 await assert.rejects(recoverCapture("bad",signal));
 assert.equal(mock.mock.callCount(),0);
 assert.equal((await recoverCapture(grant,signal)).url,link);
 mock.mock.mockImplementation(async()=>Response.json({url:"https://other.invalid/"+token,expiresAt:1700003600000,revocation:token}));
 await assert.rejects(recoverCapture(grant,signal));
});

test("automatic grant sends no capture or credentials",async(t)=>{
 const grant="1700003600000."+"a".repeat(32)+"."+"b".repeat(43);
 const signal=new AbortController().signal;
 const mock=t.mock.method(globalThis,"fetch",async(url,options)=>{
  assert.equal(url,"https://snpv.re/api/v1/shares/grant");
  assert.equal(options.method,"POST");assert.equal(options.body,undefined);
  assert.equal(options.credentials,"omit");assert.equal(options.redirect,"error");
  assert.equal(options.signal,signal);
  return Response.json({grant},{status:201});
 });
 assert.equal(await requestShareGrant(signal),grant);
 mock.mock.mockImplementation(async()=>Response.json({grant:"bad"},{status:201}));
 await assert.rejects(requestShareGrant(signal));
});

test("lost upload acknowledgement recovers without retransmitting capture",async(t)=>{
 const grant="1700003600000."+"a".repeat(32)+"."+"b".repeat(43);
 const signal=new AbortController().signal;
 const bytes=new Uint8Array([1,2,3]).buffer;
 const urls=[];
 const mock=t.mock.method(globalThis,"fetch",async(url,options)=>{
  urls.push(url);
  assert.equal(options.headers.Authorization,"Bearer "+grant);
  if(url.endsWith("/recover")){
   assert.equal(options.body,undefined);
   return Response.json({url:link,expiresAt:1700003600000,revocation:token});
  }
  assert.equal(options.body,bytes);
  throw new TypeError("Connection lost after request");
 });
 assert.equal((await uploadOrRecoverCapture(bytes,"png",grant,3600,signal)).url,link);
 assert.deepEqual(urls,["https://snpv.re/api/v1/shares","https://snpv.re/api/v1/shares/recover"]);
 mock.mock.mockImplementation(async()=>new Response(null,{status:503}));
 await assert.rejects(uploadOrRecoverCapture(bytes,"png",grant,3600,signal),/Share rejected/);
 assert.equal(mock.mock.callCount(),4);
 const cancelled=new AbortController();
 mock.mock.mockImplementation(async()=>{cancelled.abort();throw new Error("Cancelled");});
 await assert.rejects(uploadOrRecoverCapture(bytes,"png",grant,3600,cancelled.signal),/Cancelled/);
 assert.equal(mock.mock.callCount(),5);
});

test("sharing responses enforce a bounded UTF-8 JSON object",async(t)=>{
 const signal=new AbortController().signal;
 const grant="1700003600000."+"a".repeat(32)+"."+"b".repeat(43);
 const mock=t.mock.method(globalThis,"fetch",async()=>Response.json({grant},{status:201}));
 assert.equal(await requestShareGrant(signal),grant);
 for(const body of [null,[],{grant:"x".repeat(5000)}]){
  mock.mock.mockImplementation(async()=>Response.json(body,{status:201}));
  await assert.rejects(requestShareGrant(signal));
 }
 mock.mock.mockImplementation(async()=>new Response(JSON.stringify({grant}),{status:201,headers:{"Content-Type":"text/html"}}));
 await assert.rejects(requestShareGrant(signal));
 mock.mock.mockImplementation(async()=>new Response(JSON.stringify({grant}),{status:201,headers:{"Content-Type":"application/json","Content-Length":"1"}}));
 await assert.rejects(requestShareGrant(signal));
 mock.mock.mockImplementation(async()=>new Response(new Uint8Array([0xff,0xfe]),{status:201,headers:{"Content-Type":"application/json"}}));
 await assert.rejects(requestShareGrant(signal));
 const huge=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(4097));controller.close();}});
 mock.mock.mockImplementation(async()=>new Response(huge,{status:201,headers:{"Content-Type":"application/json"}}));
 await assert.rejects(requestShareGrant(signal),/too large/);
});

test("resumable upload resumes from committed offset and recovers lost chunk acknowledgement",async(t)=>{
 const grant="1700003600000."+"a".repeat(32)+"."+"b".repeat(43),size=262144*2+9;
 const bytes=new Uint8Array(size).fill(7).buffer;
 const signal=new AbortController().signal;
 const progress=[],calls=[];
 let offset=262144;
 const mock=t.mock.method(globalThis,"fetch",async(url,options)=>{
  const action=url.split("/").pop();calls.push(action);
  assert.equal(options.headers.Authorization,"Bearer "+grant);
  assert.equal(options.credentials,"omit");assert.equal(options.redirect,"error");
  if(action==="begin"){
   assert.equal(options.body,undefined);
   assert.equal(options.headers["X-Share-Size"],String(size));
   assert.match(options.headers["X-Share-SHA256"],/^[0-9a-f]{64}$/);
  }
  if(action==="chunk"){
   assert.equal(Number(options.headers["X-Share-Offset"]),offset);
   offset+=options.body.byteLength;
   if(offset===262144*2)throw new TypeError("lost response");
  }
  if(action==="finish")return Response.json({url:link,expiresAt:1700003600000,revocation:token},{status:201});
  if(action==="abort")return new Response(null,{status:204});
  return Response.json({offset,size,blockSize:262144});
 });
 const result=await uploadResumableCapture(bytes,"png",grant,3600,signal,(n,total)=>progress.push([n,total]));
 assert.equal(result.url,link);
 assert.deepEqual(calls,["begin","chunk","status","chunk","finish"]);
 assert.deepEqual(progress,[[262144,size],[524288,size],[size,size]]);
 await abortResumableCapture(grant,signal);
 assert.equal(mock.mock.callCount(),6);
});
test("resumable upload rejects unaligned offsets and does not send media after cancellation",async(t)=>{
 const grant="1700003600000."+"a".repeat(32)+"."+"b".repeat(43),bytes=new ArrayBuffer(300000);
 const controller=new AbortController();
 const mock=t.mock.method(globalThis,"fetch",async()=>Response.json({offset:1,size:bytes.byteLength,blockSize:262144}));
 await assert.rejects(uploadResumableCapture(bytes,"png",grant,3600,controller.signal,()=>{}),/offset/);
 assert.equal(mock.mock.callCount(),1);
 controller.abort();
 await assert.rejects(uploadResumableCapture(bytes,"png",grant,3600,controller.signal,()=>{}));
 assert.equal(mock.mock.callCount(),1);
});

test("streamed transfer requests only remaining confirmed blocks and stops on invalid native data",async t=>{
 const grant="1700003600000."+"a".repeat(32)+"."+"b".repeat(43),signal=new AbortController().signal;
 const size=262144+7,reads=[];
 const source={size,sha256:"a".repeat(64),read:async(offset,length)=>{reads.push([offset,length]);return new ArrayBuffer(length);}};
 const mock=t.mock.method(globalThis,"fetch",async(url,options)=>{
  if(url.endsWith("/begin"))return Response.json({offset:262144,size,blockSize:262144});
  if(url.endsWith("/chunk")){assert.equal(options.body.byteLength,7);return Response.json({offset:size,size,blockSize:262144});}
  if(url.endsWith("/finish"))return Response.json({url:link,expiresAt:1700003600000,revocation:token},{status:201});
  throw Error("Unexpected request");
 });
 assert.equal((await uploadResumableSource(source,"mp4",grant,3600,signal,()=>{})).url,link);
 assert.deepEqual(reads,[[262144,7]]);
 const before=mock.mock.callCount();
 await assert.rejects(uploadResumableSource({...source,read:async()=>new ArrayBuffer(6)},"mp4",grant,3600,signal,()=>{}),/Invalid confirmed chunk/);
 assert.equal(mock.mock.callCount(),before+1);
});


test("lost uncommitted chunk is replayed once with identical confirmed bytes",async t=>{
 const grant="1700003600000."+"a".repeat(32)+"."+"b".repeat(43),size=7;
 const bytes=new Uint8Array([1,2,3,4,5,6,7]).buffer;
 const calls=[];let reads=0,attempts=0,offset=0;
 const source={size,sha256:"a".repeat(64),read:async()=>{reads++;return bytes;}};
 t.mock.method(globalThis,"fetch",async(url,options)=>{
  const action=url.split("/").pop();calls.push(action);
  assert.equal(options.headers.Authorization,"Bearer "+grant);
  if(action==="chunk"){
   assert.equal(options.body,bytes);assert.equal(options.headers["X-Share-Offset"],"0");
   if(++attempts===1)throw new TypeError("Connection lost before commit");
   offset=size;
  }
  if(action==="finish")return Response.json({url:link,expiresAt:1700003600000,revocation:token},{status:201});
  return Response.json({offset,size,blockSize:262144});
 });
 assert.equal((await uploadResumableSource(source,"png",grant,3600,new AbortController().signal,()=>{})).url,link);
 assert.equal(reads,1);
 assert.deepEqual(calls,["begin","chunk","status","chunk","finish"]);
});
test("conflicting staged chunk is not automatically replayed",async t=>{
 const grant="1700003600000."+"a".repeat(32)+"."+"b".repeat(43),size=7,calls=[];
 t.mock.method(globalThis,"fetch",async(url)=>{
  const action=url.split("/").pop();calls.push(action);
  if(action==="chunk")return new Response(null,{status:409});
  return Response.json({offset:0,size,blockSize:262144});
 });
 await assert.rejects(uploadResumableSource({size,sha256:"a".repeat(64),read:async()=>new ArrayBuffer(size)},"png",grant,3600,new AbortController().signal,()=>{}),/rejected/);
 assert.deepEqual(calls,["begin","chunk","status"]);
});
test("interrupted publication retries finish only after checking full offset",async t=>{
 const grant="1700003600000."+"a".repeat(32)+"."+"b".repeat(43),size=7,calls=[];
 let finishes=0;
 t.mock.method(globalThis,"fetch",async(url,options)=>{
  const action=url.split("/").pop();calls.push(action);
  assert.equal(options.headers.Authorization,"Bearer "+grant);
  assert.equal(options.body,undefined);
  if(action==="recover")return new Response(null,{status:404});
  if(action==="finish"){
   if(++finishes===1)return new Response(null,{status:503});
   return Response.json({url:link,expiresAt:1700003600000,revocation:token},{status:201});
  }
  return Response.json({offset:size,size,blockSize:262144});
 });
 assert.equal((await uploadResumableSource({size,sha256:"a".repeat(64),read:async()=>{throw Error("No retransmission");}},"png",grant,3600,new AbortController().signal,()=>{})).url,link);
 assert.deepEqual(calls,["begin","finish","recover","status","finish"]);
});
test("uncommitted chunk replay is bounded and cancellation prevents further requests",async t=>{
 const grant="1700003600000."+"a".repeat(32)+"."+"b".repeat(43),size=7,calls=[];
 const source={size,sha256:"a".repeat(64),read:async()=>new ArrayBuffer(size)};
 const controller=new AbortController();
 const mock=t.mock.method(globalThis,"fetch",async(url)=>{
  const action=url.split("/").pop();calls.push(action);
  if(action==="chunk")throw new TypeError("offline");
  return Response.json({offset:0,size,blockSize:262144});
 });
 await assert.rejects(uploadResumableSource(source,"png",grant,3600,controller.signal,()=>{}),/offline/);
 assert.deepEqual(calls,["begin","chunk","status","chunk","status"]);
 calls.length=0;
 mock.mock.mockImplementation(async(url)=>{
  const action=url.split("/").pop();calls.push(action);
  if(action==="chunk"){controller.abort();throw new TypeError("offline");}
  return Response.json({offset:0,size,blockSize:262144});
 });
 await assert.rejects(uploadResumableSource(source,"png",grant,3600,controller.signal,()=>{}));
 assert.deepEqual(calls,["begin","chunk"]);
});
