// Snapvere by Brendigo
import {useEffect,useState} from "react";
import {openUrl} from "@tauri-apps/plugin-opener";
import {readCloudBilling,refreshCloudBilling,cloudBillingLink,type BillingStatus} from "../../lib/cloudBilling";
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
type Props={language:Language;disabled:boolean;token:string;accountId:string;execute:(action:(signal:AbortSignal)=>Promise<void>)=>Promise<void>};
export default function CloudBillingPanel({language,disabled,token,accountId,execute}:Props){
 const [title,load,refresh,subscribe,manage,quota,active,readonly,verified,invoice,amount,browser]=labels[language];
 const [status,setStatus]=useState<BillingStatus|null>(null);
 useEffect(()=>{setStatus(null);},[accountId,token]);
 const button="snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
 return <details className="mt-2 rounded-lg border border-border p-2">
  <summary className="cursor-pointer font-medium">{title}</summary>
  <div className="mt-2 flex flex-wrap gap-2">
   <button type="button" className={button} disabled={disabled} onClick={()=>void execute(async signal=>{setStatus(null);setStatus(await readCloudBilling(token,accountId,signal));})}>{load}</button>
   {status?.billingAvailable&&<button type="button" className={button} disabled={disabled} onClick={()=>void execute(async signal=>{setStatus(null);setStatus(await refreshCloudBilling(token,accountId,signal));})}>{refresh}</button>}
  </div>
  {status&&<div className="mt-2 space-y-1 text-xs">
   <p>{quota}: {(status.quota/1073741824).toLocaleString(language,{maximumFractionDigits:2})} GiB · {status.uploadAllowed?active:readonly}</p>
   {status.summary&&<><p>{status.summary.status} · {verified}: {new Date(status.summary.checkedAt*1000).toLocaleString(language)}</p>
     {status.summary.invoice&&<p>{invoice}: {status.summary.invoice.status} · {amount}: {status.summary.invoice.amountPaid.toLocaleString(language)} / {status.summary.invoice.amountDue.toLocaleString(language)} {status.summary.invoice.currency.toUpperCase()}</p>}
   </>}
   {status.billingAvailable&&<><p>{browser}</p><button type="button" className={button} disabled={disabled} onClick={()=>void execute(async signal=>{
      const url=await cloudBillingLink(token,status.hasSubscription,signal);signal.throwIfAborted();await openUrl(url);
   })}>{status.hasSubscription?manage:subscribe}</button></>}
  </div>}
 </details>;
}
