// Snapvere by Brendigo
import {useState} from "react";
import type {Language} from "../../lib/i18n";
import {cloudResetTitle,cloudMfaTitle,cloudLegacyResetTitle,type CloudWorkspaceMode} from "../../lib/cloudAuthCopy";
import { mfaPrompt,cloudAccountChange,newCloudSecret,validCloudAccount,validCloudSecret,cloudEmailResetRequest,cloudEmailResetFinish,cloudEmailResetMfa,validRegistrationPassword,validMfaCode} from "../../lib/cloudAccount";
type Copy=readonly [string,string,string,string,string,string,string,string,string,string,string,string];
const labels:Record<Language,Copy>={
 en:["Forgot password?","Account ID","Verified email","Request code","If this account is eligible, a code will be sent to its verified email.","Recovery code from email","New password (12–72 bytes)","Generate new access token","Save the new access token securely. Resetting revokes all old device sessions and the old access token.","I have saved the new token.","Reset password","Password reset completed."],
 hr:["Zaboravljena lozinka?","ID računa","Verificirani e-mail","Zatraži kod","Ako račun ispunjava uvjete, kod će biti poslan na verificirani e-mail.","Kod za oporavak iz e-maila","Nova lozinka (12–72 bajta)","Generiraj novi pristupni token","Sigurno spremite novi pristupni token. Reset poništava sve stare sesije i prethodni pristupni token.","Spremio sam novi token.","Resetiraj lozinku","Lozinka je uspješno resetirana."],
 de:["Passwort vergessen?","Konto-ID","Bestätigte E-Mail","Code anfordern","Wenn das Konto berechtigt ist, wird ein Code an die bestätigte E-Mail gesendet.","Wiederherstellungscode aus E-Mail","Neues Passwort (12–72 Bytes)","Neues Zugriffstoken erzeugen","Neues Token sicher speichern. Die Zurücksetzung widerruft alle alten Sitzungen und das bisherige Token.","Ich habe das neue Token gespeichert.","Passwort zurücksetzen","Passwort zurückgesetzt."],
 es:["¿Olvidaste la contraseña?","ID de cuenta","Correo verificado","Solicitar código","Si la cuenta cumple los requisitos, se enviará un código al correo verificado.","Código de recuperación del correo","Nueva contraseña (12–72 bytes)","Generar nuevo token","Guarda el nuevo token de forma segura. El restablecimiento revoca las sesiones anteriores y el token anterior.","He guardado el nuevo token.","Restablecer contraseña","Contraseña restablecida."],
 fr:["Mot de passe oublié ?","ID du compte","E-mail vérifié","Demander un code","Si le compte est éligible, un code sera envoyé à son e-mail vérifié.","Code de récupération reçu par e-mail","Nouveau mot de passe (12–72 octets)","Générer un nouveau jeton","Conservez le nouveau jeton en lieu sûr. La réinitialisation révoque les anciennes sessions et l’ancien jeton.","J’ai enregistré le nouveau jeton.","Réinitialiser le mot de passe","Mot de passe réinitialisé."],
 it:["Password dimenticata?","ID account","Email verificata","Richiedi codice","Se l’account è idoneo, un codice verrà inviato all’email verificata.","Codice di recupero dall’email","Nuova password (12–72 byte)","Genera nuovo token","Salva il nuovo token in modo sicuro. Il ripristino revoca le vecchie sessioni e il token precedente.","Ho salvato il nuovo token.","Reimposta password","Password reimpostata."],
 pt:["Esqueceu a palavra-passe?","ID da conta","E-mail verificado","Pedir código","Se a conta for elegível, será enviado um código para o e-mail verificado.","Código de recuperação do e-mail","Nova palavra-passe (12–72 bytes)","Gerar novo token","Guarde o novo token em segurança. A reposição revoga as sessões anteriores e o token antigo.","Guardei o novo token.","Repor palavra-passe","Palavra-passe reposta."],
 nl:["Wachtwoord vergeten?","Account-ID","Geverifieerde e-mail","Code aanvragen","Als het account in aanmerking komt, wordt een code naar het geverifieerde e-mailadres gestuurd.","Herstelcode uit e-mail","Nieuw wachtwoord (12–72 bytes)","Nieuw toegangstoken genereren","Bewaar het nieuwe token veilig. Herstel trekt alle oude sessies en het oude token in.","Ik heb het nieuwe token opgeslagen.","Wachtwoord herstellen","Wachtwoord hersteld."],
 pl:["Nie pamiętasz hasła?","ID konta","Zweryfikowany e-mail","Poproś o kod","Jeśli konto spełnia warunki, kod zostanie wysłany na zweryfikowany e-mail.","Kod odzyskiwania z e-maila","Nowe hasło (12–72 bajty)","Wygeneruj nowy token","Zapisz nowy token bezpiecznie. Reset unieważnia stare sesje i poprzedni token.","Nowy token został zapisany.","Zresetuj hasło","Hasło zresetowane."],
 cs:["Zapomenuté heslo?","ID účtu","Ověřený e-mail","Vyžádat kód","Pokud účet splňuje podmínky, kód bude odeslán na ověřený e-mail.","Kód obnovení z e-mailu","Nové heslo (12–72 bajtů)","Vygenerovat nový token","Nový token bezpečně uložte. Obnovení zruší staré relace a předchozí token.","Nový token jsem uložil.","Obnovit heslo","Heslo obnoveno."],
 sk:["Zabudnuté heslo?","ID účtu","Overený e-mail","Vyžiadať kód","Ak účet spĺňa podmienky, kód sa odošle na overený e-mail.","Kód obnovenia z e-mailu","Nové heslo (12–72 bajtov)","Vygenerovať nový token","Nový token bezpečne uložte. Obnovenie zruší staré relácie a predchádzajúci token.","Nový token som uložil.","Obnoviť heslo","Heslo obnovené."],
 sl:["Pozabljeno geslo?","ID računa","Preverjena e-pošta","Zahtevaj kodo","Če račun izpolnjuje pogoje, bo koda poslana na preverjeni e-poštni naslov.","Obnovitvena koda iz e-pošte","Novo geslo (12–72 bajtov)","Ustvari nov žeton","Nov žeton varno shranite. Ponastavitev prekliče stare seje in prejšnji žeton.","Novi žeton sem shranil.","Ponastavi geslo","Geslo ponastavljeno."]
};
type Props={language:Language;disabled:boolean;execute:(action:(signal:AbortSignal)=>Promise<void>)=>Promise<void>;
 connect:(token:string,signal:AbortSignal)=>Promise<void>;report:(message:string)=>void};
