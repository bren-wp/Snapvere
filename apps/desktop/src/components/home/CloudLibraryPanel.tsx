// Snapvere by Brendigo
import {useCallback,useEffect,useRef,useState} from "react";
import {ipc} from "../../lib/ipc";
import {listCloudMedia,downloadCloudMedia,type CloudMedia} from "../../lib/cloudSync";
import type {Language} from "../../lib/i18n";
import type {Screenshot} from "../../lib/types";
import CloudCopySession from "./CloudCopySession";
import CloudAccountPanel from "./CloudAccountPanel";
import CloudAccountOverview from "./CloudAccountOverview";
import {cloudAccountTitles,cloudAccountRecoveryTitle,cloudRegistrationTitle,cloudPasswordRecoveryTitle,cloudLegacyLoginTitle,cloudLegacyResetTitle,cloudRememberFailure,cloudCenterSections,cloudCenterSignOut,isCloudAccountSection,type CloudWorkspaceMode} from "../../lib/cloudAuthCopy";
import {cloudSessionStatus,CloudSessionUnauthorized,cloudAccountChange,cloudLinkChange} from "../../lib/cloudAccount";
import CloudMediaLinkPanel from "./CloudMediaLinkPanel";
import CloudSessionMemory from "./CloudSessionMemory";
import {disconnectCloudSession,rememberCloudSession,hasSavedCloudSession} from "../../lib/cloudSessionMemory";
import {cloudLibraryCopy as labels,cloudLogoutCopy as logoutLabels} from "../../lib/cloudLibraryCopy";
import {cloudActiveSession} from "../../lib/cloudActiveSession";
export const cloudLibraryTitle = (language: Language) => labels[language][0];

