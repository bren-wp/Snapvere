// Snapvere by Brendigo
import { useRef, useState } from "react";
import { ipc } from "../../lib/ipc";
import type { Language } from "../../lib/i18n";
import type { RetainedMove } from "../../lib/types";

const labels: Record<Language, readonly [string, string, string, string, string, string, string]> = {
  en: ["Move recovery copies","Refresh","Next page","Export recovery copy","No retained recovery copies","Exported. Recovery copy retained.","Recovery operation failed. Existing files are retained."],
  hr: ["Oporavne kopije premještanja","Osvježi","Sljedeća stranica","Izvezi oporavnu kopiju","Nema zadržanih oporavnih kopija","Izvezeno. Oporavna kopija je zadržana.","Oporavak nije uspio. Postojeće datoteke su sačuvane."],
  de: ["Wiederherstellungskopien","Aktualisieren","Nächste Seite","Wiederherstellungskopie exportieren","Keine gespeicherten Wiederherstellungskopien","Exportiert. Wiederherstellungskopie bleibt erhalten.","Wiederherstellung fehlgeschlagen. Bestehende Dateien bleiben erhalten."],
  es: ["Copias de recuperación","Actualizar","Siguiente página","Exportar copia de recuperación","No hay copias de recuperación","Exportado. Se conserva la copia de recuperación.","Error de recuperación. Se conservan los archivos existentes."],
  fr: ["Copies de récupération","Actualiser","Page suivante","Exporter la copie de récupération","Aucune copie de récupération conservée","Exportée. La copie de récupération est conservée.","Échec de la récupération. Les fichiers existants sont conservés."],
  it: ["Copie di recupero","Aggiorna","Pagina successiva","Esporta copia di recupero","Nessuna copia di recupero conservata","Esportata. La copia di recupero è conservata.","Recupero non riuscito. I file esistenti sono conservati."],
  pt: ["Cópias de recuperação","Atualizar","Página seguinte","Exportar cópia de recuperação","Sem cópias de recuperação","Exportada. A cópia de recuperação foi mantida.","Falha na recuperação. Os ficheiros existentes foram mantidos."],
  nl: ["Herstelkopieën","Vernieuwen","Volgende pagina","Herstelkopie exporteren","Geen bewaarde herstelkopieën","Geëxporteerd. De herstelkopie blijft behouden.","Herstel mislukt. Bestaande bestanden blijven behouden."],
  pl: ["Kopie odzyskiwania","Odśwież","Następna strona","Eksportuj kopię odzyskiwania","Brak zachowanych kopii odzyskiwania","Wyeksportowano. Kopia odzyskiwania została zachowana.","Odzyskiwanie nie powiodło się. Istniejące pliki zachowano."],
  cs: ["Obnovovací kopie","Obnovit seznam","Další stránka","Exportovat obnovovací kopii","Žádné zachované obnovovací kopie","Exportováno. Obnovovací kopie zůstala zachována.","Obnova selhala. Stávající soubory jsou zachovány."],
  sk: ["Obnovovacie kópie","Obnoviť zoznam","Ďalšia strana","Exportovať obnovovaciu kópiu","Žiadne zachované obnovovacie kópie","Exportované. Obnovovacia kópia zostala zachovaná.","Obnova zlyhala. Existujúce súbory sú zachované."],
  sl: ["Obnovitvene kopije","Osveži","Naslednja stran","Izvozi obnovitveno kopijo","Ni shranjenih obnovitvenih kopij","Izvoženo. Obnovitvena kopija je ohranjena.","Obnovitev ni uspela. Obstoječe datoteke so ohranjene."],
};

export const moveRecoveryTitle = (language: Language) => labels[language][0];

export default function MoveRecoveryPanel({language, disabled, expanded}: {language: Language; disabled: boolean; expanded?: boolean}) {
  const [title, refresh, next, exportCopy, empty, saved, failed] = labels[language];
  const [records, setRecords] = useState<RetainedMove[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  const run = async (action: () => Promise<void>) => {
    if (disabled || lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try { await action(); } catch { setMessage(failed); }
    finally { lock.current = false; setBusy(false); }
  };
  const page = (after = "") => run(async () => {
    const result = await ipc.listMoveRecovery(after);
    setRecords(result);
  });
  const button = "snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
  return <details open={expanded} className="mt-2 rounded-lg border border-border px-3 py-2 text-sm">
    <summary className="cursor-pointer font-medium">{title}</summary>
    <div className="mt-2 flex gap-2">
      <button type="button" className={button} disabled={disabled || busy} onClick={() => void page()}>{refresh}</button>
      {records?.length === 50 && <button type="button" className={button} disabled={disabled || busy}
        onClick={() => void page(records[49].token)}>{next}</button>}
    </div>
    {records?.length === 0 && <p className="mt-2 text-xs text-muted">{empty}</p>}
    {records?.map(record => <div key={record.token} className="mt-2 rounded-lg border border-border p-2">
      <p className="break-all text-xs" title={record.originalPath}>{record.originalPath}</p>
      <p className="break-all text-xs text-muted">{record.destination}</p>
      <button type="button" className={button + " mt-2"} disabled={disabled || busy}
        onClick={() => void run(async () => { if (await ipc.exportMoveRecovery(record.token)) setMessage(saved); })}>{exportCopy}</button>
    </div>)}
    {message && <p role="status" className="mt-2 text-xs">{message}</p>}
  </details>;
}
