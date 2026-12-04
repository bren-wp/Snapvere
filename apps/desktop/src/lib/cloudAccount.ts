// Snapvere by Brendigo
const ENDPOINT="https://snpv.re/cloud/api.php";
export const validCloudSecret=(value:string)=>/^[a-f0-9]{64}$/.test(value);
export const validCloudAccount=(value:string)=>/^[a-f0-9]{32}$/.test(value);
export function newCloudSecret(){
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,"0")).join("");
}
type Action="activate"|"identity_login"|"device_login"|"session_logout"|"password_reset_request"|"password_reset_finish"|"registration_start"|"registration_finish"|"identity_enroll"|"identity_verify"|"recovery_setup";
type Payload=Record<string,string|boolean>;
export type CloudSecurityAction="device_recovery_setup"|"device_mfa_begin"|"device_mfa_confirm"|"device_mfa_disable"|"device_mfa_regenerate"|"device_session_revoke";
export async function cloudAccountChange(action:Action,token:string,payload:Payload,signal:AbortSignal,transport:typeof fetch=fetch){
  const publicLogin=action==="identity_login"||action==="device_login"||action==="password_reset_request"||action==="password_reset_finish"||action==="registration_start"||action==="registration_finish";
  if(!["activate","identity_login","device_login","session_logout","password_reset_request","password_reset_finish","registration_start","registration_finish","identity_enroll","identity_verify","recovery_setup"].includes(action)
     ||(publicLogin?token!=="":!validCloudSecret(token)))throw new Error("Invalid account authorization");
  const result=await cloudAccountRequest(action,token,payload,signal,transport);
  const expected=action==="identity_enroll"||action==="password_reset_request"||action==="registration_start"?"sent":action==="identity_verify"?"verified":"updated";
  if(result[expected]!==true)throw new Error("Account change not confirmed");
}

async function cloudAccountRequest(action:Action|"email_device_login"|"email_device_mfa"|"registration_policy"|"email_registration_start"|"email_registration_finish"|"email_password_reset_request"|"email_password_reset_finish"|"email_password_reset_mfa"|"device_profile_update"|"device_email_change_start"|"device_email_change_finish"|"device_password_change"|CloudSecurityAction,token:string,payload:Payload,signal:AbortSignal,transport:typeof fetch){
  const body=JSON.stringify(payload);
  if(new TextEncoder().encode(body).length>2048)throw new Error("Invalid account request");
  const headers:Record<string,string>={"Content-Type":"application/json"};
  if(token)headers.Authorization="Bearer "+token;
  signal.throwIfAborted();
  const response=await transport(ENDPOINT+"?action="+action,{method:"POST",headers,body,signal:AbortSignal.any([signal,AbortSignal.timeout(60000)]),credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer"});
  if(!response.ok||!response.body||!response.headers.get("content-type")?.startsWith("application/json")){
    await response.body?.cancel().catch(()=>{});throw new Error("Account operation failed");
  }
  const reader=response.body.getReader(),buffer=new Uint8Array(action==="registration_policy"?98304:4096);
  let length=0;
  try{
    for(;;){signal.throwIfAborted();const part=await reader.read();if(part.done)break;
      if(part.value.length>buffer.length-length)throw new Error("Account response too large");
      buffer.set(part.value,length);length+=part.value.length;}
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const result=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,length)));
  signal.throwIfAborted();
  if(!result||typeof result!=="object"||Array.isArray(result))throw new Error("Invalid account response");
  return result as Record<string,unknown>;
}

