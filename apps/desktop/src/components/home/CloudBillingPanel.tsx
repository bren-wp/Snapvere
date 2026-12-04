// Snapvere by Brendigo
import {useEffect,useState} from "react";
import {validCloudSecret,validCloudPassword,validMfaCode,mfaPrompt} from "../../lib/cloudAccount";
import {cloudSecurityCopy} from "../../lib/cloudSecurityCopy";
import {openUrl} from "@tauri-apps/plugin-opener";
import {readCloudBilling,refreshCloudBilling,cloudBillingLink,readDeviceBilling,deviceBillingLink,type BillingStatus} from "../../lib/cloudBilling";
import type {Language} from "../../lib/i18n";
type Copy=readonly [string,string,string,string,string,string,string,string,string,string,string,string];
const labels:Record<Language,Copy>={
 en:["Subscription & invoices","Load status","Refresh subscription","Subscribe","Manage subscription & invoices","Storage quota","Storage active","Read-only storage","Last verified","Latest invoice","Paid / due (minor units)","Payment opens in your browser."],
 hr:["Pretplata i računi","Učitaj stanje","Osvježi pretplatu","Pretplati se","Upravljaj pretplatom i računima","Kvota pohrane","Pohrana aktivna","Pohrana samo za čitanje","Posljednja provjera","Posljednji račun","Plaćeno / dospjelo (najmanje novčane jedinice)","Plaćanje se otvara u pregledniku."],
 de:["Abonnement und Rechnungen","Status laden","Abonnement aktualisieren","Abonnieren","Abonnement und Rechnungen verwalten","Speicherkontingent","Speicher aktiv","Schreibgeschützter Speicher","Zuletzt geprüft","Letzte Rechnung","Bezahlt / fällig (kleinste Währungseinheiten)","Zahlung öffnet sich im Browser."],
 es:["Suscripción y facturas","Cargar estado","Actualizar suscripción","Suscribirse","Gestionar suscripción y facturas","Cuota de almacenamiento","Almacenamiento activo","Almacenamiento de solo lectura","Última verificación","Última factura","Pagado / pendiente (unidades menores)","El pago se abre en el navegador."],
 fr:["Abonnement et factures","Charger l’état","Actualiser l’abonnement","S’abonner","Gérer abonnement et factures","Quota de stockage","Stockage actif","Stockage en lecture seule","Dernière vérification","Dernière facture","Payé / dû (unités mineures)","Le paiement s’ouvre dans le navigateur."],
 it:["Abbonamento e fatture","Carica stato","Aggiorna abbonamento","Abbonati","Gestisci abbonamento e fatture","Quota di archiviazione","Archiviazione attiva","Archiviazione in sola lettura","Ultima verifica","Ultima fattura","Pagato / dovuto (unità minori)","Il pagamento si apre nel browser."],
 pt:["Subscrição e faturas","Carregar estado","Atualizar subscrição","Subscrever","Gerir subscrição e faturas","Quota de armazenamento","Armazenamento ativo","Armazenamento só de leitura","Última verificação","Última fatura","Pago / devido (unidades menores)","O pagamento abre no navegador."],
 nl:["Abonnement en facturen","Status laden","Abonnement vernieuwen","Abonneren","Abonnement en facturen beheren","Opslagquotum","Opslag actief","Alleen-lezen opslag","Laatst gecontroleerd","Laatste factuur","Betaald / verschuldigd (kleinste eenheden)","Betaling opent in de browser."],
 pl:["Subskrypcja i faktury","Wczytaj stan","Odśwież subskrypcję","Subskrybuj","Zarządzaj subskrypcją i fakturami","Limit miejsca","Pamięć aktywna","Pamięć tylko do odczytu","Ostatnia weryfikacja","Ostatnia faktura","Zapłacono / należne (jednostki podrzędne)","Płatność otwiera się w przeglądarce."],
 cs:["Předplatné a faktury","Načíst stav","Obnovit předplatné","Předplatit","Spravovat předplatné a faktury","Kvóta úložiště","Úložiště aktivní","Úložiště jen pro čtení","Poslední ověření","Poslední faktura","Zaplaceno / splatné (menší jednotky)","Platba se otevře v prohlížeči."],
 sk:["Predplatné a faktúry","Načítať stav","Obnoviť predplatné","Predplatiť","Spravovať predplatné a faktúry","Kvóta úložiska","Úložisko aktívne","Úložisko len na čítanie","Posledné overenie","Posledná faktúra","Zaplatené / splatné (menšie jednotky)","Platba sa otvorí v prehliadači."],
 sl:["Naročnina in računi","Naloži stanje","Osveži naročnino","Naroči se","Upravljaj naročnino in račune","Kvota shrambe","Shramba aktivna","Shramba samo za branje","Zadnje preverjanje","Zadnji račun","Plačano / zapadlo (manjše enote)","Plačilo se odpre v brskalniku."]
};
const accessCopy:Record<Language,readonly [string,string,string]> = {
 en:["Primary account access token","Use the primary token for this account to manage billing. Your device session stays connected.","Billing is not available for this account."],
 hr:["Pristupni token glavnog računa","Za upravljanje naplatom upotrijebite glavni token ovog računa. Prijava uređaja ostaje aktivna.","Naplata nije dostupna za ovaj račun."],
 de:["Zugriffstoken des Hauptkontos","Verwenden Sie das Haupttoken dieses Kontos für die Abrechnung. Die Gerätesitzung bleibt aktiv.","Abrechnung für dieses Konto nicht verfügbar."],
 es:["Token de la cuenta principal","Usa el token principal de esta cuenta para gestionar la facturación. La sesión del dispositivo sigue activa.","Facturación no disponible para esta cuenta."],
 fr:["Jeton du compte principal","Utilisez le jeton principal de ce compte pour la facturation. La session de l’appareil reste active.","Facturation indisponible pour ce compte."],
 it:["Token dell’account principale","Usa il token principale di questo account per la fatturazione. La sessione del dispositivo resta attiva.","Fatturazione non disponibile per questo account."],
 pt:["Token da conta principal","Use o token principal desta conta para gerir a faturação. A sessão do dispositivo mantém-se ativa.","Faturação indisponível para esta conta."],
 nl:["Token van hoofdaccount","Gebruik het hoofdtoken van dit account voor facturering. De apparaatsessie blijft actief.","Facturering niet beschikbaar voor dit account."],
 pl:["Token konta głównego","Użyj głównego tokena tego konta do rozliczeń. Sesja urządzenia pozostaje aktywna.","Rozliczenia niedostępne dla tego konta."],
 cs:["Token hlavního účtu","Pro fakturaci použijte hlavní token tohoto účtu. Relace zařízení zůstává aktivní.","Fakturace pro tento účet není dostupná."],
 sk:["Token hlavného účtu","Na fakturáciu použite hlavný token tohto účtu. Relácia zariadenia zostáva aktívna.","Fakturácia pre tento účet nie je dostupná."],
 sl:["Žeton glavnega računa","Za obračun uporabite glavni žeton tega računa. Seja naprave ostane aktivna.","Obračun za ta račun ni na voljo."]
};
type Props={language:Language;disabled:boolean;token:string;accountId:string;deviceSession?:boolean;execute:(action:(signal:AbortSignal)=>Promise<void>)=>Promise<void>};
export default function CloudBillingPanel({language,disabled,token,accountId,deviceSession=false,execute}:Props){
 const [title,load,refresh,subscribe,manage,quota,active,readonly,verified,invoice,amount,browser]=labels[language];
 const [status,setStatus]=useState<BillingStatus|null>(null);
 const [password,setPassword]=useState(""),[factor,setFactor]=useState("");
 const [, ,unavailable]=accessCopy[language];
 const [, ,passwordLabel]=cloudSecurityCopy[language];
 const authorized=validCloudSecret(token)&&(!deviceSession||validCloudPassword(password)&&(factor.trim()===""||validMfaCode(factor.trim())));
 const takeProof=()=>{const proof={password,mfa:factor.trim()};setPassword("");setFactor("");return proof;};
 useEffect(()=>{setStatus(null);setPassword("");setFactor("");},[accountId,token,deviceSession]);
 const button="snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
 return <details className="mt-2 rounded-lg border border-border p-2">
  <summary className="cursor-pointer font-medium">{title}</summary>
  {deviceSession&&<div className="space-y-2">
   <label className="mt-2 block">{passwordLabel}<input type="password" autoComplete="current-password" maxLength={72}
     disabled={disabled} value={password} onChange={event=>setPassword(event.target.value)}
     className="mt-1 w-full rounded-lg border border-border bg-black/15 p-2"/></label>
   <label className="block">{mfaPrompt[language]}<input type="password" autoComplete="one-time-code" maxLength={32}
     disabled={disabled} value={factor} onChange={event=>setFactor(event.target.value)}
     className="mt-1 w-full rounded-lg border border-border bg-black/15 p-2"/></label>
  </div>}
  <div className="mt-2 flex flex-wrap gap-2">
   <button type="button" className={button} disabled={disabled||!authorized} onClick={()=>void execute(async signal=>{
      setStatus(null);const value=deviceSession?await readDeviceBilling(token,accountId,takeProof(),false,signal):await readCloudBilling(token,accountId,signal);
      signal.throwIfAborted();setStatus(value);
   })}>{load}</button>
   {status?.billingAvailable&&<button type="button" className={button} disabled={disabled||!authorized} onClick={()=>void execute(async signal=>{
      setStatus(null);const value=deviceSession?await readDeviceBilling(token,accountId,takeProof(),true,signal):await refreshCloudBilling(token,accountId,signal);
      signal.throwIfAborted();setStatus(value);
   })}>{refresh}</button>}
  </div>
  {status&&<div className="mt-2 space-y-1 text-xs">
   <p>{quota}: {(status.quota/1073741824).toLocaleString(language,{maximumFractionDigits:2})} GiB · {status.uploadAllowed?active:readonly}</p>
   {status.summary&&<><p>{status.summary.status} · {verified}: {new Date(status.summary.checkedAt*1000).toLocaleString(language)}</p>
     {status.summary.invoice&&<p>{invoice}: {status.summary.invoice.status} · {amount}: {status.summary.invoice.amountPaid.toLocaleString(language)} / {status.summary.invoice.amountDue.toLocaleString(language)} {status.summary.invoice.currency.toUpperCase()}</p>}
   </>}
   {!status.billingAvailable&&<p role="status">{unavailable}</p>}
   {status.billingAvailable&&<><p>{browser}</p><button type="button" className={button} disabled={disabled||!authorized} onClick={()=>void execute(async signal=>{
      let url:string;
      let verified:BillingStatus|null=null;
      if(deviceSession){
        url=await deviceBillingLink(token,status.hasSubscription,takeProof(),signal);
      }else{
        verified=await readCloudBilling(token,accountId,signal);
        if(!verified.billingAvailable)throw new Error("Billing unavailable");
        url=await cloudBillingLink(token,verified.hasSubscription,signal);
      }
      signal.throwIfAborted();
      await openUrl(url);
      if(verified&&!signal.aborted)setStatus(verified);
   })}>{status.hasSubscription?manage:subscribe}</button></>}
  </div>}
 </details>;
}
