// Snapvere by Brendigo
import {useEffect,useState} from "react";
import { Mail, LockKeyhole, Eye, EyeOff } from "lucide-react";
import {cloudRememberTitle,cloudMfaTitle,cloudLegacyLoginTitle,type CloudWorkspaceMode} from "../../lib/cloudAuthCopy";
import CloudPasswordRecovery, {LegacyCloudPasswordRecovery} from "./CloudPasswordRecovery";
import CloudRegistration from "./CloudRegistration";
import CloudBillingPanel from "./CloudBillingPanel";
import CloudDevicesPanel from "./CloudDevicesPanel";
import CloudSecurityPanel from "./CloudSecurityPanel";
import type {Language} from "../../lib/i18n";
import {cloudSecurityCopy} from "../../lib/cloudSecurityCopy";
import { mfaPrompt,cloudAccountChange,newCloudSecret,validCloudSecret,validCloudAccount,cloudEmailLogin,cloudEmailMfa,validMfaCode,validCloudPassword} from "../../lib/cloudAccount";
type Copy=readonly [string,string,string,string,string,string,string,string,string,string,string,string,string,string,string,string,string,string];
const labels:Record<Language,Copy>={
 en:["Account","Sign in","Activate invitation","Account ID","Email","Password","Invitation code","Generate access token","Save this token securely before continuing.","I have saved the token.","Set up recovery","Recovery code","Previous recovery code (if configured)","Add email identity","Send verification code","Verification code","Verify email","Sign-in replaces the previous access token on all devices."],
 hr:["Račun","Prijava","Aktiviraj pozivnicu","ID računa","E-mail","Lozinka","Kod pozivnice","Generiraj pristupni token","Sigurno spremite token prije nastavka.","Spremio sam token.","Postavi oporavak","Kod za oporavak","Prethodni kod (ako je postavljen)","Dodaj e-mail identitet","Pošalji verifikacijski kod","Verifikacijski kod","Potvrdi e-mail","Prijava zamjenjuje prethodni pristupni token na svim uređajima."],
 de:["Konto","Anmelden","Einladung aktivieren","Konto-ID","E-Mail","Passwort","Einladungscode","Zugriffstoken erzeugen","Token vor dem Fortfahren sicher speichern.","Ich habe das Token gespeichert.","Wiederherstellung einrichten","Wiederherstellungscode","Bisheriger Code (falls eingerichtet)","E-Mail-Identität hinzufügen","Bestätigungscode senden","Bestätigungscode","E-Mail bestätigen","Die Anmeldung ersetzt das bisherige Zugriffstoken auf allen Geräten."],
 es:["Cuenta","Iniciar sesión","Activar invitación","ID de cuenta","Correo electrónico","Contraseña","Código de invitación","Generar token de acceso","Guarda el token de forma segura antes de continuar.","He guardado el token.","Configurar recuperación","Código de recuperación","Código anterior (si existe)","Añadir identidad de correo","Enviar código de verificación","Código de verificación","Verificar correo","El inicio de sesión sustituye el token anterior en todos los dispositivos."],
 fr:["Compte","Se connecter","Activer une invitation","ID du compte","E-mail","Mot de passe","Code d’invitation","Générer un jeton d’accès","Conservez le jeton en lieu sûr avant de continuer.","J’ai enregistré le jeton.","Configurer la récupération","Code de récupération","Code précédent (si configuré)","Ajouter une identité e-mail","Envoyer le code de vérification","Code de vérification","Vérifier l’e-mail","La connexion remplace le jeton précédent sur tous les appareils."],
 it:["Account","Accedi","Attiva invito","ID account","Email","Password","Codice invito","Genera token di accesso","Salva il token in modo sicuro prima di continuare.","Ho salvato il token.","Configura recupero","Codice di recupero","Codice precedente (se configurato)","Aggiungi identità email","Invia codice di verifica","Codice di verifica","Verifica email","L’accesso sostituisce il token precedente su tutti i dispositivi."],
 pt:["Conta","Iniciar sessão","Ativar convite","ID da conta","E-mail","Palavra-passe","Código de convite","Gerar token de acesso","Guarde o token em segurança antes de continuar.","Guardei o token.","Configurar recuperação","Código de recuperação","Código anterior (se configurado)","Adicionar identidade de e-mail","Enviar código de verificação","Código de verificação","Verificar e-mail","A sessão substitui o token anterior em todos os dispositivos."],
 nl:["Account","Aanmelden","Uitnodiging activeren","Account-ID","E-mail","Wachtwoord","Uitnodigingscode","Toegangstoken genereren","Bewaar het token veilig voordat u doorgaat.","Ik heb het token opgeslagen.","Herstel instellen","Herstelcode","Vorige code (indien ingesteld)","E-mailidentiteit toevoegen","Verificatiecode versturen","Verificatiecode","E-mail verifiëren","Aanmelden vervangt het vorige token op alle apparaten."],
 pl:["Konto","Zaloguj się","Aktywuj zaproszenie","ID konta","E-mail","Hasło","Kod zaproszenia","Wygeneruj token dostępu","Zapisz token bezpiecznie przed kontynuacją.","Token został zapisany.","Skonfiguruj odzyskiwanie","Kod odzyskiwania","Poprzedni kod (jeśli ustawiony)","Dodaj tożsamość e-mail","Wyślij kod weryfikacyjny","Kod weryfikacyjny","Zweryfikuj e-mail","Logowanie zastępuje poprzedni token na wszystkich urządzeniach."],
 cs:["Účet","Přihlásit se","Aktivovat pozvánku","ID účtu","E-mail","Heslo","Kód pozvánky","Vygenerovat přístupový token","Před pokračováním token bezpečně uložte.","Token jsem uložil.","Nastavit obnovení","Kód obnovení","Předchozí kód (je-li nastaven)","Přidat e-mailovou identitu","Odeslat ověřovací kód","Ověřovací kód","Ověřit e-mail","Přihlášení nahradí předchozí token na všech zařízeních."],
 sk:["Účet","Prihlásiť sa","Aktivovať pozvánku","ID účtu","E-mail","Heslo","Kód pozvánky","Vygenerovať prístupový token","Pred pokračovaním token bezpečne uložte.","Token som uložil.","Nastaviť obnovenie","Kód obnovenia","Predchádzajúci kód (ak je nastavený)","Pridať e-mailovú identitu","Odoslať overovací kód","Overovací kód","Overiť e-mail","Prihlásenie nahradí predchádzajúci token na všetkých zariadeniach."],
 sl:["Račun","Prijava","Aktiviraj povabilo","ID računa","E-pošta","Geslo","Koda povabila","Ustvari dostopni žeton","Pred nadaljevanjem varno shranite žeton.","Žeton sem shranil.","Nastavi obnovitev","Obnovitvena koda","Prejšnja koda (če je nastavljena)","Dodaj e-poštno identiteto","Pošlji potrditveno kodo","Potrditvena koda","Potrdi e-pošto","Prijava zamenja prejšnji žeton na vseh napravah."]
};
const sessionCopy:Record<Language,string>={
 en:"Sign in on this device for up to 30 days. Other devices remain connected.",
 hr:"Prijava na ovom uređaju vrijedi do 30 dana. Ostali uređaji ostaju povezani.",
 de:"Auf diesem Gerät bis zu 30 Tage anmelden. Andere Geräte bleiben verbunden.",
 es:"Inicia sesión en este dispositivo durante un máximo de 30 días. Los demás siguen conectados.",
 fr:"Connexion sur cet appareil jusqu’à 30 jours. Les autres appareils restent connectés.",
 it:"Accedi su questo dispositivo per un massimo di 30 giorni. Gli altri restano connessi.",
 pt:"Inicie sessão neste dispositivo durante até 30 dias. Os restantes permanecem ligados.",
 nl:"Meld dit apparaat maximaal 30 dagen aan. Andere apparaten blijven verbonden.",
 pl:"Zaloguj się na tym urządzeniu na maksymalnie 30 dni. Inne pozostają połączone.",
 cs:"Přihlášení na tomto zařízení platí až 30 dní. Ostatní zařízení zůstanou připojena.",
 sk:"Prihlásenie na tomto zariadení platí až 30 dní. Ostatné zariadenia zostanú pripojené.",
 sl:"Prijava na tej napravi velja največ 30 dni. Druge naprave ostanejo povezane."
};
const passwordVisibility:Record<Language,readonly [string,string]>={
 en:["Show password","Hide password"],hr:["Prikaži lozinku","Sakrij lozinku"],de:["Passwort anzeigen","Passwort ausblenden"],
 es:["Mostrar contraseña","Ocultar contraseña"],fr:["Afficher le mot de passe","Masquer le mot de passe"],
 it:["Mostra password","Nascondi password"],pt:["Mostrar palavra-passe","Ocultar palavra-passe"],
 nl:["Wachtwoord tonen","Wachtwoord verbergen"],pl:["Pokaż hasło","Ukryj hasło"],cs:["Zobrazit heslo","Skrýt heslo"],
 sk:["Zobraziť heslo","Skryť heslo"],sl:["Prikaži geslo","Skrij geslo"]
};
type Props={language:Language;disabled:boolean;connected:boolean;token:string;accountId:string;deviceSession:boolean;mode?:CloudWorkspaceMode;onModeChange:(mode:CloudWorkspaceMode)=>void;rememberAvailable:boolean;onSessionInvalidated:()=>void;
 execute:(action:(signal:AbortSignal)=>Promise<void>)=>Promise<void>;
 connect:(token:string,signal:AbortSignal,requireDevice?:boolean,remember?:boolean)=>Promise<void>;
 report:(message:string)=>void};
