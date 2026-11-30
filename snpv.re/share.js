// Snapvere by Brendigo
const tokenRE=/^[A-Za-z0-9_-]{43}$/;
const form=document.getElementById("open-link"),status=document.getElementById("status");
form.addEventListener("submit",e=>{e.preventDefault();try{const u=new URL(document.getElementById("link").value);if(u.origin!=="https://snpv.re"||u.username||u.password||u.search||u.hash||!tokenRE.test(u.pathname.slice(1)))throw Error();location.assign(u.pathname);}catch{status.textContent="Enter a valid Snapvere private link.";}});
async function display(){const token=location.pathname.slice(1);if(!tokenRE.test(token))return;form.hidden=true;status.textContent="Opening shared media…";try{const endpoint="/api/v1/shares/"+token;const response=await fetch(endpoint,{cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer"});if(!response.ok)throw Error();const meta=await response.json();const video=meta.type==="video/mp4";if(!video&&!["image/png","image/jpeg","image/gif","image/webp"].includes(meta.type))throw Error();const el=document.createElement(video?"video":"img");if(video){el.controls=true;el.playsInline=true;el.preload="metadata";}else el.alt="Shared Snapvere capture";el.addEventListener("error",()=>{document.getElementById("media").hidden=true;document.getElementById("actions").hidden=true;status.textContent="This shared media is unavailable.";});el.src=endpoint+"/media";const media=document.getElementById("media");media.replaceChildren(el);media.hidden=false;document.getElementById("expiry").textContent="Available until "+new Date(meta.expiresAt).toLocaleString();document.getElementById("open-media").href=el.src;document.getElementById("actions").hidden=false;status.textContent="";}catch{status.textContent="This link is invalid, expired or no longer available.";}}
void display();

const shortCard=document.getElementById("short-card"),shortForm=document.getElementById("shorten-link"),shortStatus=document.getElementById("short-status"),shortResult=document.getElementById("short-result"),shortUrl=document.getElementById("short-url");
let shortReceipt=null;
const shortPath=/^\/l\/([A-Za-z0-9_-]{43})$/.exec(location.pathname);
if(tokenRE.test(location.pathname.slice(1)))shortCard.hidden=true;
if(shortPath){
 document.querySelector('[aria-label="Shared media"]').hidden=true;shortForm.hidden=true;document.getElementById("short-note").hidden=true;
 (async()=>{
  try{
   const response=await fetch("/api/v1/links/"+shortPath[1],{cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer"});
   if(!response.ok)throw Error();
   const record=await response.json(),url=new URL(record.destination);
   if(!["https:","http:"].includes(url.protocol)||url.username||url.password)throw Error();
   document.getElementById("short-destination").textContent=record.destination;
   document.getElementById("short-continue").href=url.href;
   document.getElementById("short-preview").hidden=false;
  }catch{shortStatus.textContent="This short link is invalid, expired or no longer available.";}
 })();
}
shortForm.addEventListener("submit",async e=>{
 e.preventDefault();const button=shortForm.querySelector("button");button.disabled=true;
 try{
  const response=await fetch("/api/v1/links",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:document.getElementById("destination").value}),credentials:"omit",referrerPolicy:"no-referrer"});
  if(!response.ok)throw Error(response.status===429?"Hourly limit reached. Try again later.":"Enter a valid public HTTP or HTTPS URL.");
  const receipt=await response.json(),url=new URL(receipt.url);
  if(url.origin!=="https://snpv.re"||!/^\/l\/[A-Za-z0-9_-]{43}$/.test(url.pathname)||!tokenRE.test(receipt.revocation))throw Error("Could not create link.");
  shortReceipt=receipt;shortUrl.href=url.href;shortUrl.textContent=url.href;shortResult.hidden=false;
  shortStatus.textContent="Link created. You can revoke it on this page until you leave.";
 }catch(error){shortStatus.textContent=error.message;}finally{button.disabled=false;}
});
document.getElementById("short-copy").addEventListener("click",async()=>{
 if(!shortReceipt)return;
 try{await navigator.clipboard.writeText(shortReceipt.url);shortStatus.textContent="Link copied.";}catch{shortStatus.textContent="Select the link to copy it.";}
});
document.getElementById("short-revoke").addEventListener("click",async()=>{
 if(!shortReceipt)return;
 try{
  const id=new URL(shortReceipt.url).pathname.slice(3);
  const response=await fetch("/api/v1/links/"+id,{method:"DELETE",headers:{Authorization:"Bearer "+shortReceipt.revocation},credentials:"omit",referrerPolicy:"no-referrer"});
  if(!response.ok)throw Error();shortReceipt=null;shortResult.hidden=true;shortStatus.textContent="Link revoked.";
 }catch{shortStatus.textContent="Could not revoke link. Try again.";}
});
