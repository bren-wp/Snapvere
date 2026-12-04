// Snapvere by Brendigo
import {useState} from "react";
import type {Language} from "../../lib/i18n";
import {cloudRegistrationTitle,cloudVerifyTitle,type CloudWorkspaceMode} from "../../lib/cloudAuthCopy";
import {cloudRegistrationPolicy,cloudRegistrationStart,cloudRegistrationFinish,newCloudSecret,validCloudSecret,validRegistrationPassword,type CloudRegistrationPolicy} from "../../lib/cloudAccount";
type Copy=readonly [string,string,string,string,string,string,string,string,string,string,string,string,string,string,string,string,string,string];
const labels:Record<Language,Copy>={
 en:["Email","Password","Confirm password","Passwords do not match.","Send verification code","Check your email. The code expires in 15 minutes.","Verification code","Verify and create account","Account created.","Check or resend code","Start over","If the previous code is still valid, use it. A new code is sent only after expiry.","Read terms and privacy policy","Terms of service","Privacy policy","I accept the terms and acknowledge the privacy policy.","Use at least 15 characters; avoid repeated patterns. Maximum 72 UTF-8 bytes.","Policy version"],
 hr:["E-mail","Lozinka","Potvrdi lozinku","Lozinke se ne podudaraju.","Pošalji verifikacijski kod","Provjerite e-mail. Kod vrijedi 15 minuta.","Verifikacijski kod","Potvrdi i izradi račun","Račun je izrađen.","Provjeri ili ponovno zatraži kod","Počni ispočetka","Ako prethodni kod još vrijedi, koristite ga. Novi se šalje tek nakon isteka.","Pročitaj uvjete i politiku privatnosti","Uvjeti korištenja","Politika privatnosti","Prihvaćam uvjete i potvrđujem da sam pročitao politiku privatnosti.","Upotrijebite najmanje 15 znakova bez ponavljajućih uzoraka. Najviše 72 UTF-8 bajta.","Verzija pravila"],
 de:["E-Mail","Passwort","Passwort bestätigen","Die Passwörter stimmen nicht überein.","Bestätigungscode senden","Prüfen Sie Ihre E-Mails. Der Code gilt 15 Minuten.","Bestätigungscode","Bestätigen und Konto erstellen","Konto erstellt.","Code prüfen oder erneut anfordern","Neu beginnen","Wenn der vorige Code noch gültig ist, verwenden Sie ihn. Ein neuer wird erst nach Ablauf gesendet.","Bedingungen und Datenschutz lesen","Nutzungsbedingungen","Datenschutzerklärung","Ich akzeptiere die Bedingungen und habe die Datenschutzerklärung zur Kenntnis genommen.","Mindestens 15 Zeichen ohne Wiederholungsmuster. Höchstens 72 UTF-8-Bytes.","Richtlinienversion"],
 es:["Correo electrónico","Contraseña","Confirmar contraseña","Las contraseñas no coinciden.","Enviar código de verificación","Revisa tu correo. El código caduca en 15 minutos.","Código de verificación","Verificar y crear cuenta","Cuenta creada.","Comprobar o reenviar código","Empezar de nuevo","Si el código anterior sigue vigente, úsalo. Solo se envía otro al caducar.","Leer condiciones y privacidad","Condiciones del servicio","Política de privacidad","Acepto las condiciones y confirmo haber leído la política de privacidad.","Usa al menos 15 caracteres sin patrones repetidos. Máximo 72 bytes UTF-8.","Versión de la política"],
 fr:["E-mail","Mot de passe","Confirmer le mot de passe","Les mots de passe ne correspondent pas.","Envoyer le code de vérification","Consultez votre messagerie. Le code expire dans 15 minutes.","Code de vérification","Vérifier et créer le compte","Compte créé.","Vérifier ou renvoyer le code","Recommencer","Utilisez le code précédent s’il est encore valide. Un nouveau code est envoyé après expiration.","Lire les conditions et la confidentialité","Conditions d’utilisation","Politique de confidentialité","J’accepte les conditions et reconnais avoir lu la politique de confidentialité.","Au moins 15 caractères sans motifs répétitifs. Maximum 72 octets UTF-8.","Version de la politique"],
 it:["Email","Password","Conferma password","Le password non coincidono.","Invia codice di verifica","Controlla l’email. Il codice scade tra 15 minuti.","Codice di verifica","Verifica e crea account","Account creato.","Controlla o reinvia codice","Ricomincia","Usa il codice precedente se valido. Un nuovo codice viene inviato dopo la scadenza.","Leggi condizioni e privacy","Condizioni di servizio","Informativa sulla privacy","Accetto le condizioni e confermo di aver letto l’informativa sulla privacy.","Almeno 15 caratteri senza schemi ripetuti. Massimo 72 byte UTF-8.","Versione dell’informativa"],
 pt:["E-mail","Palavra-passe","Confirmar palavra-passe","As palavras-passe não coincidem.","Enviar código de verificação","Consulte o e-mail. O código expira em 15 minutos.","Código de verificação","Verificar e criar conta","Conta criada.","Verificar ou reenviar código","Recomeçar","Use o código anterior se ainda for válido. Um novo código só é enviado após expirar.","Ler termos e privacidade","Termos do serviço","Política de privacidade","Aceito os termos e confirmo que li a política de privacidade.","Pelo menos 15 caracteres sem padrões repetidos. Máximo de 72 bytes UTF-8.","Versão da política"],
 nl:["E-mail","Wachtwoord","Bevestig wachtwoord","De wachtwoorden komen niet overeen.","Verificatiecode versturen","Controleer uw e-mail. De code verloopt na 15 minuten.","Verificatiecode","Verifiëren en account maken","Account aangemaakt.","Code controleren of opnieuw sturen","Begin opnieuw","Gebruik de vorige code als die nog geldig is. Een nieuwe wordt pas na het verlopen verstuurd.","Lees voorwaarden en privacybeleid","Servicevoorwaarden","Privacybeleid","Ik accepteer de voorwaarden en bevestig dat ik het privacybeleid heb gelezen.","Minstens 15 tekens zonder herhalende patronen. Maximaal 72 UTF-8-bytes.","Beleidsversie"],
 pl:["E-mail","Hasło","Potwierdź hasło","Hasła nie są zgodne.","Wyślij kod weryfikacyjny","Sprawdź pocztę. Kod wygasa po 15 minutach.","Kod weryfikacyjny","Zweryfikuj i utwórz konto","Konto utworzone.","Sprawdź lub wyślij ponownie","Zacznij od nowa","Użyj poprzedniego kodu, jeśli jest ważny. Nowy jest wysyłany dopiero po wygaśnięciu.","Przeczytaj regulamin i politykę prywatności","Regulamin usługi","Polityka prywatności","Akceptuję regulamin i potwierdzam zapoznanie się z polityką prywatności.","Co najmniej 15 znaków bez powtarzających się wzorców. Maksymalnie 72 bajty UTF-8.","Wersja polityki"],
 cs:["E-mail","Heslo","Potvrdit heslo","Hesla se neshodují.","Odeslat ověřovací kód","Zkontrolujte e-mail. Kód vyprší za 15 minut.","Ověřovací kód","Ověřit a vytvořit účet","Účet vytvořen.","Zkontrolovat nebo znovu odeslat kód","Začít znovu","Použijte předchozí platný kód. Nový se odešle až po vypršení.","Přečíst podmínky a soukromí","Podmínky služby","Zásady ochrany osobních údajů","Přijímám podmínky a potvrzuji seznámení se zásadami soukromí.","Nejméně 15 znaků bez opakujících se vzorů. Nejvýše 72 bajtů UTF-8.","Verze zásad"],
 sk:["E-mail","Heslo","Potvrdiť heslo","Heslá sa nezhodujú.","Odoslať overovací kód","Skontrolujte e-mail. Kód vyprší za 15 minút.","Overovací kód","Overiť a vytvoriť účet","Účet vytvorený.","Skontrolovať alebo znova odoslať kód","Začať odznova","Použite predchádzajúci platný kód. Nový sa odošle až po vypršaní.","Prečítať podmienky a súkromie","Podmienky služby","Zásady ochrany osobných údajov","Prijímam podmienky a potvrdzujem oboznámenie so zásadami súkromia.","Najmenej 15 znakov bez opakujúcich sa vzorov. Najviac 72 bajtov UTF-8.","Verzia zásad"],
 sl:["E-pošta","Geslo","Potrdi geslo","Gesli se ne ujemata.","Pošlji potrditveno kodo","Preverite e-pošto. Koda poteče po 15 minutah.","Potrditvena koda","Potrdi in ustvari račun","Račun ustvarjen.","Preveri ali ponovno pošlji kodo","Začni znova","Uporabite prejšnjo veljavno kodo. Nova se pošlje šele po poteku.","Preberi pogoje in zasebnost","Pogoji storitve","Pravilnik o zasebnosti","Sprejemam pogoje in potrjujem, da sem prebral pravilnik o zasebnosti.","Vsaj 15 znakov brez ponavljajočih se vzorcev. Največ 72 bajtov UTF-8.","Različica pravilnika"]
};
type Props={language:Language;disabled:boolean;mode:"register"|"verify";onModeChange:(mode:CloudWorkspaceMode)=>void;
 execute:(action:(signal:AbortSignal)=>Promise<void>)=>Promise<void>;connect:(token:string,signal:AbortSignal)=>Promise<void>;report:(message:string)=>void};
