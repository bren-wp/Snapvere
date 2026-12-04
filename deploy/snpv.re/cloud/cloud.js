// Snapvere by Brendigo
"use strict";
let token = "", busy = false, generation = 0, deviceSession = false;
const el = id => document.getElementById(id);
const status = message => { el("status").textContent = message; };
const bytes = value => {const unit=value>=1e9?"GB":value>=1e6?"MB":value>=1e3?"KB":"B";const scale={GB:1e9,MB:1e6,KB:1e3,B:1}[unit];return new Intl.NumberFormat("en",{maximumFractionDigits:2}).format(value/scale)+" "+unit;};
async function request(action, options = {}, id = "", query = {}) {
  const headers = new Headers(options.headers);
  headers.set("Authorization", "Bearer " + token);
  const params = new URLSearchParams({action, ...query});
  if (id) params.set("id", id);
  const response = await fetch("api.php?" + params.toString(), {
    ...options, headers, cache:"no-store", credentials:"omit", redirect:"error"
  });
  if (!response.ok) throw new Error("Cloud request failed (" + response.status + ").");
  return response;
}
const PAGE_SIZE = 50;
let filePage = null, trashPage = null;
async function refresh(expected = generation, fileOffset = 0, trashOffset = 0) {
  const account = await (await request("account")).json();
  const query = {limit:PAGE_SIZE,offset:fileOffset,q:el("file-search").value.trim(),sort:el("file-sort").value};
  const result = await (await request("list", {}, "", query)).json();
  const trash = account.deviceSession ? {files:[],total:0,offset:0,nextOffset:null}
    : await (await request("trash_list", {}, "", {limit:PAGE_SIZE,offset:trashOffset})).json();
  if (expected !== generation) return;
  if (result.total>0 && result.offset>=result.total) return refresh(expected,0,trashOffset);
  if (trash.total>0 && trash.offset>=trash.total) return refresh(expected,fileOffset,0);
  filePage=result; trashPage=trash;
  if (expected !== generation) return;
  el("account-export").hidden = !!account.deviceSession;
  el("trash-panel").hidden = !!account.deviceSession;
  el("trash-files").replaceChildren();
  for (const file of trash.files) {
    const row=document.createElement("article");
    const name=document.createElement("strong"); name.textContent=file.name;
    const detail=document.createElement("small"); detail.textContent=bytes(file.size);
    const restore=document.createElement("button"); restore.textContent="Restore";
    restore.addEventListener("click",()=>void run(async()=>{
      await request("trash_restore",{method:"POST"},file.id); await refresh(); status("Cloud file restored.");
    }));
    row.append(name,detail,restore); el("trash-files").append(row);
  }
  el("quota").textContent = bytes(result.used) + " / " + bytes(result.quota)
    + (result.recoveryPending > 0 ? " · " + result.recoveryPending + " item(s) require storage recovery." : "");
  el("account-status").textContent = "Account " + account.account + " · " +
    (account.uploadAllowed ? "Storage active" : "Read-only storage") +
    (account.expires ? " · Entitlement ends " + new Date(account.expires * 1000).toLocaleDateString("en") : "");
  deviceSession=account.deviceSession===true;
  el("auth-options").hidden=true;el("auth-section").hidden=true;el("auth-links").hidden=true;
  el("rotate-panel").hidden=deviceSession||!account.managed;
  el("recovery-settings").hidden = deviceSession||!account.managed;
  el("recovery-state").textContent = account.recoveryEnabled ? "Recovery code configured." : "No recovery code configured.";
  el("recovery-previous").hidden = !account.recoveryEnabled;
  el("recovery-previous-label").hidden = !account.recoveryEnabled;
  el("recovery-previous").required = account.recoveryEnabled;
  el("mfa-settings").hidden = !!account.deviceSession || !(account.mfaAvailable || account.mfaEnabled);
  el("mfa-state").textContent=account.mfaEnabled?"Authenticator required for new password sign-ins and recovery.":"Authenticator not enabled.";
  el("mfa-begin").hidden=account.mfaEnabled || !account.mfaAvailable;
  el("mfa-disable").hidden=!account.mfaEnabled;
  if(account.mfaEnabled)clearMfaSetup();
  el("identity-settings").hidden = deviceSession||!account.managed;
  el("identity-state").textContent = account.emailVerified ? "Email identity verified." : !account.recoveryEnabled ? "Configure account recovery before adding an email identity." : !account.emailAvailable ? "Email verification is not available." : "Verify your email to enable password sign-in.";
  el("identity-enroll").hidden = account.emailVerified || !account.recoveryEnabled || !account.emailAvailable;
  el("identity-verify").hidden = account.emailVerified || !account.emailPending;
  el("billing").hidden = !account.billingAvailable;
  const summary=account.billingSummary;
  let billingText="No verified provider subscription status yet.";
  if(summary){
    billingText="Subscription: "+summary.status+" · Last verified "+new Date(summary.checkedAt*1000).toLocaleString("en")
      +(summary.cancelAtPeriodEnd?" · Ends at period close":"");
    if(summary.invoice){
      const invoice=summary.invoice;
      billingText+=" · Latest invoice: "+invoice.status+" · Paid "+invoice.amountPaid+" / Due "+invoice.amountDue+" minor units ("+invoice.currency.toUpperCase()+")";
    }
  }
  el("billing-summary").textContent=(account.billingMode === "test" ? "TEST MODE — no real payment. " : "")+billingText;
  el("checkout").hidden = account.hasSubscription;
  el("billing-plan").hidden = account.hasSubscription;
  el("billing-plan-label").hidden = account.hasSubscription;
  const selector=el("billing-plan");
  selector.replaceChildren(new Option("Default plan / resume checkout",""));
  for (const plan of account.billingPlans ?? []) {
    if (plan.interval !== "month" && plan.interval !== "year") continue;
    selector.add(new Option(plan.id+" · "+bytes(plan.quota)+" · "+(plan.interval==="month"?"Monthly":"Annual"),plan.id));
  }
  el("portal").hidden = !account.hasSubscription;
  el("media").disabled = !account.uploadAllowed;
  el("upload").querySelector("button").disabled = !account.uploadAllowed;
  el("files").replaceChildren();
  for (const file of result.files) {
    const row = document.createElement("article");
    const name = document.createElement("strong"); name.textContent = file.name;
    const details = document.createElement("small"); details.textContent = bytes(file.size) + " · SHA-256 " + file.sha256;
    const download = document.createElement("button"); download.textContent = "Download";
    download.addEventListener("click", () => void run(async () => {
      if (typeof window.showSaveFilePicker === "function") {
        const handle = await window.showSaveFilePicker({suggestedName:file.name});
        const writer = await handle.createWritable();
        try { const response = await request("download", {}, file.id); await response.body.pipeTo(writer); }
        catch (error) { try { await writer.abort(); } catch {} throw error; }
      } else {
        if (file.size > 64 * 1024 * 1024) throw new Error("Use a browser supporting streaming file downloads for this file.");
        const blob = await (await request("download", {}, file.id)).blob();
        const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())), value => value.toString(16).padStart(2, "0")).join("");
        if (blob.size !== file.size || digest !== file.sha256) throw new Error("Downloaded media failed integrity verification.");
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a"); link.href = url; link.download = file.name; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
      status(typeof window.showSaveFilePicker === "function" ? "File saved." : "Verified download handed to your browser.");
    }));
    const remove = document.createElement("button"); remove.textContent = "Delete";
    remove.addEventListener("click", () => {
      if (!confirm("Delete this cloud file? Your local files are not changed.")) return;
      void run(async () => { await request("delete", {method:"DELETE"}, file.id); await refresh(); status("Cloud file deleted."); });
    });
    row.append(name, details, download);
    if (!account.deviceSession) row.append(remove);
    if (!account.deviceSession) {
      const trashButton=document.createElement("button"); trashButton.textContent="Move to Trash";
      trashButton.addEventListener("click",()=>void run(async()=>{
        if (!confirm("Move this cloud file to Trash and revoke its shared link?")) return;
        await request("trash_move",{method:"POST"},file.id); await refresh(); status("Cloud file moved to Trash.");
      }));
      row.append(trashButton);
    }
    el("files").append(row);
  }
  renderPage("file",result);
  renderPage("trash",trash);
  el("library").hidden = false;
  el("quota-progress").value=result.quota>0?Math.min(100,Math.max(0,result.used/result.quota*100)):0;
  el("device-billing-panel").hidden=!deviceSession;el("billing-jump").hidden=!deviceSession;
  await refreshProfile();await refreshSessions();
}
async function run(operation) {
  if (busy) return;
  busy = true;
  try { await operation(); } catch (error) { status(error.message || "Cloud operation failed."); }
  finally { busy = false; }
}
el("login").addEventListener("submit", event => {
  event.preventDefault();
  void run(async () => {
    generation++; el("library").hidden = true; el("files").replaceChildren(); el("trash-files").replaceChildren();
    token = el("token").value.trim(); el("token").value = "";
    if (!/^[0-9a-f]{64}$/.test(token)) { token = ""; throw new Error("Invalid account access token."); }
    try { await refresh(); status("Connected."); } catch (error) { token = ""; throw error; }
  });
});
function clearLocalSession(){
  // Invalidate authority before clearing the interface or waiting for the network.
  generation++; token = ""; deviceSession=false;
  el("auth-options").hidden=false;el("auth-section").hidden=false;el("auth-links").hidden=false;clearWorkspace();resetDeviceLogin();clearSessionSelection();el("session-items").replaceChildren();el("device-billing-form").reset();el("device-billing-summary").textContent="";el("device-billing-plan").replaceChildren(new Option("Default plan",""));
  el("library").hidden = true; el("files").replaceChildren(); el("trash-files").replaceChildren();
  el("rotate").reset(); el("rotate-key").value = ""; el("activate").reset(); el("activate-key").value = "";
  clearRecoveryForms(); clearIdentityForms(); clearMfaSetup(); el("mfa-begin").reset();el("mfa-disable").reset(); el("media").value=""; el("token").value="";
}
function beginSessionRevocation(){
  // request() captures the bearer header synchronously, before its first await.
  return deviceSession && token
    ? request("session_logout",{method:"POST",signal:AbortSignal.timeout(10000)}).then(()=>true,()=>false)
    : null;
}
el("disconnect").addEventListener("click", () => void run(async()=>{
  const revocation=beginSessionRevocation();
  clearLocalSession();
  status(revocation ? "Disconnected locally. Confirming remote sign-out…" : "Disconnected.");
  if(revocation) status(await revocation ? "Disconnected." : "Disconnected locally. Remote sign-out was not confirmed. Revoke this session from another signed-in device if needed.");
}));
el("account-export").addEventListener("click",()=>void run(async()=>{
  const data=await (await request("account_export")).json();
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
  const link=document.createElement("a"); link.href=url; link.download="snapvere-cloud-account.json"; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
  status("Account catalog exported. Download media separately.");
}));
el("upload").addEventListener("submit", event => {
  event.preventDefault();
  const file = el("media").files[0];
  if (!file || !token) return;
  void run(async () => {
    status("Uploading…");
    await request("upload", {method:"PUT", body:file, headers:{"X-File-Name":encodeURIComponent(file.name)}});
    el("media").value = ""; await refresh(); status("Upload completed.");
  });
});

