// Snapvere by Brendigo
import { useEffect, useRef, useState } from "react";
import { Share2 } from "lucide-react";
import { ipc } from "../lib/ipc";
import { recoverCapture, revokeCapture, shareActionCopy, shareCopy, shareRecoveryCopy, shareResumeCopy, abortResumableCapture } from "../lib/shareCapture";
import type { Screenshot } from "../lib/types";
import ShareVaultPanel from "./ShareVaultPanel";
import TransferCheckpointPanel from "./TransferCheckpointPanel";
const directCopy:Record<string,readonly [string,string,string,string]>={
  "en": [
    "Direct sharing",
    "Open capture folder",
    "Choose the capture in your browser. Both devices must be online. No new media is uploaded to the server.",
    "Manage previous links"
  ],
  "hr": [
    "Izravno dijeljenje",
    "Prikaži snimku u mapi",
    "Odaberite snimku u pregledniku. Oba uređaja moraju biti online. Novi mediji ne šalju se na poslužitelj.",
    "Upravljanje starim poveznicama"
  ],
  "de": [
    "Direkte Freigabe",
    "Aufnahme im Ordner anzeigen",
    "Wählen Sie die Aufnahme im Browser. Beide Geräte müssen online sein. Neue Medien werden nicht hochgeladen.",
    "Frühere Links verwalten"
  ],
  "es": [
    "Compartir directamente",
    "Mostrar captura en carpeta",
    "Elige la captura en el navegador. Ambos dispositivos deben estar conectados. No se suben archivos nuevos al servidor.",
    "Gestionar enlaces anteriores"
  ],
  "fr": [
    "Partage direct",
    "Afficher la capture dans le dossier",
    "Choisissez la capture dans le navigateur. Les deux appareils doivent être en ligne. Aucun nouveau média n’est envoyé au serveur.",
    "Gérer les anciens liens"
  ],
  "it": [
    "Condivisione diretta",
    "Mostra cattura nella cartella",
    "Seleziona la cattura nel browser. Entrambi i dispositivi devono essere online. Nessun nuovo file viene caricato sul server.",
    "Gestisci link precedenti"
  ],
  "pt": [
    "Partilha direta",
    "Mostrar captura na pasta",
    "Escolha a captura no navegador. Ambos os dispositivos devem estar online. Nenhum novo ficheiro é enviado ao servidor.",
    "Gerir ligações anteriores"
  ],
  "nl": [
    "Direct delen",
    "Opname in map tonen",
    "Kies de opname in de browser. Beide apparaten moeten online zijn. Er worden geen nieuwe mediabestanden geüpload.",
    "Eerdere links beheren"
  ],
  "pl": [
    "Udostępnianie bezpośrednie",
    "Pokaż plik w folderze",
    "Wybierz zrzut w przeglądarce. Oba urządzenia muszą być online. Nowe pliki nie są wysyłane na serwer.",
    "Zarządzaj wcześniejszymi linkami"
  ],
  "cs": [
    "Přímé sdílení",
    "Zobrazit snímek ve složce",
    "Vyberte snímek v prohlížeči. Obě zařízení musí být online. Nová média se neodesílají na server.",
    "Spravovat dřívější odkazy"
  ],
  "sk": [
    "Priame zdieľanie",
    "Zobraziť snímku v priečinku",
    "Vyberte snímku v prehliadači. Obe zariadenia musia byť online. Nové médiá sa neposielajú na server.",
    "Spravovať predošlé odkazy"
  ],
  "sl": [
    "Neposredno deljenje",
    "Prikaži posnetek v mapi",
    "Izberite posnetek v brskalniku. Obe napravi morata biti povezani. Novi mediji se ne nalagajo na strežnik.",
    "Upravljanje prejšnjih povezav"
  ]
};

