// Snapvere by Brendigo
import {useState} from "react";
import {cloudAccountProfile,updateCloudDisplayName,validCloudDisplayName,validCloudPassword,validMfaCode,type CloudAccountProfile} from "../../lib/cloudAccount";
import type {CloudAccountSection} from "../../lib/cloudAuthCopy";
import type {Language} from "../../lib/i18n";
import CloudEmailChange from "./CloudEmailChange";
import CloudPasswordChange from "./CloudPasswordChange";
import {cloudSecurityCopy} from "../../lib/cloudSecurityCopy";
const profileCopy:Record<Language,readonly [string,string]>={en:["Display name","Save profile"],hr:["Ime za prikaz","Spremi profil"],de:["Anzeigename","Profil speichern"],es:["Nombre visible","Guardar perfil"],fr:["Nom affiché","Enregistrer le profil"],it:["Nome visualizzato","Salva profilo"],pt:["Nome de apresentação","Guardar perfil"],nl:["Weergavenaam","Profiel opslaan"],pl:["Nazwa wyświetlana","Zapisz profil"],cs:["Zobrazované jméno","Uložit profil"],sk:["Zobrazované meno","Uložiť profil"],sl:["Prikazno ime","Shrani profil"]};
const labels:Record<Language,readonly [string,string,string,string,string,string,string,string,string,string,string,string,string,string]>={
 en:["Refresh account details","Email","Not verified","Verified on","Used storage","Storage limit","Uploads allowed","Subscription linked","Two-factor authentication","Account recovery","Accepted policy version","Accepted on","No recorded acceptance","Yes / No"],
 hr:["Osvježi podatke računa","E-mail","Nije potvrđen","Potvrđeno","Zauzeta pohrana","Ograničenje pohrane","Prijenos dopušten","Povezana pretplata","Dvofaktorska autentifikacija","Oporavak računa","Prihvaćena verzija pravila","Prihvaćeno","Nema zapisa o prihvaćanju","Da / Ne"],
 de:["Kontodaten aktualisieren","E-Mail","Nicht bestätigt","Bestätigt am","Belegter Speicher","Speicherlimit","Uploads erlaubt","Abonnement verknüpft","Zwei-Faktor-Authentifizierung","Kontowiederherstellung","Akzeptierte Richtlinienversion","Akzeptiert am","Keine Zustimmung erfasst","Ja / Nein"],
 es:["Actualizar datos de cuenta","Correo electrónico","Sin verificar","Verificado el","Espacio utilizado","Límite de espacio","Subidas permitidas","Suscripción vinculada","Autenticación de dos factores","Recuperación de cuenta","Versión aceptada de la política","Aceptada el","Sin aceptación registrada","Sí / No"],
 fr:["Actualiser les données du compte","E-mail","Non vérifié","Vérifié le","Stockage utilisé","Limite de stockage","Envois autorisés","Abonnement lié","Authentification à deux facteurs","Récupération du compte","Version de la politique acceptée","Acceptée le","Aucune acceptation enregistrée","Oui / Non"],
 it:["Aggiorna dati account","Email","Non verificata","Verificata il","Spazio utilizzato","Limite di spazio","Caricamenti consentiti","Abbonamento collegato","Autenticazione a due fattori","Recupero account","Versione della politica accettata","Accettata il","Nessuna accettazione registrata","Sì / No"],
 pt:["Atualizar dados da conta","E-mail","Não verificado","Verificado em","Espaço utilizado","Limite de armazenamento","Envios permitidos","Subscrição associada","Autenticação de dois fatores","Recuperação da conta","Versão da política aceite","Aceite em","Sem aceitação registada","Sim / Não"],
 nl:["Accountgegevens vernieuwen","E-mail","Niet geverifieerd","Geverifieerd op","Gebruikte opslag","Opslaglimiet","Uploads toegestaan","Abonnement gekoppeld","Tweefactorauthenticatie","Accountherstel","Geaccepteerde beleidsversie","Geaccepteerd op","Geen acceptatie geregistreerd","Ja / Nee"],
 pl:["Odśwież dane konta","E-mail","Niezweryfikowany","Zweryfikowano","Wykorzystane miejsce","Limit miejsca","Przesyłanie dozwolone","Powiązana subskrypcja","Uwierzytelnianie dwuskładnikowe","Odzyskiwanie konta","Zaakceptowana wersja zasad","Zaakceptowano","Brak zapisanej akceptacji","Tak / Nie"],
 cs:["Obnovit údaje účtu","E-mail","Neověřeno","Ověřeno dne","Využité úložiště","Limit úložiště","Nahrávání povoleno","Propojené předplatné","Dvoufaktorové ověřování","Obnovení účtu","Přijatá verze zásad","Přijato dne","Bez zaznamenaného souhlasu","Ano / Ne"],
 sk:["Obnoviť údaje účtu","E-mail","Neoverené","Overené dňa","Využité úložisko","Limit úložiska","Nahrávanie povolené","Prepojené predplatné","Dvojfaktorové overenie","Obnovenie účtu","Prijatá verzia pravidiel","Prijaté dňa","Bez zaznamenaného prijatia","Áno / Nie"],
 sl:["Osveži podatke računa","E-pošta","Ni potrjena","Potrjeno dne","Porabljena shramba","Omejitev shrambe","Nalaganje dovoljeno","Povezana naročnina","Dvofaktorsko preverjanje","Obnovitev računa","Sprejeta različica pravilnika","Sprejeto dne","Ni zapisa o sprejetju","Da / Ne"]
};
export default function CloudAccountOverview({language,mode,token,accountId,deviceSession,disabled,execute,onSessionInvalidated}:{language:Language;mode:CloudAccountSection;token:string;accountId:string;deviceSession:boolean;disabled:boolean;execute:(action:(signal:AbortSignal)=>Promise<void>)=>Promise<void>;onSessionInvalidated:()=>void}){
 const [load,email,unverified,verified,used,quota,uploads,subscription,mfa,recovery,policy,accepted,noConsent,booleanCopy]=labels[language];
 const [profile,setProfile]=useState<CloudAccountProfile|null>(null);
 const [name,setName]=useState(""),[password,setPassword]=useState(""),[factor,setFactor]=useState("");
 const [nameLabel,saveLabel]=profileCopy[language];
 const [, ,passwordLabel,,factorLabel]=cloudSecurityCopy[language];
 const field="mt-1 w-full rounded-lg border border-border bg-black/15 p-2 text-sm";
 const yesNo=booleanCopy.split(" / ");
 const flag=(value:boolean)=>yesNo[value?0:1];
 const date=(value:number)=>new Date(value*1000).toLocaleString(language);
 const bytes=(value:number)=>new Intl.NumberFormat(language,{style:"unit",unit:"byte",unitDisplay:"short"}).format(value);
 const overview=mode==="account";
 const rows:[string,string][]=[];
 if(profile){
   if(overview||mode==="profile"){
     if(profile.displayName)rows.push([nameLabel,profile.displayName]);
     rows.push([email,profile.email??unverified]);
     if(profile.emailVerifiedAt!==null)rows.push([verified,date(profile.emailVerifiedAt)]);
   }
   if(overview||mode==="storage")rows.push([used,bytes(profile.used)],[quota,bytes(profile.quota)],[uploads,flag(profile.uploadAllowed)]);
   if(overview||mode==="subscription")rows.push([subscription,flag(profile.hasSubscription)]);
   if(overview||mode==="security")rows.push([mfa,flag(profile.mfaEnabled)],[recovery,flag(profile.recoveryEnabled)]);
   if(mode==="privacy")rows.push([policy,profile.consent?.version??noConsent],...(profile.consent?[[accepted,date(profile.consent.acceptedAt)] as [string,string]]:[]));
 }
 return <section className="space-y-3">
   <button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50" disabled={disabled} onClick={()=>void execute(async signal=>{
      setProfile(null);const value=await cloudAccountProfile(token,accountId,signal);signal.throwIfAborted();setProfile(value);setName(value.displayName);setPassword("");setFactor("");
   })}>{load}</button>
   {profile&&<dl className="grid gap-2 rounded-lg border border-border p-3 text-sm">{rows.map(([name,value])=><div key={name} className="flex flex-wrap justify-between gap-2"><dt className="text-muted">{name}</dt><dd className="min-w-0 break-all text-right font-medium">{value}</dd></div>)}</dl>}
   {mode==="profile"&&deviceSession&&profile?.email&&<form className="space-y-3 rounded-lg border border-border p-3" onSubmit={event=>{event.preventDefault();void execute(async signal=>{
       const secret=password,code=factor.trim(),displayName=name.trim();setPassword("");setFactor("");
       await updateCloudDisplayName(token,displayName,secret,code,signal);
       const value=await cloudAccountProfile(token,accountId,signal);signal.throwIfAborted();setProfile(value);setName(value.displayName);
   });}}>
     <fieldset disabled={disabled} className="space-y-3">
      <label className="block">{nameLabel}<input className={field} value={name} onChange={event=>setName(event.target.value)} maxLength={160} autoComplete="nickname"/></label>
      <label className="block">{passwordLabel}<input className={field} type="password" autoComplete="current-password" maxLength={72} value={password} onChange={event=>setPassword(event.target.value)} required/></label>
      {profile.mfaEnabled&&<label className="block">{factorLabel}<input className={field} type="password" autoComplete="one-time-code" maxLength={32} value={factor} onChange={event=>setFactor(event.target.value)}/></label>}
      <button className="snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50" disabled={!validCloudDisplayName(name.trim())||name.trim()===profile.displayName||!validCloudPassword(password)||profile.mfaEnabled&&!validMfaCode(factor.trim())}>{saveLabel}</button>
     </fieldset>
   </form>}
   {mode==="security"&&deviceSession&&profile?.email&&<CloudPasswordChange key={profile.email+":"+profile.mfaEnabled} language={language} token={token} mfaEnabled={profile.mfaEnabled} disabled={disabled} execute={execute} onSessionInvalidated={onSessionInvalidated}/>}
   {mode==="profile"&&deviceSession&&profile?.email&&<CloudEmailChange key={profile.email} language={language} token={token} email={profile.email} mfaEnabled={profile.mfaEnabled} disabled={disabled} execute={execute} onSessionInvalidated={onSessionInvalidated}/>}
 </section>;
}