function generateKey(input, checkbox) {
  el(input).value = Array.from(crypto.getRandomValues(new Uint8Array(32)), value => value.toString(16).padStart(2, "0")).join("");
  el(checkbox).checked = false;
}
el("generate-activation").addEventListener("click", () => generateKey("activate-key", "saved-activation"));
el("generate-rotation").addEventListener("click", () => generateKey("rotate-key", "saved-rotation"));
async function changeAccess(action, next) {
  if (!/^[0-9a-f]{64}$/.test(next)) throw new Error("Generate and securely save a new access token first.");
  await request(action, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({token:next})});
  token = next;
  await refresh();
  status("Access token updated. Keep your saved token secure.");
}
el("activate").addEventListener("submit", event => {
  event.preventDefault();
  void run(async () => {
    const invitation = el("invite").value.trim();
    const next = el("activate-key").value;
    if (!el("saved-activation").checked || !/^[0-9a-f]{64}$/.test(invitation)) throw new Error("Enter a valid invitation and save the new token.");
    generation++; el("library").hidden = true; el("files").replaceChildren(); el("trash-files").replaceChildren();
    token = invitation;
    try {
      await changeAccess("activate", next);
      el("activate").reset();
      el("activate-key").value = "";
    } catch (error) { token = ""; throw error; }
  });
});
el("rotate").addEventListener("submit", event => {
  event.preventDefault();
  void run(async () => {
    if (!el("saved-rotation").checked) throw new Error("Save the new access token first.");
    await changeAccess("rotate", el("rotate-key").value);
    el("rotate").reset();
    el("rotate-key").value = "";
  });
});

