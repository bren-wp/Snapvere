// Snapvere by Brendigo
import {useEffect,useRef,useState} from "react";
import {ipc} from "../../lib/ipc";
import {CLOUD_MAX,listCloudMedia,downloadCloudMedia,syncCloudCapture} from "../../lib/cloudSync";
import type {Screenshot} from "../../lib/types";
import type {Language} from "../../lib/i18n";
const labels:Record<Language,readonly [string,string,string,string,string,string,string,string,string,string]>={
  en:["Automatic Cloud copies","Choose up to 20 loaded originals. Cloud copies are checked every five minutes for up to one hour.","Start session","Stop session","Uploading","Downloading","Next check in five minutes","Session stopped","Transfer failed; retry at next check","Completed"],
  hr:["Automatske Cloud kopije","Odaberite do 20 učitanih originala. Cloud kopije provjeravaju se svakih pet minuta, najdulje jedan sat.","Pokreni sesiju","Zaustavi sesiju","Prijenos u Cloud","Preuzimanje","Sljedeća provjera za pet minuta","Sesija zaustavljena","Prijenos nije uspio; ponovni pokušaj pri sljedećoj provjeri","Dovršeno"],
  de:["Automatische Cloud-Kopien","Bis zu 20 geladene Originale auswählen. Cloud-Kopien werden höchstens eine Stunde lang alle fünf Minuten geprüft.","Sitzung starten","Sitzung stoppen","Hochladen","Herunterladen","Nächste Prüfung in fünf Minuten","Sitzung beendet","Übertragung fehlgeschlagen; erneuter Versuch bei nächster Prüfung","Abgeschlossen"],
  es:["Copias Cloud automáticas","Elige hasta 20 originales cargados. Se comprueban copias cada cinco minutos durante una hora como máximo.","Iniciar sesión","Detener sesión","Subiendo","Descargando","Próxima comprobación en cinco minutos","Sesión detenida","Error de transferencia; reintento en la próxima comprobación","Completado"],
  fr:["Copies Cloud automatiques","Choisissez jusqu’à 20 originaux chargés. Vérification toutes les cinq minutes pendant une heure au maximum.","Démarrer la session","Arrêter la session","Envoi","Téléchargement","Prochaine vérification dans cinq minutes","Session arrêtée","Échec du transfert ; nouvel essai à la prochaine vérification","Terminé"],
  it:["Copie Cloud automatiche","Scegli fino a 20 originali caricati. Controllo ogni cinque minuti per un massimo di un’ora.","Avvia sessione","Arresta sessione","Caricamento","Download","Prossimo controllo tra cinque minuti","Sessione arrestata","Trasferimento non riuscito; nuovo tentativo al prossimo controllo","Completato"],
  pt:["Cópias Cloud automáticas","Escolha até 20 originais carregados. Verificação a cada cinco minutos durante até uma hora.","Iniciar sessão","Parar sessão","Envio","Descarga","Próxima verificação em cinco minutos","Sessão parada","Falha na transferência; nova tentativa na próxima verificação","Concluído"],
  nl:["Automatische Cloudkopieën","Kies maximaal 20 geladen originelen. Controle om de vijf minuten, maximaal één uur.","Sessie starten","Sessie stoppen","Uploaden","Downloaden","Volgende controle over vijf minuten","Sessie gestopt","Overdracht mislukt; opnieuw proberen bij de volgende controle","Voltooid"],
  pl:["Automatyczne kopie Cloud","Wybierz do 20 wczytanych oryginałów. Sprawdzanie co pięć minut przez maksymalnie godzinę.","Rozpocznij sesję","Zatrzymaj sesję","Przesyłanie","Pobieranie","Następna kontrola za pięć minut","Sesja zatrzymana","Transfer nieudany; ponowna próba przy następnej kontroli","Ukończono"],
  cs:["Automatické kopie Cloud","Vyberte až 20 načtených originálů. Kontrola každých pět minut po dobu nejvýše jedné hodiny.","Spustit relaci","Zastavit relaci","Nahrávání","Stahování","Další kontrola za pět minut","Relace zastavena","Přenos se nezdařil; další pokus při příští kontrole","Dokončeno"],
  sk:["Automatické kópie Cloud","Vyberte najviac 20 načítaných originálov. Kontrola každých päť minút najviac jednu hodinu.","Spustiť reláciu","Zastaviť reláciu","Nahrávanie","Sťahovanie","Ďalšia kontrola o päť minút","Relácia zastavená","Prenos zlyhal; ďalší pokus pri nasledujúcej kontrole","Dokončené"],
  sl:["Samodejne kopije Cloud","Izberite do 20 naloženih izvirnikov. Preverjanje vsakih pet minut največ eno uro.","Zaženi sejo","Ustavi sejo","Nalaganje","Prenos","Naslednji pregled čez pet minut","Seja ustavljena","Prenos ni uspel; nov poskus ob naslednjem pregledu","Končano"],
};
function wait(ms:number,signal:AbortSignal){
  return new Promise<void>(resolve=>{
    if(signal.aborted){resolve();return;}
    const done=()=>{clearTimeout(timer);signal.removeEventListener("abort",done);resolve();};
    const timer=setTimeout(done,ms);signal.addEventListener("abort",done,{once:true});
  });
}
export default function CloudCopySession({language,disabled,items,accessToken,onRunning}:{language:Language;disabled:boolean;items:Screenshot[];accessToken:string;onRunning:(value:boolean)=>void}){
  const [title,description,startText,stopText,uploading,downloading,waiting,stopped,failed,completed]=labels[language];
  const [selected,setSelected]=useState<Set<string>>(new Set()),[running,setRunning]=useState(false),[status,setStatus]=useState("");
  const active=useRef<AbortController|null>(null);
  const remoteCursor=useRef(0);
  useEffect(()=>()=>{active.current?.abort();},[]);
  const start=async()=>{
    if(active.current||disabled)return;
    const chosen=items.filter(item=>selected.has(item.id));
    if(chosen.length!==selected.size||chosen.length>20||chosen.reduce((n,item)=>n+item.sizeBytes,0)>CLOUD_MAX){setStatus(failed);return;}
    const abort=new AbortController();active.current=abort;remoteCursor.current=0;setRunning(true);onRunning(true);setStatus("");
    let session:string|null=null;
    let expiry:ReturnType<typeof setTimeout>|undefined;
    try{
      session=await ipc.beginCloudCopySession(chosen.map(item=>item.id));
      if(!session)return;
      const key=session, deadline=Date.now()+3600000, sent=new Set<string>(),received=new Set<string>();
      expiry=setTimeout(()=>abort.abort(),3600000);
      while(!abort.signal.aborted&&Date.now()<deadline){
        let failures=0;
        for(const item of chosen){
          if(sent.has(item.id)||abort.signal.aborted||Date.now()>=deadline)continue;
          let share:string|null=null;
          try{
            const info=await ipc.beginCloudCopyUpload(key,item.id);share=info.token;
            const name=item.filePath.split(/[\\/]/).pop()||item.name+"."+item.format;
            await syncCloudCapture(accessToken,{name,size:info.size,sha256:info.sha256,read:offset=>ipc.readShareChunk(info.token,offset)},abort.signal,offset=>setStatus(uploading+": "+item.name+" · "+Math.floor(100*offset/info.size)+"%"));
            sent.add(item.id);
          }catch{failures++;}finally{if(share)await ipc.closeShareMedia(share).catch(()=>{});}
        }
        if(abort.signal.aborted||Date.now()>=deadline)break;
        try{
          const remote=await listCloudMedia(accessToken,AbortSignal.any([abort.signal,AbortSignal.timeout(60000)]));
          const remaining=remote.filter(file=>!received.has(file.id+":"+file.sha256));
          const pivot=remaining.length?remoteCursor.current%remaining.length:0;
          const batch=[...remaining.slice(pivot),...remaining.slice(0,pivot)].slice(0,20);
          remoteCursor.current=pivot+batch.length;
          for(const file of batch){
            if(abort.signal.aborted||Date.now()>=deadline)break;
            let download:string|null=null;
            try{
              download=await ipc.beginCloudCopyDownload(key,file.id,file.format,file.size,file.sha256);
              if(download){
                const sink=download;
                await downloadCloudMedia(accessToken,file,AbortSignal.any([abort.signal,AbortSignal.timeout(300000)]),async(offset,bytes)=>{
                  let binary="";for(const byte of bytes)binary+=String.fromCharCode(byte);
                  await ipc.writeCloudDownload(sink,offset,btoa(binary));
                },offset=>setStatus(downloading+": "+file.name+" · "+Math.floor(100*offset/file.size)+"%"));
                abort.signal.throwIfAborted();await ipc.finishCloudDownload(sink);download=null;
              }
              received.add(file.id+":"+file.sha256);
            }catch{failures++;}finally{if(download)await ipc.abortCloudDownload(download).catch(()=>{});}
          }
        }catch{failures++;}
        setStatus(completed+": "+sent.size+" ↑ / "+received.size+" ↓ · "+(failures?failed:waiting));
        await wait(Math.min(300000,Math.max(0,deadline-Date.now())),abort.signal);
      }
    }catch{setStatus(failed);}
    finally{if(expiry!==undefined)clearTimeout(expiry);if(session)await ipc.stopCloudCopySession(session).catch(()=>{});active.current=null;setRunning(false);onRunning(false);setStatus(previous=>previous?previous+" · "+stopped:stopped);}
  };
  return <details className="mt-2 rounded-lg border border-border p-2">
    <summary className="cursor-pointer font-medium">{title}</summary>
    <p className="mt-2 text-xs text-muted">{description}</p>
    <div className="mt-2 max-h-40 overflow-auto">
      {items.filter(item=>item.sizeBytes>0&&item.sizeBytes<=CLOUD_MAX).map(item=><label key={item.id} className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={selected.has(item.id)} disabled={running||disabled||(!selected.has(item.id)&&selected.size>=20)} onChange={event=>setSelected(current=>{const next=new Set(current);if(event.target.checked)next.add(item.id);else next.delete(item.id);return next;})}/><span className="break-all">{item.name}</span>
      </label>)}
    </div>
    <button type="button" className="snapvere-btn-secondary mt-2 rounded-full px-3 py-2 text-xs" disabled={disabled||running} onClick={()=>void start()}>{startText}</button>
    {running&&<button type="button" className="snapvere-btn-secondary ml-2 rounded-full px-3 py-2 text-xs" onClick={()=>active.current?.abort()}>{stopText}</button>}
    {status&&<p role="status" className="mt-2 text-xs">{status}</p>}
  </details>;
}
