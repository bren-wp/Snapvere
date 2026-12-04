// Snapvere by Brendigo
import {useState} from "react";
import type {Language} from "../../lib/i18n";
import {recoveryCopy as labels,resetCopy} from "../../lib/cloudRecoveryCopy";
import {cloudSecurityCopy} from "../../lib/cloudSecurityCopy";
import {cloudResetTitle,cloudMfaTitle,cloudLegacyResetTitle,type CloudWorkspaceMode} from "../../lib/cloudAuthCopy";
import { mfaPrompt,cloudAccountChange,newCloudSecret,validCloudAccount,validCloudSecret,cloudEmailResetRequest,cloudEmailResetFinish,cloudEmailResetMfa,validRegistrationPassword,validMfaCode} from "../../lib/cloudAccount";

type Props={language:Language;disabled:boolean;execute:(action:(signal:AbortSignal)=>Promise<void>)=>Promise<void>;
 connect:(token:string,signal:AbortSignal)=>Promise<void>;report:(message:string)=>void};
export function LegacyCloudPasswordRecovery({language,disabled,execute,connect,report}:Props){
 const [,accountLabel,emailLabel,request,requested,codeLabel,passwordLabel,generate,warning,confirm,reset,done]=labels[language];
 const [account,setAccount]=useState(""),[email,setEmail]=useState(""),[code,setCode]=useState(""),[password,setPassword]=useState("");
 const [token,setToken]=useState(""),[saved,setSaved]=useState(false);
 const [mfa,setMfa]=useState("");
 const field="mt-1 w-full rounded-lg border border-border bg-black/15 p-2 text-sm";
 const button="snapvere-btn-secondary mt-2 rounded-full px-3 py-2 text-xs disabled:opacity-50";
 const eligible=validCloudAccount(account.trim())&&email.trim().length>0;
 const bytes=new TextEncoder().encode(password).length;
 return <section aria-label={cloudLegacyResetTitle(language)} className="space-y-2">
  <fieldset disabled={disabled} className="min-w-0">
   <form onSubmit={event=>{event.preventDefault();void execute(async signal=>{
    await cloudAccountChange("password_reset_request","",{account:account.trim(),email:email.trim()},signal);report(requested);
   });}}>
    <label className="block">{accountLabel}<input className={field} required maxLength={32} autoComplete="off" value={account} onChange={event=>setAccount(event.target.value)}/></label>
    <label className="block">{emailLabel}<input className={field} required type="email" maxLength={254} autoComplete="email" value={email} onChange={event=>setEmail(event.target.value)}/></label>
    <button className={button} disabled={!eligible}>{request}</button>
   </form>
   <form onSubmit={event=>{event.preventDefault();void execute(async signal=>{
    const secret=password,challenge=code.trim(),fresh=token,factor=mfa.trim();
    setPassword("");setCode("");setMfa("");
    await cloudAccountChange("password_reset_finish","",{account:account.trim(),email:email.trim(),code:challenge,password:secret,token:fresh,mfa:factor},signal);
    await connect(fresh,signal);setToken("");setSaved(false);report(done);
   });}}>
    <label className="mt-2 block">{codeLabel}<input className={field} required type="password" maxLength={64} autoComplete="one-time-code" value={code} onChange={event=>setCode(event.target.value)}/></label>
    <label className="block">{passwordLabel}<input className={field} required type="password" maxLength={72} autoComplete="new-password" value={password} onChange={event=>setPassword(event.target.value)}/></label>
    <label className="block">{mfaPrompt[language]}<input className={field} type="password" maxLength={32} autoComplete="one-time-code" value={mfa} onChange={event=>setMfa(event.target.value)}/></label>
    <button type="button" className={button} onClick={()=>{setToken(newCloudSecret());setSaved(false);}}>{generate}</button>
    {token&&<><p className="mt-2 text-xs text-muted">{warning}</p>
      <input className={field} readOnly aria-label={generate} value={token} onFocus={event=>event.currentTarget.select()}/>
      <label className="mt-2 flex gap-2"><input type="checkbox" checked={saved} onChange={event=>setSaved(event.target.checked)}/>{confirm}</label></>}
    <button className={button} disabled={!eligible||!validCloudSecret(code.trim())||bytes<12||bytes>72||!saved||!validCloudSecret(token)}>{reset}</button>
   </form>
  </fieldset>
 </section>;
}


