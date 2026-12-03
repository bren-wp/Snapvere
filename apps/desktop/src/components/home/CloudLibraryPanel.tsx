// Snapvere by Brendigo
import {useEffect,useRef,useState} from "react";
import {ipc} from "../../lib/ipc";
import {listCloudMedia,downloadCloudMedia,type CloudMedia} from "../../lib/cloudSync";
import type {Language} from "../../lib/i18n";
import type {Screenshot} from "../../lib/types";
import CloudCopySession from "./CloudCopySession";
import CloudAccountPanel from "./CloudAccountPanel";
import {cloudAccountStatus,cloudAccountChange,cloudLinkChange} from "../../lib/cloudAccount";
import CloudMediaLinkPanel from "./CloudMediaLinkPanel";
import CloudSessionMemory from "./CloudSessionMemory";
import {forgetCloudSession} from "../../lib/cloudSessionMemory";
import {cloudActiveSession} from "../../lib/cloudActiveSession";
const labels:Record<Language,readonly [string,string,string,string,string,string,string,string,string]>={
  en:["Cloud library","Access token","Load library","Download copy","Stop","Disconnect","Verified copy saved","Cloud operation failed","No Cloud files"],
  hr:["Cloud biblioteka","Pristupni token","Učitaj biblioteku","Preuzmi kopiju","Zaustavi","Odspoji","Provjerena kopija spremljena","Cloud operacija nije uspjela","Nema Cloud datoteka"],
  de:["Cloud-Bibliothek","Zugriffstoken","Bibliothek laden","Kopie herunterladen","Stoppen","Trennen","Geprüfte Kopie gespeichert","Cloud-Vorgang fehlgeschlagen","Keine Cloud-Dateien"],
  es:["Biblioteca Cloud","Token de acceso","Cargar biblioteca","Descargar copia","Detener","Desconectar","Copia verificada guardada","Error de Cloud","No hay archivos Cloud"],
  fr:["Bibliothèque Cloud","Jeton d’accès","Charger la bibliothèque","Télécharger une copie","Arrêter","Déconnecter","Copie vérifiée enregistrée","Échec de l’opération Cloud","Aucun fichier Cloud"],
  it:["Libreria Cloud","Token di accesso","Carica libreria","Scarica copia","Arresta","Disconnetti","Copia verificata salvata","Operazione Cloud non riuscita","Nessun file Cloud"],
  pt:["Biblioteca Cloud","Token de acesso","Carregar biblioteca","Descarregar cópia","Parar","Desligar","Cópia verificada guardada","Falha na operação Cloud","Sem ficheiros Cloud"],
  nl:["Cloudbibliotheek","Toegangstoken","Bibliotheek laden","Kopie downloaden","Stoppen","Verbinding verbreken","Gecontroleerde kopie opgeslagen","Cloudbewerking mislukt","Geen Cloudbestanden"],
  pl:["Biblioteka Cloud","Token dostępu","Wczytaj bibliotekę","Pobierz kopię","Zatrzymaj","Rozłącz","Zapisano zweryfikowaną kopię","Operacja Cloud nie powiodła się","Brak plików Cloud"],
  cs:["Knihovna Cloud","Přístupový token","Načíst knihovnu","Stáhnout kopii","Zastavit","Odpojit","Ověřená kopie uložena","Operace Cloud se nezdařila","Žádné soubory Cloud"],
  sk:["Knižnica Cloud","Prístupový token","Načítať knižnicu","Stiahnuť kópiu","Zastaviť","Odpojiť","Overená kópia uložená","Operácia Cloud zlyhala","Žiadne súbory Cloud"],
  sl:["Knjižnica Cloud","Dostopni žeton","Naloži knjižnico","Prenesi kopijo","Ustavi","Prekini povezavo","Preverjena kopija shranjena","Operacija Cloud ni uspela","Ni datotek Cloud"],
};
export default function CloudLibraryPanel({language,disabled,items}:{language:Language;disabled:boolean;items:Screenshot[]}){
  const [title,access,load,download,stop,disconnect,saved,failed,empty]=labels[language];
  const [input,setInput]=useState(""),[files,setFiles]=useState<CloudMedia[]|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[progress,setProgress]=useState(0),[total,setTotal]=useState(0);
  const [syncRunning,setSyncRunning]=useState(false),[accountId,setAccountId]=useState(""),[deviceSession,setDeviceSession]=useState(false);
  const token=useRef(""),active=useRef<AbortController|null>(null);
  useEffect(()=>()=>{active.current?.abort();token.current="";cloudActiveSession.clear();},[]);
  const run=async(action:(signal:AbortSignal)=>Promise<void>)=>{
    if(active.current||disabled||syncRunning)return;
    const controller=new AbortController();active.current=controller;setBusy(true);setMessage("");setProgress(0);setTotal(0);
    try{await action(controller.signal);}catch{setMessage(failed);}finally{active.current=null;setBusy(false);}
  };
  const connect=async(secret:string,signal:AbortSignal,requireDevice=false)=>{
    cloudActiveSession.clear();token.current="";setInput("");setFiles(null);setAccountId("");setDeviceSession(false);
    const status=await cloudAccountStatus(secret,signal);
    if(requireDevice&&!status.deviceSession)throw new Error("Device session required");
    const media=await listCloudMedia(secret,signal);
    signal.throwIfAborted();token.current=secret;setAccountId(status.account);setDeviceSession(status.deviceSession);setFiles(media);
    if(status.deviceSession)cloudActiveSession.publish(status.account,secret,true);
  };
  const button="snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
  return <details className="mt-2 rounded-lg border border-border px-3 py-2 text-sm">
    <summary className="cursor-pointer font-medium">{title}{syncRunning&&<span aria-hidden="true" className="ml-2 inline-block h-2 w-2 rounded-full bg-accent"/>}</summary>
    <CloudAccountPanel key={files===null?"signed-out":"signed-in"} language={language} disabled={busy||disabled||syncRunning} connected={files!==null} token={token.current}
      execute={run} report={setMessage} accountId={accountId} deviceSession={deviceSession} connect={connect}/>
    <CloudSessionMemory language={language} disabled={busy||disabled||syncRunning} connected={files!==null} deviceSession={deviceSession} token={token.current} execute={run} connect={connect} report={setMessage}/>
    <label className="mt-2 block">{access}<input type="password" maxLength={64} autoComplete="off" disabled={busy||disabled||syncRunning} value={input} onChange={e=>setInput(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-black/15 p-2"/></label>
    <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" className={button} disabled={busy||disabled||syncRunning||(!/^[0-9a-f]{64}$/.test(input)&&!token.current)} onClick={()=>void run(async signal=>{
        const secret=input||token.current;
        await connect(secret,signal);
      })}>{load}</button>
      {files&&<button type="button" className={button} disabled={busy||syncRunning} onClick={()=>void run(async signal=>{if(deviceSession){cloudActiveSession.clear();await cloudAccountChange("session_logout",token.current,{},signal);}token.current="";setInput("");setFiles(null);setAccountId("");setDeviceSession(false);setMessage("");if(deviceSession)forgetCloudSession(localStorage);})}>{disconnect}</button>}
      {busy&&<button type="button" className={button} onClick={()=>active.current?.abort()}>{stop}</button>}
    </div>
    {files&&<CloudCopySession key={accountId} accountId={accountId} language={language} disabled={busy||disabled||syncRunning} items={items} accessToken={token.current} onRunning={setSyncRunning}/>}
    {files?.length===0&&<p className="mt-2 text-muted">{empty}</p>}
    {files?.map(file=><div key={file.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2">
      <span className="min-w-0 break-all text-xs">{file.name} · {(file.size/1048576).toFixed(2)} MiB</span>
      <button type="button" className={button} disabled={busy||disabled||syncRunning} onClick={()=>void run(async signal=>{
        let session:string|null=null;
        try{
          session=await ipc.beginCloudDownload(file.id,file.format,file.size,file.sha256);
          if(!session)return;
          const key=session;setTotal(file.size);
          await downloadCloudMedia(token.current,file,signal,async(offset,bytes)=>{
            let binary="";for(let i=0;i<bytes.length;i++)binary+=String.fromCharCode(bytes[i]);
            await ipc.writeCloudDownload(key,offset,btoa(binary));
          },setProgress);
          signal.throwIfAborted();await ipc.finishCloudDownload(key);session=null;setMessage(saved);
        }finally{if(session)await ipc.abortCloudDownload(session).catch(()=>{});}
      })}>{download}</button>
      <CloudMediaLinkPanel language={language} disabled={busy||disabled||syncRunning} execute={run} fileId={file.id} token={token.current} change={cloudLinkChange}/>
    </div>)}
    {busy&&total>0&&<progress className="mt-2 w-full" aria-label={download} value={progress} max={total}/>}
    {message&&<p role="status" className="mt-2 text-xs">{message}</p>}
  </details>;
}
