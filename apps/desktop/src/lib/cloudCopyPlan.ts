// Snapvere by Brendigo
// Saved selection only; not an upload grant, token, folder path, or automatic task.
type Store=Pick<Storage,"getItem"|"setItem"|"removeItem">;
const validId=(id:unknown):id is string=>typeof id==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
function key(account:string){
 if(!/^[a-f0-9]{32}$/.test(account))throw new Error("Invalid Cloud account");
 return "snapvere.cloud.copy-selection.v1."+account;
}
function checked(value:unknown):string[]{
 if(!Array.isArray(value)||value.length>20||!value.every(validId)||new Set(value).size!==value.length)
   throw new Error("Invalid Cloud copy selection");
 return value;
}
export function readCloudCopyPlan(store:Store,account:string):string[]{
 const raw=store.getItem(key(account));
 if(raw===null)return [];
 if(raw.length>1024)throw new Error("Invalid Cloud copy selection");
 return checked(JSON.parse(raw));
}
export function saveCloudCopyPlan(store:Store,account:string,ids:string[]){
 store.setItem(key(account),JSON.stringify(checked(ids)));
}
export function forgetCloudCopyPlan(store:Store,account:string){store.removeItem(key(account));}