async function billingLink(action,host) {
  const plan=action==="billing_checkout"?el("billing-plan").value:"";
  const result=await (await request(action,{method:"POST"},plan)).json();
  const url=new URL(result.url);
  if(url.protocol!=="https:"||url.hostname!==host||url.port||url.username||url.password)throw new Error("Invalid payment link.");
  window.location.assign(url.href);
}
el("checkout").addEventListener("click",()=>void run(()=>billingLink("billing_checkout","checkout.stripe.com")));
el("portal").addEventListener("click",()=>void run(()=>billingLink("billing_portal","billing.stripe.com")));
el("billing-refresh").addEventListener("click",()=>void run(async()=>{
  await request("billing_refresh",{method:"POST"});await refresh();status("Subscription status refreshed.");
}));

function clearRecoveryForms() {
  el("recovery-setup").reset(); el("recovery-new").value="";
  el("recover").reset(); el("recover-token").value=""; el("recover-code").value="";
}
el("generate-recovery-code").addEventListener("click",()=>generateKey("recovery-new","saved-recovery-code"));
el("generate-recovery-pair").addEventListener("click",()=>{
  generateKey("recover-token","saved-recovery-pair");
  generateKey("recover-code","saved-recovery-pair");
});
const validSecret=value=>/^[0-9a-f]{64}$/.test(value);
el("recovery-setup").addEventListener("submit",event=>{
  event.preventDefault();
  void run(async()=>{
    const code=el("recovery-new").value, previous=el("recovery-previous").value.trim();
    if(!token||!validSecret(code)||!el("saved-recovery-code").checked)throw new Error("Generate and securely save a recovery code first.");
    if(el("recovery-previous").required&&!validSecret(previous))throw new Error("Enter the current recovery code.");
    await request("recovery_setup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code,previous})});
    clearRecoveryForms(); await refresh();status("Recovery code saved. Keep it separate from your access token.");
  });
});
el("recover").addEventListener("submit",event=>{
  event.preventDefault();
  void run(async()=>{
    const account=el("recover-account").value.trim(),code=el("recover-old").value.trim(),
      next=el("recover-token").value,nextCode=el("recover-code").value;
    if(!/^[0-9a-f]{32}$/.test(account)||![code,next,nextCode].every(validSecret)||!el("saved-recovery-pair").checked)
      throw new Error("Enter your saved recovery information and securely save both new credentials.");
    generation++;token="";el("library").hidden=true;el("files").replaceChildren();
    const response=await fetch("api.php?action=recover",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({account,code,token:next,nextCode,mfa:el("recover-mfa").value.trim()}),cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});
    if(!response.ok)throw new Error("Recovery failed ("+response.status+"). If the request was interrupted, try connecting with your saved new token before generating another.");
    token=next;clearRecoveryForms();await refresh();status("Account recovered. The previous access token and recovery code are no longer valid.");
  });
});