type ModernProps=Props&{mode:"recovery"|"reset"|"reset-mfa";onModeChange:(mode:CloudWorkspaceMode)=>void};
export default function CloudPasswordRecovery({language,disabled,execute,connect,report,mode,onModeChange}:ModernProps){
 const [title,,emailLabel,request,requested,codeLabel,,,,,reset,done]=labels[language];
 const [newPassword,confirmPassword,mismatch,hint]=resetCopy[language];
 const factorLabel=cloudSecurityCopy[language][4];
 const [email,setEmail]=useState(""),[code,setCode]=useState(""),[password,setPassword]=useState(""),[confirmation,setConfirmation]=useState("");
 const [pending,setPending]=useState<{challenge:string;token:string}|null>(null),[factor,setFactor]=useState("");
 const field="mt-1 w-full rounded-lg border border-border bg-black/15 p-2 text-sm";
 const button="snapvere-btn-secondary mt-2 rounded-full px-3 py-2 text-xs disabled:opacity-50";
 const matching=password===confirmation;
 const requestCode=()=>void execute(async signal=>{
   await cloudEmailResetRequest(email.trim(),signal);signal.throwIfAborted();report(requested);onModeChange("reset");
 });
 return <section aria-label={mode==="recovery"?title:mode==="reset"?cloudResetTitle(language):cloudMfaTitle(language)} className="space-y-3">
  <fieldset disabled={disabled} className="min-w-0">
   {mode==="recovery"&&<form className="space-y-3" onSubmit={event=>{event.preventDefault();requestCode();}}>
    <label className="block">{emailLabel}<input className={field} required type="email" maxLength={254} autoComplete="email" value={email} onChange={event=>setEmail(event.target.value)}/></label>
    <button className={button} disabled={!email.trim()}>{request}</button>
   </form>}
   {mode==="reset"&&<form className="space-y-3" onSubmit={event=>{event.preventDefault();void execute(async signal=>{
     if(!matching)return;
     const secret=password,proof=code.trim(),fresh=newCloudSecret();setPassword("");setConfirmation("");setCode("");
     const result=await cloudEmailResetFinish(email.trim(),proof,secret,fresh,signal);
     signal.throwIfAborted();
     if(result.kind==="mfa"){setPending({challenge:result.challenge,token:fresh});onModeChange("reset-mfa");}
     else{await connect(fresh,signal);report(done);}
   });}}>
    <p className="font-medium break-all">{email}</p>
    <label className="block">{codeLabel}<input className={field} required type="password" maxLength={64} autoComplete="one-time-code" value={code} onChange={event=>setCode(event.target.value)}/></label>
    <label className="block">{newPassword}<input className={field} required type="password" maxLength={72} autoComplete="new-password" value={password} aria-describedby="snapvere-reset-password-hint" onChange={event=>setPassword(event.target.value)}/></label>
    <p id="snapvere-reset-password-hint" className="text-xs text-muted">{hint}</p>
    <label className="block">{confirmPassword}<input className={field} required type="password" maxLength={72} autoComplete="new-password" value={confirmation} aria-invalid={confirmation.length>0&&!matching} onChange={event=>setConfirmation(event.target.value)}/></label>
    {confirmation.length>0&&!matching&&<p role="alert" className="text-xs text-danger">{mismatch}</p>}
    <div className="flex flex-wrap gap-2">
     <button className={button} disabled={!matching||!validRegistrationPassword(password)||!validCloudSecret(code.trim())}>{reset}</button>
     <button type="button" className={button} onClick={requestCode}>{request}</button>
    </div>
   </form>}
   {mode==="reset-mfa"&&pending&&<form className="space-y-3" onSubmit={event=>{event.preventDefault();void execute(async signal=>{
     const proof=factor.trim();setFactor("");
     await cloudEmailResetMfa(email.trim(),pending.challenge,pending.token,proof,signal);
     signal.throwIfAborted();
     await connect(pending.token,signal);setPending(null);report(done);
   });}}>
    <label className="block">{factorLabel}<input className={field} required type="password" maxLength={32} autoComplete="one-time-code" value={factor} onChange={event=>setFactor(event.target.value)}/></label>
    <button className={button} disabled={!validMfaCode(factor.trim())}>{reset}</button>
   </form>}
  </fieldset>
 </section>;
}