export default function CloudAccountPanel({language,disabled,connected,token,accountId,deviceSession,execute,connect,report,mode="login",onModeChange,rememberAvailable,onSessionInvalidated}:Props){
 const [title,signIn,activate,accountLabel,emailLabel,passwordLabel,inviteLabel,generate,save,confirmed,recoverySetup,recoveryLabel,previousLabel,enroll,send,codeLabel,verify]=labels[language];
 const [account,setAccount]=useState(""),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[invitation,setInvitation]=useState(""),[next,setNext]=useState(""),[saved,setSaved]=useState(false);
 const [recovery,setRecovery]=useState(""),[previous,setPrevious]=useState(""),[recoverySaved,setRecoverySaved]=useState(false),[proof,setProof]=useState(""),[code,setCode]=useState("");
 const [mfa,setMfa]=useState("");
 const [showPassword,setShowPassword]=useState(false),[remember,setRemember]=useState(false);
 const [pending,setPending]=useState<{email:string;token:string;challenge:string;remember:boolean}|null>(null);
 useEffect(()=>{if(mode!=="mfa"){setPending(null);setMfa("");}},[mode]);
 const field="mt-1 w-full rounded-lg border border-border bg-black/15 p-2 text-sm";
 const button="snapvere-btn-secondary mt-2 rounded-full px-3 py-2 text-xs disabled:opacity-50";
 const submitLogin=()=>void execute(async signal=>{
   const fresh=newCloudSecret(),secret=password,mail=email.trim(),keep=remember&&rememberAvailable;setPassword("");setShowPassword(false);
   const result=await cloudEmailLogin(mail,secret,fresh,signal);
   signal.throwIfAborted();
   if(result.kind==="mfa"){setPending({email:mail,token:fresh,challenge:result.challenge,remember:keep});onModeChange("mfa");}
   else await connect(fresh,signal,true,keep);
 });
 const submitMfa=()=>void execute(async signal=>{
   if(!pending)return;
   const proof=mfa.trim();setMfa("");
   await cloudEmailMfa(pending.email,pending.challenge,pending.token,proof,signal);
   signal.throwIfAborted();
   await connect(pending.token,signal,true,pending.remember);
   setPending(null);
 });
 const submitLegacyLogin=()=>void execute(async signal=>{
   const fresh=newCloudSecret(),secret=password,factor=mfa.trim();setPassword("");setMfa("");setShowPassword(false);
   await cloudAccountChange("device_login","",{account:account.trim(),email:email.trim(),password:secret,token:fresh,mfa:factor},signal);
   await connect(fresh,signal,true);
 });
 return <section aria-label={title} className="space-y-3">
  <fieldset disabled={disabled} className="min-w-0">
   {!connected?<div className="space-y-2">
    {(mode==="login"||mode==="legacy-login")&&<form className={mode==="login"?"snapvere-signin-form":undefined} onSubmit={event=>{event.preventDefault();if(mode==="legacy-login")submitLegacyLogin();else submitLogin();}}>
     {mode==="legacy-login"&&<label className="block">{accountLabel}<input className={field} value={account} onChange={e=>setAccount(e.target.value)} required maxLength={32} autoComplete="off"/></label>}
     <label className="block">{emailLabel}<span className="snapvere-auth-input"><Mail size={20} aria-hidden="true"/><input className={field} type="email" value={email} onChange={e=>setEmail(e.target.value)} required maxLength={254} autoComplete="email"/></span></label>
     <div><label className="block" htmlFor="snapvere-signin-password">{passwordLabel}</label><div className="snapvere-auth-input"><LockKeyhole size={20} aria-hidden="true"/><input id="snapvere-signin-password" className={field} type={showPassword?"text":"password"} value={password} onChange={e=>setPassword(e.target.value)} required minLength={12} maxLength={72} autoComplete="current-password"/><button type="button" aria-pressed={showPassword} aria-label={passwordVisibility[language][showPassword?1:0]} title={passwordVisibility[language][showPassword?1:0]} className="snapvere-auth-password-toggle" onClick={()=>setShowPassword(value=>!value)}>{showPassword?<EyeOff size={20} aria-hidden="true"/>:<Eye size={20} aria-hidden="true"/>}</button></div></div>
     {mode==="legacy-login"&&<><label className="block">{mfaPrompt[language]}<input className={field} type="password" value={mfa} onChange={e=>setMfa(e.target.value)} maxLength={32} autoComplete="one-time-code"/></label>
     <p className="mt-1 text-xs text-muted">{sessionCopy[language]}</p></>}
     {mode==="login"&&rememberAvailable&&<label className="mt-3 flex items-center gap-2"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/>{cloudRememberTitle(language)}</label>}
     <button className={mode==="login"?"snapvere-btn-primary snapvere-auth-submit":button} disabled={(mode==="legacy-login"&&!validCloudAccount(account.trim()))||!email||!validCloudPassword(password)}>{mode==="legacy-login"?cloudLegacyLoginTitle(language):signIn}</button>
    </form>}
    {mode==="mfa"&&pending&&<form aria-label={cloudMfaTitle(language)} onSubmit={event=>{event.preventDefault();submitMfa();}}>
     <label className="block">{cloudSecurityCopy[language][4]}<input className={field} type="password" value={mfa} onChange={e=>setMfa(e.target.value)} required maxLength={32} autoComplete="one-time-code"/></label>
     <button className={button} disabled={!validMfaCode(mfa.trim())}>{signIn}</button>
    </form>}
    {(mode==="register"||mode==="verify")&&<CloudRegistration mode={mode} onModeChange={onModeChange} language={language} disabled={disabled} execute={execute} connect={connect} report={report}/>}
    {(mode==="recovery"||mode==="reset"||mode==="reset-mfa")&&<CloudPasswordRecovery mode={mode} onModeChange={onModeChange} language={language} disabled={disabled} execute={execute} connect={connect} report={report}/>}
    {mode==="legacy-reset"&&<LegacyCloudPasswordRecovery language={language} disabled={disabled} execute={execute} connect={connect} report={report}/>}
    {mode==="legacy"&&<section aria-label={activate}><h3 className="font-medium">{activate}</h3>
     <form onSubmit={event=>{event.preventDefault();void execute(async signal=>{
       const invite=invitation.trim(),fresh=next;setInvitation("");
       await cloudAccountChange("activate",invite,{token:fresh},signal);await connect(fresh,signal);
       setNext("");setSaved(false);
     });}}>
      <label className="block">{inviteLabel}<input className={field} type="password" value={invitation} onChange={e=>setInvitation(e.target.value)} maxLength={64} autoComplete="off" required/></label>
      <button type="button" className={button} onClick={()=>{setNext(newCloudSecret());setSaved(false);}}>{generate}</button>
      {next&&<><p className="mt-1 text-xs">{save}</p><input className={field} aria-label={generate} readOnly value={next} onFocus={e=>e.currentTarget.select()}/>
      <label className="mt-1 flex items-center gap-2"><input type="checkbox" checked={saved} onChange={e=>setSaved(e.target.checked)}/>{confirmed}</label></>}
      <button className={button} disabled={!saved||!validCloudSecret(next)||!validCloudSecret(invitation.trim())}>{activate}</button>
     </form>
    </section>}
   </div>:<div className="space-y-2">
    {mode==="devices"&&<CloudDevicesPanel accountId={accountId} language={language} disabled={disabled} token={token} deviceSession={deviceSession} execute={execute} report={report}/>}
    {mode==="subscription"&&<CloudBillingPanel language={language} disabled={disabled} token={token} accountId={accountId} deviceSession={deviceSession} execute={execute}/>}
    {mode==="security"&&deviceSession&&<CloudSecurityPanel language={language} disabled={disabled} token={token} accountId={accountId} execute={execute} report={report} onSessionInvalidated={onSessionInvalidated}/>}
    {mode==="security"&&!deviceSession&&<><details><summary className="cursor-pointer">{recoverySetup}</summary>
     <form onSubmit={event=>{event.preventDefault();void execute(async signal=>{
       const old=previous.trim(),fresh=recovery;setPrevious("");
       await cloudAccountChange("recovery_setup",token,{code:fresh,previous:old},signal);setRecovery("");setRecoverySaved(false);report(recoverySetup+" ✓");
     });}}>
      <label className="block">{previousLabel}<input className={field} type="password" value={previous} onChange={e=>setPrevious(e.target.value)} maxLength={64} autoComplete="off"/></label>
      <button type="button" className={button} onClick={()=>{setRecovery(newCloudSecret());setRecoverySaved(false);}}>{recoveryLabel}</button>
      {recovery&&<><p className="mt-1 text-xs">{save}</p><input className={field} aria-label={recoveryLabel} readOnly value={recovery} onFocus={e=>e.currentTarget.select()}/>
      <label className="mt-1 flex gap-2"><input type="checkbox" checked={recoverySaved} onChange={e=>setRecoverySaved(e.target.checked)}/>{confirmed}</label></>}
      <button className={button} disabled={!recoverySaved||!validCloudSecret(recovery)}>{recoverySetup}</button>
     </form>
    </details>
    <details><summary className="cursor-pointer">{enroll}</summary>
      <form onSubmit={event=>{event.preventDefault();void execute(async signal=>{
        const secret=password,old=proof.trim();setPassword("");setProof("");
        await cloudAccountChange("identity_enroll",token,{email:email.trim(),password:secret,recovery:old},signal);report(send+" ✓");
      });}}>
       <label className="block">{emailLabel}<input className={field} type="email" value={email} onChange={e=>setEmail(e.target.value)} required maxLength={254} autoComplete="email"/></label>
       <label className="block">{passwordLabel}<input className={field} type="password" value={password} onChange={e=>setPassword(e.target.value)} required minLength={12} maxLength={72} autoComplete="new-password"/></label>
       <label className="block">{recoveryLabel}<input className={field} type="password" value={proof} onChange={e=>setProof(e.target.value)} required maxLength={64} autoComplete="off"/></label>
       <button className={button} disabled={!validCloudSecret(proof.trim())||!email||password.length<12}>{send}</button>
      </form>
      <form onSubmit={event=>{event.preventDefault();void execute(async signal=>{
        const value=code.trim();setCode("");await cloudAccountChange("identity_verify",token,{code:value},signal);report(verify+" ✓");
      });}}>
       <label className="block">{codeLabel}<input className={field} type="password" value={code} onChange={e=>setCode(e.target.value)} required maxLength={64} autoComplete="one-time-code"/></label>
       <button className={button} disabled={!validCloudSecret(code.trim())}>{verify}</button>
      </form>
    </details></>}
   </div>}
  </fieldset>
 </section>;
}