export type CloudEmailLoginResult={kind:"signed-in"}|{kind:"mfa";challenge:string};
export const validMfaCode=(value:string)=>/^(?:[0-9]{6}|[a-f0-9]{32})$/.test(value);
export const validCloudPassword=(value:string)=>{
  const length=new TextEncoder().encode(value).length;
  return length>=12&&length<=72&&!value.includes("\0");
};
export async function cloudEmailLogin(email:string,password:string,token:string,signal:AbortSignal,transport:typeof fetch=fetch):Promise<CloudEmailLoginResult>{
  if(!email||email.length>254||!validCloudPassword(password)||!validCloudSecret(token))throw new Error("Invalid sign-in request");
  const result=await cloudAccountRequest("email_device_login","",{email,password,token},signal,transport);
  if(result.updated===true&&Object.keys(result).length===1)return {kind:"signed-in"};
  if(result.mfaRequired===true&&typeof result.challenge==="string"&&validCloudSecret(result.challenge)&&Object.keys(result).length===2)
    return {kind:"mfa",challenge:result.challenge};
  throw new Error("Invalid sign-in response");
}
export async function cloudEmailMfa(email:string,challenge:string,token:string,mfa:string,signal:AbortSignal,transport:typeof fetch=fetch){
  if(!email||email.length>254||!validCloudSecret(challenge)||!validCloudSecret(token)||!validMfaCode(mfa))
    throw new Error("Invalid authentication challenge");
  const result=await cloudAccountRequest("email_device_mfa","",{email,challenge,token,mfa},signal,transport);
  if(result.updated!==true||Object.keys(result).length!==1)throw new Error("Authentication not confirmed");
}

export type CloudRegistrationPolicy={version:string;digest:string;terms:string;privacy:string};
export const validRegistrationPassword=(value:string)=>{
  const chars=Array.from(value);
  return validCloudPassword(value)&&chars.length>=15&&![1,2,3].some(n=>chars.length%n===0&&chars.every((c,i)=>c===chars[i%n]));
};
function validRegistrationPolicy(value:Record<string,unknown>):value is CloudRegistrationPolicy{
  return Object.keys(value).length===4&&typeof value.version==="string"&&/^[A-Za-z0-9._-]{1,64}$/.test(value.version)
    &&typeof value.digest==="string"&&validCloudSecret(value.digest)&&typeof value.terms==="string"&&value.terms.trim().length>0
    &&typeof value.privacy==="string"&&value.privacy.trim().length>0&&new TextEncoder().encode(value.terms+value.privacy).length<=12000;
}
export async function cloudRegistrationPolicy(signal:AbortSignal,transport:typeof fetch=fetch):Promise<CloudRegistrationPolicy>{
  const result=await cloudAccountRequest("registration_policy","",{},signal,transport);
  if(!validRegistrationPolicy(result))throw new Error("Invalid registration policy");
  return result;
}
function registrationPayload(email:string,password:string,policy:CloudRegistrationPolicy){
  if(!email||email.length>254||!validRegistrationPassword(password)||!validRegistrationPolicy(policy))throw new Error("Invalid registration request");
  return {email,password,policyVersion:policy.version,policyDigest:policy.digest,accepted:"yes"};
}
export async function cloudRegistrationStart(email:string,password:string,policy:CloudRegistrationPolicy,signal:AbortSignal,transport:typeof fetch=fetch):Promise<string>{
  const result=await cloudAccountRequest("email_registration_start","",registrationPayload(email,password,policy),signal,transport);
  if(result.sent!==true||typeof result.registration!=="string"||!validCloudAccount(result.registration)||Object.keys(result).length!==2)
    throw new Error("Registration not confirmed");
  return result.registration;
}
export async function cloudRegistrationFinish(email:string,password:string,policy:CloudRegistrationPolicy,registration:string,code:string,token:string,signal:AbortSignal,transport:typeof fetch=fetch){
  if(!validCloudAccount(registration)||!validCloudSecret(code)||!validCloudSecret(token)||code===token)throw new Error("Invalid registration proof");
  const result=await cloudAccountRequest("email_registration_finish","",{...registrationPayload(email,password,policy),registration,code,token},signal,transport);
  if(result.updated!==true||Object.keys(result).length!==1)throw new Error("Registration not confirmed");
}