function clearIdentityForms(){
  for(const name of ["email-login","identity-enroll","identity-verify"])el(name).reset();
  el("email-login-token").value="";
}
el("generate-email-token").addEventListener("click",()=>generateKey("email-login-token","saved-email-token"));
el("identity-enroll").addEventListener("submit",event=>{
  event.preventDefault();void run(async()=>{
    const email=el("identity-email").value,password=el("identity-password").value,recovery=el("identity-recovery").value.trim();
    if(!token||!validSecret(recovery))throw new Error("Enter your saved recovery code.");
    el("identity-password").value="";el("identity-recovery").value="";
    await request("identity_enroll",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,recovery})});
    await refresh();status("Verification requested. Check your email and enter the code within 15 minutes.");
  });
});
el("identity-verify").addEventListener("submit",event=>{
  event.preventDefault();void run(async()=>{
    const code=el("identity-code").value.trim();el("identity-code").value="";
    if(!validSecret(code))throw new Error("Enter the verification code.");
    await request("identity_verify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code})});
    clearIdentityForms();await refresh();status("Email verified. Password sign-in is enabled.");
  });
});
el("email-login").addEventListener("submit",event=>{
  event.preventDefault();void run(async()=>{
    const account=el("email-account").value.trim(),email=el("email-login-address").value,
      password=el("email-login-password").value,next=el("email-login-token").value;
    if(!/^[0-9a-f]{32}$/.test(account)||!validSecret(next)||!el("saved-email-token").checked)
      throw new Error("Enter your account ID and save the new token before signing in.");
    const mfa=el("email-login-mfa").value.trim();
    el("email-login-password").value=""; el("email-login-mfa").value="";
    generation++;token="";el("library").hidden=true;el("files").replaceChildren();
    const response=await fetch("api.php?action=identity_login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({account,email,password,token:next,mfa}),cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});
    if(!response.ok)throw new Error("Sign-in failed ("+response.status+"). If interrupted, try connecting with your saved new token.");
    token=next;clearIdentityForms();clearRecoveryForms();await refresh();status("Signed in. Previous access tokens no longer work.");
  });
});

function clearMfaSetup(){
  el("mfa-secret").textContent="";el("mfa-codes").textContent="";
  el("mfa-confirm").reset();el("mfa-confirm").hidden=true;
}
function mfaRequest(action,body){return request(action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});}
el("mfa-begin").addEventListener("submit",event=>{
  event.preventDefault();void run(async()=>{
    clearMfaSetup();
    const password=el("mfa-password").value,recovery=el("mfa-recovery").value.trim();
    el("mfa-begin").reset();
    const result=await (await mfaRequest("mfa_begin",{password,recovery})).json();
    if(!/^[A-Z2-7]{32}$/.test(result.secret)||!Array.isArray(result.codes)||result.codes.length!==8||!result.codes.every(code=>/^[a-f0-9]{32}$/.test(code)))throw new Error("Invalid authenticator setup.");
    el("mfa-secret").textContent=result.secret;el("mfa-codes").textContent=result.codes.join("\n");
    el("mfa-confirm").hidden=false;status("Enter the setup key and save your recovery codes.");
  });
});
el("mfa-confirm").addEventListener("submit",event=>{
  event.preventDefault();void run(async()=>{
    const code=el("mfa-code").value.trim(),saved=el("mfa-saved").checked;
    el("mfa-code").value="";
    await mfaRequest("mfa_confirm",{code,saved});clearMfaSetup();await refresh();status("Two-factor authentication enabled. Previous device sessions revoked.");
  });
});
el("mfa-disable").addEventListener("submit",event=>{
  event.preventDefault();if(!confirm("Disable two-factor authentication?"))return;
  void run(async()=>{
    const password=el("mfa-disable-password").value,mfa=el("mfa-disable-code").value.trim();
    el("mfa-disable").reset();
    await mfaRequest("mfa_disable",{password,mfa});await refresh();status("Two-factor authentication disabled. Previous device sessions revoked.");
  });
});

let pendingDevice=null;
function resetDeviceLogin(){pendingDevice=null;el("device-login").reset();el("device-mfa").reset();el("device-login").hidden=false;el("device-mfa").hidden=true;}
async function publicCloudRequest(action,body){const response=await fetch("api.php?action="+action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});if(!response.ok)throw Error("Sign-in could not be completed. Check your credentials or try again later.");return response.json();}
async function finishDeviceLogin(next){token=next;generation++;deviceSession=true;try{await refresh();resetDeviceLogin();status("Signed in.");}catch(error){const revocation=beginSessionRevocation();clearLocalSession();if(revocation && !await revocation) throw Error("Sign-in failed. Local session cleared, but remote sign-out was not confirmed.");throw error;}}
el("device-login").addEventListener("submit",event=>{event.preventDefault();void run(async()=>{
 const email=el("device-email").value,password=el("device-password").value,next=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,"0")).join("");
 el("device-password").value="";
 const data=await publicCloudRequest("email_device_login",{email,password,token:next});
 if(data.mfaRequired===true&&/^[a-f0-9]{64}$/.test(data.challenge)){pendingDevice={email,token:next,challenge:data.challenge};el("device-login").hidden=true;el("device-mfa").hidden=false;el("device-code").focus();status("Enter your verification code.");return;}
 if(data.updated!==true)throw Error("Sign-in was not confirmed.");await finishDeviceLogin(next);
});});
el("device-mfa").addEventListener("submit",event=>{event.preventDefault();void run(async()=>{if(!pendingDevice)throw Error("Start sign-in again.");const code=el("device-code").value.trim();el("device-code").value="";const data=await publicCloudRequest("email_device_mfa",{...pendingDevice,mfa:code});if(data.updated!==true)throw Error("Sign-in was not confirmed.");await finishDeviceLogin(pendingDevice.token);});});
el("device-cancel").addEventListener("click",()=>{if(busy)return;resetDeviceLogin();status("Sign-in cancelled.");});

