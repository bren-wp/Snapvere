// Snapvere by Brendigo
import {useEffect,useRef,useState,useSyncExternalStore} from "react";
import {cloudActiveSession} from "../lib/cloudActiveSession";
import {ipc} from "../lib/ipc";
import {syncCloudCapture,CLOUD_MAX} from "../lib/cloudSync";
import {cloudLinkChange,cloudAccountId} from "../lib/cloudAccount";
import {publishCloudShare} from "../lib/cloudShare";
import type {Language} from "../lib/i18n";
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
const cloudMediaLinkLabels:Record<Language,readonly [string,string,string,string,string,string,string]>={
 en:["Share link","Anyone with the link can download this file for up to 24 hours. Creating a link replaces the previous one.","Create link","Revoke link","Copy link","Copied","Link revoked"],
 hr:["Podijeli poveznicu","Svatko s poveznicom može preuzeti datoteku do 24 sata. Nova poveznica zamjenjuje prethodnu.","Stvori poveznicu","Opozovi poveznicu","Kopiraj poveznicu","Kopirano","Poveznica opozvana"],
 de:["Link teilen","Jeder mit dem Link kann die Datei bis zu 24 Stunden herunterladen. Ein neuer Link ersetzt den bisherigen.","Link erstellen","Link widerrufen","Link kopieren","Kopiert","Link widerrufen"],
 es:["Compartir enlace","Cualquier persona con el enlace puede descargar el archivo hasta 24 horas. Un enlace nuevo sustituye al anterior.","Crear enlace","Revocar enlace","Copiar enlace","Copiado","Enlace revocado"],
 fr:["Partager un lien","Toute personne disposant du lien peut télécharger le fichier pendant 24 heures au maximum. Un nouveau lien remplace l’ancien.","Créer un lien","Révoquer le lien","Copier le lien","Copié","Lien révoqué"],
 it:["Condividi link","Chiunque abbia il link può scaricare il file per un massimo di 24 ore. Un nuovo link sostituisce il precedente.","Crea link","Revoca link","Copia link","Copiato","Link revocato"],
 pt:["Partilhar ligação","Qualquer pessoa com a ligação pode descarregar o ficheiro durante até 24 horas. Uma nova ligação substitui a anterior.","Criar ligação","Revogar ligação","Copiar ligação","Copiado","Ligação revogada"],
 nl:["Link delen","Iedereen met de link kan het bestand maximaal 24 uur downloaden. Een nieuwe link vervangt de vorige.","Link maken","Link intrekken","Link kopiëren","Gekopieerd","Link ingetrokken"],
 pl:["Udostępnij link","Każdy z linkiem może pobierać plik przez maksymalnie 24 godziny. Nowy link zastępuje poprzedni.","Utwórz link","Unieważnij link","Kopiuj link","Skopiowano","Link unieważniony"],
 cs:["Sdílet odkaz","Kdokoli s odkazem může soubor stáhnout až 24 hodin. Nový odkaz nahradí předchozí.","Vytvořit odkaz","Zneplatnit odkaz","Kopírovat odkaz","Zkopírováno","Odkaz zneplatněn"],
 sk:["Zdieľať odkaz","Ktokoľvek s odkazom môže súbor stiahnuť až 24 hodín. Nový odkaz nahradí predchádzajúci.","Vytvoriť odkaz","Zrušiť odkaz","Kopírovať odkaz","Skopírované","Odkaz zrušený"],
 sl:["Deli povezavo","Vsak s povezavo lahko prenese datoteko največ 24 ur. Nova povezava nadomesti prejšnjo.","Ustvari povezavo","Prekliči povezavo","Kopiraj povezavo","Kopirano","Povezava preklicana"]
};
const shareLabels:Record<Language,readonly [string,string]>={
 en:["Upload and create link","File saved, but link creation was not confirmed. Retry or revoke the link."],
 hr:["Prenesi i stvori poveznicu","Datoteka je spremljena, ali stvaranje poveznice nije potvrđeno. Pokušajte ponovno ili opozovite poveznicu."],
 de:["Hochladen und Link erstellen","Datei gespeichert, Linkerstellung nicht bestätigt. Erneut versuchen oder Link widerrufen."],
 es:["Subir y crear enlace","Archivo guardado, pero enlace no confirmado. Reintenta o revoca el enlace."],
 fr:["Envoyer et créer un lien","Fichier enregistré, création du lien non confirmée. Réessayez ou révoquez le lien."],
 it:["Carica e crea link","File salvato, creazione del link non confermata. Riprova o revoca il link."],
 pt:["Enviar e criar ligação","Ficheiro guardado, criação da ligação não confirmada. Tente novamente ou revogue a ligação."],
 nl:["Uploaden en link maken","Bestand opgeslagen, aanmaak van de link niet bevestigd. Probeer opnieuw of trek de link in."],
 pl:["Prześlij i utwórz link","Plik zapisany, utworzenie linku niepotwierdzone. Spróbuj ponownie lub unieważnij link."],
 cs:["Nahrát a vytvořit odkaz","Soubor uložen, vytvoření odkazu nepotvrzeno. Zkuste znovu nebo odkaz zneplatněte."],
 sk:["Nahrať a vytvoriť odkaz","Súbor uložený, vytvorenie odkazu nepotvrdené. Skúste znova alebo odkaz zrušte."],
 sl:["Naloži in ustvari povezavo","Datoteka shranjena, ustvarjanje povezave ni potrjeno. Poskusite znova ali prekličite povezavo."]
};
const connectedLabels:Record<Language,string>={
 en:"Using your signed-in device",
 hr:"Koristi se prijavljeni uređaj",
 de:"Angemeldetes Gerät wird verwendet",
 es:"Se utiliza tu dispositivo conectado",
 fr:"Utilisation de votre appareil connecté",
 it:"Uso del dispositivo connesso",
 pt:"A utilizar o dispositivo com sessão iniciada",
 nl:"Uw aangemelde apparaat wordt gebruikt",
 pl:"Używanie zalogowanego urządzenia",
 cs:"Používá se přihlášené zařízení",
 sk:"Používa sa prihlásené zariadenie",
 sl:"Uporablja se prijavljena naprava"
};
export default function CloudUploadPanel({shot,language,disabled,onBusy}:{shot:Screenshot;language:string;disabled:boolean;onBusy:(busy:boolean)=>void}){
  const [title,tokenLabel,upload,stop,preparing,saved,failed]=labels[language]??labels.en;
  const [token,setToken]=useState(""),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[result,setResult]=useState("");
  const [shareTitle,warning,create,revoke,copy,copied,revoked]=cloudMediaLinkLabels[language as Language]??cloudMediaLinkLabels.en;
  const [uploadShare,linkFailed]=shareLabels[language as Language]??shareLabels.en;
  const [link,setLink]=useState(""),[stored,setStored]=useState<{account:string;id:string}|null>(null);
  const accountSession=useSyncExternalStore(cloudActiveSession.subscribe,cloudActiveSession.snapshot);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>{setToken("");setLink("");setStored(null);},[accountSession]);
  const authorized=!!accountSession||/^[0-9a-f]{64}$/.test(token);
  useEffect(()=>()=>{active.current?.abort();},[]);
  const start=async(share=false)=>{
    if(active.current||disabled||!authorized||shot.sizeBytes>CLOUD_MAX||shot.sizeBytes<1)return;
    const abort=new AbortController();active.current=abort;setBusy(true);onBusy(true);setResult("");setProgress(0);setLink("");setStored(null);
    const manual=token;setToken("");
    let session:string|undefined;
    let uploaded=false;
    try{
      const lease=accountSession?cloudActiveSession.lease(accountSession):null;
      const secret=lease?.token??manual;
      const signal=lease?AbortSignal.any([abort.signal,lease.signal]):abort.signal;
      signal.throwIfAborted();
      const info=await ipc.beginShareMedia(shot.id,true);session=info.token;
      signal.throwIfAborted();
      if(info.size!==shot.sizeBytes)throw new Error("Source changed");
      const name=shot.filePath.split(/[\\/]/).pop()||shot.name+"."+shot.format;
      const account=await cloudAccountId(secret,signal);
      if(lease&&account!==lease.account)throw new Error("Different account");
      const send=()=>syncCloudCapture(secret,{name,size:info.size,sha256:info.sha256,read:offset=>ipc.readShareChunk(info.token,offset)},signal,setProgress);
      const record=(id:string)=>{uploaded=true;setStored({account,id});};
      if(share){
        const url=await publishCloudShare(send,id=>cloudLinkChange(secret,id,true,signal),signal,record);
        setLink(url);
      }else{record(await send());}
      setResult(saved);
    }catch{setResult(uploaded&&share?linkFailed:failed);}
    finally{
      if(session)await ipc.closeShareMedia(session).catch(()=>{});
      active.current=null;setBusy(false);onBusy(false);
    }
  };
  const changeLink=async(make:boolean)=>{
    if(active.current||disabled||!stored||!authorized||(accountSession&&accountSession!==stored.account))return;
    const abort=new AbortController();active.current=abort;setBusy(true);onBusy(true);setResult("");
    const manual=token;setToken("");
    try{
      const lease=accountSession?cloudActiveSession.lease(accountSession):null;
      const secret=lease?.token??manual;
      const signal=lease?AbortSignal.any([abort.signal,lease.signal]):abort.signal;
      if(await cloudAccountId(secret,signal)!==stored.account)throw new Error("Different account");
      if(make)setLink("");
      const result=await cloudLinkChange(secret,stored.id,make,signal);
      signal.throwIfAborted();
      setLink(result??"");setResult(make?saved:revoked);
    }catch{setResult(make?linkFailed:failed);}
    finally{active.current=null;setBusy(false);onBusy(false);}
  };
  const button="snapvere-btn-secondary mt-2 rounded-full px-3 py-2 text-sm disabled:opacity-50";
  const canUpload=!disabled&&!busy&&authorized&&shot.sizeBytes<=CLOUD_MAX&&shot.sizeBytes>0;
  const canChange=!disabled&&!busy&&authorized&&(!accountSession||accountSession===stored?.account);
  return <details className="mb-4 rounded-lg border border-border p-3">
    <summary className="cursor-pointer text-sm font-medium">{title}</summary>
    {accountSession?<p className="mt-2 text-xs text-muted">{connectedLabels[language as Language]??connectedLabels.en}</p>:<label className="mt-2 block text-sm">{tokenLabel}<input type="password" autoComplete="off" maxLength={64} disabled={disabled||busy} value={token} onChange={event=>setToken(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-black/15 p-2"/></label>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={!canUpload||!!stored} onClick={()=>void start()}>{upload}</button>
      <button type="button" className={button} disabled={!canUpload||!!stored} onClick={()=>void start(true)}>{uploadShare}</button>
    </div>
    <p className="mt-2 text-xs text-muted">{warning}</p>
    {stored&&<div className="mt-2 flex flex-wrap gap-2">
      <button type="button" className={button} disabled={!canChange} onClick={()=>void changeLink(true)}>{create}</button>
      <button type="button" className={button} disabled={!canChange} onClick={()=>void changeLink(false)}>{revoke}</button>
    </div>}
    {link&&<div className="mt-2"><input readOnly aria-label={shareTitle} value={link} onFocus={event=>event.currentTarget.select()} className="w-full rounded-lg border border-border bg-black/15 p-2 text-xs"/>
      <button type="button" className={button} disabled={disabled||busy} onClick={()=>void navigator.clipboard.writeText(link).then(()=>setResult(copied)).catch(()=>setResult(failed))}>{copy}</button>
    </div>}
    {busy&&<><progress className="mt-2 w-full" aria-label={preparing} max={shot.sizeBytes} value={progress}/><button type="button" className="snapvere-btn-secondary mt-2 rounded-full px-3 py-2 text-sm" onClick={()=>active.current?.abort()}>{stop}</button></>}
    {result&&<p role="status" className="mt-2 text-xs">{result}</p>}
  </details>;
}
