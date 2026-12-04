// Snapvere by Brendigo
import {useEffect,useRef,useState} from "react";
import {readCloudCopyPlan,saveCloudCopyPlan,forgetCloudCopyPlan} from "../../lib/cloudCopyPlan";
import {ipc} from "../../lib/ipc";
import {CLOUD_MAX,listCloudMedia,downloadCloudMedia,resumeCloudCapture} from "../../lib/cloudSync";
import {cloudActiveSession} from "../../lib/cloudActiveSession";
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
const planLabels:Record<Language,readonly [string,string,string,string]>={
 en:["Save selection","Clear saved selection","Selection saved. Starting still requires approval and a destination.","Saved selection unavailable or invalid."],
 hr:["Spremi odabir","Obriši spremljeni odabir","Odabir spremljen. Pokretanje i dalje zahtijeva odobrenje i odredište.","Spremljeni odabir nije dostupan ili nije valjan."],
 de:["Auswahl speichern","Gespeicherte Auswahl löschen","Auswahl gespeichert. Start erfordert weiterhin Zustimmung und Zielordner.","Gespeicherte Auswahl nicht verfügbar oder ungültig."],
 es:["Guardar selección","Borrar selección guardada","Selección guardada. Iniciar requiere aprobación y destino.","Selección guardada no disponible o inválida."],
 fr:["Enregistrer la sélection","Effacer la sélection enregistrée","Sélection enregistrée. Le démarrage exige toujours une autorisation et une destination.","Sélection enregistrée indisponible ou invalide."],
 it:["Salva selezione","Cancella selezione salvata","Selezione salvata. L’avvio richiede approvazione e destinazione.","Selezione salvata non disponibile o non valida."],
 pt:["Guardar seleção","Limpar seleção guardada","Seleção guardada. Iniciar exige aprovação e destino.","Seleção guardada indisponível ou inválida."],
 nl:["Selectie opslaan","Opgeslagen selectie wissen","Selectie opgeslagen. Starten vereist nog toestemming en bestemming.","Opgeslagen selectie niet beschikbaar of ongeldig."],
 pl:["Zapisz wybór","Wyczyść zapisany wybór","Wybór zapisany. Uruchomienie nadal wymaga zgody i miejsca docelowego.","Zapisany wybór jest niedostępny lub nieprawidłowy."],
 cs:["Uložit výběr","Vymazat uložený výběr","Výběr uložen. Spuštění stále vyžaduje souhlas a cíl.","Uložený výběr je nedostupný nebo neplatný."],
 sk:["Uložiť výber","Vymazať uložený výber","Výber uložený. Spustenie stále vyžaduje súhlas a cieľ.","Uložený výber je nedostupný alebo neplatný."],
 sl:["Shrani izbor","Počisti shranjeni izbor","Izbor shranjen. Začetek še vedno zahteva odobritev in cilj.","Shranjeni izbor ni na voljo ali ni veljaven."]
};
const offPageLabels:Record<Language,readonly [string,string]>={
 en:["Selected outside current page","Remove from selection"],hr:["Odabrano izvan trenutne stranice","Ukloni iz odabira"],
 de:["Außerhalb der aktuellen Seite ausgewählt","Aus Auswahl entfernen"],es:["Seleccionados fuera de esta página","Quitar de la selección"],
 fr:["Sélection hors de la page actuelle","Retirer de la sélection"],it:["Selezionati fuori dalla pagina corrente","Rimuovi dalla selezione"],
 pt:["Selecionados fora da página atual","Retirar da seleção"],nl:["Geselecteerd buiten huidige pagina","Uit selectie verwijderen"],
 pl:["Wybrane poza bieżącą stroną","Usuń z wyboru"],cs:["Vybráno mimo aktuální stránku","Odebrat z výběru"],
 sk:["Vybrané mimo aktuálnej stránky","Odstrániť z výberu"],sl:["Izbrano zunaj trenutne strani","Odstrani iz izbora"]
};
function wait(ms:number,signal:AbortSignal){
  return new Promise<void>(resolve=>{
    if(signal.aborted){resolve();return;}
    const done=()=>{clearTimeout(timer);signal.removeEventListener("abort",done);resolve();};
    const timer=setTimeout(done,ms);signal.addEventListener("abort",done,{once:true});
  });
}
export default function CloudCopySession({language,disabled,items,accessToken,accountId,deviceSession,onRunning}:{language:Language;disabled:boolean;items:Screenshot[];accessToken:string;accountId:string;deviceSession:boolean;onRunning:(value:boolean)=>void}){
  const [title,description,startText,stopText,uploading,downloading,waiting,stopped,failed,completed]=labels[language];
  const [selected,setSelected]=useState<Set<string>>(new Set()),[running,setRunning]=useState(false),[status,setStatus]=useState("");
  const [savePlan,clearPlan,planSaved,planFailed]=planLabels[language];
  const outsidePage=[...selected].filter(id=>!items.some(item=>item.id===id));
  const [outsideLabel,removeLabel]=offPageLabels[language];
  useEffect(()=>{try{setSelected(new Set(readCloudCopyPlan(localStorage,accountId)));}catch{setSelected(new Set());setStatus(planFailed);}},[accountId,planFailed]);
  const active=useRef<AbortController|null>(null);
  const remoteCursor=useRef(0);
  useEffect(()=>()=>{active.current?.abort();},[]);
  const start=async()=>{
    if(active.current||disabled)return;
    // Native approval resolves every ID against the database, including
    // saved originals outside the current gallery filter/page.
    const chosen=[...selected];
    if(chosen.length>20){setStatus(failed);return;}
    const abort=new AbortController();active.current=abort;remoteCursor.current=0;setRunning(true);onRunning(true);setStatus("");
    let session:string|null=null;
    let expiry:ReturnType<typeof setTimeout>|undefined;
    try{
      const lease=deviceSession?cloudActiveSession.lease(accountId):null;
      if(lease&&lease.token!==accessToken)throw new Error("Cloud session changed");
      const signal=lease?AbortSignal.any([abort.signal,lease.signal]):abort.signal;
      signal.throwIfAborted();
      session=await ipc.beginCloudCopySession(chosen);
      if(!session)return;
      signal.throwIfAborted();
      const key=session, deadline=Date.now()+3600000, sent=new Set<string>(),received=new Set<string>();
      expiry=setTimeout(()=>abort.abort(),3600000);
      while(!signal.aborted&&Date.now()<deadline){
        let failures=0;
        for(const id of chosen){
          if(sent.has(id)||signal.aborted||Date.now()>=deadline)continue;
          let share:string|null=null;
          try{
            const info=await ipc.beginCloudCopyUpload(key,id);share=info.token;
            await resumeCloudCapture(accessToken,{name:info.name,size:info.size,sha256:info.sha256,read:offset=>ipc.readShareChunk(info.token,offset)},signal,offset=>setStatus(uploading+": "+info.name+" · "+Math.floor(100*offset/info.size)+"%"));
            sent.add(id);
          }catch{failures++;}finally{if(share)await ipc.closeShareMedia(share).catch(()=>{});}
        }
        if(signal.aborted||Date.now()>=deadline)break;
        try{
          const remote=await listCloudMedia(accessToken,AbortSignal.any([signal,AbortSignal.timeout(60000)]));
          const remaining=remote.filter(file=>!received.has(file.id+":"+file.sha256));
          const pivot=remaining.length?remoteCursor.current%remaining.length:0;
          const batch=[...remaining.slice(pivot),...remaining.slice(0,pivot)].slice(0,20);
          remoteCursor.current=pivot+batch.length;
          for(const file of batch){
            if(signal.aborted||Date.now()>=deadline)break;
            let download:string|null=null;
            try{
              download=await ipc.beginCloudCopyDownload(key,file.id,file.format,file.size,file.sha256);
              if(download){
                const sink=download;
                await downloadCloudMedia(accessToken,file,AbortSignal.any([signal,AbortSignal.timeout(300000)]),async(offset,bytes)=>{
                  let binary="";for(const byte of bytes)binary+=String.fromCharCode(byte);
                  await ipc.writeCloudDownload(sink,offset,btoa(binary));
                },offset=>setStatus(downloading+": "+file.name+" · "+Math.floor(100*offset/file.size)+"%"));
                signal.throwIfAborted();await ipc.finishCloudDownload(sink);download=null;
              }
              received.add(file.id+":"+file.sha256);
            }catch{failures++;}finally{if(download)await ipc.abortCloudDownload(download).catch(()=>{});}
          }
        }catch{failures++;}
        setStatus(completed+": "+sent.size+" ↑ / "+received.size+" ↓ · "+(failures?failed:waiting));
        await wait(Math.min(300000,Math.max(0,deadline-Date.now())),signal);
      }
    }catch{setStatus(failed);}
    finally{if(expiry!==undefined)clearTimeout(expiry);if(session)await ipc.stopCloudCopySession(session).catch(()=>{});active.current=null;setRunning(false);onRunning(false);setStatus(previous=>previous?previous+" · "+stopped:stopped);}
  };
  return <details className="mt-2 rounded-lg border border-border p-2">
    <summary className="cursor-pointer font-medium">{title}{running&&<span className="ml-2 text-xs text-accent"> · {status||startText}</span>}</summary>
    <p className="mt-2 text-xs text-muted">{description}</p>
    <div className="mt-2 max-h-40 overflow-auto">
      {items.filter(item=>item.sizeBytes>0&&item.sizeBytes<=CLOUD_MAX).map(item=><label key={item.id} className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={selected.has(item.id)} disabled={running||disabled||(!selected.has(item.id)&&selected.size>=20)} onChange={event=>setSelected(current=>{const next=new Set(current);if(event.target.checked)next.add(item.id);else next.delete(item.id);return next;})}/><span className="break-all">{item.name}</span>
      </label>)}
    </div>
    {outsidePage.length>0&&<div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <span>{outsideLabel}: {outsidePage.length}</span>
      <button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2" disabled={disabled||running} onClick={()=>setSelected(current=>new Set([...current].filter(id=>!outsidePage.includes(id))))}>{removeLabel}</button>
    </div>}
    <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2 text-xs" disabled={disabled||running} onClick={()=>{try{saveCloudCopyPlan(localStorage,accountId,[...selected]);setStatus(planSaved);}catch{setStatus(planFailed);}}}>{savePlan}</button>
      <button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2 text-xs" disabled={disabled||running} onClick={()=>{try{forgetCloudCopyPlan(localStorage,accountId);setSelected(new Set());setStatus("");}catch{setStatus(planFailed);}}}>{clearPlan}</button>
    </div>
    <button type="button" className="snapvere-btn-secondary mt-2 rounded-full px-3 py-2 text-xs" disabled={disabled||running} onClick={()=>void start()}>{startText}</button>
    {running&&<button type="button" className="snapvere-btn-secondary ml-2 rounded-full px-3 py-2 text-xs" onClick={()=>active.current?.abort()}>{stopText}</button>}
    {status&&<p role="status" className="mt-2 text-xs">{status}</p>}
  </details>;
}
