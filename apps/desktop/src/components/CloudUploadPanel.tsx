// Snapvere by Brendigo
import {useEffect,useRef,useState} from "react";
import {ipc} from "../lib/ipc";
import {syncCloudCapture,CLOUD_MAX} from "../lib/cloudSync";
import type {Screenshot} from "../lib/types";

const labels:Record<string,readonly [string,string,string,string,string,string,string]>={
  en:["Save to Snapvere Cloud","Cloud access token","Upload / resume","Stop","Preparing…","Saved to Cloud","Transfer paused or failed. Retry with the same account to resume."],
  hr:["Spremi u Snapvere Cloud","Cloud pristupni token","Prenesi / nastavi","Zaustavi","Priprema…","Spremljeno u Cloud","Prijenos zaustavljen ili neuspješan. Ponovno pokušajte s istim računom."],
  de:["In Snapvere Cloud speichern","Cloud-Zugriffstoken","Hochladen / fortsetzen","Stoppen","Vorbereitung…","In Cloud gespeichert","Übertragung gestoppt oder fehlgeschlagen. Mit demselben Konto erneut versuchen."],
  es:["Guardar en Snapvere Cloud","Token de acceso Cloud","Subir / reanudar","Detener","Preparando…","Guardado en Cloud","Transferencia pausada o fallida. Reintenta con la misma cuenta."],
  fr:["Enregistrer dans Snapvere Cloud","Jeton d’accès Cloud","Envoyer / reprendre","Arrêter","Préparation…","Enregistré dans Cloud","Transfert arrêté ou échoué. Réessayez avec le même compte."],
  it:["Salva in Snapvere Cloud","Token di accesso Cloud","Carica / riprendi","Arresta","Preparazione…","Salvato in Cloud","Trasferimento interrotto o non riuscito. Riprova con lo stesso account."],
  pt:["Guardar no Snapvere Cloud","Token de acesso Cloud","Enviar / retomar","Parar","A preparar…","Guardado na Cloud","Transferência interrompida ou falhada. Tente novamente com a mesma conta."],
  nl:["Opslaan in Snapvere Cloud","Cloud-toegangstoken","Uploaden / hervatten","Stoppen","Voorbereiden…","Opgeslagen in Cloud","Overdracht gestopt of mislukt. Probeer opnieuw met hetzelfde account."],
  pl:["Zapisz w Snapvere Cloud","Token dostępu Cloud","Prześlij / wznów","Zatrzymaj","Przygotowanie…","Zapisano w Cloud","Transfer zatrzymany lub nieudany. Spróbuj ponownie z tym samym kontem."],
  cs:["Uložit do Snapvere Cloud","Přístupový token Cloud","Nahrát / pokračovat","Zastavit","Příprava…","Uloženo v Cloud","Přenos zastaven nebo selhal. Zkuste znovu se stejným účtem."],
  sk:["Uložiť do Snapvere Cloud","Prístupový token Cloud","Nahrať / pokračovať","Zastaviť","Príprava…","Uložené v Cloud","Prenos zastavený alebo zlyhal. Skúste znova s rovnakým účtom."],
  sl:["Shrani v Snapvere Cloud","Dostopni žeton Cloud","Naloži / nadaljuj","Ustavi","Priprava…","Shranjeno v Cloud","Prenos ustavljen ali neuspešen. Poskusite znova z istim računom."],
};
export default function CloudUploadPanel({shot,language,disabled,onBusy}:{shot:Screenshot;language:string;disabled:boolean;onBusy:(busy:boolean)=>void}){
  const [title,tokenLabel,upload,stop,preparing,saved,failed]=labels[language]??labels.en;
  const [token,setToken]=useState(""),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[result,setResult]=useState("");
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>{active.current?.abort();},[]);
  const start=async()=>{
    if(active.current||disabled||!/^[0-9a-f]{64}$/.test(token)||shot.sizeBytes>CLOUD_MAX||shot.sizeBytes<1)return;
    const abort=new AbortController();active.current=abort;setBusy(true);onBusy(true);setResult("");setProgress(0);
    const secret=token;setToken("");
    let session:string|undefined;
    try{
      const info=await ipc.beginShareMedia(shot.id,true);session=info.token;
      if(info.size!==shot.sizeBytes)throw new Error("Source changed");
      const name=shot.filePath.split(/[\\/]/).pop()||shot.name+"."+shot.format;
      await syncCloudCapture(secret,{name,size:info.size,sha256:info.sha256,read:offset=>ipc.readShareChunk(info.token,offset)},abort.signal,setProgress);
      setResult(saved);
    }catch{setResult(failed);}
    finally{
      if(session)await ipc.closeShareMedia(session).catch(()=>{});
      active.current=null;setBusy(false);onBusy(false);
    }
  };
  return <details className="mb-4 rounded-lg border border-border p-3">
    <summary className="cursor-pointer text-sm font-medium">{title}</summary>
    <label className="mt-2 block text-sm">{tokenLabel}<input type="password" autoComplete="off" maxLength={64} disabled={disabled||busy} value={token} onChange={event=>setToken(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-black/15 p-2"/></label>
    <button type="button" className="snapvere-btn-secondary mt-2 rounded-full px-3 py-2 text-sm disabled:opacity-50" disabled={disabled||busy||!/^[0-9a-f]{64}$/.test(token)||shot.sizeBytes>CLOUD_MAX||shot.sizeBytes<1} onClick={()=>void start()}>{upload}</button>
    {busy&&<><progress className="mt-2 w-full" aria-label={preparing} max={shot.sizeBytes} value={progress}/><button type="button" className="snapvere-btn-secondary mt-2 rounded-full px-3 py-2 text-sm" onClick={()=>active.current?.abort()}>{stop}</button></>}
    {result&&<p role="status" className="mt-2 text-xs">{result}</p>}
  </details>;
}
