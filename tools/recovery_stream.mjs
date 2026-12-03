// Snapvere by Brendigo
// Offline streaming AEAD codec. Each frame authenticates its generation,
// file, index and length before plaintext is written. Not an OS key store.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";

export const STREAM_BLOCK=1024*1024;
export const STREAM_MAX_FILE=8*1024*1024*1024;
const prefixSize=8, tagSize=16;
const frames=size=>Math.max(1,Math.ceil(size/STREAM_BLOCK));
const keyFor=(key,context)=>createHmac("sha256",key).update("Snapvere framed recovery v2:").update(context).digest();
function nonce(prefix,index){
 const iv=Buffer.alloc(12);prefix.copy(iv);iv.writeUInt32BE(index,8);return iv;
}
const aad=(context,size,index,length)=>Buffer.from(JSON.stringify(["snapvere-framed-recovery-v2",context,size,index,length]));
async function exact(file,length,position){
 const buffer=Buffer.alloc(length);let offset=0;
 while(offset<length){
  const {bytesRead}=await file.read(buffer,offset,length-offset,position+offset);
  if(!bytesRead)throw Error("Truncated streaming recovery file");
  offset+=bytesRead;
 }
 return buffer;
}
async function writeAll(file,bytes){
 let offset=0;
 while(offset<bytes.length){
  const {bytesWritten}=await file.write(bytes,offset,bytes.length-offset,null);
  if(!bytesWritten)throw Error("Short streaming recovery write");
  offset+=bytesWritten;
 }
}
async function inspect(file,maximum,privateOnly){
 const info=await file.stat({bigint:true});
 if(!info.isFile()||info.nlink!==1n||info.size<0n||info.size>BigInt(maximum)||info.uid!==BigInt(process.getuid())||(privateOnly&&(info.mode&0o777n)!==0o600n))throw Error("Unsafe streaming recovery file");
 return info;
}
function unchanged(a,b){
 return a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.nlink===b.nlink&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
}
function check(key,context,size){
 if(process.platform==="win32")throw Error("Reference codec requires verified POSIX ownership");
 if(!Buffer.isBuffer(key)||key.length!==32||typeof context!=="string"||context.length<1||context.length>128||!Number.isSafeInteger(size)||size<0||size>STREAM_MAX_FILE)throw Error("Invalid streaming recovery context");
}
async function readFile(path){
 return open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
}
// Hash an immutable caller-provided snapshot with the same source checks
// as the encrypted writer. Never load a full media file into memory.
export async function hashStreamSource({source,size}){
 if(process.platform==="win32"||!Number.isSafeInteger(size)||size<0||size>STREAM_MAX_FILE)throw Error("Invalid streaming recovery source");
 const input=await readFile(source);
 try{
  const before=await inspect(input,STREAM_MAX_FILE,false);
  if(before.size!==BigInt(size))throw Error("Source size changed");
  const digest=createHash("sha256");
  for(let pos=0;pos<size;){
   const length=Math.min(STREAM_BLOCK,size-pos);
   digest.update(await exact(input,length,pos));pos+=length;
  }
  if(!unchanged(before,await inspect(input,STREAM_MAX_FILE,false)))throw Error("Source changed during streaming backup");
  return digest.digest("hex");
 }finally{await input.close();}
}
export async function encryptStream({source,destination,key,context,size}){
 check(key,context,size);
 const input=await readFile(source);
 let output;
 try{
  const before=await inspect(input,STREAM_MAX_FILE,false);
  if(before.size!==BigInt(size))throw Error("Source size changed");
  output=await open(destination,"wx",0o600);
  const prefix=randomBytes(prefixSize),secret=keyFor(key,context);
  const plainHash=createHash("sha256"),cipherHash=createHash("sha256");
  await writeAll(output,prefix);cipherHash.update(prefix);
  for(let i=0,pos=0;i<frames(size);i++){
   const length=Math.min(STREAM_BLOCK,size-pos),plain=await exact(input,length,pos);
   const cipher=createCipheriv("aes-256-gcm",secret,nonce(prefix,i));
   cipher.setAAD(aad(context,size,i,length));
   const encrypted=Buffer.concat([cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
   plainHash.update(plain);cipherHash.update(encrypted);await writeAll(output,encrypted);pos+=length;
  }
  if(!unchanged(before,await inspect(input,STREAM_MAX_FILE,false)))throw Error("Source changed during streaming backup");
  await output.sync();
  return {sha256:plainHash.digest("hex"),cipherSha256:cipherHash.digest("hex")};
 }finally{try{if(output)await output.close();}finally{await input.close();}}
}
export async function decryptStream({source,destination,key,context,size,sha256,cipherSha256}){
 check(key,context,size);
 const expected=prefixSize+size+tagSize*frames(size);
 const input=await readFile(source);
 let output;
 try{
  const before=await inspect(input,expected,true);
  if(before.size!==BigInt(expected))throw Error("Streaming recovery length mismatch");
  const prefix=await exact(input,prefixSize,0),secret=keyFor(key,context);
  const plainHash=createHash("sha256"),cipherHash=createHash("sha256").update(prefix);
  if(destination!==undefined)output=await open(destination,"wx",0o600);
  let encodedPos=prefixSize;
  for(let i=0,pos=0;i<frames(size);i++){
   const length=Math.min(STREAM_BLOCK,size-pos),encoded=await exact(input,length+tagSize,encodedPos);
   const decipher=createDecipheriv("aes-256-gcm",secret,nonce(prefix,i));
   decipher.setAAD(aad(context,size,i,length));decipher.setAuthTag(encoded.subarray(length));
   // Do not write plaintext from update() before final() verifies this frame.
   const plain=Buffer.concat([decipher.update(encoded.subarray(0,length)),decipher.final()]);
   plainHash.update(plain);cipherHash.update(encoded);
   if(output)await writeAll(output,plain);
   pos+=length;encodedPos+=encoded.length;
  }
  if(!unchanged(before,await inspect(input,expected,true))||encodedPos!==expected||plainHash.digest("hex")!==sha256||cipherHash.digest("hex")!==cipherSha256)throw Error("Streaming recovery content mismatch");
  if(output)await output.sync();
 }finally{try{if(output)await output.close();}finally{await input.close();}}
}
