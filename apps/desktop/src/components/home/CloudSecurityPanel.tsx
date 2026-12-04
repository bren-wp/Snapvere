// Snapvere by Brendigo
import {useId,useState} from "react";
import type {Language} from "../../lib/i18n";
import {cloudSecurityCopy} from "../../lib/cloudSecurityCopy";
import {cloudAccountProfile,cloudSecurityChange,newCloudSecret,validCloudPassword,validCloudSecret,validMfaCode,type CloudAccountProfile} from "../../lib/cloudAccount";
type Props={language:Language;disabled:boolean;token:string;accountId:string;execute:(action:(signal:AbortSignal)=>Promise<void>)=>Promise<void>;report:(message:string)=>void;onSessionInvalidated:()=>void};
export default function CloudSecurityPanel({language,disabled,token,accountId,execute,report,onSessionInvalidated}:Props){
 const [title,load,passwordLabel,recoveryLabel,factorLabel,recoverySetup,saveHint,savedLabel,enable,authHint,authCode,confirm,disable,regenerate,saveNew,done,cancel]=cloudSecurityCopy[language];
 const [profile,setProfile]=useState<CloudAccountProfile|null>(null),[password,setPassword]=useState(""),[recovery,setRecovery]=useState(""),[factor,setFactor]=useState("");
 const [fresh,setFresh]=useState(""),[saved,setSaved]=useState(false),[setup,setSetup]=useState<{secret:string;codes:string[]}|null>(null),[codes,setCodes]=useState<string[]|null>(null);
 const heading=useId();
 const field="mt-1 w-full min-w-0 rounded-lg border border-border bg-black/15 p-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";
 const button="snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
 const refresh=async(signal:AbortSignal)=>{const next=await cloudAccountProfile(token,accountId,signal);signal.throwIfAborted();setProfile(next);};
 const clear=()=>{setPassword("");setRecovery("");setFactor("");setFresh("");setSaved(false);setSetup(null);setCodes(null);};
 const proof=validCloudPassword(password);
 const passwordField=<label className="block">{passwordLabel}<input type="password" className={field} autoComplete="current-password" maxLength={72} value={password} onChange={event=>setPassword(event.target.value)} required/></label>;
 const codeList=(values:string[])=><div className="grid grid-cols-1 gap-1 rounded-lg border border-border p-3 font-mono text-xs select-text">{values.map(value=><div key={value} className="break-all">{value}</div>)}</div>;
 return <section aria-labelledby={heading} aria-busy={disabled} className="space-y-3 rounded-lg border border-border p-3">
   <div className="flex flex-wrap items-center justify-between gap-2">
     <h3 id={heading} className="min-w-0 font-semibold">{title}</h3>
     <button type="button" className={button} disabled={disabled||!!setup||!!codes||!!fresh} onClick={()=>void execute(refresh)}>{load}</button>
   </div>
   {profile&&<fieldset disabled={disabled} className="space-y-3 min-w-0">
     {codes?<><p className="text-xs">{saveNew}</p>{codeList(codes)}<button type="button" className={button} onClick={()=>{setCodes(null);report(done);}}>{savedLabel}</button></>:
      setup?<form className="space-y-3" onSubmit={event=>{event.preventDefault();void execute(async signal=>{
        const secret=password,code=factor;setPassword("");setFactor("");
        await cloudSecurityChange("device_mfa_confirm",token,{password:secret,code,saved:true},signal);
        clear();onSessionInvalidated();
      });}}>
        <p className="text-xs">{authHint}</p><p className="select-text break-all font-mono">{setup.secret}</p>
        <p className="text-xs">{saveHint}</p>{codeList(setup.codes)}
        <label className="flex items-start gap-2"><input type="checkbox" checked={saved} onChange={e=>setSaved(e.target.checked)}/>{savedLabel}</label>
        {passwordField}
        <label className="block">{authCode}<input className={field} type="password" autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={factor} onChange={e=>setFactor(e.target.value)}/></label>
        <div className="flex flex-wrap gap-2"><button className={button} disabled={!saved||!proof||!/^[0-9]{6}$/.test(factor)}>{confirm}</button><button type="button" className={button} onClick={clear}>{cancel}</button></div>
      </form>:!profile.recoveryEnabled&&!profile.mfaEnabled?<div className="space-y-3">
        {!fresh?<button type="button" className={button} onClick={()=>{clear();setFresh(newCloudSecret());}}>{recoverySetup}</button>:
        <form className="space-y-3" onSubmit={event=>{event.preventDefault();void execute(async signal=>{
           const secret=password,code=fresh;setPassword("");
           await cloudSecurityChange("device_recovery_setup",token,{password:secret,code},signal);clear();report(done);await refresh(signal);
        });}}>
          <p className="text-xs">{saveHint}</p><p className="select-text break-all font-mono">{fresh}</p>
          <label className="flex items-start gap-2"><input type="checkbox" checked={saved} onChange={e=>setSaved(e.target.checked)}/>{savedLabel}</label>
          {passwordField}<div className="flex flex-wrap gap-2"><button className={button} disabled={!proof||!saved}>{recoverySetup}</button><button type="button" className={button} onClick={clear}>{cancel}</button></div>
        </form>}
      </div>:!profile.mfaEnabled?<form className="space-y-3" onSubmit={event=>{event.preventDefault();void execute(async signal=>{
        const secret=password,code=recovery.trim();setPassword("");setRecovery("");
        const result=await cloudSecurityChange("device_mfa_begin",token,{password:secret,recovery:code},signal);
        signal.throwIfAborted();
        if(result.kind!=="setup")throw new Error("Invalid MFA setup");setSetup(result);setSaved(false);setFactor("");
      });}}>
        {passwordField}<label className="block">{recoveryLabel}<input type="password" className={field} autoComplete="off" maxLength={64} value={recovery} onChange={e=>setRecovery(e.target.value)}/></label>
        <button className={button} disabled={!proof||!validCloudSecret(recovery.trim())}>{enable}</button>
      </form>:<div className="space-y-3">
        {passwordField}<label className="block">{factorLabel}<input className={field} type="password" autoComplete="one-time-code" maxLength={32} value={factor} onChange={e=>setFactor(e.target.value)}/></label>
        <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={!proof||!validMfaCode(factor.trim())} onClick={()=>void execute(async signal=>{
          const secret=password,mfa=factor.trim();setPassword("");setFactor("");
          const result=await cloudSecurityChange("device_mfa_regenerate",token,{password:secret,mfa},signal);
          signal.throwIfAborted();
          if(result.kind!=="codes")throw new Error("Invalid recovery codes");setCodes(result.codes);
        })}>{regenerate}</button>
        <button type="button" className={button} disabled={!proof||!validMfaCode(factor.trim())} onClick={()=>void execute(async signal=>{
          const secret=password,mfa=factor.trim();setPassword("");setFactor("");
          await cloudSecurityChange("device_mfa_disable",token,{password:secret,mfa},signal);clear();onSessionInvalidated();
        })}>{disable}</button></div>
      </div>}
   </fieldset>}
 </section>;
}
