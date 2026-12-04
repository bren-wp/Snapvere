// Snapvere by Brendigo
import {retryCloudOperation} from "./cloudRetry.ts";
const ENDPOINT = "https://snpv.re/cloud/api.php";
export const CLOUD_MAX = 2 * 1024 ** 3;
const BLOCK = 262144;
type Source = {name:string; size:number; sha256:string; read:(offset:number)=>Promise<ArrayBuffer>};
type Status = {id:string; offset:number; complete:boolean; sha256:string};
type Transport = typeof fetch;

class CloudRetryableError extends Error {}
async function statusResponse(response:Response, source:Source, signal:AbortSignal, timeout:AbortSignal):Promise<Status> {
  if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("application/json")) {
    await response.body?.cancel().catch(()=>{});
    if([408,429,500,502,503,504].includes(response.status))throw new CloudRetryableError("Cloud temporarily unavailable");
    throw new Error("Cloud request failed");
  }
  const reader=response.body.getReader(), buffer=new Uint8Array(4096);
  let length=0;
  try {
    for (;;) {
      signal.throwIfAborted();
      let part:ReadableStreamReadResult<Uint8Array>;
      try {
        part=await reader.read();
      } catch(error) {
        signal.throwIfAborted();
        if(error instanceof TypeError||timeout.aborted)throw new CloudRetryableError("Cloud response interrupted");
        throw error;
      }
      signal.throwIfAborted();
      if(timeout.aborted)throw new CloudRetryableError("Cloud response timed out");
      if(part.done)break;
      if(part.value.byteLength>buffer.length-length){await reader.cancel();throw new Error("Cloud response too large");}
      buffer.set(part.value,length);length+=part.value.byteLength;
    }
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
  const value=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,length))) as Status;
  if (!value || !/^[0-9a-f]{32}$/.test(value.id) || value.sha256!==source.sha256
      || !Number.isSafeInteger(value.offset) || value.offset<0 || value.offset>source.size
      || typeof value.complete!=="boolean" || (value.complete && value.offset!==source.size)) throw new Error("Invalid Cloud status");
  return value;
}

export function resumeCloudCapture(token:string,source:Source,signal:AbortSignal,onProgress:(offset:number)=>void,transport:Transport=fetch,wait?: (ms:number,signal:AbortSignal)=>Promise<void>){
  return retryCloudOperation(()=>syncCloudCapture(token,source,signal,onProgress,transport),error=>error instanceof CloudRetryableError,signal,wait);
}
export async function syncCloudCapture(token:string,source:Source,signal:AbortSignal,onProgress:(offset:number)=>void,transport:Transport=fetch) {
  if(!/^[0-9a-f]{64}$/.test(token)||! /^[0-9a-f]{64}$/.test(source.sha256)
    ||!Number.isSafeInteger(source.size)||source.size<1||source.size>CLOUD_MAX) throw new Error("Invalid Cloud source");
  async function request(action:string, method:string, body?:BodyInit, id?:string, offset?:number){
    signal.throwIfAborted();
    const headers:Record<string,string>={Authorization:"Bearer "+token};
    if(typeof body==="string")headers["Content-Type"]="application/json";
    if(offset!==undefined)headers["X-Sync-Offset"]=String(offset);
    const timeout=AbortSignal.timeout(60000);
    let response:Response;
    try{
      response=await transport(ENDPOINT+"?action="+action+(id?"&id="+id:""),{
        method,body,headers,credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",
        signal:AbortSignal.any([signal,timeout])
      });
    }catch(error){
      signal.throwIfAborted();
      if(error instanceof TypeError||timeout.aborted)throw new CloudRetryableError("Cloud connection interrupted");
      throw error;
    }
    const status=await statusResponse(response,source,signal,timeout);
    signal.throwIfAborted();
    return status;
  }
  let state=await request("sync_begin","POST",JSON.stringify({name:source.name,size:source.size,sha256:source.sha256}));
  const id=state.id;
  onProgress(state.offset);
  while(!state.complete&&state.offset<source.size){
    const base=Math.floor(state.offset/BLOCK)*BLOCK;
    const bytes=await source.read(base);
    signal.throwIfAborted();
    if(bytes.byteLength!==Math.min(BLOCK,source.size-base))throw new Error("Native source changed");
    const chunk=bytes.slice(state.offset-base);
    const expected=state.offset+chunk.byteLength;
    const next=await request("sync_chunk","PUT",chunk,id,state.offset);
    if(next.id!==id||next.offset!==expected)throw new Error("Cloud offset changed");
    state=next;onProgress(state.offset);
  }
  if(!state.complete)state=await request("sync_finish","POST",undefined,id);
  if(!state.complete||state.id!==id||state.offset!==source.size)throw new Error("Cloud completion not confirmed");
  return state.id;
}