export async function cloudEmailResetRequest(email:string,signal:AbortSignal,transport:typeof fetch=fetch){
  if(!email||email.length>254)throw new Error("Invalid recovery request");
  const result=await cloudAccountRequest("email_password_reset_request","",{email},signal,transport);
  if(result.sent!==true||Object.keys(result).length!==1)throw new Error("Recovery not confirmed");
}
export async function cloudEmailResetFinish(email:string,code:string,password:string,token:string,signal:AbortSignal,transport:typeof fetch=fetch):Promise<CloudEmailLoginResult>{
  if(!email||email.length>254||!validCloudSecret(code)||!validCloudSecret(token)||code===token||!validRegistrationPassword(password))
    throw new Error("Invalid recovery proof");
  const result=await cloudAccountRequest("email_password_reset_finish","",{email,code,password,token},signal,transport);
  if(result.updated===true&&Object.keys(result).length===1)return {kind:"signed-in"};
  if(result.mfaRequired===true&&typeof result.challenge==="string"&&validCloudSecret(result.challenge)&&Object.keys(result).length===2)
    return {kind:"mfa",challenge:result.challenge};
  throw new Error("Invalid recovery response");
}
export async function cloudEmailResetMfa(email:string,challenge:string,token:string,mfa:string,signal:AbortSignal,transport:typeof fetch=fetch){
  if(!email||email.length>254||!validCloudSecret(challenge)||!validCloudSecret(token)||!validMfaCode(mfa))throw new Error("Invalid recovery challenge");
  const result=await cloudAccountRequest("email_password_reset_mfa","",{email,challenge,token,mfa},signal,transport);
  if(result.updated!==true||Object.keys(result).length!==1)throw new Error("Recovery not confirmed");
}
export type CloudSecurityResult={kind:"updated"}|{kind:"setup";secret:string;codes:string[]}|{kind:"codes";codes:string[]};
export async function cloudSecurityChange(action:CloudSecurityAction,token:string,payload:Payload,signal:AbortSignal,transport:typeof fetch=fetch):Promise<CloudSecurityResult>{
  if(!validCloudSecret(token)||typeof payload.password!=="string"||!validCloudPassword(payload.password))throw new Error("Invalid security proof");
  const keys:Record<CloudSecurityAction,string[]>={device_recovery_setup:["password","code"],device_mfa_begin:["password","recovery"],device_mfa_confirm:["password","code","saved"],device_mfa_disable:["password","mfa"],device_mfa_regenerate:["password","mfa"],device_session_revoke:["password","mfa","id"]};
  if(!Object.prototype.hasOwnProperty.call(keys,action)||Object.keys(payload).length!==keys[action].length||keys[action].some(key=>!Object.prototype.hasOwnProperty.call(payload,key)))throw new Error("Invalid security operation");
  if(action==="device_recovery_setup"&&(typeof payload.code!=="string"||!validCloudSecret(payload.code)||payload.code===token)
    ||action==="device_mfa_begin"&&(typeof payload.recovery!=="string"||!validCloudSecret(payload.recovery))
    ||action==="device_mfa_confirm"&&(typeof payload.code!=="string"||!/^\d{6}$/.test(payload.code)||payload.saved!==true)
    ||(action==="device_mfa_disable"||action==="device_mfa_regenerate")&&(typeof payload.mfa!=="string"||!validMfaCode(payload.mfa))
    ||action==="device_session_revoke"&&(typeof payload.id!=="string"||!validCloudAccount(payload.id)||typeof payload.mfa!=="string"||payload.mfa!==""&&!validMfaCode(payload.mfa)))
    throw new Error("Invalid security proof");
  const result=await cloudAccountRequest(action,token,payload,signal,transport);
  if(action==="device_mfa_begin"||action==="device_mfa_regenerate"){
    const codes=result.codes;
    if(!Array.isArray(codes)||codes.length!==8||codes.some(code=>typeof code!=="string"||!/^\w{32}$/.test(code)||!validMfaCode(code))||new Set(codes).size!==8)throw new Error("Invalid recovery codes");
    if(action==="device_mfa_begin"){
      if(typeof result.secret!=="string"||!(/^[A-Z2-7]{32}$/).test(result.secret)||Object.keys(result).length!==2)throw new Error("Invalid authenticator secret");
      return {kind:"setup",secret:result.secret,codes};
    }
    if(Object.keys(result).length!==1)throw new Error("Invalid recovery response");
    return {kind:"codes",codes};
  }
  if(result.updated!==true||Object.keys(result).length!==1)throw new Error("Security change not confirmed");
  return {kind:"updated"};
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

export class CloudSessionUnauthorized extends Error {}
async function readAccountStatus(token:string,signal:AbortSignal,transport:typeof fetch,action:"account"|"account_profile"="account"){
  if(!validCloudSecret(token))throw new Error("Invalid account authorization");
  signal.throwIfAborted();
  const response=await transport(ENDPOINT+"?action="+action,{method:"GET",headers:{Authorization:"Bearer "+token},
    signal:AbortSignal.any([signal,AbortSignal.timeout(60000)]),credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer"});
  if(!response.ok||!response.body||!response.headers.get("content-type")?.startsWith("application/json")){
    await response.body?.cancel().catch(()=>{});
    if(response.status===401)throw new CloudSessionUnauthorized("Cloud session is no longer authorized");
    throw new Error("Account unavailable");
  }
  const reader=response.body.getReader(),buffer=new Uint8Array(4096);
  let length=0;
  try{for(;;){signal.throwIfAborted();const part=await reader.read();if(part.done)break;if(part.value.length>buffer.length-length)throw new Error("Account response too large");buffer.set(part.value,length);length+=part.value.length;}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const result=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,length)));
  if(typeof result?.account!=="string"||!validCloudAccount(result.account))throw new Error("Invalid account identity");
  if(typeof result.deviceSession!=="boolean")throw new Error("Invalid account session type");
  signal.throwIfAborted();
  return result as {account:string;deviceSession:boolean;sessionExpires?:unknown}&Record<string,unknown>;
}
export async function cloudAccountStatus(token:string,signal:AbortSignal,transport:typeof fetch=fetch){
  const {account,deviceSession}=await readAccountStatus(token,signal,transport);
  return {account,deviceSession};
}
export async function cloudSessionStatus(token:string,signal:AbortSignal,transport:typeof fetch=fetch){
  const {account,deviceSession,sessionExpires}=await readAccountStatus(token,signal,transport);
  if(deviceSession&&(typeof sessionExpires!=="number"||!Number.isSafeInteger(sessionExpires)||sessionExpires<=0||sessionExpires>253402300799))
    throw new Error("Invalid device session expiry");
  if(deviceSession&&Number(sessionExpires)*1000<=Date.now())throw new CloudSessionUnauthorized("Cloud session expired");
  return {account,deviceSession,expiresAt:deviceSession?Number(sessionExpires)*1000:null};
}
export const validCloudDisplayName=(value:string)=>value===value.trim()&&[...value].length<=80&&new TextEncoder().encode(value).length<=320&&/^[\p{L}\p{M}\p{N} .'’\-]*$/u.test(value)&&!/[\r\n]/.test(value);
export type CloudAccountProfile={displayName:string;email:string|null;emailVerifiedAt:number|null;quota:number;used:number;uploadAllowed:boolean;hasSubscription:boolean;mfaEnabled:boolean;recoveryEnabled:boolean;consent:{version:string;acceptedAt:number}|null};
export async function cloudAccountProfile(token:string,account:string,signal:AbortSignal,transport:typeof fetch=fetch):Promise<CloudAccountProfile>{
  const result=await readAccountStatus(token,signal,transport,"account_profile");
  const {email,emailVerifiedAt,quota,used,uploadAllowed,hasSubscription,mfaEnabled,recoveryEnabled,consent}=result;
  const displayName=result.displayName===undefined?"":result.displayName;
  if(typeof displayName!=="string"||!validCloudDisplayName(displayName))throw new Error("Invalid account profile");
  const natural=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
  const date=(v:unknown):v is number=>natural(v)&&v>0&&v<=253402300799;
  if(result.account!==account||!natural(quota)||quota<1||!natural(used)
    ||typeof uploadAllowed!=="boolean"||typeof hasSubscription!=="boolean"||typeof mfaEnabled!=="boolean"||typeof recoveryEnabled!=="boolean"
    ||!(email===null&&emailVerifiedAt===null||typeof email==="string"&&email.length<=254&&email.includes("@")&&date(emailVerifiedAt)))
    throw new Error("Invalid account profile");
  let receipt:CloudAccountProfile["consent"]=null;
  if(consent!==null){
    if(!consent||typeof consent!=="object"||Array.isArray(consent))throw new Error("Invalid consent record");
    const value=consent as Record<string,unknown>;
    if(typeof value.version!=="string"||!/^[A-Za-z0-9._-]{1,64}$/.test(value.version)||!date(value.acceptedAt))throw new Error("Invalid consent record");
    receipt={version:value.version,acceptedAt:value.acceptedAt};
  }
  return {displayName,email:email as string|null,emailVerifiedAt:emailVerifiedAt as number|null,quota,used,uploadAllowed,hasSubscription,mfaEnabled,recoveryEnabled,consent:receipt};
}
export async function updateCloudDisplayName(token:string,displayName:string,password:string,mfa:string,signal:AbortSignal,transport:typeof fetch=fetch){
  if(!validCloudSecret(token)||!validCloudDisplayName(displayName)||!validCloudPassword(password)||mfa!==""&&!validMfaCode(mfa))throw new Error("Invalid profile proof");
  const result=await cloudAccountRequest("device_profile_update",token,{displayName,password,mfa},signal,transport);
  if(result.updated!==true||Object.keys(result).length!==1)throw new Error("Profile change not confirmed");
}
export async function startCloudEmailChange(token:string,email:string,password:string,mfa:string,signal:AbortSignal,transport:typeof fetch=fetch){
  if(!validCloudSecret(token)||!email||email.length>254||!validCloudPassword(password)||mfa!==""&&!validMfaCode(mfa))throw new Error("Invalid email change proof");
  const result=await cloudAccountRequest("device_email_change_start",token,{email,password,mfa},signal,transport);
  if(result.sent!==true||Object.keys(result).length!==1)throw new Error("Email delivery not confirmed");
}
export async function finishCloudEmailChange(token:string,oldCode:string,newCode:string,signal:AbortSignal,transport:typeof fetch=fetch){
  if(!validCloudSecret(token)||!validCloudSecret(oldCode)||!validCloudSecret(newCode)||oldCode===newCode)throw new Error("Invalid email change proof");
  const result=await cloudAccountRequest("device_email_change_finish",token,{oldCode,newCode},signal,transport);
  if(result.updated!==true||Object.keys(result).length!==1)throw new Error("Email change not confirmed");
}
export async function cloudAccountId(token:string,signal:AbortSignal,transport:typeof fetch=fetch):Promise<string>{
  return (await cloudAccountStatus(token,signal,transport)).account;
}

// Optional second factor for every currently shipped desktop locale.
export const mfaPrompt={en:"Authenticator or one-time recovery code (if enabled)",hr:"Autentifikacijski ili jednokratni kod za oporavak (ako je omogućen)",de:"Authenticator- oder einmaliger Wiederherstellungscode (falls aktiviert)",es:"Código de autenticador o recuperación de un solo uso (si está activado)",fr:"Code d’authentification ou de récupération à usage unique (si activé)",it:"Codice autenticatore o recupero monouso (se attivo)",pt:"Código do autenticador ou recuperação de uso único (se ativado)",nl:"Authenticator- of eenmalige herstelcode (indien ingeschakeld)",pl:"Kod uwierzytelniający lub jednorazowy kod odzyskiwania (jeśli włączony)",cs:"Kód autentizátoru nebo jednorázový kód obnovy (je-li zapnutý)",sk:"Kód autentifikátora alebo jednorazový obnovovací kód (ak je zapnutý)",sl:"Koda overjevalnika ali enkratna obnovitvena koda (če je omogočeno)"} as const;

// Password changes never return or mint a primary credential. Success
// explicitly requires the caller to invalidate every local session lease.
export async function changeCloudPassword(token:string,password:string,newPassword:string,mfa:string,signal:AbortSignal,transport:typeof fetch=fetch){
  if(!validCloudSecret(token)||!validCloudPassword(password)||!validRegistrationPassword(newPassword)||password===newPassword||mfa!==""&&!validMfaCode(mfa))throw new Error("Invalid password change proof");
  const result=await cloudAccountRequest("device_password_change",token,{password,newPassword,mfa},signal,transport);
  if(result.updated!==true||result.signInRequired!==true||Object.keys(result).length!==2)throw new Error("Password change not confirmed");
}
