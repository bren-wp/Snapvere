// Snapvere by Brendigo
// Resumable media transport. One service process per private storage root.
// The host serializes direct and resumable writes using the same grant lock.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, mkdtemp, open, readdir, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const BLOCK=262144, LIMIT=64*1024*1024, DIGEST=/^[a-f0-9]{64}$/;
const hash=value=>createHash("sha256").update(value).digest("hex");
const chunkName=index=>"chunk-"+String(index).padStart(4,"0");
const writeNew=(path,data)=>writeFile(path,data,{flag:"wx",mode:0o600,flush:true});
export async function present(path){
 try{await lstat(path);return true;}catch(error){if(error.code==="ENOENT")return false;throw error;}
}
export async function syncDirectory(path){
 if(process.platform==="win32")return; // physical Windows durability not established
 const fd=await open(path,constants.O_RDONLY|(constants.O_DIRECTORY||0)|(constants.O_NOFOLLOW||0));
 try{await fd.sync();}finally{await fd.close();}
}
async function bounded(path,limit){
 const before=await lstat(path);
 if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1||before.size>limit)throw Error("Invalid resume file");
 const fd=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
 try{
  const info=await fd.stat();
  if(!info.isFile()||info.nlink!==1||info.dev!==before.dev||info.ino!==before.ino||info.size!==before.size)throw Error("Changed resume file");
  const buffer=Buffer.alloc(info.size+1);let length=0;
  while(length<buffer.length){
   const {bytesRead}=await fd.read(buffer,length,buffer.length-length,length);
   if(!bytesRead)break;length+=bytesRead;
  }
  const after=await fd.stat();
  if(length!==info.size||after.size!==info.size||after.mtimeMs!==info.mtimeMs||after.ctimeMs!==info.ctimeMs||after.nlink!==1)throw Error("Changed resume file");
  return buffer.subarray(0,length);
 }finally{await fd.close();}
}
const signature=(key,m)=>createHmac("sha256",key).update("snapvere-resume-node-v1:"+JSON.stringify(m)).digest("hex");
async function manifest(dir,key,mime,grantHash,deadline){
 const info=await lstat(dir);
 if(!info.isDirectory()||info.isSymbolicLink())throw Error("Invalid resume directory");
 const raw=await bounded(join(dir,"upload.json"),2048),envelope=JSON.parse(raw),m=envelope?.manifest;
 if(!m||m.grant!==grantHash||!Number.isSafeInteger(m.deadline)||m.deadline<1||(deadline!==undefined&&m.deadline!==deadline)||!Object.hasOwn(mime,m.type)||!Number.isSafeInteger(m.size)||m.size<1||m.size>LIMIT||![3600,86400,604800].includes(m.ttl)||typeof m.sha256!=="string"||!DIGEST.test(m.sha256)||typeof envelope.mac!=="string"||!DIGEST.test(envelope.mac)||!timingSafeEqual(Buffer.from(envelope.mac,"hex"),Buffer.from(signature(key,m),"hex")))throw Error("Invalid resume manifest");
 return m;
}
const stagedName=index=>"staged-"+chunkName(index);
async function offsetOf(dir,m,allowStaged=false){
 const all=(await readdir(dir)).filter(n=>n!=="upload.json").sort();
 const staged=all.filter(n=>n.startsWith("staged-"));
 const names=all.filter(n=>!n.startsWith("staged-"));
 let offset=0;
 for(let i=0;i<names.length;i++){
  if(names[i]!==chunkName(i)||offset>=m.size)throw Error("Unexpected resume content");
  const count=Math.min(BLOCK,m.size-offset);
  // Shape-only offset scan; replay compares exact bytes and finish
  // reopens and hashes every block before publishing.
  const info=await lstat(join(dir,names[i]));
  if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1||info.size!==count)throw Error("Incomplete resume chunk");
  offset+=count;
 }
 if(staged.length){
  // An uncommitted block is never counted in the acknowledged offset.
  if(!allowStaged||staged.length!==1||offset>=m.size||staged[0]!==stagedName(names.length))throw Error("Unexpected staged chunk");
  const info=await lstat(join(dir,staged[0]));
  if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1||info.size!==Math.min(BLOCK,m.size-offset))throw Error("Incomplete staged chunk; preserve for review");
 }
 return offset;
}
async function discard(dir,m){
 const offset=await offsetOf(dir,m);
 for(let i=0;i<Math.ceil(offset/BLOCK);i++)await rm(join(dir,chunkName(i)));
 await rm(join(dir,"upload.json"));await rmdir(dir);
}
// Offline maintenance only: never race an active server for the same store.
// Retire only authenticated, expired and structurally complete checkpoints.
export async function purgeExpiredTransfers(root,key,mime,now){
 let removed=0,preserved=0,scanned=0;
 for(const entry of await readdir(root,{withFileTypes:true})){
  if(++scanned>100000||removed>=32)break;
  const match=/^resume-([a-f0-9]{64})$/.exec(entry.name);
  if(!match)continue;
  const dir=join(root,entry.name);
  try{
   if(!entry.isDirectory()||entry.isSymbolicLink())throw Error("Invalid transfer");
   const m=await manifest(dir,key,mime,match[1],undefined);
   if(m.deadline>now)continue;
   await offsetOf(dir,m);
   const retired=join(root,"retired-resume-"+randomBytes(16).toString("hex"));
   await rename(dir,retired);await syncDirectory(root);
   await discard(retired,m);await syncDirectory(root);
   removed++;
  }catch{preserved++;}
 }
 return {removed,preserved};
}
async function body(req,length){
 const bytes=Buffer.alloc(length);let offset=0;
 for await(const part of req){
  if(offset+part.length>length)throw Error("Oversized chunk");
  part.copy(bytes,offset);offset+=part.length;
 }
 if(!req.complete||offset!==length)throw Error("Incomplete chunk");
 return bytes;
}
function numeric(value,pattern){
 return typeof value==="string"&&pattern.test(value)?Number(value):NaN;
}
export async function handleResume({req,res,action,root,used,key,grant,now,grantValid,grantCapabilities,mime,reserve,release,json}){
 const send=(status,value)=>json(res,status,value),conflict=()=>send(409,{error:"Upload state conflict"});
 const grantHash=hash(grant),deadline=Number(grant.slice(0,13)),dir=join(root,"resume-"+grantHash);
 const marker=join(used,grantHash),aborted=join(marker,"aborted");
 const {token,revocation}=grantCapabilities(key,grant),published=join(root,hash(token));
 const status=(m,offset)=>send(200,{offset,size:m.size,blockSize:BLOCK});
 if(!grantValid(key,grant,now()))return send(401,{error:"Valid upload code required"});
 if(req.headers["transfer-encoding"]||(action!=="chunk"&&Number(req.headers["content-length"]||0)!==0))return send(400,{error:"Invalid body"});
 if(await present(published))return conflict();
 if(action==="abort"){
  const exists=await present(dir);
  const m=exists?await manifest(dir,key,mime,grantHash,deadline):null;
  if(m)await offsetOf(dir,m);
  if(await present(marker)){
   if(!await present(aborted))return conflict();
   if((await bounded(aborted,64)).toString("ascii")!=="aborted-v1")return conflict();
  }else{
   await mkdir(marker,{mode:0o700});await syncDirectory(used);
   await writeNew(aborted,"aborted-v1");await syncDirectory(marker);
  }
  if(m){await discard(dir,m);await syncDirectory(root);}
  res.writeHead(204);return res.end();
 }
 if(await present(marker))return conflict();
 if(action==="begin"){
  const type=req.headers["x-share-type"],size=numeric(req.headers["x-share-size"],/^[0-9]{1,8}$/),ttl=numeric(req.headers["x-share-ttl"],/^[0-9]{4,6}$/),sha256=req.headers["x-share-sha256"];
  if(!Object.hasOwn(mime,type)||!Number.isSafeInteger(size)||size<1||size>LIMIT||![3600,86400,604800].includes(ttl)||typeof sha256!=="string"||!DIGEST.test(sha256))return send(400,{error:"Invalid upload specification"});
  const m={type,size,ttl,sha256,grant:grantHash,deadline};
  if(await present(dir)){
   const existing=await manifest(dir,key,mime,grantHash,deadline);
   if(JSON.stringify(existing)!==JSON.stringify(m))return conflict();
  }else{
   if(!await reserve(size))return send(507,{error:"Storage unavailable"});
   try{
    await mkdir(dir,{mode:0o700});
    await writeNew(join(dir,"upload.json"),JSON.stringify({manifest:m,mac:signature(key,m)}));
    await syncDirectory(dir);await syncDirectory(root);
   }finally{release(size);}
  }
 }
 if(!await present(dir))return send(404,{error:"Upload unavailable"});
 const m=await manifest(dir,key,mime,grantHash,deadline),offset=await offsetOf(dir,m,["begin","status","chunk"].includes(action));
 if(action==="begin"||action==="status")return status(m,offset);
 if(action==="chunk"){
  const start=numeric(req.headers["x-share-offset"],/^[0-9]{1,8}$/),length=numeric(req.headers["content-length"],/^[0-9]{1,6}$/);
  if(req.headers["content-type"]!=="application/octet-stream"||!Number.isSafeInteger(start)||!Number.isSafeInteger(length))return send(400,{error:"Invalid chunk"});
  if(start%BLOCK!==0||start>offset||start>=m.size||length!==Math.min(BLOCK,m.size-start))return conflict();
  const bytes=await body(req,length),path=join(dir,chunkName(start/BLOCK));
  if(!grantValid(key,grant,now()))return send(401,{error:"Upload code expired"});
  if(start<offset){
   if(!(await bounded(path,length)).equals(bytes))return conflict();
   return status(m,offset);
  }
  const temp=join(dir,stagedName(start/BLOCK));
  if(await present(temp)){
   // The original, authenticated grant holder must retransmit the identical
   // full block. Never infer commitment from staging or overwrite a mismatch.
   const saved=await bounded(temp,length);
   if(saved.length!==length||!saved.equals(bytes))return conflict();
   const fd=await open(temp,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
   try{
    const info=await fd.stat();
    if(!info.isFile()||info.nlink!==1||info.size!==length)return conflict();
    await fd.sync();
   }finally{await fd.close();}
   if(!grantValid(key,grant,now()))return send(401,{error:"Upload code expired"});
   if(await present(path))return conflict();
   await rename(temp,path);await syncDirectory(dir);
   return status(m,offset+length);
  }
  if(!await reserve(length))return send(507,{error:"Storage unavailable"});
  try{
   await writeNew(temp,bytes);
   if(!grantValid(key,grant,now()))return send(401,{error:"Upload code expired"});
   if(await present(path))return conflict();
   await rename(temp,path);await syncDirectory(dir);
   return status(m,offset+length);
  }finally{release(length);}
 }
 if(action!=="finish"||offset!==m.size)return conflict();
 if(!await reserve(m.size))return send(507,{error:"Storage unavailable"});
 let pending;
 try{
  pending=await mkdtemp(join(root,"pending-"));
  const file=await open(join(pending,"media"),"wx",0o600),digest=createHash("sha256");
  let head=Buffer.alloc(0),tail=Buffer.alloc(0);
  try{
   for(let pos=0;pos<m.size;pos+=BLOCK){
    const count=Math.min(BLOCK,m.size-pos),bytes=await bounded(join(dir,chunkName(pos/BLOCK)),count);
    if(bytes.length!==count)throw Error("Incomplete chunk");
    head=Buffer.concat([head,bytes.subarray(0,16)]).subarray(0,16);
    tail=Buffer.concat([tail,bytes.subarray(Math.max(0,bytes.length-2))]).subarray(-2);
    digest.update(bytes);
    let written=0;
    while(written<bytes.length){
     const result=await file.write(bytes,written,bytes.length-written,null);
     if(!result.bytesWritten)throw Error("Short media write");
     written+=result.bytesWritten;
    }
   }
   await file.sync();
  }finally{await file.close();}
  const actual=digest.digest("hex");
  if(actual!==m.sha256||!mime[m.type](head,tail,m.size))return send(415,{error:"Invalid media"});
  if(!grantValid(key,grant,now()))return send(401,{error:"Upload code expired"});
  const expiresAt=now()+m.ttl*1000;
  await writeNew(join(pending,"meta.json"),JSON.stringify({type:m.type,size:m.size,expiresAt,sha256:actual,grant:grantHash,revoke:hash(revocation)}));
  await syncDirectory(pending);
  await mkdir(marker,{mode:0o700});await syncDirectory(used);
  if(await present(published))return conflict();
  await rename(pending,published);pending=null;await syncDirectory(root);
  // A lost response is recoverable through the existing /recover endpoint.
  // Never remove the published media or its grant tombstone on cleanup error.
  try{await discard(dir,m);await syncDirectory(root);}catch{/* preserve remaining evidence */}
  return send(201,{url:"https://snpv.re/"+token,expiresAt,revocation});
 }finally{
  try{
   if(pending){
    for(const name of ["media","meta.json"]){
     const path=join(pending,name);
     if(await present(path)){const info=await lstat(path);if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1)throw Error("Unexpected staging file");await rm(path);}
    }
    await rmdir(pending);
   }
  }finally{release(m.size);}
 }
}
