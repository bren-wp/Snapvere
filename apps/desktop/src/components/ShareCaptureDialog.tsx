// Snapvere by Brendigo
import BrandNotice from "./BrandNotice";
import { useEffect, useRef, useState } from "react";
import { Share2 } from "lucide-react";
import BrandMark from "./BrandMark";
import { ipc } from "../lib/ipc";
import { startDirectShare, type DirectEvent } from "../lib/directShare";
import { recoverCapture, revokeCapture, shareActionCopy, shareCopy, shareRecoveryCopy, shareResumeCopy, abortResumableCapture } from "../lib/shareCapture";
import type { Screenshot } from "../lib/types";
import ShareVaultPanel from "./ShareVaultPanel";
import TransferCheckpointPanel from "./TransferCheckpointPanel";
import CloudUploadPanel from "./CloudUploadPanel";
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

const nativeCopy:Record<string,readonly [string,string,string,string,string,string,string,string,string]>={
  "en": [
    "Create private link",
    "Internet discovery (Google STUN; shares network addresses)",
    "Keep this dialog open. The file is sent directly, not stored on the server.",
    "Preparing…",
    "Waiting for recipient",
    "Connected",
    "Sending",
    "Transfer complete",
    "Connection failed or cancelled"
  ],
  "hr": [
    "Stvori privatnu poveznicu",
    "Internetsko otkrivanje (Google STUN; dijeli mrežne adrese)",
    "Ostavite ovaj dijalog otvoren. Datoteka se šalje izravno, bez pohrane na serveru.",
    "Priprema…",
    "Čekanje primatelja",
    "Povezano",
    "Slanje",
    "Prijenos završen",
    "Veza nije uspjela ili je prekinuta"
  ],
  "de": [
    "Privaten Link erstellen",
    "Interneterkennung (Google STUN; Netzwerkadressen)",
    "Dialog offen lassen. Direkte Übertragung ohne Serverspeicherung.",
    "Vorbereitung…",
    "Warten auf Empfänger",
    "Verbunden",
    "Senden",
    "Übertragung abgeschlossen",
    "Verbindung fehlgeschlagen oder abgebrochen"
  ],
  "es": [
    "Crear enlace privado",
    "Descubrimiento de Internet (Google STUN; direcciones de red)",
    "Mantén este diálogo abierto. Envío directo sin almacenamiento en servidor.",
    "Preparando…",
    "Esperando destinatario",
    "Conectado",
    "Enviando",
    "Transferencia completa",
    "Conexión fallida o cancelada"
  ],
  "fr": [
    "Créer un lien privé",
    "Découverte Internet (Google STUN ; adresses réseau)",
    "Gardez cette fenêtre ouverte. Transfert direct sans stockage serveur.",
    "Préparation…",
    "Attente du destinataire",
    "Connecté",
    "Envoi",
    "Transfert terminé",
    "Connexion échouée ou annulée"
  ],
  "it": [
    "Crea link privato",
    "Ricerca Internet (Google STUN; indirizzi di rete)",
    "Lascia aperta la finestra. Invio diretto senza archiviazione server.",
    "Preparazione…",
    "In attesa del destinatario",
    "Connesso",
    "Invio",
    "Trasferimento completato",
    "Connessione fallita o annullata"
  ],
  "pt": [
    "Criar ligação privada",
    "Descoberta na Internet (Google STUN; endereços de rede)",
    "Mantenha esta janela aberta. Envio direto sem armazenamento no servidor.",
    "A preparar…",
    "A aguardar destinatário",
    "Ligado",
    "A enviar",
    "Transferência concluída",
    "Ligação falhou ou foi cancelada"
  ],
  "nl": [
    "Privélink maken",
    "Internetdetectie (Google STUN; netwerkadressen)",
    "Houd dit venster open. Directe overdracht zonder serveropslag.",
    "Voorbereiden…",
    "Wachten op ontvanger",
    "Verbonden",
    "Verzenden",
    "Overdracht voltooid",
    "Verbinding mislukt of geannuleerd"
  ],
  "pl": [
    "Utwórz prywatny link",
    "Wykrywanie internetowe (Google STUN; adresy sieciowe)",
    "Pozostaw to okno otwarte. Transfer bez zapisu na serwerze.",
    "Przygotowanie…",
    "Oczekiwanie na odbiorcę",
    "Połączono",
    "Wysyłanie",
    "Transfer zakończony",
    "Połączenie nieudane lub anulowane"
  ],
  "cs": [
    "Vytvořit soukromý odkaz",
    "Internetové vyhledávání (Google STUN; síťové adresy)",
    "Nechte okno otevřené. Přímý přenos bez ukládání na server.",
    "Příprava…",
    "Čekání na příjemce",
    "Připojeno",
    "Odesílání",
    "Přenos dokončen",
    "Připojení selhalo nebo bylo zrušeno"
  ],
  "sk": [
    "Vytvoriť súkromný odkaz",
    "Internetové vyhľadávanie (Google STUN; sieťové adresy)",
    "Nechajte okno otvorené. Priamy prenos bez ukladania na server.",
    "Príprava…",
    "Čakanie na príjemcu",
    "Pripojené",
    "Odosielanie",
    "Prenos dokončený",
    "Pripojenie zlyhalo alebo bolo zrušené"
  ],
  "sl": [
    "Ustvari zasebno povezavo",
    "Internetno odkrivanje (Google STUN; omrežni naslovi)",
    "Okno naj ostane odprto. Neposredni prenos brez strežniške hrambe.",
    "Priprava…",
    "Čakanje na prejemnika",
    "Povezano",
    "Pošiljanje",
    "Prenos končan",
    "Povezava ni uspela ali je bila preklicana"
  ]
};

