// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import {BLOCK, WINDOW, MAX_SIZE, safeName, encodePair, decodePair, validateOffer, nextOffset, signalIdentity, sealPair, openPair} from "./direct.mjs";
import {createSignalStore,createSignalAdmission,SIGNAL_TTL} from "./direct-signal.mjs";
const id="a".repeat(32),sdp="v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=fingerprint:sha-256 AA:BB\r\n";
test("pairing binds role and session and rejects media tracks and malformed codes",()=>{
 const value={v:1,id,type:"offer",sdp};
 assert.deepEqual(decodePair(encodePair(value),"offer",id),value);
 assert.throws(()=>decodePair(encodePair(value),"answer",id));
 assert.throws(()=>decodePair(encodePair(value),"offer","b".repeat(32)));
 assert.throws(()=>decodePair(encodePair({...value,sdp:sdp+"m=audio 9 UDP/TLS/RTP/SAVPF 0\r\n"}),"offer"));
 assert.throws(()=>decodePair("x".repeat(140000),"offer"));
});
test("8 GiB byte arithmetic, bounded window and exact final block",()=>{
 const size=MAX_SIZE-7;
 assert.equal(nextOffset(size-BLOCK+7,size,BLOCK-7),size);
 assert.equal(WINDOW*BLOCK,524288);
 assert.throws(()=>nextOffset(0,size,1));
 assert.throws(()=>nextOffset(size,size,1));
 assert.deepEqual(validateOffer({kind:"file",id,name:"video.mp4",size},id),{name:"video.mp4",size});
 assert.throws(()=>validateOffer({kind:"file",id,name:"video.mp4",size:MAX_SIZE+1},id));
});
test("safe local filename cannot specify a path or device name",()=>{
 assert.equal(safeName("../a/b.png"),"_a_b.png");
 for(const name of ["","..","CON","LPT1.txt","x".repeat(241)])assert.throws(()=>safeName(name));
});

test("single link encrypts both pairing roles and room key never equals secret",async()=>{
 const secret="ab".repeat(32),identity=await signalIdentity(secret);
 assert.notEqual(identity.room,secret);
 const pair=encodePair({v:1,id,type:"offer",sdp});
 const box=await sealPair(identity,"offer",pair);
 assert.ok(!box.includes(pair));
 assert.equal(await openPair(identity,"offer",box),pair);
 await assert.rejects(openPair(identity,"answer",box));
 await assert.rejects(openPair(await signalIdentity("cd".repeat(32)),"offer",box));
});
test("volatile signaling is bounded, single-answer and expires without persistence",()=>{
 let now=1000;const store=createSignalStore(()=>now,1),room="a".repeat(64),other="b".repeat(64),box="X".repeat(50);
 assert.equal(store.dispatch({action:"create",room,box})[0],201);
 assert.equal(store.dispatch({action:"create",room:other,box})[0],503);
 assert.deepEqual(store.dispatch({action:"offer",room}),[200,{box}]);
 assert.deepEqual(store.dispatch({action:"poll",room}),[200,{box:null}]);
 assert.equal(store.dispatch({action:"answer",room,box})[0],201);
 assert.equal(store.dispatch({action:"answer",room,box})[0],409);
 assert.deepEqual(store.dispatch({action:"poll",room}),[200,{box}]);
 now+=SIGNAL_TTL;
 assert.equal(store.dispatch({action:"offer",room})[0],404);
 assert.equal(store.dispatch({action:"create",room:other,box})[0],201);
 assert.equal(store.dispatch({action:"answer",room:other,box:"A".repeat(100001)})[0],400);
});


test("shared module import does not initialize browser UI from an unrelated status element",async()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,"document");
 const requested=[];
 Object.defineProperty(globalThis,"document",{configurable:true,value:{getElementById(id){requested.push(id);return id==="direct-status"?{}:null;}}});
 try{
  const module=await import("./direct.mjs?desktop-import-regression");
  assert.equal(typeof module.signalRequest,"function");
  assert.deepEqual(requested,["snapvere-direct-page"]);
 }finally{
  if(previous)Object.defineProperty(globalThis,"document",previous);else delete globalThis.document;
 }
});


test("RAM signaling admission bounds requests and creations independently and rejects clock rollback",()=>{
 let now=600000;const gate=createSignalAdmission(()=>now),address="127.0.0.1";
 assert.equal(gate.admit("spoofed"),false);
 for(let i=0;i<8;i++)assert.equal(gate.admit(address,true),true);
 assert.equal(gate.admit(address,true),false);
 for(let i=0;i<120;i++)assert.equal(gate.admit(address),true);
 assert.equal(gate.admit(address),false);
 now+=60000;assert.equal(gate.admit(address),true);assert.equal(gate.admit(address,true),false);
 now+=540000;assert.equal(gate.admit(address,true),true);
 now-=600000;assert.equal(gate.admit(address),false);assert.equal(gate.admit(address,true),false);
});
