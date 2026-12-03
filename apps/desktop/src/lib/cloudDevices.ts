// Snapvere by Brendigo
const endpoint="https://snpv.re/cloud/api.php";
export type CloudDevice={id:string;created:number;expires:number;current:boolean};
const validId=(id:unknown):id is string=>typeof id==="string"&&/^[a-f0-9]{32}$/.test(id);
async function request(token:string,signal:AbortSignal,id:string|null,transport:typeof fetch){
 if(!/^[a-f0-9]{64}$/.test(token)||(id!==null&&!validId(id)))throw new Error("Invalid device authorization");
 signal.throwIfAborted();
 const response=await transport(endpoint+"?action="+(id===null?"session_list":"session_revoke&id="+id),{
   method:id===null?"GET":"DELETE",headers:{Authorization:"Bearer "+token},credentials:"omit",redirect:"error",cache:"no-store",
   referrerPolicy:"no-referrer",signal:AbortSignal.any([signal,AbortSignal.timeout(60000)])});
 if(!response.ok||!response.body||!response.headers.get("content-type")?.startsWith("application/json")){
   await response.body?.cancel().catch(()=>{});throw new Error("Device operation failed");
 }
 const reader=response.body.getReader(),buffer=new Uint8Array(4096);
 let offset=0;
 try{for(;;){signal.throwIfAborted();const part=await reader.read();if(part.done)break;if(part.value.length>buffer.length-offset)throw new Error("Device response too large");buffer.set(part.value,offset);offset+=part.value.length;}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 signal.throwIfAborted();
 return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,offset)));
}
export async function listCloudDevices(token:string,deviceSession:boolean,signal:AbortSignal,transport:typeof fetch=fetch):Promise<CloudDevice[]>{
 const result=await request(token,signal,null,transport);
 if(!Array.isArray(result?.sessions)||result.sessions.length>10)throw new Error("Invalid device list");
 const seen=new Set<string>();let current=0;
 const items:CloudDevice[]=result.sessions.map((item:CloudDevice)=>{
   if(!item||!validId(item.id)||seen.has(item.id)||!Number.isSafeInteger(item.created)||item.created<1
      ||!Number.isSafeInteger(item.expires)||item.expires!==item.created+2592000||item.expires>253402300799
      ||typeof item.current!=="boolean")throw new Error("Invalid device record");
   seen.add(item.id);if(item.current)current++;
   return {id:item.id,created:item.created,expires:item.expires,current:item.current};
 });
 if(current!==(deviceSession?1:0))throw new Error("Invalid current device");
 return items.sort((a,b)=>b.created-a.created||a.id.localeCompare(b.id));
}
export async function revokeCloudDevice(token:string,id:string,signal:AbortSignal,transport:typeof fetch=fetch){
 const result=await request(token,signal,id,transport);
 if(result?.updated!==true)throw new Error("Device revocation not confirmed");
}
