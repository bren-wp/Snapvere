// Snapvere by Brendigo
import {useState} from "react";
import type {Language} from "../../lib/i18n";
import {cloudAccountChange,newCloudSecret,validCloudSecret} from "../../lib/cloudAccount";
type Copy=readonly [string,string,string,string,string,string,string,string,string,string,string,string];
const labels:Record<Language,Copy>={
 en:["Create account","Email","Send verification code","Check your email. The code expires in 15 minutes.","Account ID","Verification code","Password (12–72 bytes)","Access token","Save your account ID and access token securely. Cloud storage requires a separate subscription.","I have saved both credentials.","Verify and create account","Account created."],
 hr:["Izradi račun","E-mail","Pošalji verifikacijski kod","Provjerite e-mail. Kod vrijedi 15 minuta.","ID računa","Verifikacijski kod","Lozinka (12–72 bajta)","Pristupni token","Sigurno spremite ID računa i pristupni token. Cloud pohrana zahtijeva zasebnu pretplatu.","Spremio sam oba podatka.","Potvrdi i izradi račun","Račun je izrađen."],
 de:["Konto erstellen","E-Mail","Bestätigungscode senden","Prüfen Sie Ihre E-Mails. Der Code gilt 15 Minuten.","Konto-ID","Bestätigungscode","Passwort (12–72 Bytes)","Zugriffstoken","Konto-ID und Zugriffstoken sicher speichern. Cloud-Speicher erfordert ein separates Abonnement.","Ich habe beide Daten gespeichert.","Bestätigen und Konto erstellen","Konto erstellt."],
 es:["Crear cuenta","Correo electrónico","Enviar código de verificación","Revisa tu correo. El código caduca en 15 minutos.","ID de cuenta","Código de verificación","Contraseña (12–72 bytes)","Token de acceso","Guarda el ID y el token de forma segura. El almacenamiento Cloud requiere una suscripción independiente.","He guardado ambas credenciales.","Verificar y crear cuenta","Cuenta creada."],
 fr:["Créer un compte","E-mail","Envoyer le code de vérification","Consultez votre messagerie. Le code expire dans 15 minutes.","ID du compte","Code de vérification","Mot de passe (12–72 octets)","Jeton d’accès","Conservez l’ID et le jeton en lieu sûr. Le stockage Cloud nécessite un abonnement distinct.","J’ai enregistré les deux identifiants.","Vérifier et créer le compte","Compte créé."],
 it:["Crea account","Email","Invia codice di verifica","Controlla l’email. Il codice scade tra 15 minuti.","ID account","Codice di verifica","Password (12–72 byte)","Token di accesso","Salva ID e token in modo sicuro. Lo spazio Cloud richiede un abbonamento separato.","Ho salvato entrambe le credenziali.","Verifica e crea account","Account creato."],
 pt:["Criar conta","E-mail","Enviar código de verificação","Consulte o e-mail. O código expira em 15 minutos.","ID da conta","Código de verificação","Palavra-passe (12–72 bytes)","Token de acesso","Guarde o ID e o token em segurança. O armazenamento Cloud exige uma subscrição separada.","Guardei ambas as credenciais.","Verificar e criar conta","Conta criada."],
 nl:["Account maken","E-mail","Verificatiecode versturen","Controleer uw e-mail. De code verloopt na 15 minuten.","Account-ID","Verificatiecode","Wachtwoord (12–72 bytes)","Toegangstoken","Bewaar ID en token veilig. Cloudopslag vereist een apart abonnement.","Ik heb beide gegevens opgeslagen.","Verifiëren en account maken","Account aangemaakt."],
 pl:["Utwórz konto","E-mail","Wyślij kod weryfikacyjny","Sprawdź pocztę. Kod wygasa po 15 minutach.","ID konta","Kod weryfikacyjny","Hasło (12–72 bajty)","Token dostępu","Zapisz ID i token bezpiecznie. Pamięć Cloud wymaga osobnej subskrypcji.","Oba dane zostały zapisane.","Zweryfikuj i utwórz konto","Konto utworzone."],
 cs:["Vytvořit účet","E-mail","Odeslat ověřovací kód","Zkontrolujte e-mail. Kód vyprší za 15 minut.","ID účtu","Ověřovací kód","Heslo (12–72 bajtů)","Přístupový token","ID a token bezpečně uložte. Cloudové úložiště vyžaduje samostatné předplatné.","Oba údaje jsem uložil.","Ověřit a vytvořit účet","Účet vytvořen."],
 sk:["Vytvoriť účet","E-mail","Odoslať overovací kód","Skontrolujte e-mail. Kód vyprší za 15 minút.","ID účtu","Overovací kód","Heslo (12–72 bajtov)","Prístupový token","ID a token bezpečne uložte. Cloudové úložisko vyžaduje samostatné predplatné.","Oba údaje som uložil.","Overiť a vytvoriť účet","Účet vytvorený."],
 sl:["Ustvari račun","E-pošta","Pošlji potrditveno kodo","Preverite e-pošto. Koda poteče po 15 minutah.","ID računa","Potrditvena koda","Geslo (12–72 bajtov)","Dostopni žeton","ID in žeton varno shranite. Shramba Cloud zahteva ločeno naročnino.","Oba podatka sem shranil.","Potrdi in ustvari račun","Račun ustvarjen."]
};
const retryLabels:Record<Language,readonly [string,string,string]>={
 en:["Check or resend code","Start over","If the previous code is still valid, use it. A new code is sent only after expiry."],
 hr:["Provjeri ili ponovno zatraži kod","Počni ispočetka","Ako prethodni kod još vrijedi, koristite ga. Novi se šalje tek nakon isteka."],
 de:["Code prüfen oder erneut anfordern","Neu beginnen","Wenn der vorige Code noch gültig ist, verwenden Sie ihn. Ein neuer wird erst nach Ablauf gesendet."],
 es:["Comprobar o reenviar código","Empezar de nuevo","Si el código anterior sigue vigente, úsalo. Solo se envía otro al caducar."],
 fr:["Vérifier ou renvoyer le code","Recommencer","Utilisez le code précédent s’il est encore valide. Un nouveau code est envoyé après expiration."],
 it:["Controlla o reinvia codice","Ricomincia","Usa il codice precedente se valido. Un nuovo codice viene inviato dopo la scadenza."],
 pt:["Verificar ou reenviar código","Recomeçar","Use o código anterior se ainda for válido. Um novo código só é enviado após expirar."],
 nl:["Code controleren of opnieuw sturen","Opnieuw beginnen","Gebruik de vorige code als die nog geldig is. Een nieuwe wordt pas na afloop verzonden."],
 pl:["Sprawdź lub wyślij kod ponownie","Zacznij od nowa","Użyj poprzedniego kodu, jeśli jest ważny. Nowy jest wysyłany dopiero po wygaśnięciu."],
 cs:["Zkontrolovat nebo znovu odeslat kód","Začít znovu","Použijte předchozí platný kód. Nový se odešle až po vypršení."],
 sk:["Skontrolovať alebo znova odoslať kód","Začať odznova","Použite predchádzajúci platný kód. Nový sa odošle až po vypršaní."],
 sl:["Preveri ali ponovno pošlji kodo","Začni znova","Uporabite prejšnjo veljavno kodo. Nova se pošlje šele po poteku."]
};
export const cloudRegistrationTitle = (language:Language) => labels[language][0];
const confirmationLabels:Record<Language,readonly [string,string]>={
 en:["Confirm password","Passwords do not match."],hr:["Potvrdi lozinku","Lozinke se ne podudaraju."],de:["Passwort bestätigen","Die Passwörter stimmen nicht überein."],
 es:["Confirmar contraseña","Las contraseñas no coinciden."],fr:["Confirmer le mot de passe","Les mots de passe ne correspondent pas."],
 it:["Conferma password","Le password non coincidono."],pt:["Confirmar palavra-passe","As palavras-passe não coincidem."],
 nl:["Bevestig wachtwoord","De wachtwoorden komen niet overeen."],pl:["Potwierdź hasło","Hasła nie są zgodne."],
 cs:["Potvrdit heslo","Hesla se neshodují."],sk:["Potvrdiť heslo","Heslá sa nezhodujú."],sl:["Potrdi geslo","Gesli se ne ujemata."]
};
type Props={language:Language;disabled:boolean;execute:(action:(signal:AbortSignal)=>Promise<void>)=>Promise<void>;
 connect:(token:string,signal:AbortSignal)=>Promise<void>;report:(message:string)=>void};