export default function ShareCaptureDialog({shot,language,onClose}:{shot:Screenshot;language:string;onClose:()=>void}) {
 const t=shareCopy(language);
 const actions=shareActionCopy(language);
 const recovery=shareRecoveryCopy(language);
 const resumable=shareResumeCopy(language);
 const [directTitle,revealTitle,directHelp,legacyTitle]=directCopy[language]??directCopy.en;
 const [pendingGrant,setPendingGrant]=useState("");
 const [checkpointPassword,setCheckpointPassword]=useState("");
 const [checkpointBusy,setCheckpointBusy]=useState(false);
 const [vaultBusy,setVaultBusy]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null);
 const controller=useRef<AbortController|null>(null);
 const [grant,setGrant]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState(false);
 const [copied,setCopied]=useState(false);
 const [notice,setNotice]=useState("");
 const [confirmRevoke,setConfirmRevoke]=useState(false);
 const [revoked,setRevoked]=useState(false);
 const [recovered,setRecovered]=useState(false);
 const [result,setResult]=useState<Awaited<ReturnType<typeof recoverCapture>>|null>(null);
 useEffect(()=>{dialog.current?.showModal();return()=>controller.current?.abort();},[]);
 async function discard(){
  if(controller.current||checkpointBusy||vaultBusy||!pendingGrant)return;
  const abort=new AbortController();controller.current=abort;setBusy(true);setError(false);setNotice("");
  const timeout=setTimeout(()=>abort.abort(),15000);
  try{
   await abortResumableCapture(pendingGrant,abort.signal);
   setPendingGrant("");setGrant("");setNotice(resumable.discarded);
  }catch{setError(true);}
  finally{clearTimeout(timeout);controller.current=null;setBusy(false);}
 }
 async function recover(){
  if(controller.current||checkpointBusy||vaultBusy||!grant.trim())return;
  const abort=new AbortController();controller.current=abort;setBusy(true);setError(false);setNotice("");
  const timeout=setTimeout(()=>abort.abort(),15000);
  try{
   const shared=await recoverCapture(grant.trim(),abort.signal);
   setResult(shared);if(grant.trim()===pendingGrant){setPendingGrant("");}setGrant("");setRecovered(true);setCopied(false);setConfirmRevoke(false);
  }catch{setNotice(recovery.failed);}
  finally{clearTimeout(timeout);controller.current=null;setBusy(false);}
 }
 async function revoke(){
  if(!result||controller.current||checkpointBusy||vaultBusy)return;
  const abort=new AbortController();controller.current=abort;setBusy(true);setNotice("");setError(false);
  const timeout=setTimeout(()=>abort.abort(),15000);
  try{
   await revokeCapture(result.url,result.revocation,abort.signal);
   setResult(null);setRevoked(true);setNotice(actions.revoked);
  }catch{setNotice(actions.revokeFailed);}
  finally{clearTimeout(timeout);controller.current=null;setBusy(false);setConfirmRevoke(false);}
 }
 return <dialog ref={dialog} onCancel={e=>{e.preventDefault();if(!busy&&!checkpointBusy&&!vaultBusy)onClose();}} className="fixed inset-0 m-auto w-[min(94vw,480px)] max-h-[90vh] overflow-auto rounded-2xl border border-border bg-elevated p-6 text-text shadow-card backdrop:bg-black/65">
  <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold"><Share2 size={19}/>{t.title}</h2>
  {!recovered&&<p className="mb-3 truncate text-sm font-medium">{shot.name}</p>}
  {recovered&&<p className="mb-3 text-sm text-muted">{recovery.explanation}</p>}
  <p className="mb-4 text-sm text-muted">{directHelp}</p>
  <div className="mb-4 flex flex-wrap gap-2"><button type="button" disabled={busy||checkpointBusy||vaultBusy} className="snapvere-btn-primary rounded-full px-4 py-2 text-sm" onClick={()=>void ipc.openDirectShare().catch(()=>setError(true))}>{directTitle}</button><button type="button" disabled={busy||checkpointBusy||vaultBusy} className="snapvere-btn-secondary rounded-full px-4 py-2 text-sm" onClick={()=>void ipc.revealMedia(shot.id).catch(()=>setError(true))}>{revealTitle}</button></div>
  <h3 className="mb-2 text-sm font-medium">{legacyTitle}</h3>
  {result ? <div className="space-y-3">
   <label className="block text-sm">{t.link}<input readOnly value={result.url} onFocus={e=>e.currentTarget.select()} className="mt-1 w-full rounded-lg border border-border bg-black/15 p-2"/></label>
   <button type="button" className="snapvere-btn-secondary rounded-full px-4 py-2 text-sm" onClick={()=>{void navigator.clipboard.writeText(result.url).then(()=>setCopied(true)).catch(()=>setError(true));}}>{copied?t.copied:t.copy}</button>
   <label className="block text-sm">{t.revoke}<input readOnly value={result.revocation} onFocus={e=>e.currentTarget.select()} className="mt-1 w-full rounded-lg border border-border bg-black/15 p-2"/></label>
   <button type="button" disabled={busy||checkpointBusy||vaultBusy} className="snapvere-btn-secondary rounded-full px-4 py-2 text-sm disabled:opacity-50" onClick={()=>setConfirmRevoke(true)}>{actions.revoke}</button>
   {confirmRevoke&&<div className="rounded-lg border border-border p-3 text-sm"><p>{actions.confirm}</p><div className="mt-2 flex gap-2"><button type="button" disabled={busy||checkpointBusy||vaultBusy} className="snapvere-btn-secondary rounded-full px-3 py-2" onClick={()=>void revoke()}>{actions.revoke}</button><button type="button" disabled={busy||checkpointBusy||vaultBusy} className="snapvere-btn-secondary rounded-full px-3 py-2" onClick={()=>setConfirmRevoke(false)}>{t.close}</button></div></div>}
  </div>:revoked?null:<form onSubmit={e=>{e.preventDefault();void recover();}} className="space-y-3">
   {pendingGrant&&<button type="button" disabled={busy||checkpointBusy||vaultBusy} onClick={()=>void discard()} className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm disabled:opacity-50">{resumable.discard}</button>}
   <details className="border-t border-border pt-3" open={Boolean(grant)||undefined}>
    <summary className="cursor-pointer text-sm text-muted">{recovery.recover}</summary>
    <p className="my-2 text-xs text-muted">{recovery.explanation}</p>
    <label className="block text-sm">{t.code}<input type="password" autoComplete="off" maxLength={96} disabled={busy||Boolean(pendingGrant)} value={grant} onChange={e=>setGrant(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-black/15 p-2"/></label>
    <button type="button" disabled={!grant.trim()||busy||checkpointBusy||vaultBusy} onClick={()=>void recover()} className="snapvere-btn-secondary mt-2 rounded-full px-4 py-2 text-sm disabled:opacity-50">{recovery.recover}</button>
   </details>
  </form>}
  <TransferCheckpointPanel shot={shot} language={language} checkpoint={null} password={checkpointPassword} setPassword={setCheckpointPassword}
   disabled={busy||vaultBusy} completed={Boolean(result)||revoked} onBusy={setCheckpointBusy} onSaved={()=>{}}
   onRestore={saved=>{setPendingGrant(saved.grant);setGrant(saved.grant);setError(false);setNotice("");}}/>
  <ShareVaultPanel language={language} result={result} disabled={busy||checkpointBusy||Boolean(pendingGrant)} onBusy={setVaultBusy} onSelect={record=>{setResult(record);setRecovered(true);setRevoked(false);setConfirmRevoke(false);setCopied(false);setError(false);setNotice("");}}/>
  {notice&&<p role="status" className="mt-3 text-sm text-muted">{notice}</p>}
  {busy&&!result&&<button type="button" onClick={()=>controller.current?.abort()} className="snapvere-btn-secondary mt-3 rounded-full px-4 py-2 text-sm">{actions.cancel}</button>}
  {error&&<p role="alert" className="mt-3 text-sm text-danger">{recovery.failed}</p>}
  <button type="button" disabled={busy||checkpointBusy||vaultBusy} onClick={onClose} className="snapvere-btn-secondary mt-4 rounded-full px-4 py-2 text-sm disabled:opacity-50">{t.close}</button>
 </dialog>;
}
