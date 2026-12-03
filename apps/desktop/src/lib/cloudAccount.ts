// Snapvere by Brendigo
const ENDPOINT="https://snpv.re/cloud/api.php";
export const validCloudSecret=(value:string)=>/^[a-f0-9]{64}$/.test(value);
export const validCloudAccount=(value:string)=>/^[a-f0-9]{32}$/.test(value);
export function newCloudSecret(){
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,"0")).join("");
}
type Action="activate"|"identity_login"|"device_login"|"session_logout"|"password_reset_request"|"password_reset_finish"|"registration_start"|"registration_finish"|"identity_enroll"|"identity_verify"|"recovery_setup";
type Payload=Record<string,string>;
export async function cloudAccountChange(action:Action,token:string,payload:Payload,signal:AbortSignal,transport:typeof fetch=fetch){
  const publicLogin=action==="identity_login"||action==="device_login"||action==="password_reset_request"||action==="password_reset_finish"||action==="registration_start"||action==="registration_finish";
  if(!["activate","identity_login","device_login","session_logout","password_reset_request","password_reset_finish","registration_start","registration_finish","identity_enroll","identity_verify","recovery_setup"].includes(action)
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
  const expected=action==="identity_enroll"||action==="password_reset_request"||action==="registration_start"?"sent":action==="identity_verify"?"verified":"updated";
  if(!result||result[expected]!==true)throw new Error("Account change not confirmed");
}

export async function cloudLinkChange(token:string,id:string,create:boolean,signal:AbortSignal,transport:typeof fetch=fetch):Promise<string|null>{
  if(!validCloudSecret(token)||!validCloudAccount(id))throw new Error("Invalid media authorization");
  signal.throwIfAborted();
  const response=await transport(ENDPOINT+"?action="+(create?"link_create":"link_revoke")+"&id="+id,{
    method:create?"POST":"DELETE",headers:{Authorization:"Bearer "+token},signal:AbortSignal.any([signal,AbortSignal.timeout(60000)]),credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer"});
  if(!response.ok||!response.body||!response.headers.get("content-type")?.startsWith("application/json")){
    await response.body?.cancel().catch(()=>{});throw new Error("Link operation failed");
  }
  const reader=response.body.getReader(),bytes=new Uint8Array(4096);
  let length=0;
  try{for(;;){const part=await reader.read();if(part.done)break;if(part.value.length>bytes.length-length)throw new Error("Link response too large");bytes.set(part.value,length);length+=part.value.length;}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const result=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,length)));
  if(!create){if(result?.revoked!==true)throw new Error("Revocation not confirmed");return null;}
  if(typeof result?.url!=="string"||!/^https:\/\/snpv\.re\/cloud\/shared\.php#[a-f0-9]{64}$/.test(result.url)
     ||!Number.isSafeInteger(result.expires)||result.expires<1)throw new Error("Invalid shared link");
  return result.url;
}

export async function cloudAccountStatus(token:string,signal:AbortSignal,transport:typeof fetch=fetch):Promise<{account:string;deviceSession:boolean}>{
  if(!validCloudSecret(token))throw new Error("Invalid account authorization");
  signal.throwIfAborted();
  const response=await transport(ENDPOINT+"?action=account",{method:"GET",headers:{Authorization:"Bearer "+token},
    signal:AbortSignal.any([signal,AbortSignal.timeout(60000)]),credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer"});
  if(!response.ok||!response.body||!response.headers.get("content-type")?.startsWith("application/json")){
    await response.body?.cancel().catch(()=>{});throw new Error("Account unavailable");
  }
  const reader=response.body.getReader(),buffer=new Uint8Array(4096);
  let length=0;
  try{for(;;){signal.throwIfAborted();const part=await reader.read();if(part.done)break;if(part.value.length>buffer.length-length)throw new Error("Account response too large");buffer.set(part.value,length);length+=part.value.length;}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const result=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,length)));
  if(typeof result?.account!=="string"||!validCloudAccount(result.account))throw new Error("Invalid account identity");
  if(typeof result.deviceSession!=="boolean")throw new Error("Invalid account session type");
  signal.throwIfAborted();
  return {account:result.account,deviceSession:result.deviceSession};
}
export async function cloudAccountId(token:string,signal:AbortSignal,transport:typeof fetch=fetch):Promise<string>{
  return (await cloudAccountStatus(token,signal,transport)).account;
}

// Optional second factor for every currently shipped desktop locale.
export const mfaPrompt={en:"Authenticator or one-time recovery code (if enabled)",hr:"Autentifikacijski ili jednokratni kod za oporavak (ako je omogućen)",de:"Authenticator- oder einmaliger Wiederherstellungscode (falls aktiviert)",es:"Código de autenticador o recuperación de un solo uso (si está activado)",fr:"Code d’authentification ou de récupération à usage unique (si activé)",it:"Codice autenticatore o recupero monouso (se attivo)",pt:"Código do autenticador ou recuperação de uso único (se ativado)",nl:"Authenticator- of eenmalige herstelcode (indien ingeschakeld)",pl:"Kod uwierzytelniający lub jednorazowy kod odzyskiwania (jeśli włączony)",cs:"Kód autentizátoru nebo jednorázový kód obnovy (je-li zapnutý)",sk:"Kód autentifikátora alebo jednorazový obnovovací kód (ak je zapnutý)",sl:"Koda overjevalnika ali enkratna obnovitvena koda (če je omogočeno)"} as const;
