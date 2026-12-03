// Snapvere by Brendigo
// Only a native DPAPI-wrapped device bearer is persisted. Never store
// passwords, primary account credentials or a plaintext fallback.
export const CLOUD_SESSION_KEY="snapvere.cloud.session.dpapi.v1";
type Store=Pick<Storage,"getItem"|"setItem"|"removeItem">;
const validToken=(value:string)=>/^[a-f0-9]{64}$/.test(value);
export function validCloudWrapped(value:string){
  return value.length>=80&&value.length<=21848&&value.length%4===0
    &&/^[A-Za-z0-9+/]+={0,2}$/.test(value)&&!validToken(value);
}
export function readCloudWrapped(store:Store):string|null{
  const value=store.getItem(CLOUD_SESSION_KEY);
  if(value!==null&&!validCloudWrapped(value))throw new Error("Invalid protected session");
  return value;
}
export async function rememberCloudSession(store:Store,token:string,deviceSession:boolean,
    wrap:(token:string)=>Promise<string>,signal:AbortSignal){
  if(!deviceSession||!validToken(token))throw new Error("Device session required");
  signal.throwIfAborted();
  const previous=store.getItem(CLOUD_SESSION_KEY);
  const wrapped=await wrap(token);
  signal.throwIfAborted();
  if(!validCloudWrapped(wrapped)||wrapped.includes(token)||store.getItem(CLOUD_SESSION_KEY)!==previous)
    throw new Error("Protected session changed or invalid");
  store.setItem(CLOUD_SESSION_KEY,wrapped);
}
export async function unlockCloudSession(store:Store,unwrap:(wrapped:string)=>Promise<string>,signal:AbortSignal){
  signal.throwIfAborted();
  const wrapped=readCloudWrapped(store);
  if(wrapped===null)throw new Error("No saved session");
  const token=await unwrap(wrapped);
  signal.throwIfAborted();
  if(!validToken(token)||store.getItem(CLOUD_SESSION_KEY)!==wrapped)
    throw new Error("Protected session changed or invalid");
  return token;
}
export function forgetCloudSession(store:Store){store.removeItem(CLOUD_SESSION_KEY);}
