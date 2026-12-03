// Snapvere by Brendigo
"use strict";
const key=location.hash.slice(1);
const status=document.getElementById("share-status"),form=document.getElementById("share-download"),target=document.getElementById("share-media"),preview=document.getElementById("share-preview");
let objectUrl=null;
if (/^[0-9a-f]{64}$/.test(key)){
  document.getElementById("share-key").value=key;
  form.hidden=false;status.textContent="Choose preview or download. The sender can revoke this link.";
}else status.textContent="This link is invalid.";
preview.addEventListener("click",async()=>{
  if(preview.disabled)return;
  preview.disabled=true;status.textContent="Preparing preview…";
  try{
    const response=await fetch("shared.php",{method:"POST",body:new URLSearchParams({key,mode:"preview"}),cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(120000)});
    if(response.status===413){status.textContent="This file is too large to preview here. Download the original.";return;}
    if(!response.ok||!response.body)throw new Error("Unavailable");
    const mime=response.headers.get("content-type");
    if(!["image/png","image/jpeg","image/gif","image/webp","video/mp4"].includes(mime))throw new Error("Unsupported media");
    const size=Number(response.headers.get("content-length"));
    if(!Number.isSafeInteger(size)||size<1||size>64*1024*1024)throw new Error("Invalid media length");
    const reader=response.body.getReader(),bytes=new Uint8Array(size);
    let offset=0;
    try{for(;;){const part=await reader.read();if(part.done)break;if(part.value.length>size-offset)throw new Error("Invalid media length");bytes.set(part.value,offset);offset+=part.value.length;}}
    finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
    if(offset!==size)throw new Error("Incomplete media");
    if(objectUrl)URL.revokeObjectURL(objectUrl);
    objectUrl=URL.createObjectURL(new Blob([bytes],{type:mime}));
    const node=document.createElement(mime==="video/mp4"?"video":"img");
    if(node instanceof HTMLVideoElement){node.controls=true;node.preload="metadata";}else node.alt="Shared image";
    node.src=objectUrl;target.replaceChildren(node);status.textContent="Preview ready.";
  }catch{status.textContent="Preview unavailable. The link may have expired, been revoked or the media may be unavailable.";}
  finally{preview.disabled=false;}
});
window.addEventListener("pagehide",()=>{if(objectUrl)URL.revokeObjectURL(objectUrl);});
