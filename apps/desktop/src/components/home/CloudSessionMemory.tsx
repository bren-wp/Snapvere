// Snapvere by Brendigo
import {useEffect,useState} from "react";
import {ipc} from "../../lib/ipc";
import type {Language} from "../../lib/i18n";
import {CLOUD_SESSION_KEY,rememberCloudSession,unlockCloudSessionRecord,forgetCloudSession} from "../../lib/cloudSessionMemory";
const labels:Record<Language,readonly [string,string,string,string,string,string]>={
 en:["Remember this device","Resume saved sign-in","Forget saved sign-in","Protected by your Windows account. Forgetting removes only the local copy; disconnect to revoke access.","Saved sign-in","Saved sign-in removed"],
 hr:["Zapamti ovaj uređaj","Nastavi spremljenu prijavu","Zaboravi spremljenu prijavu","Zaštićeno Windows računom. Zaboravljanje uklanja samo lokalnu kopiju; odspojite se za opoziv pristupa.","Prijava spremljena","Spremljena prijava uklonjena"],
 de:["Dieses Gerät merken","Gespeicherte Anmeldung fortsetzen","Gespeicherte Anmeldung vergessen","Durch Ihr Windows-Konto geschützt. Vergessen entfernt nur die lokale Kopie; trennen Sie die Verbindung zum Widerruf.","Anmeldung gespeichert","Gespeicherte Anmeldung entfernt"],
 es:["Recordar este dispositivo","Reanudar sesión guardada","Olvidar sesión guardada","Protegido por tu cuenta de Windows. Olvidar elimina solo la copia local; desconecta para revocar el acceso.","Sesión guardada","Sesión guardada eliminada"],
 fr:["Mémoriser cet appareil","Reprendre la connexion enregistrée","Oublier la connexion enregistrée","Protégé par votre compte Windows. Oublier supprime seulement la copie locale ; déconnectez-vous pour révoquer l’accès.","Connexion enregistrée","Connexion enregistrée supprimée"],
 it:["Ricorda questo dispositivo","Riprendi accesso salvato","Dimentica accesso salvato","Protetto dall’account Windows. Dimenticare rimuove solo la copia locale; disconnettiti per revocare l’accesso.","Accesso salvato","Accesso salvato rimosso"],
 pt:["Memorizar este dispositivo","Retomar sessão guardada","Esquecer sessão guardada","Protegido pela conta Windows. Esquecer remove apenas a cópia local; desligue para revogar o acesso.","Sessão guardada","Sessão guardada removida"],
 nl:["Dit apparaat onthouden","Opgeslagen aanmelding hervatten","Opgeslagen aanmelding vergeten","Beveiligd door uw Windows-account. Vergeten verwijdert alleen de lokale kopie; verbreek de verbinding om toegang in te trekken.","Aanmelding opgeslagen","Opgeslagen aanmelding verwijderd"],
 pl:["Zapamiętaj urządzenie","Wznów zapisane logowanie","Zapomnij zapisane logowanie","Chronione przez konto Windows. Zapomnienie usuwa tylko lokalną kopię; rozłącz, aby unieważnić dostęp.","Logowanie zapisane","Zapisane logowanie usunięte"],
 cs:["Zapamatovat zařízení","Obnovit uložené přihlášení","Zapomenout uložené přihlášení","Chráněno účtem Windows. Zapomenutí odstraní jen místní kopii; odpojením zrušíte přístup.","Přihlášení uloženo","Uložené přihlášení odstraněno"],
 sk:["Zapamätať zariadenie","Obnoviť uložené prihlásenie","Zabudnúť uložené prihlásenie","Chránené účtom Windows. Zabudnutie odstráni iba miestnu kópiu; odpojením zrušíte prístup.","Prihlásenie uložené","Uložené prihlásenie odstránené"],
 sl:["Zapomni si napravo","Nadaljuj shranjeno prijavo","Pozabi shranjeno prijavo","Zaščiteno z računom Windows. Pozabljanje odstrani le lokalno kopijo; prekinite povezavo za preklic dostopa.","Prijava shranjena","Shranjena prijava odstranjena"]
};
type Props={language:Language;disabled:boolean;connected:boolean;deviceSession:boolean;token:string;
 execute:(action:(signal:AbortSignal)=>Promise<void>)=>Promise<void>;
 connect:(token:string,signal:AbortSignal,requireDevice?:boolean)=>Promise<void>;
 report:(message:string)=>void;
 bindSaved:(wrapped:string|null)=>void};
export default function CloudSessionMemory({language,disabled,connected,deviceSession,token,execute,connect,report,bindSaved}:Props){
 const [remember,resume,forget,explanation,savedText,removedText]=labels[language];
 const [supported,setSupported]=useState(false),[saved,setSaved]=useState(false);
 useEffect(()=>{
  let active=true;
  const refresh=()=>{try{if(active)setSaved(localStorage.getItem(CLOUD_SESSION_KEY)!==null);}catch{if(active)setSaved(false);}};
  void ipc.getPlatformCapabilities().then(cap=>{if(active&&cap.os==="windows"){setSupported(true);refresh();}}).catch(()=>{});
  window.addEventListener("storage",refresh);
  return()=>{active=false;window.removeEventListener("storage",refresh);};
 },[connected]);
 if(!supported)return null;
 const button="snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
 return <div className="mt-2 space-y-2">
  {(saved||(connected&&deviceSession))&&<p className="text-xs text-muted">{explanation}</p>}
  <div className="flex flex-wrap gap-2">
   {connected&&deviceSession&&!saved&&<button type="button" className={button} disabled={disabled} onClick={()=>void execute(async signal=>{
    const wrapped=await rememberCloudSession(localStorage,token,true,value=>ipc.protectVaultPassphrase("cloud-session",value),signal);
    bindSaved(wrapped);setSaved(true);report(savedText);
   })}>{remember}</button>}
   {!connected&&saved&&<button type="button" className={button} disabled={disabled} onClick={()=>void execute(async signal=>{
    const record=await unlockCloudSessionRecord(localStorage,wrapped=>ipc.unprotectVaultPassphrase("cloud-session",wrapped),signal);
    await connect(record.token,signal,true);bindSaved(record.wrapped);
   })}>{resume}</button>}
   {saved&&<button type="button" className={button} disabled={disabled} onClick={()=>void execute(async()=>{
    forgetCloudSession(localStorage);bindSaved(null);setSaved(false);report(removedText);
   })}>{forget}</button>}
  </div>
 </div>;
}
