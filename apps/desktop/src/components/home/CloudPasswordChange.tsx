// Snapvere by Brendigo
import {useId,useState} from "react";
import {LockKeyhole} from "lucide-react";
import {changeCloudPassword,validRegistrationPassword,validCloudPassword,validMfaCode} from "../../lib/cloudAccount";
import {cloudPasswordChangeCopy,cloudPasswordMismatch} from "../../lib/cloudPasswordChangeCopy";
import {cloudSecurityCopy} from "../../lib/cloudSecurityCopy";
import {translate,type Language} from "../../lib/i18n";

type Props={language:Language;token:string;mfaEnabled:boolean;disabled:boolean;execute:(action:(signal:AbortSignal)=>Promise<void>)=>Promise<void>;onSessionInvalidated:()=>void};
const field="mt-1 w-full min-w-0 rounded-lg border border-border bg-black/15 p-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";
const button="snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";

export default function CloudPasswordChange({language,token,mfaEnabled,disabled,execute,onSessionInvalidated}:Props){
  const [title,currentLabel,newLabel,confirmationLabel,hint]=cloudPasswordChangeCopy[language];
  const factorLabel=cloudSecurityCopy[language][4];
  const headingId=useId(),hintId=useId(),errorId=useId();
  const [open,setOpen]=useState(false);
  const [current,setCurrent]=useState(""),[next,setNext]=useState(""),[confirmation,setConfirmation]=useState(""),[factor,setFactor]=useState("");
  const clear=()=>{setCurrent("");setNext("");setConfirmation("");setFactor("");};
  const mismatch=confirmation.length>0&&next!==confirmation;
  const ready=validCloudPassword(current)&&validRegistrationPassword(next)&&current!==next&&next===confirmation&&(!mfaEnabled||validMfaCode(factor.trim()));
  return <section aria-labelledby={headingId} className="space-y-3 rounded-lg border border-border p-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 id={headingId} className="flex min-w-0 items-center gap-2 text-sm font-semibold"><LockKeyhole aria-hidden="true" size={16}/>{title}</h3>
      {!open&&<button type="button" className={button} disabled={disabled} onClick={()=>setOpen(true)}>{title}</button>}
    </div>
    {open&&<form aria-describedby={hintId} className="space-y-3" onSubmit={event=>{
      event.preventDefault();if(!ready||disabled)return;
      void execute(async signal=>{
        const previous=current,fresh=next,code=factor.trim();clear();
        await changeCloudPassword(token,previous,fresh,code,signal);
        onSessionInvalidated();
      });
    }}>
      <p id={hintId} className="text-xs text-muted">{hint}</p>
      <fieldset disabled={disabled} className="min-w-0 space-y-3">
        <label className="block text-sm">{currentLabel}<input className={field} type="password" required autoComplete="current-password" maxLength={72} value={current} onChange={event=>setCurrent(event.target.value)}/></label>
        <label className="block text-sm">{newLabel}<input className={field} type="password" required autoComplete="new-password" maxLength={72} value={next} onChange={event=>setNext(event.target.value)}/></label>
        <label className="block text-sm">{confirmationLabel}<input className={field} type="password" required autoComplete="new-password" maxLength={72} value={confirmation} onChange={event=>setConfirmation(event.target.value)} aria-invalid={mismatch||undefined} aria-describedby={mismatch?errorId:undefined}/></label>
        {mismatch&&<p id={errorId} role="status" className="text-xs">{cloudPasswordMismatch[language]}</p>}
        {mfaEnabled&&<label className="block text-sm">{factorLabel}<input className={field} type="password" required autoComplete="one-time-code" maxLength={32} value={factor} onChange={event=>setFactor(event.target.value)}/></label>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={button} disabled={!ready}>{title}</button>
          <button type="button" className={button} onClick={()=>{clear();setOpen(false);}}>{translate(language,"Cancel")}</button>
        </div>
      </fieldset>
    </form>}
  </section>;
}