export default function CloudRegistration({language,disabled,execute,connect,report}:Props){
 const [title,emailLabel,send,sent,accountLabel,codeLabel,passwordLabel,tokenLabel,warning,confirm,finish,done]=labels[language];
 const [email,setEmail]=useState(""),[account,setAccount]=useState(""),[token,setToken]=useState(""),[code,setCode]=useState(""),[password,setPassword]=useState(""),[saved,setSaved]=useState(false);
 const [confirmation,setConfirmation]=useState("");
 const [confirmationLabel,mismatch]=confirmationLabels[language];
 const matching=password===confirmation;
 const field="mt-1 w-full rounded-lg border border-border bg-black/15 p-2 text-sm";
 const button="snapvere-btn-secondary mt-2 rounded-full px-3 py-2 text-xs disabled:opacity-50";
 const bytes=new TextEncoder().encode(password).length;
 const [retry,restart,retryHint]=retryLabels[language];
 return <section aria-label={title} className="space-y-2">
  <fieldset disabled={disabled} className="min-w-0">
   <form onSubmit={event=>{event.preventDefault();void execute(async signal=>{
    const id=account||newCloudSecret().slice(0,32),fresh=token||newCloudSecret();
    if(!account){setAccount(id);setToken(fresh);setSaved(false);}
    await cloudAccountChange("registration_start","",{account:id,email:email.trim()},signal);
    report(account?retryHint:sent);
   });}}>
    <label className="block">{emailLabel}<input className={field} required type="email" maxLength={254} autoComplete="email" value={email} readOnly={!!account} onChange={event=>setEmail(event.target.value)}/></label>
    <button className={button} disabled={!email.trim()}>{account?retry:send}</button>
    {account&&<button type="button" className={button+" ml-2"} onClick={()=>{setAccount("");setToken("");setSaved(false);setCode("");setPassword("");setConfirmation("");report("");}}>{restart}</button>}
   </form>
   {account&&<form onSubmit={event=>{event.preventDefault();void execute(async signal=>{
     if(!matching)return;
     const secret=password,challenge=code.trim();setPassword("");setConfirmation("");setCode("");
     await cloudAccountChange("registration_finish","",{account,email:email.trim(),code:challenge,password:secret,token},signal);
     await connect(token,signal);report(done);setToken("");setSaved(false);
   });}}>
    <p className="mt-2 text-xs text-muted">{retryHint}</p>
    <label className="block">{codeLabel}<input className={field} required type="password" maxLength={64} autoComplete="one-time-code" value={code} onChange={event=>setCode(event.target.value)}/></label>
    <label className="block">{passwordLabel}<input className={field} required type="password" maxLength={72} autoComplete="new-password" value={password} onChange={event=>setPassword(event.target.value)}/></label>
    <label className="block">{confirmationLabel}<input className={field} required type="password" maxLength={72} autoComplete="new-password" value={confirmation} aria-invalid={confirmation.length>0&&!matching} onChange={event=>setConfirmation(event.target.value)}/></label>
    {confirmation.length>0&&!matching&&<p role="alert" className="text-xs text-danger">{mismatch}</p>}
    <p className="mt-2 text-xs text-muted">{warning}</p>
    <label className="block">{accountLabel}<input className={field} readOnly value={account} onFocus={event=>event.currentTarget.select()}/></label>
    <label className="block">{tokenLabel}<input className={field} readOnly value={token} onFocus={event=>event.currentTarget.select()}/></label>
    <label className="mt-2 flex gap-2"><input type="checkbox" checked={saved} onChange={event=>setSaved(event.target.checked)}/>{confirm}</label>
    <button className={button} disabled={!matching||!saved||!validCloudSecret(code.trim())||bytes<12||bytes>72}>{finish}</button>
   </form>}
  </fieldset>
 </section>;
}
