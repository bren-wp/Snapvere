// Snapvere by Brendigo
// Only a native DPAPI-wrapped device bearer is persisted. Never store
// passwords, primary account credentials or a plaintext fallback.
export const CLOUD_SESSION_KEY="snapvere.cloud.session.dpapi.v1";
export const CLOUD_SESSION_RETIRED_KEY="snapvere.cloud.session.retired.v1";
export const isCloudKeyringRecord=(value:string)=>/^secret-service-v1:[a-f0-9]{32}$/.test(value);
type Store=Pick<Storage,"getItem"|"setItem"|"removeItem">;
const validToken=(value:string)=>/^[a-f0-9]{64}$/.test(value);
export function validCloudWrapped(value:string){
  return isCloudKeyringRecord(value)||value.length>=80&&value.length<=21848&&value.length%4===0
    &&/^[A-Za-z0-9+/]+={0,2}$/.test(value)&&!validToken(value);
}
export function readCloudWrapped(store:Store):string|null{
  const value=store.getItem(CLOUD_SESSION_KEY);
  if(value!==null&&!validCloudWrapped(value))throw new Error("Invalid protected session");
  if(value!==null&&store.getItem(CLOUD_SESSION_RETIRED_KEY)===value)return null;
  return value;
}
export async function rememberCloudSession(store:Store,token:string,deviceSession:boolean,
    wrap:(token:string)=>Promise<string>,signal:AbortSignal,removeNative?:(record:string)=>Promise<void>){
  if(!deviceSession||!validToken(token))throw new Error("Device session required");
  signal.throwIfAborted();
  const previous=store.getItem(CLOUD_SESSION_KEY);
  if(previous!==null||store.getItem(CLOUD_SESSION_RETIRED_KEY)!==null)throw new Error("Saved sign-in already exists");
  const wrapped=await wrap(token);
  try{
    signal.throwIfAborted();
    if(!validCloudWrapped(wrapped)||wrapped.includes(token)||store.getItem(CLOUD_SESSION_KEY)!==previous||store.getItem(CLOUD_SESSION_RETIRED_KEY)!==null)
      throw new Error("Protected session changed or invalid");
    if(isCloudKeyringRecord(wrapped)&&!removeNative)throw new Error("Native cleanup unavailable");
    store.setItem(CLOUD_SESSION_KEY,wrapped);
    return wrapped;
  }catch(error){
    if(isCloudKeyringRecord(wrapped)&&removeNative){
      try{await removeNative(wrapped);}catch{
        // Preserve a non-secret cleanup marker; never make it resumable.
        try{if(store.getItem(CLOUD_SESSION_RETIRED_KEY)===null)store.setItem(CLOUD_SESSION_RETIRED_KEY,wrapped);}catch{/* OS record may require manual cleanup. */}
      }
    }
    throw error;
  }
}
export async function unlockCloudSessionRecord(store:Store,unwrap:(wrapped:string)=>Promise<string>,signal:AbortSignal){
  signal.throwIfAborted();
  const wrapped=readCloudWrapped(store);
  if(wrapped===null)throw new Error("No saved session");
  const token=await unwrap(wrapped);
  signal.throwIfAborted();
  if(!validToken(token)||store.getItem(CLOUD_SESSION_KEY)!==wrapped)
    throw new Error("Protected session changed or invalid");
  return {token,wrapped};
}
export async function unlockCloudSession(store:Store,unwrap:(wrapped:string)=>Promise<string>,signal:AbortSignal){
  return (await unlockCloudSessionRecord(store,unwrap,signal)).token;
}
export function forgetCloudSession(store:Store){store.removeItem(CLOUD_SESSION_KEY);}
export function hasSavedCloudSession(store:Store){return store.getItem(CLOUD_SESSION_KEY)!==null||store.getItem(CLOUD_SESSION_RETIRED_KEY)!==null;}
export async function forgetSavedCloudSession(store:Store,removeNative:(record:string)=>Promise<void>){
 const retired=store.getItem(CLOUD_SESSION_RETIRED_KEY);
 if(retired!==null){
   if(!isCloudKeyringRecord(retired))throw new Error("Invalid retired record");
   await removeNative(retired);
   if(store.getItem(CLOUD_SESSION_KEY)===retired)store.removeItem(CLOUD_SESSION_KEY);
   if(store.getItem(CLOUD_SESSION_RETIRED_KEY)===retired)store.removeItem(CLOUD_SESSION_RETIRED_KEY);
   return;
 }
 const current=store.getItem(CLOUD_SESSION_KEY);
 if(current!==null&&isCloudKeyringRecord(current)){
   store.setItem(CLOUD_SESSION_RETIRED_KEY,current);
   if(store.getItem(CLOUD_SESSION_KEY)===current)store.removeItem(CLOUD_SESSION_KEY);
   await forgetSavedCloudSession(store,removeNative);
 }else if(current!==null)forgetMatchingCloudSession(store,current);
}

// Only remove the exact protected record that was remembered or resumed
// for this connection; never erase an unrelated account's saved sign-in.
export function forgetMatchingCloudSession(store:Store,expected:string|null):boolean{
 if(expected===null||store.getItem(CLOUD_SESSION_KEY)!==expected)return false;
 store.removeItem(CLOUD_SESSION_KEY);
 return true;
}
export async function disconnectCloudSession(
 store:Store,expected:string|null,revoke:(()=>Promise<void>)|null,clear:()=>void,removeNative?:(record:string)=>Promise<void>
):Promise<{revoked:boolean;forgotten:boolean;storageFailed:boolean}>{
 // Invalidate all renderer authority synchronously before network I/O.
 clear();
 // Start remote revocation independently of a possibly locked OS vault.
 const remote=revoke?Promise.resolve().then(revoke).then(()=>true,()=>false):Promise.resolve(true);
 let forgotten=false,storageFailed=false;
 try{
   if(expected!==null&&isCloudKeyringRecord(expected)&&store.getItem(CLOUD_SESSION_KEY)===expected){
     if(store.getItem(CLOUD_SESSION_RETIRED_KEY)!==null)throw new Error("Pending native cleanup");
     store.setItem(CLOUD_SESSION_RETIRED_KEY,expected);
     forgotten=forgetMatchingCloudSession(store,expected);
     if(!removeNative)throw new Error("Native cleanup unavailable");
     await removeNative(expected);
     if(store.getItem(CLOUD_SESSION_RETIRED_KEY)===expected)store.removeItem(CLOUD_SESSION_RETIRED_KEY);
   }else forgotten=forgetMatchingCloudSession(store,expected);
 }catch{storageFailed=true;}
 const revoked=await remote;
 return {revoked,forgotten,storageFailed};
}
