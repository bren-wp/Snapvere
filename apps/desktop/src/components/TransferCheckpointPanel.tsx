// Snapvere by Brendigo
import BrandNotice from "./BrandNotice";
import { useRef, useState } from "react";
import WindowsVaultPassphrase from "./WindowsVaultPassphrase";
import { checkpointMatchesCapture, loadTransferCheckpoint, removeTransferCheckpoint, saveTransferCheckpoint, type TransferCheckpoint } from "../lib/shareVault";
import type { Screenshot } from "../lib/types";

const labels:Record<string,readonly [string,string,string,string,string,string,string,string]>={
 en:["Resume after closing","Optional passphrase (12+ characters)","Restore an earlier encrypted hosted-transfer checkpoint to recover its link or discard its unfinished upload. No new media is uploaded.","Save checkpoint","Restore checkpoint","Remove saved checkpoint","Checkpoint updated","No matching checkpoint, incorrect passphrase, or storage unavailable."],
 hr:["Nastavak nakon zatvaranja","Neobavezna lozinka (12+ znakova)","Obnovite raniji šifrirani zapis prijenosa za oporavak poveznice ili odbacivanje nedovršenog prijenosa. Novi mediji se ne šalju.","Spremi zapis","Obnovi zapis","Ukloni spremljeni zapis","Zapis ažuriran","Nema odgovarajućeg zapisa, lozinka je pogrešna ili pohrana nije dostupna."],
 de:["Nach dem Schließen fortsetzen","Optionale Passphrase (12+ Zeichen)","Stellen Sie einen früheren verschlüsselten Upload-Stand wieder her, um den Link abzurufen oder den Upload zu verwerfen. Keine neuen Medien werden hochgeladen.","Stand speichern","Stand wiederherstellen","Stand entfernen","Stand aktualisiert","Kein passender Stand, falsche Passphrase oder Speicher nicht verfügbar."],
 es:["Reanudar tras cerrar","Contraseña opcional (12+ caracteres)","Restaura un registro cifrado anterior para recuperar su enlace o descartar la subida incompleta. No se suben archivos nuevos.","Guardar progreso","Restaurar progreso","Eliminar registro","Registro actualizado","Sin registro compatible, contraseña incorrecta o almacenamiento no disponible."],
 fr:["Reprendre après fermeture","Phrase secrète facultative (12+ caractères)","Restaurez un ancien état chiffré pour récupérer son lien ou abandonner l’envoi inachevé. Aucun nouveau média n’est envoyé.","Enregistrer l’état","Restaurer l’état","Supprimer l’état","État mis à jour","État introuvable, phrase secrète incorrecte ou stockage indisponible."],
 it:["Riprendi dopo la chiusura","Passphrase facoltativa (12+ caratteri)","Ripristina uno stato cifrato precedente per recuperare il link o annullare il caricamento incompleto. Nessun nuovo file viene caricato.","Salva stato","Ripristina stato","Rimuovi stato","Stato aggiornato","Stato non trovato, passphrase errata o spazio non disponibile."],
 pt:["Retomar após fechar","Frase-passe opcional (12+ caracteres)","Restaure um estado cifrado anterior para recuperar a ligação ou descartar o envio incompleto. Não são enviados novos ficheiros.","Guardar estado","Restaurar estado","Remover estado","Estado atualizado","Estado incompatível, frase-passe incorreta ou armazenamento indisponível."],
 nl:["Hervatten na sluiten","Optioneel wachtwoord (12+ tekens)","Herstel een eerdere versleutelde status om de link op te halen of de onvoltooide upload te verwijderen. Er worden geen nieuwe media geüpload.","Status opslaan","Status herstellen","Status verwijderen","Status bijgewerkt","Geen passende status, onjuist wachtwoord of opslag niet beschikbaar."],
 pl:["Wznów po zamknięciu","Opcjonalne hasło (12+ znaków)","Odtwórz wcześniejszy zaszyfrowany stan, aby odzyskać link lub odrzucić niedokończone przesyłanie. Nowe pliki nie są wysyłane.","Zapisz stan","Przywróć stan","Usuń stan","Stan zaktualizowany","Brak pasującego stanu, błędne hasło lub niedostępna pamięć."],
 cs:["Pokračovat po zavření","Volitelné heslo (12+ znaků)","Obnovte dřívější šifrovaný stav pro získání odkazu nebo zrušení nedokončeného nahrávání. Nová média se neodesílají.","Uložit stav","Obnovit stav","Odstranit stav","Stav aktualizován","Chybí odpovídající stav, chybné heslo nebo nedostupné úložiště."],
 sk:["Pokračovať po zatvorení","Voliteľné heslo (12+ znakov)","Obnovte skorší šifrovaný stav na získanie odkazu alebo zrušenie nedokončeného nahrávania. Nové médiá sa neposielajú.","Uložiť stav","Obnoviť stav","Odstrániť stav","Stav aktualizovaný","Chýba zodpovedajúci stav, nesprávne heslo alebo nedostupné úložisko."],
 sl:["Nadaljuj po zaprtju","Izbirno geslo (12+ znakov)","Obnovite prejšnje šifrirano stanje za obnovitev povezave ali zavrženje nedokončanega prenosa. Novi mediji se ne nalagajo.","Shrani stanje","Obnovi stanje","Odstrani stanje","Stanje posodobljeno","Ni ustreznega stanja, napačno geslo ali nedostopna shramba."],
};
type Props={shot:Screenshot;language:string;checkpoint:TransferCheckpoint|null;password:string;setPassword:(value:string)=>void;disabled:boolean;completed:boolean;onSaved:()=>void;onBusy:(busy:boolean)=>void;onRestore:(checkpoint:TransferCheckpoint)=>void};
export default function TransferCheckpointPanel({shot,language,checkpoint,password,setPassword,disabled,completed,onSaved,onBusy,onRestore}:Props){
 const [title,pass,help,save,restore,remove,success,failure]=labels[language]??labels.en;
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(false);
 const running=useRef(false);
 async function act(action:"save"|"restore"|"remove"){
  if(running.current||disabled||password.length<12)return;
  running.current=true;setBusy(true);onBusy(true);setMessage("");setError(false);
  const secret=password;setPassword("");
  try{
   if(action==="save"&&checkpoint&&!completed){await saveTransferCheckpoint(localStorage,secret,checkpoint);onSaved();}
   else if(action==="restore"&&!completed){
    const value=await loadTransferCheckpoint(localStorage,secret);
    if(!value||!checkpointMatchesCapture(value,shot))throw new Error("Checkpoint mismatch");
    onRestore(value);
   }else if(action==="remove")await removeTransferCheckpoint(localStorage,secret,shot);
   setMessage(success);
  }catch{setMessage(failure);setError(true);}
  finally{running.current=false;setBusy(false);onBusy(false);}
 }
 return <details className="mt-4 border-t border-border pt-3" onToggle={e=>{if(!e.currentTarget.open)setPassword("");}}>
  <summary className="cursor-pointer text-sm font-medium">{title}</summary>
  <p className="my-2 text-xs text-muted">{help}</p>
  <label className="block text-xs text-muted">{pass}<input type="password" autoComplete="off" maxLength={256} disabled={disabled||busy} value={password} onChange={e=>setPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-black/15 p-2 text-sm text-text"/></label>
  <div className="mt-2 flex flex-wrap gap-2">
   {checkpoint&&!completed&&<button type="button" disabled={disabled||busy||password.length<12} onClick={()=>void act("save")} className="snapvere-btn-secondary rounded-full px-3 py-1 text-xs disabled:opacity-50">{save}</button>}
   {!checkpoint&&!completed&&<button type="button" disabled={disabled||busy||password.length<12} onClick={()=>void act("restore")} className="snapvere-btn-secondary rounded-full px-3 py-1 text-xs disabled:opacity-50">{restore}</button>}
   <button type="button" disabled={disabled||busy||password.length<12} onClick={()=>void act("remove")} className="snapvere-btn-secondary rounded-full px-3 py-1 text-xs disabled:opacity-50">{remove}</button>
  </div>
  <WindowsVaultPassphrase scope="transfer" language={language} password={password} disabled={disabled||busy} onPassword={setPassword} onBusy={value=>{setBusy(value);onBusy(value);}} validate={async secret=>{const saved=await loadTransferCheckpoint(localStorage,secret);if(!saved||!checkpointMatchesCapture(saved,shot))throw new Error();}}/>
  {message&&<BrandNotice severity={error?"error":"info"} className="mt-2">{message}</BrandNotice>}
 </details>;
}