export default function CloudLibraryPanel({language,disabled,items,open,mode="login",onModeChange,onConnectedChange,onOperationChange}:{language:Language;disabled:boolean;items:Screenshot[];open:boolean;mode?:CloudWorkspaceMode;onModeChange:(mode:CloudWorkspaceMode)=>void;onConnectedChange?:(connected:boolean)=>void;onOperationChange?:(running:boolean)=>void}){
  const [title,access,load,download,stop,,saved,failed,empty]=labels[language];
  const [input,setInput]=useState(""),[files,setFiles]=useState<CloudMedia[]|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[progress,setProgress]=useState(0),[total,setTotal]=useState(0);
  const [syncRunning,setSyncRunning]=useState(false),[accountId,setAccountId]=useState(""),[deviceSession,setDeviceSession]=useState(false);
  const token=useRef(""),active=useRef<AbortController|null>(null),savedBinding=useRef<string|null>(null),generation=useRef(0);
  const [expiresAt,setExpiresAt]=useState<number|null>(null);
  const [logoutWarning,storageWarning]=logoutLabels[language];
  const connected = accountId !== "";
  const [rememberSupported,setRememberSupported]=useState(false),[hasSaved,setHasSaved]=useState(true);
  useEffect(()=>{
    if(!open)return;
    let mounted=true;
    const refresh=()=>{try{if(mounted)setHasSaved(hasSavedCloudSession(localStorage));}catch{if(mounted)setHasSaved(true);}};
    void ipc.cloudSessionVaultAvailable().then(available=>{if(mounted){setRememberSupported(available===true);refresh();}}).catch(()=>{refresh();});
    window.addEventListener("storage",refresh);
    return()=>{mounted=false;window.removeEventListener("storage",refresh);};
  },[open,connected,mode]);
  useEffect(()=>{
    if(!open&&!connected){
      active.current?.abort();
      setInput("");
      setMessage("");
      if(mode==="mfa")onModeChange("login");
      if(mode==="verify")onModeChange("register");
      if(mode==="reset"||mode==="reset-mfa")onModeChange("recovery");
    }
  },[open,connected,mode,onModeChange]);
  useEffect(() => { onConnectedChange?.(connected); }, [connected, onConnectedChange]);
  useEffect(() => { onOperationChange?.(busy||syncRunning); }, [busy,syncRunning,onOperationChange]);
  useEffect(()=>()=>{generation.current++;active.current?.abort();token.current="";cloudActiveSession.clear();},[]);
  const signOut=useCallback(async(revoke=true)=>{
    const secret=token.current,expected=savedBinding.current;
    if(!secret)return;
    const epoch=++generation.current;
    const outcome=await disconnectCloudSession(localStorage,expected,revoke&&deviceSession?()=>cloudAccountChange("session_logout",secret,{},AbortSignal.timeout(10000)):null,()=>{
      active.current?.abort();active.current=null;cloudActiveSession.clear();savedBinding.current=null;token.current="";
      void ipc.revokeCloudCopyAuthority().catch(()=>{});
      setInput("");setFiles(null);setAccountId("");setDeviceSession(false);setExpiresAt(null);setBusy(false);setSyncRunning(false);setProgress(0);setTotal(0);setMessage("");
    },record=>ipc.forgetCloudVaultRecord(record));
    if(generation.current===epoch){
      try{setHasSaved(outcome.storageFailed||hasSavedCloudSession(localStorage));}catch{setHasSaved(true);}
      setMessage([!outcome.revoked?logoutWarning:"",outcome.storageFailed?storageWarning:""].filter(Boolean).join(" "));
    }
  },[deviceSession,logoutWarning,storageWarning]);
  // Wall-clock expiry also catches resume from sleep. Never rely on a remote
  // response to clear a known-expired session or retain a revoked credential.
  useEffect(()=>{
    if(!connected)return;
    const secret=token.current,epoch=generation.current;
    const controller=new AbortController();let checking=false;
    const current=()=>!controller.signal.aborted&&token.current===secret&&generation.current===epoch;
    const expired=()=>{if(current()&&expiresAt!==null&&Date.now()>=expiresAt){void signOut(false);return true;}return false;};
    const check=async()=>{
      if(expired()||!current()||checking||!navigator.onLine)return;
      checking=true;
      try{
        const status=await cloudSessionStatus(secret,controller.signal);
        if(current()&&(status.account!==accountId||status.deviceSession!==deviceSession||status.expiresAt!==expiresAt))void signOut(false);
      }catch(error){if(current()&&error instanceof CloudSessionUnauthorized)void signOut(false);}
      finally{checking=false;}
    };
    const expiryTimer=window.setInterval(expired,1000);
    const verificationTimer=window.setInterval(()=>void check(),60000);
    const resume=()=>{void check();};
    window.addEventListener("online",resume);window.addEventListener("focus",resume);
    return()=>{controller.abort();window.clearInterval(expiryTimer);window.clearInterval(verificationTimer);window.removeEventListener("online",resume);window.removeEventListener("focus",resume);};
  },[connected,accountId,deviceSession,expiresAt,signOut]);
  const run=async(action:(signal:AbortSignal)=>Promise<void>)=>{
    if(active.current||disabled||syncRunning)return;
    const controller=new AbortController();active.current=controller;setBusy(true);setMessage("");setProgress(0);setTotal(0);
    try{await action(controller.signal);}catch{if(active.current===controller&&!controller.signal.aborted)setMessage(failed);}finally{if(active.current===controller){active.current=null;setBusy(false);}}
  };
  const connect=async(secret:string,signal:AbortSignal,requireDevice=false,remember=false)=>{
    const previousBinding=token.current===secret?savedBinding.current:null;
    const status=await cloudSessionStatus(secret,signal);
    if(requireDevice&&!status.deviceSession)throw new Error("Device session required");
    signal.throwIfAborted();
    cloudActiveSession.clear();savedBinding.current=null;setInput("");setFiles(null);
    // A verified account is independent of the media catalog.
    signal.throwIfAborted();generation.current++;savedBinding.current=status.deviceSession?previousBinding:null;token.current=secret;setAccountId(status.account);setDeviceSession(status.deviceSession);setExpiresAt(status.expiresAt);
    if(status.deviceSession&&status.expiresAt!==null)cloudActiveSession.publish(status.account,secret,true,status.expiresAt);
    if(remember&&status.deviceSession){
      try{
        if(!rememberSupported||hasSavedCloudSession(localStorage))throw new Error("Saved sign-in unavailable");
        savedBinding.current=await rememberCloudSession(localStorage,secret,true,value=>ipc.protectVaultPassphrase("cloud-session",value),signal,record=>ipc.forgetCloudVaultRecord(record));
        setHasSaved(true);
      }catch{if(!signal.aborted)setMessage(cloudRememberFailure(language));}
    }
    // Do not fetch media during authentication. The authenticated library
    // loads only on explicit request from the account center.
  };
  const button="snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
  const [accountTitle,signInTitle]=cloudAccountTitles(language);
  const blocked=busy||disabled||syncRunning;
  const view=connected?(isCloudAccountSection(mode)?mode:"account"):(isCloudAccountSection(mode)?"login":mode);
  const navigate=(next:CloudWorkspaceMode)=>{if(!blocked){setMessage("");setInput("");onModeChange(next);}};
  const destinations:readonly (readonly [CloudWorkspaceMode,string])[]=connected
    ? cloudCenterSections(language)
    : view==="login" ? [["register",cloudRegistrationTitle(language)],["recovery",cloudPasswordRecoveryTitle(language)]]
    : view==="register" ? [["login",signInTitle],["recovery",cloudPasswordRecoveryTitle(language)]]
    : view==="recovery" ? [["login",signInTitle],["legacy",cloudAccountRecoveryTitle(language)]]
    : view==="legacy" ? [["login",signInTitle],["legacy-login",cloudLegacyLoginTitle(language)],["legacy-reset",cloudLegacyResetTitle(language)]]
    : (view==="legacy-login"||view==="legacy-reset") ? [["login",signInTitle],["legacy",cloudAccountRecoveryTitle(language)]]
    : [["login",signInTitle]];
  return <section className="snapvere-account-dialog-body" aria-busy={busy||syncRunning}>
    <nav className="snapvere-account-tabs" aria-label={accountTitle}>
      {destinations.filter(([next])=>connected||next!==view).map(([next,label])=><button type="button" key={next} className={button}
        aria-current={view===next?"page":undefined} disabled={blocked} onClick={()=>navigate(next)}>{label}</button>)}
    </nav>
    {connected&&open&&(view==="account"||view==="profile"||view==="storage"||view==="subscription"||view==="security"||view==="privacy")&&<CloudAccountOverview key={accountId+":"+view} language={language} mode={view} token={token.current} accountId={accountId} deviceSession={deviceSession} disabled={blocked} execute={run} onSessionInvalidated={()=>void signOut(false)}/>}
    {(!connected||view==="security"||view==="subscription"||view==="devices")&&open&&<CloudAccountPanel key={connected?accountId+":"+view:view==="mfa"?"login":view==="verify"?"register":view==="reset"||view==="reset-mfa"?"recovery":view} mode={view} language={language} disabled={blocked} connected={connected} token={token.current}
      execute={run} report={setMessage} accountId={accountId} deviceSession={deviceSession} connect={connect}
      onModeChange={onModeChange} rememberAvailable={rememberSupported&&!hasSaved} onSessionInvalidated={()=>void signOut(false)}/>}
    {open&&(view==="login"||view==="security")&&<CloudSessionMemory supported={rememberSupported} language={language} disabled={busy||disabled||syncRunning} connected={connected} deviceSession={deviceSession} token={token.current} execute={run} connect={connect} report={setMessage} bindSaved={wrapped=>{savedBinding.current=wrapped;try{setHasSaved(hasSavedCloudSession(localStorage));}catch{setHasSaved(true);}}}/>}
    {!connected&&view==="legacy"&&<section className="mt-2 rounded-lg border border-border p-2" aria-label={access}>
    <label className="mt-2 block">{access}<input type="password" maxLength={64} autoComplete="off" disabled={busy||disabled||syncRunning} value={input} onChange={e=>setInput(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-black/15 p-2"/></label>
    <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" className={button} disabled={busy||disabled||syncRunning||!/^[0-9a-f]{64}$/.test(input)} onClick={()=>void run(async signal=>{
        const secret=input;
        await connect(secret,signal);
      })}>{load}</button>
    </div>
    </section>}
    <div className="mt-2 flex flex-wrap gap-2">
      {connected&&view==="cloud"&&<button type="button" className={button} disabled={busy||disabled||syncRunning} onClick={()=>void run(async signal=>{
        const media=await listCloudMedia(token.current,AbortSignal.any([signal,AbortSignal.timeout(60000)]));
        signal.throwIfAborted();setFiles(media);
      })}>{load}</button>}
      {connected&&<button type="button" className={button} onClick={()=>void signOut()}>{cloudCenterSignOut(language)}</button>}
      {busy&&<button type="button" className={button} onClick={()=>active.current?.abort()}>{stop}</button>}
    </div>
    {connected&&view==="backup"&&<CloudCopySession key={accountId} accountId={accountId} language={language} disabled={busy||disabled||syncRunning} items={items} accessToken={token.current} deviceSession={deviceSession} onRunning={setSyncRunning}/>}
    {connected&&view==="cloud"&&<section aria-label={title}>
    {files?.length===0&&<p className="mt-2 text-muted">{empty}</p>}
    {files?.map(file=><div key={file.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2">
      <span className="min-w-0 break-all text-xs">{file.name} · {(file.size/1048576).toFixed(2)} MiB</span>
      <button type="button" className={button} disabled={busy||disabled||syncRunning} onClick={()=>void run(async signal=>{
        let session:string|null=null;
        try{
          session=await ipc.beginCloudDownload(file.id,file.format,file.size,file.sha256);
          if(!session)return;
          signal.throwIfAborted();const key=session;setTotal(file.size);
          await downloadCloudMedia(token.current,file,signal,async(offset,bytes)=>{
            let binary="";for(let i=0;i<bytes.length;i++)binary+=String.fromCharCode(bytes[i]);
            await ipc.writeCloudDownload(key,offset,btoa(binary));
          },setProgress);
          signal.throwIfAborted();await ipc.finishCloudDownload(key);session=null;signal.throwIfAborted();setMessage(saved);
        }finally{if(session)await ipc.abortCloudDownload(session).catch(()=>{});}
      })}>{download}</button>
      <CloudMediaLinkPanel language={language} disabled={busy||disabled||syncRunning} execute={run} fileId={file.id} token={token.current} change={cloudLinkChange}/>
    </div>)}
    </section>}
    {busy&&total>0&&<progress className="mt-2 w-full" aria-label={download} value={progress} max={total}/>}
    {message&&<p role="status" className="mt-2 text-xs">{message}</p>}
  </section>;
}
