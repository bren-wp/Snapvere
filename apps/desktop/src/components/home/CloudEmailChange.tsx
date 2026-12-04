// Snapvere by Brendigo
import {useState} from "react";
import type {Language} from "../../lib/i18n";
import {cloudSecurityCopy} from "../../lib/cloudSecurityCopy";
import {startCloudEmailChange,finishCloudEmailChange,validCloudPassword,validMfaCode,validCloudSecret} from "../../lib/cloudAccount";
const copy:Record<Language,readonly [string,string,string,string,string,string,string,string]>={
 en:["Change email address","New email address","Send verification codes","Enter the codes sent to both addresses. All device sessions will be signed out after confirmation.","Code from current email","Code from new email","Confirm and sign in again","Cancel"],
 hr:["Promijeni e-mail adresu","Nova e-mail adresa","Pošalji verifikacijske kodove","Unesite kodove poslane na obje adrese. Nakon potvrde svi će uređaji biti odjavljeni.","Kod s trenutne e-mail adrese","Kod s nove e-mail adrese","Potvrdi i ponovno se prijavi","Odustani"],
 de:["E-Mail-Adresse ändern","Neue E-Mail-Adresse","Bestätigungscodes senden","Geben Sie die Codes für beide Adressen ein. Nach der Bestätigung werden alle Gerätesitzungen abgemeldet.","Code der bisherigen E-Mail-Adresse","Code der neuen E-Mail-Adresse","Bestätigen und erneut anmelden","Abbrechen"],
 es:["Cambiar correo electrónico","Nuevo correo electrónico","Enviar códigos de verificación","Introduce los códigos enviados a ambas direcciones. Tras confirmar se cerrarán todas las sesiones de dispositivos.","Código del correo actual","Código del nuevo correo","Confirmar e iniciar sesión de nuevo","Cancelar"],
 fr:["Modifier l’adresse e-mail","Nouvelle adresse e-mail","Envoyer les codes de vérification","Saisissez les codes envoyés aux deux adresses. Toutes les sessions d’appareils seront fermées après confirmation.","Code de l’adresse actuelle","Code de la nouvelle adresse","Confirmer et se reconnecter","Annuler"],
 it:["Cambia indirizzo email","Nuovo indirizzo email","Invia codici di verifica","Inserisci i codici inviati a entrambi gli indirizzi. Dopo la conferma tutte le sessioni dei dispositivi verranno chiuse.","Codice dell’indirizzo attuale","Codice del nuovo indirizzo","Conferma e accedi di nuovo","Annulla"],
 pt:["Alterar endereço de e-mail","Novo endereço de e-mail","Enviar códigos de verificação","Introduza os códigos enviados para ambos os endereços. Após a confirmação todas as sessões dos dispositivos serão encerradas.","Código do e-mail atual","Código do novo e-mail","Confirmar e iniciar sessão novamente","Cancelar"],
 nl:["E-mailadres wijzigen","Nieuw e-mailadres","Verificatiecodes verzenden","Voer de codes voor beide adressen in. Na bevestiging worden alle apparaatsessies afgemeld.","Code van huidig e-mailadres","Code van nieuw e-mailadres","Bevestigen en opnieuw aanmelden","Annuleren"],
 pl:["Zmień adres e-mail","Nowy adres e-mail","Wyślij kody weryfikacyjne","Wpisz kody wysłane na oba adresy. Po potwierdzeniu wszystkie sesje urządzeń zostaną wylogowane.","Kod z obecnego adresu e-mail","Kod z nowego adresu e-mail","Potwierdź i zaloguj się ponownie","Anuluj"],
 cs:["Změnit e-mailovou adresu","Nová e-mailová adresa","Odeslat ověřovací kódy","Zadejte kódy zaslané na obě adresy. Po potvrzení budou všechny relace zařízení odhlášeny.","Kód ze stávajícího e-mailu","Kód z nového e-mailu","Potvrdit a znovu se přihlásit","Zrušit"],
 sk:["Zmeniť e-mailovú adresu","Nová e-mailová adresa","Odoslať overovacie kódy","Zadajte kódy odoslané na obe adresy. Po potvrdení budú všetky relácie zariadení odhlásené.","Kód zo súčasného e-mailu","Kód z nového e-mailu","Potvrdiť a znova sa prihlásiť","Zrušiť"],
 sl:["Spremeni e-poštni naslov","Nov e-poštni naslov","Pošlji potrditveni kodi","Vnesite kodi, poslani na oba naslova. Po potrditvi bodo vse seje naprav odjavljene.","Koda s trenutnega e-poštnega naslova","Koda z novega e-poštnega naslova","Potrdi in se znova prijavi","Prekliči"]
};
type Props={language:Language;token:string;email:string;mfaEnabled:boolean;disabled:boolean;execute:(action:(signal:AbortSignal)=>Promise<void>)=>Promise<void>;onSessionInvalidated:()=>void};
export default function CloudEmailChange({language,token,email,mfaEnabled,disabled,execute,onSessionInvalidated}:Props){
 const [title,newLabel,send,hint,oldLabel,codeLabel,confirm,cancel]=copy[language];
 const [, ,passwordLabel,,factorLabel]=cloudSecurityCopy[language];
 const [next,setNext]=useState(""),[password,setPassword]=useState(""),[factor,setFactor]=useState(""),[sent,setSent]=useState(false),[oldCode,setOldCode]=useState(""),[newCode,setNewCode]=useState("");
 const field="mt-1 w-full rounded-lg border border-border bg-black/15 p-2 text-sm";
 const button="snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
 return <section aria-label={title} className="space-y-3 rounded-lg border border-border p-3">
  <h3 className="font-semibold">{title}</h3>
  {!sent?<form className="space-y-3" onSubmit={event=>{event.preventDefault();void execute(async signal=>{
    const secret=password,mfa=factor.trim();setPassword("");setFactor("");
    await startCloudEmailChange(token,next.trim(),secret,mfa,signal);signal.throwIfAborted();setSent(true);
  });}}>
   <fieldset disabled={disabled} className="space-y-3 min-w-0">
    <label className="block">{newLabel}<input type="email" required autoComplete="email" maxLength={254} className={field} value={next} onChange={event=>setNext(event.target.value)}/></label>
    <label className="block">{passwordLabel}<input type="password" required autoComplete="current-password" maxLength={72} className={field} value={password} onChange={event=>setPassword(event.target.value)}/></label>
    {mfaEnabled&&<label className="block">{factorLabel}<input type="password" autoComplete="one-time-code" maxLength={32} className={field} value={factor} onChange={event=>setFactor(event.target.value)}/></label>}
    <button className={button} disabled={!next.trim()||next.trim().toLowerCase()===email.toLowerCase()||!validCloudPassword(password)||mfaEnabled&&!validMfaCode(factor.trim())}>{send}</button>
   </fieldset>
  </form>:<form className="space-y-3" onSubmit={event=>{event.preventDefault();void execute(async signal=>{
    const previous=oldCode.trim(),fresh=newCode.trim();setOldCode("");setNewCode("");
    await finishCloudEmailChange(token,previous,fresh,signal);onSessionInvalidated();
  });}}>
   <fieldset disabled={disabled} className="space-y-3 min-w-0">
    <p className="text-sm break-all">{email} → {next.trim()}</p><p className="text-xs">{hint}</p>
    <label className="block">{oldLabel}<input type="password" required autoComplete="off" maxLength={64} className={field} value={oldCode} onChange={event=>setOldCode(event.target.value)}/></label>
    <label className="block">{codeLabel}<input type="password" required autoComplete="off" maxLength={64} className={field} value={newCode} onChange={event=>setNewCode(event.target.value)}/></label>
    <div className="flex flex-wrap gap-2"><button className={button} disabled={!validCloudSecret(oldCode.trim())||!validCloudSecret(newCode.trim())||oldCode.trim()===newCode.trim()}>{confirm}</button><button type="button" className={button} onClick={()=>{setSent(false);setOldCode("");setNewCode("");}}>{cancel}</button></div>
   </fieldset>
  </form>}
 </section>;
}
