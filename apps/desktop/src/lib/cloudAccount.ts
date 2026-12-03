// Snapvere by Brendigo
const ENDPOINT="https://snpv.re/cloud/api.php";
export const validCloudSecret=(value:string)=>/^[a-f0-9]{64}$/.test(value);
export const validCloudAccount=(value:string)=>/^[a-f0-9]{32}$/.test(value);
export function newCloudSecret(){
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,"0")).join("");
}
type Action="activate"|"identity_login"|"identity_enroll"|"identity_verify"|"recovery_setup";
type Payload=Record<string,string>;
export async function cloudAccountChange(action:Action,token:string,payload:Payload,signal:AbortSignal,transport:typeof fetch=fetch){
  const publicLogin=action==="identity_login";
  if(!["activate","identity_login","identity_enroll","identity_verify","recovery_setup"].includes(action)
     ||(publicLogin?token!=="":!validCloudSecret(token)))throw new Error("Invalid account authorization");
  const body=JSON.stringify(payload);
  if(new TextEncoder().encode(body).length>2048)throw new Error("Invalid account request");
  const headers:Record<string,string>={"Content-Type":"application/json"};
  if(!publicLogin)headers.Authorization="Bearer "+token;
  signal.throwIfAborted();
  const response=await transport(ENDPOINT+"?action="+action,{method:"POST",headers,body,signal:AbortSignal.any([signal,AbortSignal.timeout(60000)]),credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer"});
  if(!response.ok||!response.body||!response.headers.get("content-type")?.startsWith("application/json")){
    await response.body?.cancel().catch(()=>{});throw new Error("Account operation failed");
  }
  const reader=response.body.getReader(),buffer=new Uint8Array(4096);
  let length=0;
  try{
    for(;;){signal.throwIfAborted();const part=await reader.read();if(part.done)break;
      if(part.value.length>buffer.length-length)throw new Error("Account response too large");
      buffer.set(part.value,length);length+=part.value.length;}
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const result=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,length)));
  const expected=action==="identity_enroll"?"sent":action==="identity_verify"?"verified":"updated";
  if(!result||result[expected]!==true)throw new Error("Account change not confirmed");
}