export default function ShareCaptureDialog({shot,language,onClose}:{shot:Screenshot;language:string;onClose:()=>void}) {
 const t=shareCopy(language);
 const actions=shareActionCopy(language);
 const recovery=shareRecoveryCopy(language);
 const resumable=shareResumeCopy(language);
 const [,,,legacyTitle]=directCopy[language]??directCopy.en;
 const [createLink,discovery,keepOpen,preparing,waiting,connected,sending,finished,failed]=nativeCopy[language]??nativeCopy.en;
 const directAbort=useRef<AbortController|null>(null);
 const [directBusy,setDirectBusy]=useState(false),[stun,setStun]=useState(false),[directLink,setDirectLink]=useState("");
 const [directEvent,setDirectEvent]=useState<DirectEvent|null>(null);
 const [directCopied,setDirectCopied]=useState(false);
 const [pendingGrant,setPendingGrant]=useState("");
 const [checkpointPassword,setCheckpointPassword]=useState("");
 const [checkpointBusy,setCheckpointBusy]=useState(false);
 const [vaultBusy,setVaultBusy]=useState(false);
 const [cloudBusy,setCloudBusy]=useState(false);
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
 useEffect(()=>{dialog.current?.showModal();return()=>{controller.current?.abort();directAbort.current?.abort();};},[]);
 async function direct(){
  if(directAbort.current||busy||checkpointBusy||vaultBusy||cloudBusy)return;
  const abort=new AbortController();directAbort.current=abort;setDirectBusy(true);setDirectLink("");setDirectEvent(null);setDirectCopied(false);
  let token:string|undefined;
  try{
   const session=await ipc.beginShareMedia(shot.id);token=session.token;abort.signal.throwIfAborted();
   if(session.size!==shot.sizeBytes)throw new Error("Source changed");
   // Redni naziv koristi se i na primateljevoj strani; legacy datoteke
   // zadržavaju svoje izvorne nazive.
   const name=/^Snapvere_[1-9][0-9]*$/.test(shot.name)&&/^(png|jpe?g|webp|gif|mp4)$/i.test(shot.format)
    ? `${shot.name}.${shot.format.toLowerCase()}` : shot.filePath.split(/[\\\\/]/).pop()||shot.name;
   const link=await startDirectShare({name,size:session.size,read:offset=>ipc.readShareChunk(session.token,offset),close:()=>ipc.closeShareMedia(session.token)},stun,abort.signal,event=>{
    setDirectEvent(event);
    if(event.phase==="complete"||event.phase==="failed"){directAbort.current=null;setDirectBusy(false);if(event.phase==="failed")setDirectLink("");}
   });
   if(!abort.signal.aborted&&directAbort.current===abort)setDirectLink(link);
  }catch(error){if(token)await ipc.closeShareMedia(token).catch(()=>{});
   // Otkazivanje native sigurnosne potvrde nije neuspješan prijenos.
   if(!abort.signal.aborted&&String(error)!=="Share cancelled"&&String(error)!=="Error: Share cancelled")
    setDirectEvent({phase:"failed",sent:0,total:shot.sizeBytes});
   setDirectBusy(false);directAbort.current=null;
  }
 }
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
 return <dialog ref={dialog} onCancel={e=>{e.preventDefault();if(!busy&&!checkpointBusy&&!vaultBusy&&!directBusy&&!cloudBusy)onClose();}} aria-labelledby="snapvere-share-title" className="snapvere-brand-dialog snapvere-brand-dialog--share">
  <div className="snapvere-dialog-identity"><BrandMark className="snapvere-dialog-mark"/><span>SNAPVERE</span></div>
  <h2 id="snapvere-share-title" className="mb-2 flex items-center gap-2 text-lg font-semibold"><Share2 size={19} aria-hidden="true"/>{t.title}</h2>
  {!recovered&&<p className="mb-3 truncate text-sm font-medium">{shot.name}</p>}
  {recovered&&<p className="mb-3 text-sm text-muted">{recovery.explanation}</p>}
  <p className="mb-3 text-sm text-muted">{keepOpen}</p>
  <label className="mb-3 flex items-start gap-2 text-xs"><input type="checkbox" checked={stun} disabled={directBusy} onChange={e=>setStun(e.target.checked)}/>{discovery}</label>
  <div className="mb-4 space-y-3"><button type="button" disabled={directBusy||busy||checkpointBusy||vaultBusy||cloudBusy||shot.sizeBytes<1||shot.sizeBytes>8*1024**3} className="snapvere-btn-primary rounded-full px-4 py-2 text-sm disabled:opacity-50" onClick={()=>void direct()}>{createLink}</button>
   {directLink&&<><label className="block text-sm">{t.link}<input readOnly value={directLink} onFocus={e=>e.currentTarget.select()} className="mt-1 w-full rounded-lg border border-border bg-black/15 p-2"/></label><button type="button" className="snapvere-btn-secondary rounded-full px-4 py-2 text-sm" onClick={()=>void navigator.clipboard.writeText(directLink).then(()=>setDirectCopied(true)).catch(()=>setError(true))}>{directCopied?t.copied:t.copy}</button></>}
   {(directBusy||directEvent)&&<BrandNotice severity={directEvent?.phase==="failed"?"error":"info"}>{directEvent?({waiting,connected,sending,complete:finished,failed})[directEvent.phase]:preparing}</BrandNotice>}
   {directEvent?.phase==="sending"&&<progress className="w-full" aria-label={sending} value={directEvent.sent} max={directEvent.total}/>}
   {directBusy&&<button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm" onClick={()=>directAbort.current?.abort()}>{actions.cancel}</button>}
  </div>
  <CloudUploadPanel shot={shot} language={language} disabled={directBusy||busy||checkpointBusy||vaultBusy} onBusy={setCloudBusy}/>
  <h3 className="mb-2 text-sm font-medium">{legacyTitle}</h3>
  <fieldset disabled={directBusy||cloudBusy} className="min-w-0">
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
  </fieldset>
  {notice&&<BrandNotice className="mt-3">{notice}</BrandNotice>}
  {busy&&!result&&<button type="button" onClick={()=>controller.current?.abort()} className="snapvere-btn-secondary mt-3 rounded-full px-4 py-2 text-sm">{actions.cancel}</button>}
  {error&&<BrandNotice severity="error" className="mt-3">{recovery.failed}</BrandNotice>}
  <button type="button" disabled={busy||checkpointBusy||vaultBusy||directBusy||cloudBusy} onClick={onClose} className="snapvere-btn-secondary mt-4 rounded-full px-4 py-2 text-sm disabled:opacity-50">{t.close}</button>
 </dialog>;
}