export type CloudMedia = {id:string;name:string;size:number;sha256:string;format:string};
const mediaFormats:Record<string,string> = {"image/png":"png","image/jpeg":"jpg","image/webp":"webp","image/gif":"gif","video/mp4":"mp4"};
function cloudRequest(token:string,action:string,signal:AbortSignal,id?:string,transport:Transport=fetch) {
  signal.throwIfAborted();
  if(!/^[0-9a-f]{64}$/.test(token)|| (id!==undefined&&!/^[0-9a-f]{32}$/.test(id)))throw new Error("Invalid Cloud access");
  return transport(ENDPOINT+"?action="+action+(id?"&id="+id:""),{
    method:"GET",headers:{Authorization:"Bearer "+token},credentials:"omit",redirect:"error",cache:"no-store",
    referrerPolicy:"no-referrer",signal
  });
}
export async function listCloudMedia(token:string,signal:AbortSignal,transport:Transport=fetch):Promise<CloudMedia[]> {
  const response=await cloudRequest(token,"list",signal,undefined,transport);
  if(!response.ok||!response.body||!response.headers.get("content-type")?.startsWith("application/json")){
    await response.body?.cancel();throw new Error("Cloud catalog unavailable");
  }
  const reader=response.body.getReader(),buffer=new Uint8Array(2*1024*1024);
  let length=0;
  try{
    for(;;){const part=await reader.read();if(part.done)break;if(part.value.byteLength>buffer.length-length)throw new Error("Cloud catalog too large");buffer.set(part.value,length);length+=part.value.byteLength;}
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  signal.throwIfAborted();
  const data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,length)));
  if(!Array.isArray(data.files)||data.files.length>1000)throw new Error("Invalid Cloud catalog");
  const ids=new Set<string>();
  return data.files.map((file:Record<string,unknown>)=>{
    const {id,name,size,sha256,mime}=file;
    if(typeof id!=="string"||!/^[0-9a-f]{32}$/.test(id)||ids.has(id)||typeof name!=="string"||name.length<1||name.length>240
      ||typeof size!=="number"||!Number.isSafeInteger(size)||size<1||size>CLOUD_MAX||typeof sha256!=="string"||!/^[0-9a-f]{64}$/.test(sha256)
      ||typeof mime!=="string"||!Object.prototype.hasOwnProperty.call(mediaFormats,mime))throw new Error("Invalid Cloud media");
    ids.add(id);return {id,name,size,sha256,format:mediaFormats[mime]};
  });
}
export async function downloadCloudMedia(token:string,file:CloudMedia,signal:AbortSignal,write:(offset:number,block:Uint8Array)=>Promise<void>,onProgress:(offset:number)=>void,transport:Transport=fetch) {
  const response=await cloudRequest(token,"download",signal,file.id,transport);
  if(!response.ok||!response.body||response.headers.get("content-length")!==String(file.size)){
    await response.body?.cancel();throw new Error("Invalid Cloud download");
  }
  const reader=response.body.getReader();
  let offset=0;
  try{
    for(;;){
      signal.throwIfAborted();const part=await reader.read();if(part.done)break;
      if(part.value.byteLength>file.size-offset)throw new Error("Oversized Cloud download");
      for(let start=0;start<part.value.byteLength;start+=65536){
        signal.throwIfAborted();const block=part.value.subarray(start,start+65536);
        await write(offset,block);signal.throwIfAborted();offset+=block.byteLength;onProgress(offset);
      }
    }
    signal.throwIfAborted();
    if(offset!==file.size)throw new Error("Incomplete Cloud download");
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
