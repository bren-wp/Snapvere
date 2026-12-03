// Snapvere by Brendigo
// Offline recovery-catalog reference. Not an installed-app backup or updater.
// Trust the separately provisioned owner-private authority and master key.
// The caller supplies immutable snapshots; never enumerate live app data here.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, realpath, rmdir, statfs, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { STREAM_BLOCK, STREAM_MAX_FILE, encryptStream, decryptStream, hashStreamSource } from "./recovery_stream.mjs";

const MAX_FILE=16*1024*1024, MAX_TOTAL=64*1024*1024, MAX_FILES=64, MAX_GENERATIONS=1024;
const MANIFEST_LIMIT=128*1024;
const RECOVERY_HEADROOM=64n*1024n*1024n;

// Advisory preflight, not a reservation. ENOSPC remains a failed transaction.
export function requireRecoveryCapacity(available,required){
 if(typeof available!=="bigint"||typeof required!=="bigint"||required<0n||available<required+RECOVERY_HEADROOM)
  throw Error("Insufficient recovery disk space");
}
async function checkCapacity(path,required){
 const fs=await statfs(path,{bigint:true});
 requireRecoveryCapacity(fs.bavail*fs.bsize,required);
}
const hex64=/^[a-f0-9]{64}$/, idRE=/^[a-f0-9]{32}$/, nameRE=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const sha=data=>createHash("sha256").update(data).digest("hex");
const json=data=>Buffer.from(JSON.stringify(data));
const derive=(key,purpose)=>createHmac("sha256",key).update("Snapvere recovery catalog v1:"+purpose).digest();
const mac=(key,body)=>createHmac("sha256",derive(key,"anchor")).update(json(body)).digest("hex");
const equal=(a,b)=>typeof a==="string"&&typeof b==="string"&&hex64.test(a)&&hex64.test(b)&&timingSafeEqual(Buffer.from(a,"hex"),Buffer.from(b,"hex"));
function requireKey(key){
 if(!Buffer.isBuffer(key)||key.length!==32)throw Error("Independent 32-byte recovery key required");
}
async function privateDir(path){
 if(process.platform==="win32")throw Error("Reference catalog requires verified POSIX permissions");
 const root=resolve(path),actual=await realpath(root),info=await lstat(root);
 if(root!==actual||!info.isDirectory()||info.isSymbolicLink()||info.uid!==process.getuid()||(info.mode&0o777)!==0o700)throw Error("Expected canonical owner-private directory");
 return root;
}
async function roots(store,authority,key){
 requireKey(key);
 const a=await privateDir(store),b=await privateDir(authority);
 if(a===b||a.startsWith(b+sep)||b.startsWith(a+sep))throw Error("Authority must be outside recovery store");
 return [a,b];
}
async function syncDir(path){
 const fd=await open(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
 try{await fd.sync();}finally{await fd.close();}
}
async function readBounded(path,limit){
 const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const before=await fd.stat();
  if(!before.isFile()||before.nlink!==1||before.uid!==process.getuid()||(before.mode&0o777)!==0o600||before.size>limit)throw Error("Invalid recovery file");
  const buffer=Buffer.alloc(before.size+1);let length=0;
  while(length<buffer.length){
   const {bytesRead}=await fd.read(buffer,length,buffer.length-length,length);
   if(!bytesRead)break;
   length+=bytesRead;
  }
  const after=await fd.stat();
  if(length!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs||after.nlink!==1)throw Error("Changed recovery file");
  return buffer.subarray(0,length);
 }finally{await fd.close();}
}
const writeNew=(path,data)=>writeFile(path,data,{flag:"wx",mode:0o600,flush:true});
function encrypt(key,context,data){
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",derive(key,"encryption"),iv);
 cipher.setAAD(Buffer.from(context));
 const encrypted=Buffer.concat([cipher.update(data),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),encrypted]);
}
function decrypt(key,context,data){
 if(data.length<28)throw Error("Incomplete encrypted recovery file");
 const cipher=createDecipheriv("aes-256-gcm",derive(key,"encryption"),data.subarray(0,12));
 cipher.setAAD(Buffer.from(context));cipher.setAuthTag(data.subarray(12,28));
 return Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]);
}
const anchorName=seq=>String(seq).padStart(8,"0")+".anchor";
async function catalog(store,authority,key){
 const names=(await readdir(authority)).filter(name=>name!==".writer").sort();
 if(names.length>MAX_GENERATIONS)throw Error("Recovery generation limit exceeded");
 const entries=[];let previous="0".repeat(64);
 for(let i=0;i<names.length;i++){
  const sequence=i+1,name=anchorName(sequence);
  if(names[i]!==name)throw Error("Missing or unknown independent anchor");
  const raw=await readBounded(join(authority,name),4096),anchor=JSON.parse(raw);
  const body=anchor?.body;
  if(!body||body.schema!=="snapvere-recovery-anchor-v1"||body.sequence!==sequence||!idRE.test(body.id)||!hex64.test(body.manifest)||body.previous!==previous||!equal(anchor.mac,mac(key,body)))throw Error("Invalid recovery anchor");
  if(!raw.equals(json({body,mac:anchor.mac})))throw Error("Noncanonical recovery anchor");
  if(entries.some(entry=>entry.id===body.id))throw Error("Repeated recovery generation");
  entries.push(body);previous=sha(raw);
 }
 // Any orphan or missing generation requires explicit operator reconciliation.
 // Do not infer a new empty catalog when only the authority was lost.
 const found=(await readdir(store)).sort();
 const expected=entries.map(entry=>entry.id).sort();
 if(found.length!==expected.length||found.some((value,i)=>value!==expected[i]))throw Error("Recovery store and authority disagree; preserve all generations");
 for(const id of expected)await privateDir(join(store,id));
 return {entries,previous};
}
function inputFiles(files){
 if(!Array.isArray(files)||files.length<1||files.length>MAX_FILES)throw Error("Invalid recovery file count");
 let total=0;const names=new Set();
 return files.map(({name,data})=>{
  if(typeof name!=="string"||!nameRE.test(name)||name.endsWith(".")||names.has(name.toLowerCase())||!Buffer.isBuffer(data)||data.length>MAX_FILE)throw Error("Invalid recovery entry");
  names.add(name.toLowerCase());total+=data.length;
  if(total>MAX_TOTAL)throw Error("Recovery generation size exceeded");
  return {name,data:Buffer.from(data)};
 });
}
async function loadGeneration(store,key,anchor){
 const folder=await privateDir(join(store,anchor.id));
 const raw=await readBounded(join(folder,"manifest.enc"),MANIFEST_LIMIT);
 if(!equal(sha(raw),anchor.manifest))throw Error("Recovery manifest hash mismatch");
 const manifest=JSON.parse(decrypt(key,anchor.id+":manifest",raw));
 if(!manifest||manifest.schema!=="snapvere-recovery-manifest-v1"||manifest.id!==anchor.id||manifest.sequence!==anchor.sequence||!Array.isArray(manifest.files)||manifest.files.length<1||manifest.files.length>MAX_FILES)throw Error("Invalid recovery manifest");
 const files=[];let total=0;const names=new Set(),expected=["manifest.enc"];
 for(let i=0;i<manifest.files.length;i++){
  const entry=manifest.files[i],blob=String(i).padStart(3,"0")+".enc";
  if(!entry||typeof entry.name!=="string"||!nameRE.test(entry.name)||entry.name.endsWith(".")||names.has(entry.name.toLowerCase())||entry.blob!==blob||!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>MAX_FILE||!hex64.test(entry.sha256)||!hex64.test(entry.cipherSha256))throw Error("Invalid recovery manifest entry");
  names.add(entry.name.toLowerCase());total+=entry.size;
  if(total>MAX_TOTAL)throw Error("Recovery generation size exceeded");
  const encrypted=await readBounded(join(folder,blob),MAX_FILE+28);
  if(!equal(sha(encrypted),entry.cipherSha256))throw Error("Encrypted recovery blob hash mismatch");
  const data=decrypt(key,anchor.id+":"+blob,encrypted);
  if(data.length!==entry.size||!equal(sha(data),entry.sha256))throw Error("Recovery content mismatch");
  files.push({name:entry.name,data});expected.push(blob);
 }
 const actual=(await readdir(folder)).sort();expected.sort();
 if(actual.length!==expected.length||actual.some((value,i)=>value!==expected[i]))throw Error("Unexpected recovery generation content");
 return files;
}
export async function listGenerations({store,authority,key}){
 const [a,b]=await roots(store,authority,key);
 const {entries}=await catalog(a,b,key);
 return entries.map(({id,sequence})=>({id,sequence}));
}
export async function createGeneration({store,authority,key,files}){
 const snapshot=inputFiles(files);
 const [a,b]=await roots(store,authority,key),lock=join(b,".writer");
 await mkdir(lock,{mode:0o700}); // crash leaves a lock requiring operator review
 try{
  const {entries,previous}=await catalog(a,b,key);
  const sequence=entries.length+1;
  if(sequence>MAX_GENERATIONS)throw Error("Recovery generation limit exceeded");
  await checkCapacity(a,BigInt(snapshot.reduce((sum,file)=>sum+file.data.length+28,MANIFEST_LIMIT+4096)));
  await checkCapacity(b,4096n);
  const id=randomBytes(16).toString("hex"),folder=join(a,id);
  await mkdir(folder,{mode:0o700});await syncDir(a);
  const manifest={schema:"snapvere-recovery-manifest-v1",id,sequence,files:[]};
  for(let i=0;i<snapshot.length;i++){
   const {name,data}=snapshot[i],blob=String(i).padStart(3,"0")+".enc";
   const encrypted=encrypt(key,id+":"+blob,data);
   await writeNew(join(folder,blob),encrypted);
   manifest.files.push({name,blob,size:data.length,sha256:sha(data),cipherSha256:sha(encrypted)});
  }
  const encrypted=encrypt(key,id+":manifest",json(manifest));
  await writeNew(join(folder,"manifest.enc"),encrypted);await syncDir(folder);await syncDir(a);
  const body={schema:"snapvere-recovery-anchor-v1",sequence,id,manifest:sha(encrypted),previous};
  // Verify a fresh read of every encrypted member before publishing the anchor.
  await loadGeneration(a,key,body);
  await writeNew(join(b,anchorName(sequence)),json({body,mac:mac(key,body)}));
  await syncDir(b);
  return {id,sequence};
 }finally{await rmdir(lock);await syncDir(b);}
}
const STREAM_MAX_TOTAL=64*1024*1024*1024;
function overlaps(a,b){return a===b||a.startsWith(b+sep)||b.startsWith(a+sep);}
function validStreamName(name){return typeof name==="string"&&nameRE.test(name)&&!name.endsWith(".");}
async function streamingManifest(store,key,anchor){
 const folder=await privateDir(join(store,anchor.id));
 const raw=await readBounded(join(folder,"manifest.enc"),MANIFEST_LIMIT);
 if(!equal(sha(raw),anchor.manifest))throw Error("Recovery manifest hash mismatch");
 const manifest=JSON.parse(decrypt(key,anchor.id+":manifest",raw));
 if(manifest?.schema==="snapvere-recovery-manifest-v1")return null;
 const incremental=manifest?.schema==="snapvere-recovery-manifest-v3";
 if(!incremental&&manifest?.schema!=="snapvere-recovery-manifest-v2")throw Error("Unknown streaming recovery format");
 if(manifest.id!==anchor.id||manifest.sequence!==anchor.sequence||!Array.isArray(manifest.files)||manifest.files.length<1||manifest.files.length>MAX_FILES)throw Error("Invalid streaming manifest");
 let total=0;const names=new Set(),expected=["manifest.enc"];
 for(let i=0;i<manifest.files.length;i++){
  const entry=manifest.files[i],blob=String(i).padStart(3,"0")+".enc";
  if(!entry||!validStreamName(entry.name)||names.has(entry.name.toLowerCase())||entry.blob!==blob||!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>STREAM_MAX_FILE||!hex64.test(entry.sha256)||!hex64.test(entry.cipherSha256))throw Error("Invalid streaming manifest entry");
  names.add(entry.name.toLowerCase());total+=entry.size;
  if(entry.source!==undefined){
   const source=entry.source;
   if(!incremental||!source||typeof source!=="object"||Object.keys(source).length!==2
    ||typeof source.id!=="string"||!idRE.test(source.id)||source.id===anchor.id
    ||typeof source.blob!=="string"||!/^\d{3}\.enc$/.test(source.blob))throw Error("Invalid incremental recovery reference");
  }else expected.push(blob);
  if(total>STREAM_MAX_TOTAL)throw Error("Streaming generation too large");
 }
 const actual=(await readdir(folder)).sort();expected.sort();
 if(actual.length!==expected.length||actual.some((value,i)=>value!==expected[i]))throw Error("Unexpected recovery generation content");
 return {folder,manifest};
}
async function verifyStreamEntries(record,key,anchor,destination,selection,store,anchors=[]){
 const cache=new Map();
 for(const entry of record.manifest.files){
  if(selection&&!selection.has(entry.name))continue;
  let folder=record.folder,owner=anchor.id,blob=entry.blob;
  if(entry.source!==undefined){
   const origin=anchors.find(item=>item.id===entry.source.id&&item.sequence<anchor.sequence);
   if(!origin||store===undefined)throw Error("Missing independent incremental anchor");
   if(!cache.has(origin.id))cache.set(origin.id,await streamingManifest(store,key,origin));
   const source=cache.get(origin.id);
   const original=source?.manifest.files.find(item=>item.blob===entry.source.blob);
   // References are flat: never recurse through intermediate generations,
   // nor accept unanchored ciphertext or a mismatched plaintext identity.
   if(!original||original.source!==undefined||original.name!==entry.name||original.size!==entry.size
    ||original.sha256!==entry.sha256||original.cipherSha256!==entry.cipherSha256)throw Error("Incremental recovery identity mismatch");
   folder=source.folder;owner=origin.id;blob=original.blob;
  }
  await decryptStream({source:join(folder,blob),destination:destination===undefined?undefined:join(destination,entry.name),key,context:owner+":"+blob,size:entry.size,sha256:entry.sha256,cipherSha256:entry.cipherSha256});
 }
}
// Caller must supply already-consistent immutable snapshots in canonical
// owner-private directories. No active SQLite file is acquired here.
export async function createGenerationFromPaths({store,authority,key,files,incremental=false}){
 if(typeof incremental!=="boolean")throw Error("Invalid recovery generation mode");
 const [a,b]=await roots(store,authority,key);
 if(!Array.isArray(files)||files.length<1||files.length>MAX_FILES)throw Error("Invalid recovery file count");
 let total=0;const names=new Set(),snapshot=[];
 for(const entry of files){
  if(!entry||!validStreamName(entry.name)||names.has(entry.name.toLowerCase())||typeof entry.path!=="string")throw Error("Invalid streaming recovery entry");
  const path=resolve(entry.path);
  await privateDir(dirname(path));
  if(overlaps(path,a)||overlaps(path,b)||await realpath(path)!==path)throw Error("Unsafe snapshot path");
  const info=await lstat(path);
  if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1||info.size>STREAM_MAX_FILE)throw Error("Invalid snapshot file");
  total+=info.size;if(total>STREAM_MAX_TOTAL)throw Error("Streaming generation too large");
  names.add(entry.name.toLowerCase());snapshot.push({name:entry.name,path,size:info.size});
 }
 const lock=join(b,".writer");await mkdir(lock,{mode:0o700});
 try{
  const {entries,previous}=await catalog(a,b,key),sequence=entries.length+1;
  if(sequence>MAX_GENERATIONS)throw Error("Recovery generation limit exceeded");
  const prior=incremental?entries.at(-1):undefined;
  const previousRecord=prior?await streamingManifest(a,key,prior):null;
  if(previousRecord)await verifyStreamEntries(previousRecord,key,prior,undefined,undefined,a,entries);
  else if(prior)await loadGeneration(a,key,prior);
  // Only unchanged, same-named files in the latest verified generation
  // are reused. The prior manifest still owns every referenced encrypted blob.
  const plan=[];
  for(const file of snapshot){
   const old=previousRecord?.manifest.files.find(item=>item.name===file.name&&item.size===file.size);
   const digest=old?await hashStreamSource({source:file.path,size:file.size}):undefined;
   const reuse=old&&digest===old.sha256?old:undefined;
   plan.push({...file,digest,reuse});
  }
  const required=plan.reduce((sum,file)=>file.reuse?sum:sum+BigInt(file.size)+8n+16n*BigInt(Math.max(1,Math.ceil(file.size/STREAM_BLOCK))),BigInt(MANIFEST_LIMIT+4096));
  await checkCapacity(a,required);
  await checkCapacity(b,4096n);
  const id=randomBytes(16).toString("hex"),folder=join(a,id);
  await mkdir(folder,{mode:0o700});await syncDir(a);
  const manifest={schema:incremental?"snapvere-recovery-manifest-v3":"snapvere-recovery-manifest-v2",id,sequence,files:[]};
  for(let i=0;i<plan.length;i++){
   const {name,path,size,digest,reuse}=plan[i],blob=String(i).padStart(3,"0")+".enc";
   if(reuse){
    const source=reuse.source??{id:prior.id,blob:reuse.blob};
    manifest.files.push({name,blob,size,sha256:reuse.sha256,cipherSha256:reuse.cipherSha256,source});
   }else{
    const digests=await encryptStream({source:path,destination:join(folder,blob),key,context:id+":"+blob,size});
    if(digest!==undefined&&digests.sha256!==digest)throw Error("Snapshot changed after incremental planning");
    manifest.files.push({name,blob,size,...digests});
   }
  }
  const encrypted=encrypt(key,id+":manifest",json(manifest));
  await writeNew(join(folder,"manifest.enc"),encrypted);await syncDir(folder);await syncDir(a);
  const body={schema:"snapvere-recovery-anchor-v1",sequence,id,manifest:sha(encrypted),previous};
  const verified=await streamingManifest(a,key,body);
  await verifyStreamEntries(verified,key,body,undefined,undefined,a,entries);
  for(const file of plan){
   if(file.reuse&&await hashStreamSource({source:file.path,size:file.size})!==file.digest)throw Error("Reused snapshot changed before publication");
  }
  await writeNew(join(b,anchorName(sequence)),json({body,mac:mac(key,body)}));await syncDir(b);
  return {id,sequence};
 }finally{await rmdir(lock);await syncDir(b);}
}
export async function createIncrementalGeneration(options){
 return createGenerationFromPaths({...options,incremental:true});
}
async function verifiedGeneration(store,authority,key,id){
 const {entries}=await catalog(store,authority,key),anchor=entries.find(entry=>entry.id===id);
 if(!anchor)throw Error("Unknown recovery generation");
 const streamed=await streamingManifest(store,key,anchor);
 const files=streamed?null:await loadGeneration(store,key,anchor);
 if(streamed)await verifyStreamEntries(streamed,key,anchor,undefined,undefined,store,entries);
 const metadata=streamed?streamed.manifest.files.map(({name,size,sha256})=>({name,size,sha256}))
  :files.map(({name,data})=>({name,size:data.length,sha256:sha(data)}));
 return {anchor,streamed,files,metadata,entries};
}
export async function previewGeneration({store,authority,key,id}){
 const [a,b]=await roots(store,authority,key);
 const {anchor,metadata}=await verifiedGeneration(a,b,key,id);
 return {id:anchor.id,sequence:anchor.sequence,files:metadata,totalBytes:metadata.reduce((sum,file)=>sum+file.size,0)};
}
function selectEntries(metadata,names){
 if(names===undefined)return metadata;
 if(!Array.isArray(names)||names.length<1||names.length>MAX_FILES||new Set(names).size!==names.length
  ||names.some(name=>typeof name!=="string"||!metadata.some(file=>file.name===name)))
  throw Error("Invalid recovery selection");
 const wanted=new Set(names);
 return metadata.filter(file=>wanted.has(file.name));
}
async function verifyRestoredFile(output,entry){
 const fd=await open(join(output,entry.name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const before=await fd.stat({bigint:true}),digest=createHash("sha256"),buffer=Buffer.alloc(65536);
  if(!before.isFile()||before.nlink!==1n||before.uid!==BigInt(process.getuid())||(before.mode&0o777n)!==0o600n||before.size!==BigInt(entry.size))throw Error("Invalid restored file");
  let offset=0;
  while(offset<entry.size){
   const {bytesRead}=await fd.read(buffer,0,Math.min(buffer.length,entry.size-offset),offset);
   if(!bytesRead)throw Error("Truncated restored file");
   digest.update(buffer.subarray(0,bytesRead));offset+=bytesRead;
  }
  const after=await fd.stat({bigint:true});
  if(after.size!==before.size||after.nlink!==1n||after.mtimeNs!==before.mtimeNs||after.ctimeNs!==before.ctimeNs||!equal(digest.digest("hex"),entry.sha256))throw Error("Restored file mismatch");
 }finally{await fd.close();}
}
// Revalidate an earlier staging receipt against the independently anchored
// generation and exact output membership. No activation or overwrite.
export async function verifyRestoreReceipt({store,authority,key,id,destination,names}){
 const [a,b]=await roots(store,authority,key);
 const output=await privateDir(destination);
 if(overlaps(output,a)||overlaps(output,b))throw Error("Restore destination overlaps protected storage");
 const {anchor,metadata}=await verifiedGeneration(a,b,key,id);
 const selected=selectEntries(metadata,names);
 const receipt={schema:"snapvere-restore-receipt-v1",id,sequence:anchor.sequence,manifest:anchor.manifest,files:selected};
 const expected=json({...receipt,mac:createHmac("sha256",derive(key,"restore-receipt")).update(json(receipt)).digest("hex")});
 const raw=await readBounded(join(output,".restore-complete"),MANIFEST_LIMIT);
 if(!raw.equals(expected))throw Error("Invalid restore receipt");
 const entries=(await readdir(output)).sort(),wanted=[".restore-complete",...selected.map(file=>file.name)].sort();
 if(entries.length!==wanted.length||entries.some((name,i)=>name!==wanted[i]))throw Error("Unexpected restored directory content");
 for(const entry of selected)await verifyRestoredFile(output,entry);
 return {id,sequence:anchor.sequence,destination:output,files:selected};
}
export async function restoreGeneration({store,authority,key,id,destination,names}){
 const [a,b]=await roots(store,authority,key);
 // Authenticate all members, including those not selected, before plaintext.
 const {anchor,streamed,files,metadata,entries}=await verifiedGeneration(a,b,key,id);
 const selected=selectEntries(metadata,names),selection=new Set(selected.map(file=>file.name));
 const output=resolve(destination),parent=await privateDir(resolve(output,".."));
 if(output===a||output.startsWith(a+sep)||a.startsWith(output+sep)||output===b||output.startsWith(b+sep)||b.startsWith(output+sep))throw Error("Restore destination overlaps protected storage");
 await checkCapacity(parent,BigInt(selected.reduce((sum,file)=>sum+file.size,4096)));
 await mkdir(output,{mode:0o700});await syncDir(parent);
 if(streamed){
  await verifyStreamEntries(streamed,key,anchor,output,selection,a,entries);
  // Reopen selected output in bounded blocks before publication.
  for(const entry of selected)await verifyRestoredFile(output,entry);
 }else{
  for(const {name,data} of files)if(selection.has(name))await writeNew(join(output,name),data);
  for(const {name,data} of files){
   if(selection.has(name)&&!(await readBounded(join(output,name),MAX_FILE)).equals(data))throw Error("Restored file mismatch");
  }
 }
 await syncDir(output);
 const receipt={schema:"snapvere-restore-receipt-v1",id,sequence:anchor.sequence,manifest:anchor.manifest,files:selected};
 await writeNew(join(output,".restore-complete"),json({...receipt,mac:createHmac("sha256",derive(key,"restore-receipt")).update(json(receipt)).digest("hex")}));
 await syncDir(output);await syncDir(parent);
 return {id,sequence:anchor.sequence,destination:output};
}
