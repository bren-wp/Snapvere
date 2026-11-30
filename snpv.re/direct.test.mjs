// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import {BLOCK, WINDOW, MAX_SIZE, safeName, encodePair, decodePair, validateOffer, nextOffset} from "./direct.mjs";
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