export function LegacyCloudPasswordRecovery({language,disabled,execute,connect,report}:Props){
 const [,accountLabel,emailLabel,request,requested,codeLabel,passwordLabel,generate,warning,confirm,reset,done]=labels[language];
 const [account,setAccount]=useState(""),[email,setEmail]=useState(""),[code,setCode]=useState(""),[password,setPassword]=useState("");
 const [token,setToken]=useState(""),[saved,setSaved]=useState(false);
 const [mfa,setMfa]=useState("");
 const field="mt-1 w-full rounded-lg border border-border bg-black/15 p-2 text-sm";
 const button="snapvere-btn-secondary mt-2 rounded-full px-3 py-2 text-xs disabled:opacity-50";
 const eligible=validCloudAccount(account.trim())&&email.trim().length>0;
 const bytes=new TextEncoder().encode(password).length;
 return <section aria-label={cloudLegacyResetTitle(language)} className="space-y-2">
  <fieldset disabled={disabled} className="min-w-0">
   <form onSubmit={event=>{event.preventDefault();void execute(async signal=>{
    await cloudAccountChange("password_reset_request","",{account:account.trim(),email:email.trim()},signal);report(requested);
   });}}>
    <label className="block">{accountLabel}<input className={field} required maxLength={32} autoComplete="off" value={account} onChange={event=>setAccount(event.target.value)}/></label>
    <label className="block">{emailLabel}<input className={field} required type="email" maxLength={254} autoComplete="email" value={email} onChange={event=>setEmail(event.target.value)}/></label>
    <button className={button} disabled={!eligible}>{request}</button>
   </form>
   <form onSubmit={event=>{event.preventDefault();void execute(async signal=>{
    const secret=password,challenge=code.trim(),fresh=token,factor=mfa.trim();
    setPassword("");setCode("");setMfa("");
    await cloudAccountChange("password_reset_finish","",{account:account.trim(),email:email.trim(),code:challenge,password:secret,token:fresh,mfa:factor},signal);
    await connect(fresh,signal);setToken("");setSaved(false);report(done);
   });}}>
    <label className="mt-2 block">{codeLabel}<input className={field} required type="password" maxLength={64} autoComplete="one-time-code" value={code} onChange={event=>setCode(event.target.value)}/></label>
    <label className="block">{passwordLabel}<input className={field} required type="password" maxLength={72} autoComplete="new-password" value={password} onChange={event=>setPassword(event.target.value)}/></label>
    <label className="block">{mfaPrompt[language]}<input className={field} type="password" maxLength={32} autoComplete="one-time-code" value={mfa} onChange={event=>setMfa(event.target.value)}/></label>
    <button type="button" className={button} onClick={()=>{setToken(newCloudSecret());setSaved(false);}}>{generate}</button>
    {token&&<><p className="mt-2 text-xs text-muted">{warning}</p>
      <input className={field} readOnly aria-label={generate} value={token} onFocus={event=>event.currentTarget.select()}/>
      <label className="mt-2 flex gap-2"><input type="checkbox" checked={saved} onChange={event=>setSaved(event.target.checked)}/>{confirm}</label></>}
    <button className={button} disabled={!eligible||!validCloudSecret(code.trim())||bytes<12||bytes>72||!saved||!validCloudSecret(token)}>{reset}</button>
   </form>
  </fieldset>
 </section>;
}