let selectedSession="";
function clearSessionSelection(){selectedSession="";el("session-revoke-form").reset();el("session-revoke-form").hidden=true;}
async function refreshSessions(){
 const root=el("session-items");root.replaceChildren();clearSessionSelection();
 try{
  const data=await (await request("session_list")).json();
  if(!Array.isArray(data.sessions))throw Error();
  if(!data.sessions.length){const p=document.createElement("p");p.textContent="No active device sessions.";root.append(p);}
  for(const item of data.sessions){
   if(!/^[a-f0-9]{32}$/.test(item.id)||!Number.isSafeInteger(item.created)||!Number.isSafeInteger(item.expires))continue;
   const row=document.createElement("article"),name=document.createElement("strong"),dates=document.createElement("small");
   name.textContent=item.current?"This session":"Device session · "+item.id.slice(0,8);
   dates.textContent="Signed in "+new Date(item.created*1000).toLocaleString()+" · expires "+new Date(item.expires*1000).toLocaleString();
   row.append(name,dates);
   if(!item.current){const button=document.createElement("button");button.type="button";button.textContent="Sign out";button.addEventListener("click",()=>void run(async()=>{
    if(!confirm("Sign out this session?"))return;
    if(deviceSession){selectedSession=item.id;el("session-revoke-form").hidden=false;el("session-password").focus();}
    else {await request("session_revoke",{method:"DELETE"},item.id);await refreshSessions();status("Session revoked.");}
   }));row.append(button);}
   root.append(row);
  }
 }catch{const p=document.createElement("p");p.textContent="Session information is temporarily unavailable.";root.append(p);}
}
el("session-refresh").addEventListener("click",()=>void run(refreshSessions));
el("session-cancel").addEventListener("click",()=>{if(!busy)clearSessionSelection();});
el("session-revoke-form").addEventListener("submit",event=>{event.preventDefault();void run(async()=>{
 if(!deviceSession||!/^[a-f0-9]{32}$/.test(selectedSession))throw Error("Select a session.");
 const password=el("session-password").value,mfa=el("session-mfa").value.trim(),id=selectedSession;el("session-password").value="";el("session-mfa").value="";
 await request("device_session_revoke",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,password,mfa})});
 await refreshSessions();status("Session revoked.");
});});
el("device-billing-form").addEventListener("submit",event=>{event.preventDefault();void run(async()=>{
 if(!deviceSession)throw Error("Sign in first.");
 const action=el("device-billing-action").value,plan=el("device-billing-plan").value,password=el("device-billing-password").value,mfa=el("device-billing-factor").value.trim();
 if(!["status","refresh","checkout","portal"].includes(action))throw Error("Invalid subscription action.");
 el("device-billing-password").value="";el("device-billing-factor").value="";
 const data=await (await request("device_billing_"+action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password,mfa,plan})})).json();
 if(action==="checkout"||action==="portal"){
  const url=new URL(data.url),host=action==="checkout"?"checkout.stripe.com":"billing.stripe.com";
  if(url.protocol!=="https:"||url.hostname!==host||url.port||url.username||url.password)throw Error("Invalid payment link.");
  window.location.assign(url.href);return;
 }
 const selector=el("device-billing-plan");selector.replaceChildren(new Option("Default plan",""));
 for(const p of data.billingPlans??[]){if(!/^[a-z][a-z0-9_-]{0,31}$/.test(p.id)||!Number.isSafeInteger(p.quota)||!["month","year"].includes(p.interval))continue;selector.add(new Option(p.id+" · "+bytes(p.quota)+" · "+(p.interval==="month"?"Monthly":"Annual"),p.id));}
 const summary=data.billingSummary;
 el("device-billing-summary").textContent=data.billingAvailable===true?(data.billingMode==="test"?"Test billing — no real payment. ":"")+(summary?"Subscription: "+summary.status:"Choose a configured storage plan. Actual price is shown before payment."):"Subscriptions are not available at the moment.";
 if(action==="refresh")await refresh();
 status("Subscription information refreshed.");
});});

