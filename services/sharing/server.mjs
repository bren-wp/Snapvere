// Snapvere by Brendigo
import { createServer } from "node:http";
import { constants as fsConstants } from "node:fs";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, rmdir, statfs, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { handleResume, present, syncDirectory, purgeExpiredTransfers, signShareMetadata, verifyShareMetadata } from "./resume.mjs";
import { pipeline } from "node:stream/promises";
import { createSignalStore, createSignalAdmission } from "./direct-signal.mjs";
const here = dirname(fileURLToPath(import.meta.url));
const brandAssets = resolve(here,"../../branding/web");
const tokenRE = /^[A-Za-z0-9_-]{43}$/;
const shortTokenRE = /^(?:[A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{43})$/;
const ttlSet = new Set([3600,86400,604800]);
const directLimit = 16*1024*1024;
const limit = 64*1024*1024;
const downloadBlock = 64*1024;
const downloadSpoolBudget = 64*1024*1024;
const defaultQuota = 2*1024*1024*1024;
const diskHeadroom = 64*1024*1024;
const hash = v => createHash("sha256").update(v).digest("hex");
const mime = {
 "image/png": b => b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),
 "image/jpeg": (b,tail,size) => size>=4 && b[0]===255 && b[1]===216 && b[2]===255 && tail[0]===255 && tail[1]===217,
 "image/gif": b => ["GIF87a","GIF89a"].includes(b.toString("ascii",0,6)),
 "image/webp": b => b.toString("ascii",0,4)==="RIFF" && b.toString("ascii",8,12)==="WEBP",
 "video/mp4": b => b.length>=12 && b.toString("ascii",4,8)==="ftyp",
};
const extensions = {"image/png":"png","image/jpeg":"jpg","image/gif":"gif","image/webp":"webp","video/mp4":"mp4"};
const assets = new Map([
 ["/styles.css",[join(brandAssets,"styles.css"),"text/css"]],
 ["/fonts/inter-latin.woff2",[join(brandAssets,"fonts/inter-latin.woff2"),"font/woff2"]],
 ["/favicon.svg",[join(brandAssets,"favicon.svg"),"image/svg+xml"]],
 ["/share.css",[join(here,"share.css"),"text/css"]],
 ["/share-history.js",[join(here,"share-history.js"),"text/javascript"]],
 ["/share.js",[join(here,"share.js"),"text/javascript"]],
 ["/direct",[join(here,"direct.html"),"text/html; charset=utf-8"]],
 ["/direct.mjs",[join(here,"direct.mjs"),"text/javascript"]],
 ["/direct.css",[join(here,"direct.css"),"text/css"]],
 ["/robots.txt",[join(here,"robots.txt"),"text/plain"]],
]);
const security = {"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow, noarchive","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Strict-Transport-Security":"max-age=31536000","Permissions-Policy":"camera=(), microphone=(), geolocation=()","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
const origins = new Set(["http://tauri.localhost","https://tauri.localhost","tauri://localhost"]);
function json(res,status,body){res.writeHead(status,{"Content-Type":"application/json"});res.end(JSON.stringify(body));}
function unavailable(res){json(res,404,{error:"Link unavailable"});}
export function createGrant(key, expiresAt){const payload=String(expiresAt)+"."+randomBytes(24).toString("base64url");return payload+"."+createHmac("sha256",key).update(payload).digest("base64url");}
function grantValid(key,grant,now){
 if(typeof grant!=="string"||!/^\d{13}\.[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/.test(grant))return false;
 const [expiry,nonce,sig]=grant.split(".");
 return Number(expiry)>now && Number(expiry)<=now+86400000 && timingSafeEqual(Buffer.from(sig),Buffer.from(createHmac("sha256",key).update(expiry+"."+nonce).digest("base64url")));
}
// Domain-separated capabilities can be reconstructed only by the server
// while an authenticated original grant is still valid. No plaintext token
// or revocation secret is stored on disk.
function grantCapabilities(key,grant){
 const derive=purpose=>createHmac("sha256",key).update("snapvere-share-v1:"+purpose+":").update(grant).digest("base64url");
 return {token:derive("view"),revocation:derive("revoke")};
}
// Public short links never trigger server-side URL fetching or automatic redirects.
const shortTTLs=new Set([3600,86400,604800]);
function validDestination(value){
 if(typeof value!=="string"||value.length>2048||! /^[\x21-\x7e]+$/.test(value)||/[\\<>"\x60]/.test(value))return false;
 const match=/^https?:\/\/([A-Za-z0-9.-]+)(?:[/?#]|$)/.exec(value);
 if(!match)return false;
 const host=match[1].toLowerCase(),parts=host.split(".");
 return host.length<=253&&parts.length>=2&&/^[a-z]{2,63}$/.test(parts.at(-1))&&
  !["local","localhost","internal","test","invalid","example","onion"].includes(parts.at(-1))&&
  parts.every(part=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part));
}
const shortMAC=(key,id,url,expiresAt,revoke)=>createHmac("sha256",key).update("snapvere-short-v1:"+id+":"+JSON.stringify([url,expiresAt,revoke])).digest("hex");
async function shortRecord(root,key,id){
 return shortRecordByHash(root,key,hash(id));
}
async function shortRecordByHash(root,key,idHash){
 if(!shareDirRE.test(idHash))throw Error("Invalid short link identity");
 const path=join(root,"short-"+idHash),info=await lstat(path);
 if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1||info.size<1||info.size>4096)throw Error("Invalid short link");
 const fd=await open(path,fsConstants.O_RDONLY|(fsConstants.O_NOFOLLOW||0)|(fsConstants.O_NONBLOCK||0));
 try{
  const before=await fd.stat();
  if(!before.isFile()||before.nlink!==1||before.dev!==info.dev||before.ino!==info.ino||before.size!==info.size)throw Error("Invalid short link");
  const buffer=Buffer.alloc(4097);let length=0;
  while(length<buffer.length){
   const {bytesRead}=await fd.read(buffer,length,buffer.length-length,length);
   if(!bytesRead)break;
   length+=bytesRead;
  }
  const after=await fd.stat();
  if(length!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs||after.nlink!==1)throw Error("Changed short link");
  const record=JSON.parse(buffer.subarray(0,length).toString("utf8"));
  if(!record||!validDestination(record.url)||!Number.isSafeInteger(record.expiresAt)||record.expiresAt<1||!["revoke","mac"].every(k=>typeof record[k]==="string"&&shareDirRE.test(record[k])))throw Error("Invalid short link");
  if(!timingSafeEqual(Buffer.from(record.mac,"hex"),Buffer.from(shortMAC(key,idHash,record.url,record.expiresAt,record.revoke),"hex")))throw Error("Invalid short link signature");
  return record;
 }finally{await fd.close();}
}
function range(value,size){
 if(!value)return [0,size-1];
 const m=/^bytes=(\d*)-(\d*)$/.exec(value);
 if(!m||(!m[1]&&!m[2]))return null;
 const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
 const end=m[1]&&m[2]?Math.min(Number(m[2]),size-1):size-1;
 return Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&start<=end&&start<size?[start,end]:null;
}
async function storageRoot(storage){
 if(!storage)throw Error("Private storage required");
 const root=resolve(storage),repo=await realpath(resolve(here,"../.."));
 await mkdir(root,{recursive:true,mode:0o700});
 const actual=await realpath(root),info=await lstat(root);
 if(!info.isDirectory()||info.isSymbolicLink()||actual===repo||actual.startsWith(repo+sep))throw Error("Storage must be a private directory outside the repository");
 if(process.platform!=="win32"&&(info.mode&0o077))throw Error("Private storage permissions required");
 return actual;
}
const shareDirRE=/^[0-9a-f]{64}$/;
async function verifiedMetadata(dir,key){
 const info=await lstat(dir);
 if(!info.isDirectory()||info.isSymbolicLink())throw Error("Invalid share directory");
 const metaPath=join(dir,"meta.json"),mi=await lstat(metaPath);
 if(!mi.isFile()||mi.isSymbolicLink()||mi.nlink!==1||mi.size<1||mi.size>4096)throw Error("Invalid share metadata");
 const fd=await open(metaPath,fsConstants.O_RDONLY|(fsConstants.O_NOFOLLOW||0)|(fsConstants.O_NONBLOCK||0));
 let meta;
 try{
  const before=await fd.stat();
  if(!before.isFile()||before.nlink!==1||before.dev!==mi.dev||before.ino!==mi.ino||before.size!==mi.size)throw Error("Invalid share metadata");
  const buffer=Buffer.alloc(4097);let length=0;
  while(length<buffer.length){
   const {bytesRead}=await fd.read(buffer,length,buffer.length-length,length);
   if(!bytesRead)break;
   length+=bytesRead;
  }
  const after=await fd.stat();
  if(length!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs||after.nlink!==1)throw Error("Changed share metadata");
  meta=JSON.parse(buffer.subarray(0,length).toString("utf8"));
 }finally{await fd.close();}
 if(!meta||!Object.hasOwn(mime,meta.type)||!Number.isSafeInteger(meta.size)||meta.size<1||meta.size>limit||!Number.isSafeInteger(meta.expiresAt)||meta.expiresAt<1||!["sha256","grant","revoke"].every(k=>typeof meta[k]==="string"&&shareDirRE.test(meta[k])))throw Error("Invalid share metadata");
 if(!verifyShareMetadata(key,basename(dir),meta))throw Error("Invalid share metadata authentication");
 return meta;
}
// Withdraw the public capability first. Never recursively remove unknown
// content. A failed cleanup leaves a retired directory for operator review.
async function retireShare(root,dir,meta){
 const names=await readdir(dir);
 if(names.length!==2||!names.includes("media")||!names.includes("meta.json"))throw Error("Unexpected share content");
 const media=await lstat(join(dir,"media"));
 if(!media.isFile()||media.isSymbolicLink()||media.nlink!==1||media.size!==meta.size)throw Error("Invalid media");
 const retired=join(root,"retired-"+randomBytes(16).toString("hex"));
 await rename(dir,retired);
 for(const name of ["media","meta.json"]){
  const path=join(retired,name),info=await lstat(path);
  if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1)throw Error("Unexpected retired content");
  await rm(path);
 }
 await rmdir(retired);
}
// Only recognized, expired server-owned copies may be removed. Unknown,
// incomplete or malformed records are preserved for explicit operator review.
export async function purgeExpired(storage,now=Date.now(),key){
 const root=await storageRoot(storage);let removed=0,preserved=0;
 for(const entry of await readdir(root,{withFileTypes:true})){
  if(!shareDirRE.test(entry.name))continue;
  const dir=join(root,entry.name);
  try{
   if(!entry.isDirectory()||entry.isSymbolicLink())throw Error("Invalid directory");
   const meta=await verifiedMetadata(dir,key);
   if(meta.expiresAt>now)continue;
   await retireShare(root,dir,meta);removed++;
  }catch{preserved++;}
 }
 return {removed,preserved};
}
// Offline maintenance with the original signing key. An invalid or unknown
// record is retained for operator review, never interpreted as expired.
export async function purgeExpiredAuxiliary(storage,key,now=Date.now()){
 if(!key||Buffer.byteLength(key)<32||!Number.isSafeInteger(now))throw Error("Original signing key and valid clock required");
 const root=await storageRoot(storage);
 const transfers=await purgeExpiredTransfers(root,key,mime,now);
 let removed=0,preserved=0,scanned=0;
 for(const entry of await readdir(root,{withFileTypes:true})){
  if(++scanned>100000||removed>=32)break;
  const match=/^short-([a-f0-9]{64})$/.exec(entry.name);
  if(!match)continue;
  try{
   const record=await shortRecordByHash(root,key,match[1]);
   if(record.expiresAt>now)continue;
   await rm(join(root,entry.name));await syncDirectory(root);removed++;
  }catch{preserved++;}
 }
 return {transfers,links:{removed,preserved}};
}
// Stream into an exclusive staging file with bounded memory and hash
// the exact bytes written. Never publish a partial request.
async function stageUpload(req,path,size,type){
 const fd=await open(path,"wx",0o600);
 const digest=createHash("sha256");
 const prefix=Buffer.alloc(16),tail=Buffer.alloc(2);
 let length=0;
 try{
  for await(const chunk of req){
   if(length+chunk.length>size)throw Error("Oversized upload");
   if(length<16)chunk.copy(prefix,length,0,Math.min(chunk.length,16-length));
   if(chunk.length>=2)chunk.copy(tail,0,chunk.length-2);
   else if(chunk.length===1){tail[0]=tail[1];tail[1]=chunk[0];}
   let offset=0;
   while(offset<chunk.length){
    const {bytesWritten}=await fd.write(chunk,offset,chunk.length-offset,null);
    if(bytesWritten===0)throw Error("Short disk write");
    offset+=bytesWritten;
   }
   digest.update(chunk);length+=chunk.length;
  }
  if(!req.complete||length!==size||!mime[type](prefix.subarray(0,Math.min(length,16)),tail,length))return null;
  await fd.sync();
  return digest.digest("hex");
 }finally{await fd.close();}
}

// Include incomplete and unknown files in quota accounting. Unexpected
// links and special files fail closed rather than being removed.
async function storedBytes(root){
 let bytes=0,entries=0;
 async function visit(dir,depth){
  if(depth>4)throw Error("Storage nesting too deep");
  for(const entry of await readdir(dir,{withFileTypes:true})){
   if(++entries>100000)throw Error("Storage entry limit exceeded");
   const path=join(dir,entry.name),info=await lstat(path);
   if(info.isSymbolicLink())throw Error("Unexpected storage link");
   if(info.isDirectory()){await visit(path,depth+1);continue;}
   if(!info.isFile()||info.nlink!==1)throw Error("Unexpected storage file");
   bytes+=info.size;
   if(!Number.isSafeInteger(bytes))throw Error("Invalid storage size");
  }
 }
 await visit(root,0);return bytes;
}
export async function createShareServer({storage,key,now=Date.now,quotaBytes=defaultQuota,legacyUploads=false}){
 if(!storage||!key||Buffer.byteLength(key)<32)throw Error("Private storage and signing secret required");
 const root=await storageRoot(storage);
 const used=join(root,"used");await mkdir(used,{recursive:true,mode:0o700});
 const usedInfo=await lstat(used);
 if(!usedInfo.isDirectory()||usedInfo.isSymbolicLink()||(process.platform!=="win32"&&(usedInfo.mode&0o077)))throw Error("Invalid private grant storage");
 if(!Number.isSafeInteger(quotaBytes)||quotaBytes<1)throw Error("Invalid storage quota");
 let uploads=0,reads=0,reserved=0,spoolBytes=0;
 const activeGrants=new Set();
 const release=size=>{reserved-=size+4096;};
 // Persist issuance before responding. One service process per private store
 // is required; the queue serializes grant and short-link admissions.
 const ratePath=join(root,"rate-v1.json");
 const rateMAC=state=>createHmac("sha256",key).update("snapvere-rate-v1:"+JSON.stringify(state)).digest("hex");
 let rateQueue=Promise.resolve();
 async function admitClient(address){
  if(!address)return false;
  const previous=rateQueue;let unlock;
  rateQueue=new Promise(resolve=>{unlock=resolve;});
  await previous;
  try{
   const hour=Math.floor(now()/3600000);
   let state={hour,total:0,clients:{}};
   let info;
   try{info=await lstat(ratePath);}catch(error){if(error.code!=="ENOENT")throw error;}
   if(info){
    if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1||info.size<1||info.size>16384)throw Error("Invalid issuance ledger");
    const fd=await open(ratePath,fsConstants.O_RDONLY|(fsConstants.O_NOFOLLOW||0)|(fsConstants.O_NONBLOCK||0));
    let envelope;
    try{
     const before=await fd.stat();
     if(!before.isFile()||before.nlink!==1||before.dev!==info.dev||before.ino!==info.ino||before.size!==info.size)throw Error("Changed issuance ledger");
     const buffer=Buffer.alloc(16385);let length=0;
     while(length<buffer.length){
      const {bytesRead}=await fd.read(buffer,length,buffer.length-length,length);
      if(!bytesRead)break;
      length+=bytesRead;
     }
     const after=await fd.stat();
     if(length!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs||after.nlink!==1)throw Error("Changed issuance ledger");
     envelope=JSON.parse(buffer.subarray(0,length).toString("utf8"));
    }finally{await fd.close();}
    const old=envelope?.state,mac=envelope?.mac;
    if(!old||!Number.isSafeInteger(old.hour)||old.hour>hour||!Number.isSafeInteger(old.total)||old.total<0||old.total>60||!old.clients||Array.isArray(old.clients)||typeof old.clients!=="object"||typeof mac!=="string"||!shareDirRE.test(mac)||!timingSafeEqual(Buffer.from(mac,"hex"),Buffer.from(rateMAC(old),"hex")))throw Error("Invalid issuance ledger");
    const counts=Object.entries(old.clients);
    if(counts.length>60||counts.some(([id,count])=>!shareDirRE.test(id)||!Number.isInteger(count)||count<1||count>4)||counts.reduce((sum,[,count])=>sum+count,0)!==old.total)throw Error("Invalid issuance counts");
    if(old.hour===hour)state=old;
   }
   const client=createHmac("sha256",key).update("rate:"+hour+":"+address).digest("hex");
   if(state.total>=60||(state.clients[client]||0)>=4)return false;
   state.total++;state.clients[client]=(state.clients[client]||0)+1;
   const tmp=join(root,"rate-"+randomBytes(16).toString("hex")+".tmp");
   await writeFile(tmp,JSON.stringify({state,mac:rateMAC(state)}),{flag:"wx",mode:0o600,flush:true});
   await rename(tmp,ratePath);
   if(process.platform!=="win32"){
    const directory=await open(root,fsConstants.O_RDONLY|(fsConstants.O_DIRECTORY||0));
    try{await directory.sync();}finally{await directory.close();}
   }
   return true;
  }finally{unlock();}
 }
 // Serialize admission; in-flight bytes may be counted twice, deliberately
 // preferring rejection over exceeding the budget.
 let admission=Promise.resolve();
 async function reserve(size){
  const previous=admission;let unlock;
  admission=new Promise(resolve=>{unlock=resolve;});
  await previous;
  try{
   // A concurrent upload can publish or discard a staging directory while
   // accounting walks it. Retry a bounded number of times; never silently
   // omit a disappearing entry or turn an accounting error into admission.
   let bytes;
   for(let attempt=0;attempt<3;attempt++){
    try{bytes=await storedBytes(root);break;}
    catch(error){if(error.code!=="ENOENT")throw error;}
   }
   if(bytes===undefined)return false;
   const disk=await statfs(root,{bigint:true});
   const needed=size+4096;
   if(bytes+reserved+needed>quotaBytes||disk.bavail*disk.bsize<BigInt(reserved+needed+diskHeadroom))return false;
   reserved+=needed;return true;
  }finally{unlock();}
 }
 const signals=createSignalStore(now),signalAdmission=createSignalAdmission(now);
 const signalCleanup=setInterval(()=>signals.prune(),30000);signalCleanup.unref();
 const server=createServer({requestTimeout:30000,headersTimeout:10000,maxHeaderSize:8192},async(req,res)=>{
  for(const [k,v] of Object.entries(security))res.setHeader(k,v);
  const origin=req.headers.origin;
  if(origins.has(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");}
  try{
   const path=req.url;
   if(!path||!path.startsWith("/")||path.includes("?")||path.includes("#"))return unavailable(res);
   if(path==="/api/v1/direct-signal"){
    if(req.method==="OPTIONS"&&origins.has(origin)&&req.headers["access-control-request-method"]==="POST"){
     res.writeHead(204,{"Access-Control-Allow-Methods":"POST","Access-Control-Allow-Headers":"content-type"});return res.end();
    }
    const size=Number(req.headers["content-length"]);
    if(req.method!=="POST"||!(origin==="https://snpv.re"||origins.has(origin))||req.headers["content-type"]!=="application/json"||req.headers["transfer-encoding"]||!Number.isSafeInteger(size)||size<1||size>101000)return json(res,400,{});
    if(!signalAdmission.admit(req.socket.remoteAddress)){res.setHeader("Retry-After","60");return json(res,429,{});}
    const chunks=[];let length=0;
    for await(const chunk of req){length+=chunk.length;if(length>size)return json(res,400,{});chunks.push(chunk);}
    if(!req.complete||length!==size)return json(res,400,{});
    let data;try{data=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{return json(res,400,{});}
    if(data?.action==="create"&&!signalAdmission.admit(req.socket.remoteAddress,true)){res.setHeader("Retry-After","600");return json(res,429,{});}
    const [code,body]=signals.dispatch(data);return json(res,code,body);
   }
   if(req.method==="OPTIONS"&&origins.has(origin)){
    if(/^\/api\/v1\/shares\/resume\/(begin|status|chunk|finish|abort)$/.test(path)&&req.headers["access-control-request-method"]==="POST"){
     res.writeHead(204,{"Access-Control-Allow-Methods":"POST","Access-Control-Allow-Headers":"authorization, content-type, x-share-type, x-share-size, x-share-sha256, x-share-ttl, x-share-offset"});return res.end();
    }
    if(path==="/api/v1/shares/grant"&&req.headers["access-control-request-method"]==="POST"){
     res.writeHead(204,{"Access-Control-Allow-Methods":"POST"});return res.end();
    }
    if(path==="/api/v1/shares/recover"&&req.headers["access-control-request-method"]==="POST"){
     res.writeHead(204,{"Access-Control-Allow-Methods":"POST","Access-Control-Allow-Headers":"authorization"});return res.end();
    }
    if(path==="/api/v1/shares"&&req.headers["access-control-request-method"]==="POST"){
     res.writeHead(204,{"Access-Control-Allow-Methods":"POST","Access-Control-Allow-Headers":"authorization, content-type, x-share-ttl"});return res.end();
    }
    if(/^\/api\/v1\/shares\/[A-Za-z0-9_-]{43}$/.test(path)&&req.headers["access-control-request-method"]==="DELETE"){
     res.writeHead(204,{"Access-Control-Allow-Methods":"DELETE","Access-Control-Allow-Headers":"authorization"});return res.end();
    }
    return unavailable(res);
   }
   if(req.method==="GET"&&assets.has(path)){const [file,type]=assets.get(path);const data=await readFile(file);res.writeHead(200,{"Content-Type":type});return res.end(data);}
   if(req.method==="GET"&&(path==="/"||tokenRE.test(path.slice(1))||(path.startsWith("/l/")&&shortTokenRE.test(path.slice(3))))){const data=await readFile(join(here,"index.html"));res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});return res.end(data);}
   if(req.method==="POST"&&path==="/api/v1/links"){
    const size=Number(req.headers["content-length"]);
    if(origin!=="https://snpv.re"||req.headers["content-type"]!=="application/json"||req.headers["transfer-encoding"]||!Number.isSafeInteger(size)||size<1||size>4096)return json(res,400,{error:"Invalid link request"});
    let chunks=[],length=0;
    for await(const chunk of req){length+=chunk.length;if(length>size)return json(res,400,{error:"Invalid link request"});chunks.push(chunk);}
    if(!req.complete||length!==size)return json(res,400,{error:"Invalid link request"});
    let data;try{data=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{return json(res,400,{error:"Invalid link request"});}
    if(!data||typeof data!=="object"||Array.isArray(data)||!Object.hasOwn(data,"url")||Object.keys(data).some(k=>k!=="url"&&k!=="ttl")||!validDestination(data.url))return json(res,400,{error:"Enter a public HTTP or HTTPS URL"});
    const ttl=Object.hasOwn(data,"ttl")?data.ttl:86400;
    if(!shortTTLs.has(ttl))return json(res,400,{error:"Invalid link expiry"});
    if(!await admitClient(req.socket.remoteAddress)){res.setHeader("Retry-After","3600");return json(res,429,{error:"Try again later"});}
    if(!await reserve(4096))return json(res,507,{error:"Link storage unavailable"});
    try{
     const id=randomBytes(16).toString("base64url"),revocation=randomBytes(32).toString("base64url");
     const expiresAt=now()+ttl*1000,revoke=hash(revocation);
     const record={url:data.url,expiresAt,revoke,mac:shortMAC(key,hash(id),data.url,expiresAt,revoke)};
     await writeFile(join(root,"short-"+hash(id)),JSON.stringify(record),{flag:"wx",mode:0o600,flush:true});
     await syncDirectory(root);
     return json(res,201,{url:"https://snpv.re/l/"+id,expiresAt,revocation});
    }finally{reserved-=8192;}
   }
   const shortMatch=/^\/api\/v1\/links\/([A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{43})$/.exec(path);
   if(shortMatch){
    const id=shortMatch[1],record=await shortRecord(root,key,id);
    if(req.method==="GET"&&record.expiresAt>now())return json(res,200,{destination:record.url,expiresAt:record.expiresAt});
    if(req.method==="DELETE"){
     const auth=req.headers.authorization;
     if(!auth?.startsWith("Bearer ")||!tokenRE.test(auth.slice(7))||!timingSafeEqual(Buffer.from(hash(auth.slice(7)),"hex"),Buffer.from(record.revoke,"hex")))return unavailable(res);
     await rm(join(root,"short-"+hash(id)));await syncDirectory(root);res.writeHead(204);return res.end();
    }
    return unavailable(res);
   }
   if(req.method==="POST"&&path==="/api/v1/shares/grant"){
    if(!legacyUploads)return json(res,410,{error:"Use direct transfer without server storage"});
    if(!origins.has(origin)||req.headers["transfer-encoding"]||Number(req.headers["content-length"]||0)!==0)return json(res,400,{error:"Invalid grant request"});
    if(!await admitClient(req.socket.remoteAddress)){res.setHeader("Retry-After","3600");return json(res,429,{error:"Try again later"});}
    return json(res,201,{grant:createGrant(key,now()+3600000)});
   }
   if(req.method==="POST"&&path==="/api/v1/shares/recover"){
    const grant=req.headers.authorization?.startsWith("Bearer ")?req.headers.authorization.slice(7):"";
    if(!grantValid(key,grant,now()))return json(res,401,{error:"Valid upload code required"});
    if(req.headers["transfer-encoding"]||Number(req.headers["content-length"]||0)!==0)return json(res,400,{error:"Unexpected body"});
    const {token,revocation}=grantCapabilities(key,grant);
    const dir=join(root,hash(token));
    const meta=await verifiedMetadata(dir,key);
    if(meta.expiresAt<=now()||meta.grant!==hash(grant)||!timingSafeEqual(Buffer.from(hash(revocation),"hex"),Buffer.from(meta.revoke,"hex")))return unavailable(res);
    const media=await lstat(join(dir,"media"));
    if(!media.isFile()||media.isSymbolicLink()||media.nlink!==1||media.size!==meta.size)return unavailable(res);
    return json(res,200,{url:"https://snpv.re/"+token,expiresAt:meta.expiresAt,revocation});
   }
   const resumeMatch=/^\/api\/v1\/shares\/resume\/(begin|status|chunk|finish|abort)$/.exec(path);
   if(resumeMatch){
    if(req.method!=="POST")return json(res,405,{error:"Invalid method"});
    if(!legacyUploads&&!["status","abort"].includes(resumeMatch[1]))return json(res,410,{error:"Use direct transfer without server storage"});
    const grant=req.headers.authorization?.startsWith("Bearer ")?req.headers.authorization.slice(7):"";
    if(!grantValid(key,grant,now()))return json(res,401,{error:"Valid upload code required"});
    const id=hash(grant);
    if(activeGrants.has(id)||uploads>=2)return json(res,503,{error:"Try again"});
    activeGrants.add(id);uploads++;
    try{return await handleResume({req,res,action:resumeMatch[1],root,used,key,grant,now,grantValid,grantCapabilities,mime,reserve,release,json});}
    finally{activeGrants.delete(id);uploads--;}
   }
   if(req.method==="POST"&&path==="/api/v1/shares"){
    if(!legacyUploads)return json(res,410,{error:"Use direct transfer without server storage"});
    const grant=req.headers.authorization?.startsWith("Bearer ")?req.headers.authorization.slice(7):"";
    if(!grantValid(key,grant,now()))return json(res,401,{error:"Valid upload code required"});
    const type=req.headers["content-type"],size=Number(req.headers["content-length"]),ttl=Number(req.headers["x-share-ttl"]);
    if(!Object.hasOwn(mime,type)||!ttlSet.has(ttl)||!Number.isSafeInteger(size)||size<1||size>directLimit)return json(res,400,{error:"Invalid type, size or expiry"});
    const id=hash(grant);
    if(activeGrants.has(id)||uploads>=2)return json(res,503,{error:"Try again"});
    activeGrants.add(id);uploads++;let pending,admitted=false;
    try{
     if(await present(join(used,id))||await present(join(root,"resume-"+id))||await present(join(root,hash(grantCapabilities(key,grant).token))))return json(res,409,{error:"Upload code already used"});
     if(!await reserve(size))return json(res,507,{error:"Share storage unavailable"});
     admitted=true;
     pending=await mkdtemp(join(root,"pending-"));
     const sha256=await stageUpload(req,join(pending,"media"),size,type);
     if(!sha256){
      await rm(pending,{recursive:true,force:true});pending=null;
      return json(res,415,{error:"Invalid media signature"});
     }
     if(res.destroyed)return;
     if(!grantValid(key,grant,now())){
      await rm(pending,{recursive:true,force:true});pending=null;
      return json(res,401,{error:"Upload code expired"});
     }
     try{await mkdir(join(used,hash(grant)),{mode:0o700});await syncDirectory(used);}
     catch(e){
      if(e.code!=="EEXIST")throw e;
      await rm(pending,{recursive:true,force:true});pending=null;
      return json(res,409,{error:"Upload code already used"});
     }
     const {token,revocation}=grantCapabilities(key,grant),expiresAt=now()+ttl*1000;
     await writeFile(join(pending,"meta.json"),JSON.stringify(signShareMetadata(key,hash(token),{type,size,expiresAt,sha256,grant:hash(grant),revoke:hash(revocation)})),{flag:"wx",mode:0o600,flush:true});
     await syncDirectory(pending);
     await rename(pending,join(root,hash(token)));pending=null;await syncDirectory(root);
     return json(res,201,{url:"https://snpv.re/"+token,expiresAt,revocation});
    }finally{
     try{if(pending)await rm(pending,{recursive:true,force:true});}
     finally{if(admitted)release(size);activeGrants.delete(id);uploads--;}
    }
   }
   const match=/^\/api\/v1\/shares\/([A-Za-z0-9_-]{43})(\/(?:media|download))?$/.exec(path);
   if(!match)return unavailable(res);
   const [,token,media]=match,dir=join(root,hash(token));
   const meta=await verifiedMetadata(dir,key);
   if(req.method==="DELETE"&&!media){
    const secret=req.headers.authorization?.slice(7)||"";
    if(!req.headers.authorization?.startsWith("Bearer ")||!tokenRE.test(secret)||typeof meta.revoke!=="string"||! /^[0-9a-f]{64}$/.test(meta.revoke)||!timingSafeEqual(Buffer.from(hash(secret),"hex"),Buffer.from(meta.revoke,"hex")))return unavailable(res);
    await retireShare(root,dir,meta);res.writeHead(204);return res.end();
   }
   if(req.method!=="GET"||!Object.hasOwn(mime,meta.type)||!Number.isSafeInteger(meta.size)||meta.size<1||meta.size>limit||!Number.isSafeInteger(meta.expiresAt)||meta.expiresAt<=now())return unavailable(res);
   if(!media)return json(res,200,{type:meta.type,size:meta.size,expiresAt:meta.expiresAt,...(typeof meta.sha256==="string"&&shareDirRE.test(meta.sha256)?{sha256:meta.sha256}:{})});
   if(reads>=16)return json(res,503,{error:"Try again"});
   reads++;let fd,spool,spoolPath,held=0,admitted=false;
   try{
    const path=join(dir,"media");
    const before=await lstat(path);
    if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1)return unavailable(res);
    fd=await open(path,fsConstants.O_RDONLY|(fsConstants.O_NOFOLLOW||0)|(fsConstants.O_NONBLOCK||0));
    const info=await fd.stat();
    if(!info.isFile()||info.nlink!==1||info.dev!==before.dev||info.ino!==before.ino||info.size!==meta.size||meta.expiresAt<=now())return unavailable(res);
    const r=range(req.headers.range,meta.size);
    if(!r){res.writeHead(416,{"Content-Range":"bytes */"+meta.size});return res.end();}
    const [start,end]=r,partial=Boolean(req.headers.range);
    // Verify the complete source before sending any media headers or bytes.
    // Stage only the requested range in an exclusive private file instead
    // of allocating a buffer proportional to the requested media size.
    const length=end-start+1;
    if(spoolBytes+length>downloadSpoolBudget)return json(res,503,{error:"Try again"});
    held=length;spoolBytes+=held;
    if(!await reserve(length))return json(res,507,{error:"Download storage unavailable"});
    admitted=true;
    const candidate=join(root,"download-"+randomBytes(16).toString("hex"));
    spool=await open(candidate,"wx+",0o600);spoolPath=candidate;
    if(process.platform!=="win32"){
     // The open handle owns the anonymous temporary file. Process exit
     // closes it automatically; no named plaintext copy survives on POSIX.
     await rm(spoolPath);spoolPath=undefined;
    }
    const digest=createHash("sha256"),block=Buffer.alloc(downloadBlock);
    let pos=0,selectedLength=0;
    while(pos<meta.size){
     if(res.destroyed)return;
     const {bytesRead}=await fd.read(block,0,Math.min(block.length,meta.size-pos),pos);
     if(!bytesRead)return unavailable(res);
     digest.update(block.subarray(0,bytesRead));
     const from=Math.max(start,pos),to=Math.min(end+1,pos+bytesRead);
     if(from<to){
      let written=0;
      while(written<to-from){
       const result=await spool.write(block,from-pos+written,to-from-written,selectedLength+written);
       if(!result.bytesWritten)throw Error("Short download staging write");
       written+=result.bytesWritten;
      }
      selectedLength+=to-from;
     }
     pos+=bytesRead;
    }
    const after=await fd.stat(),staged=await spool.stat();
    if(selectedLength!==length||staged.size!==length||after.size!==info.size||after.nlink!==1||after.mtimeMs!==info.mtimeMs||after.ctimeMs!==info.ctimeMs||digest.digest("hex")!==meta.sha256||meta.expiresAt<=now())return unavailable(res);
    await fd.close();fd=undefined;
    if(res.destroyed)return;
    res.writeHead(partial?206:200,{"Content-Type":meta.type,"Content-Length":length,"Content-Disposition":(media==="/download"?"attachment":"inline")+"; filename=Snapvere."+extensions[meta.type],"Accept-Ranges":"bytes",...(partial?{"Content-Range":"bytes "+start+"-"+end+"/"+meta.size}:{})});
    res.setTimeout(30000,()=>res.destroy());
    await pipeline(spool.createReadStream({start:0,end:length-1,highWaterMark:downloadBlock,autoClose:false}),res);
   }finally{
    try{if(fd)await fd.close();}
    finally{
     try{if(spool)await spool.close();}
     finally{
      try{if(spoolPath)await rm(spoolPath);}
      finally{if(admitted)release(held);spoolBytes-=held;reads--;}
     }
    }
   }
  }catch(e){if(res.headersSent)res.destroy();else json(res,e.code==="ENOENT"?404:500,{error:"Request unavailable"});}
 });server.on("close",()=>clearInterval(signalCleanup));server.maxConnections=128;return server;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const key=process.env.SNAPVERE_SHARE_KEY;
 if(!key||Buffer.byteLength(key)<32)throw Error("Strong signing secret required");
 if(process.argv[2]==="grant"){process.stdout.write(createGrant(key,Date.now()+3600000)+"\n");}
 else if(process.argv[2]==="purge-expired"){
  const now=Date.now(),storage=process.env.SNAPVERE_SHARE_STORAGE;
  const shares=await purgeExpired(storage,now,key),auxiliary=await purgeExpiredAuxiliary(storage,key,now);
  process.stdout.write(JSON.stringify({shares,...auxiliary})+"\n");
 }
 else if(!process.argv[2]){const server=await createShareServer({storage:process.env.SNAPVERE_SHARE_STORAGE,key,quotaBytes:Number(process.env.SNAPVERE_SHARE_QUOTA_BYTES||defaultQuota)});server.listen(Number(process.env.PORT||8080),"127.0.0.1");}
 else throw Error("Unknown command");
}