export default function CloudRegistration({language,disabled,mode,onModeChange,execute,connect,report}:Props){
 const [emailLabel,passwordLabel,confirmationLabel,mismatch,send,sent,codeLabel,finish,done,retry,restart,retryHint,readPolicy,terms,privacy,acceptLabel,passwordHint,versionLabel]=labels[language];
 const [email,setEmail]=useState(""),[password,setPassword]=useState(""),[confirmation,setConfirmation]=useState("");
 const [policy,setPolicy]=useState<CloudRegistrationPolicy|null>(null),[accepted,setAccepted]=useState(false);
 const [registration,setRegistration]=useState(""),[token,setToken]=useState(""),[code,setCode]=useState("");
 const field="mt-1 w-full rounded-lg border border-border bg-black/15 p-2 text-sm";
 const button="snapvere-btn-secondary mt-2 rounded-full px-3 py-2 text-xs disabled:opacity-50";
 const matching=password===confirmation;
 const eligible=!!email.trim()&&validRegistrationPassword(password)&&matching&&accepted&&policy!==null;
 const resetDraft=()=>{setRegistration("");setToken("");setCode("");};
 const start=()=>void execute(async signal=>{
   if(!eligible||!policy)return;
   const next=await cloudRegistrationStart(email.trim(),password,policy,signal);
   signal.throwIfAborted();
   if(next!==registration||!token){setRegistration(next);setToken(newCloudSecret());setCode("");}
   report(registration===next?retryHint:sent);
   onModeChange("verify");
 });
 return <section aria-label={mode==="register"?cloudRegistrationTitle(language):cloudVerifyTitle(language)} className="space-y-3">
  <fieldset disabled={disabled} className="min-w-0">
   {mode==="register"?<form className="space-y-3" onSubmit={event=>{event.preventDefault();start();}}>
    <label className="block">{emailLabel}<input className={field} required type="email" maxLength={254} autoComplete="email" value={email} onChange={event=>{setEmail(event.target.value);resetDraft();}}/></label>
    <label className="block">{passwordLabel}<input className={field} required type="password" maxLength={72} autoComplete="new-password" value={password} aria-describedby="snapvere-registration-password-hint" onChange={event=>{setPassword(event.target.value);resetDraft();}}/></label>
    <p id="snapvere-registration-password-hint" className="text-xs text-muted">{passwordHint}</p>
    <label className="block">{confirmationLabel}<input className={field} required type="password" maxLength={72} autoComplete="new-password" value={confirmation} aria-invalid={confirmation.length>0&&!matching} onChange={event=>setConfirmation(event.target.value)}/></label>
    {confirmation.length>0&&!matching&&<p role="alert" className="text-xs text-danger">{mismatch}</p>}
    <button type="button" className={button} onClick={()=>void execute(async signal=>{
      const current=await cloudRegistrationPolicy(signal);signal.throwIfAborted();setPolicy(current);setAccepted(false);
    })}>{readPolicy}</button>
    {policy&&<div className="space-y-2">
      <p className="text-xs text-muted">{versionLabel}: {policy.version}</p>
      <section aria-label={terms} className="max-h-40 overflow-auto rounded-lg border border-border p-3 whitespace-pre-wrap break-words">
        <h3 className="mb-2 font-semibold">{terms}</h3>{policy.terms}
      </section>
      <section aria-label={privacy} className="max-h-40 overflow-auto rounded-lg border border-border p-3 whitespace-pre-wrap break-words">
        <h3 className="mb-2 font-semibold">{privacy}</h3>{policy.privacy}
      </section>
      <label className="flex items-start gap-2"><input type="checkbox" checked={accepted} required onChange={event=>setAccepted(event.target.checked)}/>{acceptLabel}</label>
    </div>}
    <button className={button} disabled={!eligible}>{send}</button>
   </form>:<form className="space-y-3" onSubmit={event=>{event.preventDefault();void execute(async signal=>{
     if(!eligible||!policy||!registration||!validCloudSecret(token)||!validCloudSecret(code.trim()))return;
     await cloudRegistrationFinish(email.trim(),password,policy,registration,code.trim(),token,signal);
     await connect(token,signal);setPassword("");setConfirmation("");setAccepted(false);setPolicy(null);resetDraft();report(done);
   });}}>
    <p className="font-medium break-all">{email}</p>
    <p className="text-xs text-muted">{retryHint}</p>
    <label className="block">{codeLabel}<input className={field} required type="password" maxLength={64} autoComplete="one-time-code" value={code} onChange={event=>setCode(event.target.value)}/></label>
    <div className="flex flex-wrap gap-2">
      <button className={button} disabled={!eligible||!registration||!validCloudSecret(code.trim())||!validCloudSecret(token)}>{finish}</button>
      <button type="button" className={button} disabled={!eligible} onClick={start}>{retry}</button>
      <button type="button" className={button} onClick={()=>{resetDraft();setPassword("");setConfirmation("");setAccepted(false);setPolicy(null);report("");onModeChange("register");}}>{restart}</button>
    </div>
   </form>}
  </fieldset>
 </section>;
}
