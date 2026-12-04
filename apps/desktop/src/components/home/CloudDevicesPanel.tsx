// Snapvere by Brendigo
import {useEffect,useState} from "react";
import {listCloudDevices,revokeCloudDevice,type CloudDevice} from "../../lib/cloudDevices";
import type {Language} from "../../lib/i18n";
import {cloudAccountProfile,cloudSecurityChange,validCloudPassword,validMfaCode} from "../../lib/cloudAccount";
import {cloudSecurityCopy} from "../../lib/cloudSecurityCopy";
type Copy=readonly [string,string,string,string,string,string,string,string,string];
const labels:Record<Language,Copy>={
 en:["Device sessions","Load devices","Current device","Signed in","Expires","Revoke access","Confirm revocation","No active devices","Revocation confirmed"],
 hr:["Sesije uređaja","Učitaj uređaje","Trenutačni uređaj","Prijava","Istječe","Opozovi pristup","Potvrdi opoziv","Nema aktivnih uređaja","Opoziv potvrđen"],
 de:["Gerätesitzungen","Geräte laden","Aktuelles Gerät","Angemeldet","Läuft ab","Zugriff widerrufen","Widerruf bestätigen","Keine aktiven Geräte","Widerruf bestätigt"],
 es:["Sesiones de dispositivos","Cargar dispositivos","Dispositivo actual","Inicio de sesión","Caduca","Revocar acceso","Confirmar revocación","Sin dispositivos activos","Revocación confirmada"],
 fr:["Sessions des appareils","Charger les appareils","Appareil actuel","Connexion","Expire","Révoquer l’accès","Confirmer la révocation","Aucun appareil actif","Révocation confirmée"],
 it:["Sessioni dei dispositivi","Carica dispositivi","Dispositivo attuale","Accesso","Scadenza","Revoca accesso","Conferma revoca","Nessun dispositivo attivo","Revoca confermata"],
 pt:["Sessões de dispositivos","Carregar dispositivos","Dispositivo atual","Início de sessão","Expira","Revogar acesso","Confirmar revogação","Sem dispositivos ativos","Revogação confirmada"],
 nl:["Apparaatsessies","Apparaten laden","Huidig apparaat","Aangemeld","Verloopt","Toegang intrekken","Intrekking bevestigen","Geen actieve apparaten","Intrekking bevestigd"],
 pl:["Sesje urządzeń","Wczytaj urządzenia","Bieżące urządzenie","Zalogowano","Wygasa","Unieważnij dostęp","Potwierdź unieważnienie","Brak aktywnych urządzeń","Unieważnienie potwierdzone"],
 cs:["Relace zařízení","Načíst zařízení","Aktuální zařízení","Přihlášeno","Vyprší","Zrušit přístup","Potvrdit zrušení","Žádná aktivní zařízení","Zrušení potvrzeno"],
 sk:["Relácie zariadení","Načítať zariadenia","Aktuálne zariadenie","Prihlásené","Vyprší","Zrušiť prístup","Potvrdiť zrušenie","Žiadne aktívne zariadenia","Zrušenie potvrdené"],
 sl:["Seje naprav","Naloži naprave","Trenutna naprava","Prijava","Poteče","Prekliči dostop","Potrdi preklic","Ni aktivnih naprav","Preklic potrjen"]
};
type Props={language:Language;disabled:boolean;token:string;accountId:string;deviceSession:boolean;execute:(action:(signal:AbortSignal)=>Promise<void>)=>Promise<void>;report:(message:string)=>void};
export default function CloudDevicesPanel({language,disabled,token,accountId,deviceSession,execute,report}:Props){
 const [title,load,current,created,expires,revoke,confirm,empty,done]=labels[language];
 const [items,setItems]=useState<CloudDevice[]|null>(null),[pending,setPending]=useState("");
 const [password,setPassword]=useState(""),[factor,setFactor]=useState(""),[mfaEnabled,setMfaEnabled]=useState<boolean|null>(null);
 const [, ,passwordLabel,,factorLabel,,,,,,,,,,,,cancel]=cloudSecurityCopy[language];
 useEffect(()=>{setItems(null);setPending("");setPassword("");setFactor("");setMfaEnabled(null);},[token,deviceSession]);
 const button="snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
 const date=(seconds:number)=>new Date(seconds*1000).toLocaleString(language);
 return <details className="mt-2 rounded-lg border border-border p-2">
  <summary className="cursor-pointer font-medium">{title}</summary>
  <button type="button" className={button+" mt-2"} disabled={disabled} onClick={()=>void execute(async signal=>{
    setPending("");setItems(null);setPassword("");setFactor("");setMfaEnabled(null);
    const enabled=deviceSession?(await cloudAccountProfile(token,accountId,signal)).mfaEnabled:null;
    signal.throwIfAborted();
    const devices=await listCloudDevices(token,deviceSession,signal);
    signal.throwIfAborted();setMfaEnabled(enabled);setItems(devices);
  })}>{load}</button>
  {items?.length===0&&<p className="mt-2 text-xs text-muted">{empty}</p>}
  {items?.map(item=><div key={item.id} className="mt-2 rounded-lg border border-border p-2 text-xs">
    <p className="break-all font-medium">{item.id}{item.current?" · "+current:""}</p>
    <p>{created}: {date(item.created)}</p><p>{expires}: {date(item.expires)}</p>
    {deviceSession&&!item.current&&mfaEnabled!==null&&<div className="mt-2 space-y-2">
      {pending===item.id?<form className="space-y-2" onSubmit={event=>{event.preventDefault();void execute(async signal=>{
        const secret=password,mfa=factor.trim();setPassword("");setFactor("");
        await cloudSecurityChange("device_session_revoke",token,{password:secret,mfa,id:item.id},signal);
        signal.throwIfAborted();setPending("");setItems(null);report(done);
        const devices=await listCloudDevices(token,true,signal);signal.throwIfAborted();setItems(devices);
      });}}>
      <label className="block">{passwordLabel}<input className="mt-1 w-full rounded-lg border border-border bg-black/15 p-2" type="password" autoComplete="current-password" maxLength={72} value={password} onChange={e=>setPassword(e.target.value)}/></label>
      {mfaEnabled&&<label className="block">{factorLabel}<input className="mt-1 w-full rounded-lg border border-border bg-black/15 p-2" type="password" autoComplete="one-time-code" maxLength={32} value={factor} onChange={e=>setFactor(e.target.value)}/></label>}
      <div className="flex flex-wrap gap-2"><button className={button} disabled={disabled||!validCloudPassword(password)||mfaEnabled&&!validMfaCode(factor.trim())}>{confirm}</button><button type="button" className={button} onClick={()=>{setPending("");setPassword("");setFactor("");}}>{cancel}</button></div>
      </form>:<button type="button" className={button} disabled={disabled} onClick={()=>{setPending(item.id);setPassword("");setFactor("");}}>{revoke}</button>}
    </div>}
    {!deviceSession&&<div className="mt-2 flex flex-wrap gap-2">
      {pending===item.id?<button type="button" className={button} disabled={disabled} onClick={()=>void execute(async signal=>{
        setPending("");setItems(null);await revokeCloudDevice(token,item.id,signal);signal.throwIfAborted();report(done);
        const devices=await listCloudDevices(token,false,signal);signal.throwIfAborted();setItems(devices);
      })}>{confirm}</button>:<button type="button" className={button} disabled={disabled} onClick={()=>setPending(item.id)}>{revoke}</button>}
    </div>}
  </div>)}
 </details>;
}
