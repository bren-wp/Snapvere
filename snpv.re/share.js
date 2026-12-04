// Snapvere by Brendigo
const tokenRE=/^[A-Za-z0-9_-]{43}$/;
const shortRE=/^(?:[A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{43})$/;
function linkIdentity(value){
 const u=new URL(value);
 if(u.origin!=="https://snpv.re"||u.username||u.password||u.search||u.hash)throw Error("Enter a valid Snapvere link.");
 const path=u.pathname;
 if(tokenRE.test(path.slice(1)))return {path,endpoint:"/api/v1/shares/"+path.slice(1)};
 if(path.startsWith("/l/")&&shortRE.test(path.slice(3)))return {path,endpoint:"/api/v1/links/"+path.slice(3)};
 throw Error("Enter a valid Snapvere link.");
}
async function requestLink(path,options={}){
 return fetch(path,{cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(30000),...options});
}

const form=document.getElementById("open-link"),status=document.getElementById("status");
form.addEventListener("submit",e=>{
 e.preventDefault();
 try{
  const value=document.getElementById("link").value.trim(),url=new URL(value);
  if(url.origin==="https://snpv.re"&&!url.username&&!url.password&&!url.search&&url.pathname==="/direct"&&/^#[a-f0-9]{64}$/.test(url.hash)){
   location.assign("/direct"+url.hash);return;
  }
  location.assign(linkIdentity(value).path);
 }catch{status.textContent="Enter a valid Snapvere link.";}
});
async function display(){const token=location.pathname.slice(1);if(!tokenRE.test(token))return;form.hidden=true;status.textContent="Opening shared media…";try{const endpoint="/api/v1/shares/"+token;const response=await requestLink(endpoint);if(!response.ok)throw Error();const meta=await response.json();if(!Number.isSafeInteger(meta.size)||meta.size<1||!Number.isSafeInteger(meta.expiresAt))throw Error();const video=meta.type==="video/mp4";if(!video&&!["image/png","image/jpeg","image/gif","image/webp"].includes(meta.type))throw Error();const el=document.createElement(video?"video":"img");if(video){el.controls=true;el.playsInline=true;el.preload="metadata";}else el.alt="Shared Snapvere capture";el.addEventListener("error",()=>{document.getElementById("media").hidden=true;document.getElementById("actions").hidden=true;status.textContent="This shared media is unavailable.";});el.src=endpoint+"/media";const media=document.getElementById("media");media.replaceChildren(el);media.hidden=false;document.getElementById("expiry").textContent="Available until "+new Date(meta.expiresAt).toLocaleString();document.getElementById("open-media").href=el.src;document.getElementById("download-media").href=endpoint+"/download";document.getElementById("actions").hidden=false;status.textContent="";}catch{status.textContent="This link is invalid, expired or no longer available.";}}
void display();

const shortCard=document.getElementById("short-card"),shortForm=document.getElementById("shorten-link"),shortStatus=document.getElementById("short-status"),shortResult=document.getElementById("short-result"),shortUrl=document.getElementById("short-url");
let shortReceipt=null,shortCreating=false,shortRevoking=false;
function validatedShortReceipt(value,now=Date.now()){
 if(!value||typeof value.url!=="string"||typeof value.revocation!=="string"||!tokenRE.test(value.revocation)||!Number.isSafeInteger(value.expiresAt)||value.expiresAt<=now||value.expiresAt>now+604800000)throw Error("Could not create link.");
 const url=new URL(value.url);
 if(url.origin!=="https://snpv.re"||url.username||url.password||url.search||url.hash||url.href!==value.url||!url.pathname.startsWith("/l/")||!shortRE.test(url.pathname.slice(3)))throw Error("Could not create link.");
 return {url:url.href,revocation:value.revocation,expiresAt:value.expiresAt};
}
function clearCurrentReceipt(url){
 if(shortReceipt?.url===url){shortReceipt=null;shortResult.hidden=true;shortUrl.removeAttribute("href");shortUrl.textContent="";document.getElementById("short-expiry").textContent="";}
}
const shortPath=/^\/l\/([A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{43})$/.exec(location.pathname);
if(tokenRE.test(location.pathname.slice(1))){shortCard.hidden=true;document.getElementById("manage-card").hidden=true;}
document.getElementById("copy-media").addEventListener("click",async()=>{
 try{await navigator.clipboard.writeText("https://snpv.re"+location.pathname);status.textContent="Link copied.";}catch{status.textContent="Copy the link from your browser address bar.";}
});
if(shortPath){
 document.querySelector('[aria-label="Shared media"]').hidden=true;document.getElementById("manage-card").hidden=true;shortForm.hidden=true;document.getElementById("short-note").hidden=true;
 (async()=>{
  try{
   const response=await requestLink("/api/v1/links/"+shortPath[1]);
   if(!response.ok)throw Error();
   const record=await response.json(),url=new URL(record.destination);
   if(!["https:","http:"].includes(url.protocol)||url.username||url.password)throw Error();
   document.getElementById("short-destination").textContent=record.destination;
   document.getElementById("short-continue").href=url.href;
   document.getElementById("short-preview").hidden=false;
  }catch{shortStatus.textContent="This short link is invalid, expired or no longer available.";}
 })();
}
function normalizeDestination(value){const input=value.trim();return /^[a-z][a-z0-9+.-]*:/i.test(input)?input:"https://"+input;}
shortForm.addEventListener("submit",async e=>{
 e.preventDefault();if(shortCreating)return;shortCreating=true;const button=shortForm.querySelector("button");button.disabled=true;
 try{
  const response=await requestLink("/api/v1/links",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:normalizeDestination(document.getElementById("destination").value),ttl:Number(document.getElementById("short-ttl").value)})});
  if(!response.ok)throw Error(response.status===429?"Hourly limit reached. Try again later.":"Enter a valid public HTTP or HTTPS URL.");
  const receipt=validatedShortReceipt(await response.json());
  shortReceipt=receipt;
  let historySaved=true;
  if(rememberLinks.checked){historySaved=shareHistory.remember(receipt);renderHistory();}
  shortUrl.href=receipt.url;shortUrl.textContent=receipt.url;shortResult.hidden=false;
  document.getElementById("short-expiry").textContent="Available until "+new Date(receipt.expiresAt).toLocaleString();
  shortStatus.textContent=historySaved?"Link created. Keep the private revoke code separately if you want to revoke it later.":"Link created, but browser history is unavailable. Copy the link and private revoke code now.";
 }catch(error){shortStatus.textContent=error.message;}finally{shortCreating=false;button.disabled=false;}
});
document.getElementById("short-copy").addEventListener("click",async()=>{
 if(!shortReceipt)return;
 try{await navigator.clipboard.writeText(shortReceipt.url);shortStatus.textContent="Link copied.";}catch{shortStatus.textContent="Select the link to copy it.";}
});
document.getElementById("short-revoke").addEventListener("click",async()=>{
 const receipt=shortReceipt;
 if(!receipt||shortRevoking||!window.confirm("Revoke this link? Recipients will no longer be able to open it."))return;
 shortRevoking=true;const button=document.getElementById("short-revoke");button.disabled=true;
 try{
  const response=await requestLink(linkIdentity(receipt.url).endpoint,{method:"DELETE",headers:{Authorization:"Bearer "+receipt.revocation}});
  if(response.status!==204)throw Error();
  shareHistory.remove(receipt.url);clearCurrentReceipt(receipt.url);renderHistory();
  if(!shortReceipt)shortStatus.textContent="Link revoked.";
 }catch{if(shortReceipt?.url===receipt.url)shortStatus.textContent="Could not revoke link. Try again.";}
 finally{shortRevoking=false;button.disabled=false;}
});