function renderPage(prefix,page){
 const count=page.files.length;
 el(prefix+"-count").textContent=count ? (page.offset+1)+"–"+(page.offset+count)+" of "+page.total+" files" : "No matching files";
 el(prefix+"-previous").disabled=page.offset===0;
 el(prefix+"-next").disabled=page.nextOffset===null;
}
function changePage(prefix,direction){
 void run(async()=>{
  const page=prefix==="file"?filePage:trashPage;
  if(!page)return;
  const offset=direction<0?Math.max(0,page.offset-PAGE_SIZE):page.nextOffset;
  if(offset===null)return;
  await refresh(generation,prefix==="file"?offset:(filePage?.offset??0),prefix==="trash"?offset:(trashPage?.offset??0));
 });
}
function clearWorkspace(){
 filePage=null;trashPage=null;el("file-search").value="";el("file-sort").value="name";el("file-count").textContent="";el("profile-details").textContent="";el("profile-edit").reset();el("profile-edit").hidden=true;el("password-change").reset();el("password-change").hidden=true;el("quota").textContent="";el("account-status").textContent="";el("quota-progress").value=0;
}
async function refreshProfile(){
 el("profile-edit").hidden=true;el("profile-edit").reset();el("password-change").hidden=true;el("password-change").reset();
 try{
  const p=await (await request("account_profile")).json();
  const labels=[p.displayName||"No display name",p.email||"No verified email",p.mfaEnabled?"Two-factor authentication enabled":"Two-factor authentication not enabled",p.recoveryEnabled?"Recovery code configured":"No recovery code configured"];
  el("profile-details").textContent=labels.join(" · ");
  if(deviceSession&&p.email){el("profile-name").value=p.displayName||"";el("profile-edit").hidden=false;el("password-change").hidden=false;}
 }catch{el("profile-details").textContent="Profile information is temporarily unavailable.";}
}
el("file-search-form").addEventListener("submit",event=>{event.preventDefault();void run(async()=>{await refresh();});});
for(const prefix of ["file","trash"]){
 el(prefix+"-previous").addEventListener("click",()=>changePage(prefix,-1));
 el(prefix+"-next").addEventListener("click",()=>changePage(prefix,1));
}
el("workspace-refresh").addEventListener("click",()=>void run(async()=>{await refresh();status("Workspace refreshed.");}));
el("profile-edit").addEventListener("submit",event=>{event.preventDefault();void run(async()=>{
 if(!deviceSession)throw Error("Sign in with your email first.");
 const displayName=el("profile-name").value.trim(),password=el("profile-password").value,mfa=el("profile-factor").value.trim();
 el("profile-password").value="";el("profile-factor").value="";
 await request("device_profile_update",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({displayName,password,mfa})});
 await refreshProfile();status("Profile updated.");
});});

el("password-change").addEventListener("submit",event=>{event.preventDefault();void run(async()=>{
 if(!deviceSession)throw Error("Sign in with your email first.");
 const password=el("change-current-password").value,newPassword=el("change-new-password").value,confirmation=el("change-confirm-password").value,mfa=el("change-password-factor").value.trim();
 el("password-change").reset();
 if(newPassword!==confirmation)throw Error("New passwords do not match.");
 if(!confirm("Change your password and sign out all devices?"))return;
 const result=await (await request("device_password_change",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password,newPassword,mfa})})).json();
 if(result.updated!==true||result.signInRequired!==true)throw Error("Password change was not confirmed.");
 // The server revoked this session. Drop the in-memory credential before
 // returning to sign-in; do not send a redundant logout with a revoked token.
 token="";generation++;deviceSession=false;window.location.reload();
});});
