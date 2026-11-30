// Snapvere by Brendigo
import assert from "node:assert/strict";
import test from "node:test";
import { shareToken, revokeCapture, recoverCapture, abortResumableCapture } from "../src/lib/shareCapture.ts";
const token="a".repeat(43), link="https://snpv.re/"+token;
test("share URLs cannot select an external host, credentials, query or path",()=>{
 assert.equal(shareToken(link),token);
 for(const invalid of ["https://other.invalid/"+token,"https://snpv.re.other.invalid/"+token,"https://user@snpv.re/"+token,link+"?x=1",link+"#x",link+"/media","http://snpv.re/"+token,"https://snpv.re/short"]){assert.throws(()=>shareToken(invalid));}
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

test("sharing responses enforce a bounded UTF-8 JSON object",async(t)=>{
 const signal=new AbortController().signal;
 const grant="1700003600000."+"a".repeat(32)+"."+"b".repeat(43);
 const receipt={url:link,expiresAt:1700003600000,revocation:token};
 const mock=t.mock.method(globalThis,"fetch",async()=>Response.json(receipt));
 assert.equal((await recoverCapture(grant,signal)).url,link);
 for(const body of [null,[],{grant:"x".repeat(5000)}]){
  mock.mock.mockImplementation(async()=>Response.json(body));
  await assert.rejects(recoverCapture(grant,signal));
 }
 mock.mock.mockImplementation(async()=>new Response(JSON.stringify(receipt),{status:200,headers:{"Content-Type":"text/html"}}));
 await assert.rejects(recoverCapture(grant,signal));
 mock.mock.mockImplementation(async()=>new Response(JSON.stringify(receipt),{status:200,headers:{"Content-Type":"application/json","Content-Length":"1"}}));
 await assert.rejects(recoverCapture(grant,signal));
 mock.mock.mockImplementation(async()=>new Response(new Uint8Array([0xff,0xfe]),{status:200,headers:{"Content-Type":"application/json"}}));
 await assert.rejects(recoverCapture(grant,signal));
 const huge=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(4097));controller.close();}});
 mock.mock.mockImplementation(async()=>new Response(huge,{status:200,headers:{"Content-Type":"application/json"}}));
 await assert.rejects(recoverCapture(grant,signal),/too large/);
});

test("legacy abort only sends the original grant and no media",async t=>{
 const grant="1700003600000."+"a".repeat(32)+"."+"b".repeat(43),controller=new AbortController();
 const mock=t.mock.method(globalThis,"fetch",async(url,options)=>{
  assert.equal(url,"https://snpv.re/api/v1/shares/resume/abort");
  assert.equal(options.method,"POST");assert.equal(options.headers.Authorization,"Bearer "+grant);
  assert.equal(options.body,undefined);assert.equal(options.credentials,"omit");assert.equal(options.redirect,"error");
  return new Response(null,{status:204});
 });
 await assert.rejects(abortResumableCapture("bad",controller.signal));assert.equal(mock.mock.callCount(),0);
 await abortResumableCapture(grant,controller.signal);assert.equal(mock.mock.callCount(),1);
 controller.abort();await assert.rejects(abortResumableCapture(grant,controller.signal));assert.equal(mock.mock.callCount(),1);
});
