// Snapvere by Brendigo
import BrandNotice from "./BrandNotice";
import { useEffect, useRef, useState } from "react";
import { ipc } from "../lib/ipc";
import { SHARE_VAULT_KEY, TRANSFER_VAULT_KEY, protectedPassphraseKey, forgetProtectedPassphrase } from "../lib/shareVault";
import { normalizeLanguage, translate } from "../lib/i18n";

const copy:Record<string,readonly [string,string,string,string,string,string]>={
 en:["Remember with Windows","Use Windows saved passphrase","Forget saved passphrase","Windows protection unavailable or passphrase incorrect.","Forget the Windows-protected passphrase? Your encrypted records will remain.","Passphrase protected by your Windows user account."],
 hr:["Zapamti uz Windows","Upotrijebi spremljenu Windows lozinku","Zaboravi spremljenu lozinku","Windows zaštita nije dostupna ili je lozinka pogrešna.","Zaboraviti lozinku zaštićenu Windowsom? Šifrirani zapisi ostaju.","Lozinka zaštićena vašim Windows korisničkim računom."],
 de:["Mit Windows speichern","Gespeicherte Windows-Passphrase verwenden","Gespeicherte Passphrase vergessen","Windows-Schutz nicht verfügbar oder Passphrase falsch.","Windows-geschützte Passphrase vergessen? Verschlüsselte Einträge bleiben erhalten.","Passphrase durch Ihr Windows-Benutzerkonto geschützt."],
 es:["Recordar con Windows","Usar contraseña guardada en Windows","Olvidar contraseña guardada","Protección de Windows no disponible o contraseña incorrecta.","¿Olvidar la contraseña protegida por Windows? Los registros cifrados se conservarán.","Contraseña protegida por tu cuenta de Windows."],
 fr:["Mémoriser avec Windows","Utiliser la phrase secrète Windows","Oublier la phrase secrète","Protection Windows indisponible ou phrase secrète incorrecte.","Oublier la phrase secrète protégée par Windows ? Les données chiffrées seront conservées.","Phrase secrète protégée par votre compte Windows."],
 it:["Ricorda con Windows","Usa la passphrase salvata in Windows","Dimentica la passphrase","Protezione Windows non disponibile o passphrase errata.","Dimenticare la passphrase protetta da Windows? I dati cifrati restano.","Passphrase protetta dal tuo account Windows."],
 pt:["Memorizar com Windows","Usar frase-passe guardada no Windows","Esquecer frase-passe guardada","Proteção Windows indisponível ou frase-passe incorreta.","Esquecer a frase-passe protegida pelo Windows? Os registos cifrados permanecem.","Frase-passe protegida pela sua conta Windows."],
 nl:["Onthouden met Windows","Opgeslagen Windows-wachtwoord gebruiken","Opgeslagen wachtwoord vergeten","Windows-beveiliging niet beschikbaar of onjuist wachtwoord.","Windows-beveiligd wachtwoord vergeten? Versleutelde gegevens blijven behouden.","Wachtwoord beschermd door uw Windows-account."],
 pl:["Zapamiętaj w Windows","Użyj hasła zapisanego w Windows","Zapomnij zapisane hasło","Ochrona Windows niedostępna lub nieprawidłowe hasło.","Zapomnieć hasło chronione przez Windows? Zaszyfrowane dane pozostaną.","Hasło chronione przez konto Windows."],
 cs:["Zapamatovat ve Windows","Použít heslo uložené ve Windows","Zapomenout uložené heslo","Ochrana Windows není dostupná nebo je heslo nesprávné.","Zapomenout heslo chráněné Windows? Šifrované záznamy zůstanou.","Heslo chráněné vaším účtem Windows."],
 sk:["Zapamätať vo Windows","Použiť heslo uložené vo Windows","Zabudnúť uložené heslo","Ochrana Windows nie je dostupná alebo je heslo nesprávne.","Zabudnúť heslo chránené Windows? Šifrované záznamy zostanú.","Heslo chránené vaším účtom Windows."],
 sl:["Zapomni si v Windows","Uporabi geslo, shranjeno v Windows","Pozabi shranjeno geslo","Zaščita Windows ni na voljo ali je geslo napačno.","Pozabim geslo, zaščiteno z Windows? Šifrirani zapisi ostanejo.","Geslo je zaščiteno z vašim računom Windows."],
};
type Props={
 scope:"history"|"transfer";language:string;password:string;disabled:boolean;
 onPassword:(value:string)=>void;onBusy:(busy:boolean)=>void;validate:(value:string)=>Promise<void>;
};
export default function WindowsVaultPassphrase({scope,language,password,disabled,onPassword,onBusy,validate}:Props){
 const [remember,useSaved,forget,failed,confirmForget,protectedText]=copy[language]??copy.en;
 const [supported,setSupported]=useState(false),[saved,setSaved]=useState(false),[error,setError]=useState(false);
 const running=useRef(false),element=useRef<HTMLDivElement>(null);
 const pendingForget=useRef<string|null>(null);
 const [confirming,setConfirming]=useState(false);
 const key=protectedPassphraseKey(scope);
 const recordKey=scope==="history"?SHARE_VAULT_KEY:TRANSFER_VAULT_KEY;
 useEffect(()=>{
  let active=true;
  pendingForget.current=null;setConfirming(false);
  void ipc.getPlatformCapabilities().then(cap=>{
   if(active&&cap.os==="windows"){
    setSaved(localStorage.getItem(key)!==null);setSupported(true);
   }
  }).catch(()=>{});
  return()=>{active=false;pendingForget.current=null;};
 },[key]);
 if(!supported)return null;
 let hasRecord=false;
 try{hasRecord=localStorage.getItem(recordKey)!==null;}catch{/* no storage fallback */}
 function requestForget(){
  if(running.current||disabled)return;
  try{
   const previous=localStorage.getItem(key);
   if(previous===null){setSaved(false);return;}
   pendingForget.current=previous;setConfirming(true);setError(false);
  }catch{setError(true);}
 }
 function cancelForget(){pendingForget.current=null;setConfirming(false);}
 async function act(action:"remember"|"use"|"forget"){
  if(running.current||disabled)return;
  running.current=true;onBusy(true);setError(false);
  try{
   const previous=localStorage.getItem(key);
   if(action==="remember"){
    if(previous!==null||!hasRecord||password.length<12)throw new Error();
    await validate(password);
    const wrapped=await ipc.protectVaultPassphrase(scope,password);
    if(localStorage.getItem(key)!==previous)throw new Error();
    localStorage.setItem(key,wrapped);setSaved(true);
    onPassword("");
   }else if(action==="use"){
    if(previous===null||!hasRecord)throw new Error();
    const secret=await ipc.unprotectVaultPassphrase(scope,previous);
    await validate(secret);
    if(localStorage.getItem(key)!==previous)throw new Error();
    if(element.current?.closest("details")?.open)onPassword(secret);
   }else if(action==="forget"){
    const confirmed=pendingForget.current;
    cancelForget();
    if(confirmed===null)throw new Error();
    forgetProtectedPassphrase(localStorage,scope,confirmed);
    setSaved(false);onPassword("");
   }
  }catch{setError(true);}
  finally{running.current=false;onBusy(false);}
 }
 return <div ref={element} className="space-y-2">
  {saved&&<p className="text-xs text-muted">{protectedText}</p>}
  <div className="flex flex-wrap gap-2">
   {!saved&&hasRecord&&<button type="button" disabled={disabled||password.length<12} onClick={()=>void act("remember")} className="snapvere-btn-secondary rounded-full px-3 py-1 text-xs disabled:opacity-50">{remember}</button>}
   {saved&&hasRecord&&<button type="button" disabled={disabled||confirming} onClick={()=>void act("use")} className="snapvere-btn-secondary rounded-full px-3 py-1 text-xs disabled:opacity-50">{useSaved}</button>}
   {saved&&!confirming&&<button type="button" disabled={disabled} onClick={requestForget} className="snapvere-btn-secondary rounded-full px-3 py-1 text-xs disabled:opacity-50">{forget}</button>}
  </div>
  {confirming&&<div className="rounded-xl border border-border p-3" role="group" aria-label={confirmForget}>
   <BrandNotice>{confirmForget}</BrandNotice>
   <div className="mt-2 flex flex-wrap gap-2">
    <button type="button" disabled={disabled} onClick={()=>void act("forget")} className="snapvere-btn-secondary rounded-full px-3 py-2 text-xs">{forget}</button>
    <button type="button" onClick={cancelForget} className="snapvere-btn-secondary rounded-full px-3 py-2 text-xs">{translate(normalizeLanguage(language),"Cancel")}</button>
   </div>
  </div>}
  {error&&<BrandNotice severity="error">{failed}</BrandNotice>}
 </div>;
}
