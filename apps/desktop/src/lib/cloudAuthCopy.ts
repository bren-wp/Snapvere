// Snapvere by Brendigo
import type {Language} from "./i18n";
export type CloudWorkspaceMode="cloud"|"login"|"register"|"account"|"recovery"|"legacy"|"legacy-login"|"mfa"|"verify"|"reset"|"reset-mfa"|"legacy-reset";
const copy:Record<Language,readonly [string,string,string,string,string,string,string,string,string]>={
 en:["Account","Sign in","Create account","Forgot password?","Account recovery","Two-factor authentication","Sign in with account ID","Remember me","Signed in, but this device could not be remembered."],
 hr:["Račun","Prijava","Izradi račun","Zaboravljena lozinka?","Oporavak računa","Dvofaktorska autentifikacija","Prijava pomoću ID-a računa","Zapamti me","Prijava je uspjela, ali uređaj nije moguće zapamtiti."],
 de:["Konto","Anmelden","Konto erstellen","Passwort vergessen?","Kontowiederherstellung","Zwei-Faktor-Authentifizierung","Mit Konto-ID anmelden","Angemeldet bleiben","Angemeldet, aber dieses Gerät konnte nicht gespeichert werden."],
 es:["Cuenta","Iniciar sesión","Crear cuenta","¿Olvidaste la contraseña?","Recuperación de cuenta","Autenticación de dos factores","Iniciar sesión con ID de cuenta","Recordarme","Sesión iniciada, pero no se pudo recordar el dispositivo."],
 fr:["Compte","Se connecter","Créer un compte","Mot de passe oublié ?","Récupération du compte","Authentification à deux facteurs","Connexion avec l’ID du compte","Se souvenir de moi","Connexion réussie, mais l’appareil n’a pas pu être mémorisé."],
 it:["Account","Accedi","Crea account","Password dimenticata?","Recupero account","Autenticazione a due fattori","Accedi con ID account","Ricordami","Accesso riuscito, ma non è stato possibile ricordare il dispositivo."],
 pt:["Conta","Iniciar sessão","Criar conta","Esqueceu a palavra-passe?","Recuperação da conta","Autenticação de dois fatores","Iniciar sessão com ID da conta","Lembrar-me","Sessão iniciada, mas não foi possível memorizar o dispositivo."],
 nl:["Account","Aanmelden","Account maken","Wachtwoord vergeten?","Accountherstel","Tweefactorauthenticatie","Aanmelden met account-ID","Onthoud mij","Aangemeld, maar dit apparaat kon niet worden onthouden."],
 pl:["Konto","Zaloguj się","Utwórz konto","Nie pamiętasz hasła?","Odzyskiwanie konta","Uwierzytelnianie dwuskładnikowe","Zaloguj się za pomocą ID konta","Zapamiętaj mnie","Zalogowano, ale nie można zapamiętać urządzenia."],
 cs:["Účet","Přihlásit se","Vytvořit účet","Zapomenuté heslo?","Obnovení účtu","Dvoufaktorové ověřování","Přihlásit se pomocí ID účtu","Zapamatovat si mě","Přihlášení proběhlo, ale zařízení nelze zapamatovat."],
 sk:["Účet","Prihlásiť sa","Vytvoriť účet","Zabudnuté heslo?","Obnovenie účtu","Dvojfaktorové overenie","Prihlásiť sa pomocou ID účtu","Zapamätať si ma","Prihlásenie prebehlo, ale zariadenie nemožno zapamätať."],
 sl:["Račun","Prijava","Ustvari račun","Pozabljeno geslo?","Obnovitev računa","Dvofaktorsko preverjanje","Prijava z ID-jem računa","Zapomni si me","Prijava je uspela, vendar naprave ni bilo mogoče shraniti."]
};
export const cloudAccountTitles=(language:Language)=>[copy[language][0],copy[language][1]] as const;
export const cloudRegistrationTitle=(language:Language)=>copy[language][2];
export const cloudPasswordRecoveryTitle=(language:Language)=>copy[language][3];
export const cloudAccountRecoveryTitle=(language:Language)=>copy[language][4];
export const cloudMfaTitle=(language:Language)=>copy[language][5];
export const cloudLegacyLoginTitle=(language:Language)=>copy[language][6];
export const cloudRememberTitle=(language:Language)=>copy[language][7];
export const cloudRememberFailure=(language:Language)=>copy[language][8];

const verificationTitles:Record<Language,string>={en:"Verify email",hr:"Potvrdi e-mail",de:"E-Mail bestätigen",es:"Verificar correo",fr:"Vérifier l’e-mail",it:"Verifica email",pt:"Verificar e-mail",nl:"E-mail verifiëren",pl:"Zweryfikuj e-mail",cs:"Ověřit e-mail",sk:"Overiť e-mail",sl:"Potrdi e-pošto"};
export const cloudVerifyTitle=(language:Language)=>verificationTitles[language];

const resetTitles:Record<Language,readonly [string,string]>={
 en:["Reset password","Reset with account ID"],
 hr:["Resetiraj lozinku","Resetiranje pomoću ID-a računa"],
 de:["Passwort zurücksetzen","Mit Konto-ID zurücksetzen"],
 es:["Restablecer contraseña","Restablecer con ID de cuenta"],
 fr:["Réinitialiser le mot de passe","Réinitialiser avec l’ID du compte"],
 it:["Reimposta password","Reimposta con ID account"],
 pt:["Repor palavra-passe","Repor com ID da conta"],
 nl:["Wachtwoord herstellen","Herstellen met account-ID"],
 pl:["Zresetuj hasło","Resetuj za pomocą ID konta"],
 cs:["Obnovit heslo","Obnovit pomocí ID účtu"],
 sk:["Obnoviť heslo","Obnoviť pomocou ID účtu"],
 sl:["Ponastavi geslo","Ponastavi z ID-jem računa"]
};
export const cloudResetTitle=(language:Language)=>resetTitles[language][0];
export const cloudLegacyResetTitle=(language:Language)=>resetTitles[language][1];