document.getElementById("short-save-code").addEventListener("click",async()=>{
 if(!shortReceipt)return;
 try{await navigator.clipboard.writeText(shortReceipt.revocation);shortStatus.textContent="Private revoke code copied. Store it securely and never send it to recipients.";}catch{shortStatus.textContent="Clipboard access was denied. Allow clipboard access and try again.";}
});
const manageForm=document.getElementById("manage-link"),manageStatus=document.getElementById("manage-status");
manageForm.addEventListener("submit",async e=>{
 e.preventDefault();
 const button=manageForm.querySelector("button"),code=document.getElementById("manage-code");
 try{
  const link=linkIdentity(document.getElementById("manage-url").value.trim()),secret=code.value.trim();
  if(!tokenRE.test(secret))throw Error("Enter a valid private revoke code.");
  if(!window.confirm("Revoke this link? This cannot recall copies already downloaded."))return;
  button.disabled=true;
  const response=await requestLink(link.endpoint,{method:"DELETE",headers:{Authorization:"Bearer "+secret}});
  if(response.status!==204)throw Error(response.status===404?"Link unavailable or revoke code incorrect.":"Could not revoke link. Try again.");
  shareHistory.remove("https://snpv.re"+link.path);clearCurrentReceipt("https://snpv.re"+link.path);renderHistory();code.value="";manageStatus.textContent="Link revoked.";
 }catch(error){manageStatus.textContent=error.message;}finally{button.disabled=false;}
});