const resetCopy:Record<Language,readonly [string,string,string,string,string]>={
 en:["New password","Confirm password","Passwords do not match.","Use at least 15 characters without repeated patterns. Maximum 72 UTF-8 bytes.","Verification code"],
 hr:["Nova lozinka","Potvrdi lozinku","Lozinke se ne podudaraju.","Najmanje 15 znakova bez ponavljajućih uzoraka. Najviše 72 UTF-8 bajta.","Verifikacijski kod"],
 de:["Neues Passwort","Passwort bestätigen","Die Passwörter stimmen nicht überein.","Mindestens 15 Zeichen ohne Wiederholungsmuster. Höchstens 72 UTF-8-Bytes.","Bestätigungscode"],
 es:["Nueva contraseña","Confirmar contraseña","Las contraseñas no coinciden.","Al menos 15 caracteres sin patrones repetidos. Máximo 72 bytes UTF-8.","Código de verificación"],
 fr:["Nouveau mot de passe","Confirmer le mot de passe","Les mots de passe ne correspondent pas.","Au moins 15 caractères sans motifs répétitifs. Maximum 72 octets UTF-8.","Code de vérification"],
 it:["Nuova password","Conferma password","Le password non coincidono.","Almeno 15 caratteri senza schemi ripetuti. Massimo 72 byte UTF-8.","Codice di verifica"],
 pt:["Nova palavra-passe","Confirmar palavra-passe","As palavras-passe não coincidem.","Pelo menos 15 caracteres sem padrões repetidos. Máximo 72 bytes UTF-8.","Código de verificação"],
 nl:["Nieuw wachtwoord","Bevestig wachtwoord","De wachtwoorden komen niet overeen.","Minstens 15 tekens zonder herhalende patronen. Maximaal 72 UTF-8-bytes.","Verificatiecode"],
 pl:["Nowe hasło","Potwierdź hasło","Hasła nie są zgodne.","Co najmniej 15 znaków bez powtarzających się wzorców. Maksymalnie 72 bajty UTF-8.","Kod weryfikacyjny"],
 cs:["Nové heslo","Potvrdit heslo","Hesla se neshodují.","Nejméně 15 znaků bez opakujících se vzorů. Nejvýše 72 bajtů UTF-8.","Ověřovací kód"],
 sk:["Nové heslo","Potvrdiť heslo","Heslá sa nezhodujú.","Najmenej 15 znakov bez opakujúcich sa vzorov. Najviac 72 bajtov UTF-8.","Overovací kód"],
 sl:["Novo geslo","Potrdi geslo","Gesli se ne ujemata.","Vsaj 15 znakov brez ponavljajočih se vzorcev. Največ 72 bajtov UTF-8.","Potrditvena koda"]
};
type ModernProps=Props&{mode:"recovery"|"reset"|"reset-mfa";onModeChange:(mode:CloudWorkspaceMode)=>void};
export default function CloudPasswordRecovery({language,disabled,execute,connect,report,mode,onModeChange}:ModernProps){
 const [title,,emailLabel,request,requested,codeLabel,,,,,reset,done]=labels[language];
 const [newPassword,confirmPassword,mismatch,hint,factorLabel]=resetCopy[language];
 const [email,setEmail]=useState(""),[code,setCode]=useState(""),[password,setPassword]=useState(""),[confirmation,setConfirmation]=useState("");
 const [pending,setPending]=useState<{challenge:string;token:string}|null>(null),[factor,setFactor]=useState("");
 const field="mt-1 w-full rounded-lg border border-border bg-black/15 p-2 text-sm";
 const button="snapvere-btn-secondary mt-2 rounded-full px-3 py-2 text-xs disabled:opacity-50";
 const matching=password===confirmation;
 const requestCode=()=>void execute(async signal=>{
   await cloudEmailResetRequest(email.trim(),signal);signal.throwIfAborted();report(requested);onModeChange("reset");
 });
 return <section aria-label={mode==="recovery"?title:mode==="reset"?cloudResetTitle(language):cloudMfaTitle(language)} className="space-y-3">
  <fieldset disabled={disabled} className="min-w-0">
   {mode==="recovery"&&<form className="space-y-3" onSubmit={event=>{event.preventDefault();requestCode();}}>
    <label className="block">{emailLabel}<input className={field} required type="email" maxLength={254} autoComplete="email" value={email} onChange={event=>setEmail(event.target.value)}/></label>
    <button className={button} disabled={!email.trim()}>{request}</button>
   </form>}
   {mode==="reset"&&<form className="space-y-3" onSubmit={event=>{event.preventDefault();void execute(async signal=>{
     if(!matching)return;
     const secret=password,proof=code.trim(),fresh=newCloudSecret();setPassword("");setConfirmation("");setCode("");
     const result=await cloudEmailResetFinish(email.trim(),proof,secret,fresh,signal);
     if(result.kind==="mfa"){setPending({challenge:result.challenge,token:fresh});onModeChange("reset-mfa");}
     else{await connect(fresh,signal);report(done);}
   });}}>
    <p className="font-medium break-all">{email}</p>
    <label className="block">{codeLabel}<input className={field} required type="password" maxLength={64} autoComplete="one-time-code" value={code} onChange={event=>setCode(event.target.value)}/></label>
    <label className="block">{newPassword}<input className={field} required type="password" maxLength={72} autoComplete="new-password" value={password} aria-describedby="snapvere-reset-password-hint" onChange={event=>setPassword(event.target.value)}/></label>
    <p id="snapvere-reset-password-hint" className="text-xs text-muted">{hint}</p>
    <label className="block">{confirmPassword}<input className={field} required type="password" maxLength={72} autoComplete="new-password" value={confirmation} aria-invalid={confirmation.length>0&&!matching} onChange={event=>setConfirmation(event.target.value)}/></label>
    {confirmation.length>0&&!matching&&<p role="alert" className="text-xs text-danger">{mismatch}</p>}
    <div className="flex flex-wrap gap-2">
     <button className={button} disabled={!matching||!validRegistrationPassword(password)||!validCloudSecret(code.trim())}>{reset}</button>
     <button type="button" className={button} onClick={requestCode}>{request}</button>
    </div>
   </form>}
   {mode==="reset-mfa"&&pending&&<form className="space-y-3" onSubmit={event=>{event.preventDefault();void execute(async signal=>{
     const proof=factor.trim();setFactor("");
     await cloudEmailResetMfa(email.trim(),pending.challenge,pending.token,proof,signal);
     await connect(pending.token,signal);setPending(null);report(done);
   });}}>
    <label className="block">{factorLabel}<input className={field} required type="password" maxLength={32} autoComplete="one-time-code" value={factor} onChange={event=>setFactor(event.target.value)}/></label>
    <button className={button} disabled={!validMfaCode(factor.trim())}>{reset}</button>
   </form>}
  </fieldset>
 </section>;
}
