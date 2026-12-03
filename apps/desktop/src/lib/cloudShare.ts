// Snapvere by Brendigo
// A share capability is created only after the server confirms the upload.
export async function publishCloudShare(
 upload:()=>Promise<string>,
 create:(id:string)=>Promise<string|null>,
 signal:AbortSignal,
 onStored:(id:string)=>void,
):Promise<string>{
 signal.throwIfAborted();
 const id=await upload();
 if(!/^[a-f0-9]{32}$/.test(id))throw new Error("Invalid stored media");
 onStored(id);
 signal.throwIfAborted();
 const link=await create(id);
 signal.throwIfAborted();
 if(!link||!/^https:\/\/snpv\.re\/cloud\/shared\.php#[a-f0-9]{64}$/.test(link))throw new Error("Cloud link not confirmed");
 return link;
}