const rememberLinks=document.getElementById("remember-links"),historyCard=document.getElementById("history-card"),historyItems=document.getElementById("history-items");
function renderHistory(){
 if(location.pathname!=="/"){historyCard.hidden=true;return;}
 const rows=shareHistory.read();
 historyItems.replaceChildren();historyCard.hidden=!rememberLinks.checked&&rows.length===0;
 if(!rows.length){const p=document.createElement("p");p.textContent="No active links saved in this tab.";historyItems.append(p);}
 for(const receipt of rows){
  const row=document.createElement("article");row.className="history-row";
  const link=document.createElement("a");link.href=receipt.url;link.textContent=receipt.url;link.rel="noreferrer";
  const date=document.createElement("small");date.textContent="Expires "+new Date(receipt.expiresAt).toLocaleString();
  const copy=document.createElement("button");copy.type="button";copy.className="btn btn--ghost";copy.textContent="Copy";
  copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(receipt.url);shortStatus.textContent="Link copied.";}catch{shortStatus.textContent="Select the link and copy it manually.";}});
  const revoke=document.createElement("button");revoke.type="button";revoke.className="btn btn--ghost";revoke.textContent="Revoke";
  revoke.addEventListener("click",async()=>{if(!confirm("Revoke this link?"))return;revoke.disabled=true;try{const result=await requestLink(linkIdentity(receipt.url).endpoint,{method:"DELETE",headers:{Authorization:"Bearer "+receipt.revocation}});if(result.status!==204)throw Error();shareHistory.remove(receipt.url);clearCurrentReceipt(receipt.url);renderHistory();shortStatus.textContent="Link revoked.";}catch{shortStatus.textContent="Could not revoke link. It may have expired or already been revoked.";}finally{revoke.disabled=false;}});
  row.append(link,date,copy,revoke);historyItems.append(row);
 }
}
if(location.pathname==="/"){
 rememberLinks.checked=shareHistory.read().length>0;
 rememberLinks.addEventListener("change",()=>{if(!rememberLinks.checked&&!shareHistory.clear())shortStatus.textContent="Browser history could not be cleared.";renderHistory();});
 document.getElementById("history-clear").addEventListener("click",()=>{if(shareHistory.clear()){rememberLinks.checked=false;renderHistory();shortStatus.textContent="Tab history cleared. Links are still valid until revoked or expired.";}else shortStatus.textContent="Browser history could not be cleared.";});
 renderHistory();
}
