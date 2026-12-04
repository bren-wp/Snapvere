// Snapvere by Brendigo
// Same-renderer, scoped device session. No disk, events carrying credentials,
// cross-window IPC, or primary account bearer sharing.
export function createCloudActiveSession(now=()=>Date.now()){
 let active:{account:string;token:string;controller:AbortController;expiresAt:number}|null=null;
 const listeners=new Set<()=>void>();
 const notify=()=>{for(const listener of listeners)listener();};
 return {
   subscribe(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};},
   snapshot(){return active&&active.expiresAt>now()?active.account:"";},
   clear(){
     const previous=active;active=null;previous?.controller.abort();notify();
   },
   publish(account:string,token:string,deviceSession:boolean,expiresAt:number){
     if(!deviceSession||!/^[a-f0-9]{32}$/.test(account)||!/^[a-f0-9]{64}$/.test(token)||!Number.isSafeInteger(expiresAt)||expiresAt<=now())
       throw new Error("Verified device session required");
     const previous=active;
     active={account,token,controller:new AbortController(),expiresAt};
     previous?.controller.abort();notify();
   },
   lease(account:string){
     if(active&&active.expiresAt<=now()){const previous=active;active=null;previous.controller.abort();notify();}
     if(!active||active.account!==account||active.controller.signal.aborted)
       throw new Error("Cloud device session unavailable");
     return {account:active.account,token:active.token,signal:active.controller.signal};
   }
 };
}
export const cloudActiveSession=createCloudActiveSession();
