// Snapvere by Brendigo
const ENDPOINT = "https://snpv.re/cloud/api.php";
export const CLOUD_MAX = 2 * 1024 ** 3;
const BLOCK = 262144;
type Source = {name:string; size:number; sha256:string; read:(offset:number)=>Promise<ArrayBuffer>};
type Status = {id:string; offset:number; complete:boolean; sha256:string};
type Transport = typeof fetch;

async function statusResponse(response:Response, source:Source):Promise<Status> {
  if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("application/json")) {
    await response.body?.cancel().catch(()=>{});
    throw new Error("Cloud request failed");
  }
  const reader=response.body.getReader(), buffer=new Uint8Array(4096);
  let length=0;
  try {
    for (;;) {
      const part=await reader.read();
      if(part.done)break;
      if(part.value.byteLength>buffer.length-length){await reader.cancel();throw new Error("Cloud response too large");}
      buffer.set(part.value,length);length+=part.value.byteLength;
    }
  } finally {reader.releaseLock();}
  const value=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,length))) as Status;
  if (!value || !/^[0-9a-f]{32}$/.test(value.id) || value.sha256!==source.sha256
      || !Number.isSafeInteger(value.offset) || value.offset<0 || value.offset>source.size
      || typeof value.complete!=="boolean" || (value.complete && value.offset!==source.size)) throw new Error("Invalid Cloud status");
  return value;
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
    const response=await transport(ENDPOINT+"?action="+action+(id?"&id="+id:""),{
      method,body,headers,credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",
      signal:AbortSignal.any([signal,timeout])
    });
    return statusResponse(response,source);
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
