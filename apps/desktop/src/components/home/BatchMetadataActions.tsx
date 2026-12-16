// Snapvere by Brendigo
import { useRef, useState } from "react";
import type { Language } from "../../lib/i18n";
import type { BatchExportReport } from "../../lib/types";
import { galleryStatusCopy } from "../../lib/galleryStatusCopy";
import { mediaActionsCopy } from "../../lib/mediaActionsCopy";
import { BatchStopGate } from "../../lib/proSelection";

const labels: Record<Language, readonly [string, string, string, string, string]> = {
  en: ["Batch metadata","Tag","Add tag","Remove tag","Selection updated."],
  hr: ["Grupne oznake","Oznaka","Dodaj oznaku","Ukloni oznaku","Odabir je ažuriran."],
  de: ["Stapelmetadaten","Tag","Tag hinzufügen","Tag entfernen","Auswahl aktualisiert."],
  es: ["Metadatos por lotes","Etiqueta","Añadir etiqueta","Quitar etiqueta","Selección actualizada."],
  fr: ["Métadonnées par lot","Étiquette","Ajouter une étiquette","Retirer une étiquette","Sélection mise à jour."],
  it: ["Metadati in blocco","Tag","Aggiungi tag","Rimuovi tag","Selezione aggiornata."],
  pt: ["Metadados em lote","Etiqueta","Adicionar etiqueta","Remover etiqueta","Seleção atualizada."],
  nl: ["Batchmetagegevens","Tag","Tag toevoegen","Tag verwijderen","Selectie bijgewerkt."],
  pl: ["Metadane zbiorcze","Tag","Dodaj tag","Usuń tag","Zaktualizowano wybór."],
  cs: ["Hromadná metadata","Štítek","Přidat štítek","Odebrat štítek","Výběr aktualizován."],
  sk: ["Hromadné metadáta","Značka","Pridať značku","Odobrať značku","Výber aktualizovaný."],
  sl: ["Paketni metapodatki","Oznaka","Dodaj oznako","Odstrani oznako","Izbor posodobljen."],
};

export const batchFileLabels: Record<Language, readonly [string, string, string, string]> = {
  en: ["Delete selection","Stop after current file","Stop requested","Stopped"],
  hr: ["Izbriši odabir","Zaustavi nakon trenutačne datoteke","Zaustavljanje zatraženo","Zaustavljeno"],
  de: ["Auswahl löschen","Nach aktueller Datei stoppen","Stopp angefordert","Gestoppt"],
  es: ["Eliminar selección","Detener tras el archivo actual","Detención solicitada","Detenido"],
  fr: ["Supprimer la sélection","Arrêter après le fichier en cours","Arrêt demandé","Arrêté"],
  it: ["Elimina selezione","Arresta dopo il file corrente","Arresto richiesto","Arrestato"],
  pt: ["Eliminar seleção","Parar após o ficheiro atual","Paragem solicitada","Parado"],
  nl: ["Selectie verwijderen","Stoppen na huidig bestand","Stop aangevraagd","Gestopt"],
  pl: ["Usuń zaznaczenie","Zatrzymaj po bieżącym pliku","Zażądano zatrzymania","Zatrzymano"],
  cs: ["Smazat výběr","Zastavit po aktuálním souboru","Vyžádáno zastavení","Zastaveno"],
  sk: ["Odstrániť výber","Zastaviť po aktuálnom súbore","Vyžiadané zastavenie","Zastavené"],
  sl: ["Izbriši izbor","Ustavi po trenutni datoteki","Zahtevana ustavitev","Ustavljeno"],
};

export default function BatchMetadataActions({ language, disabled, onChange, onDuplicate, onMove, onDelete, onCancel }: {
  language: Language; disabled: boolean; onChange: (tag: string, add: boolean) => Promise<void>;
  onDuplicate: () => Promise<BatchExportReport>; onMove?: () => Promise<BatchExportReport>;
  onDelete: () => Promise<BatchExportReport>; onCancel: () => Promise<boolean>;
}) {
  const [title, label, add, remove, success] = labels[language];
  const [deleteSelection, stop, stopping, stopped] = batchFileLabels[language];
  const favorites = galleryStatusCopy(language);
  const [tag, setTag] = useState("");
  const [status, setStatus] = useState<"success" | "error" | null>(null);
  const [busy, setBusy] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);
  const [stopRequested, setStopRequested] = useState(false);
  const [stopPending, setStopPending] = useState(false);
  const stopGate = useRef(new BatchStopGate());
  const [fileReport, setFileReport] = useState<{ label: string; report: BatchExportReport } | null>(null);
  const actions = mediaActionsCopy(language);
  const lock = useRef(false);
  const run = async (value: string, add: boolean) => {
    if (disabled || lock.current || !value.trim()) return;
    lock.current = true;
    setBusy(true);
    setStatus(null);
    try { await onChange(value.trim(), add); setStatus("success"); }
    catch { setStatus("error"); }
    finally { lock.current = false; setBusy(false); }
  };
  const runFileOperation = async (label: string, operation: () => Promise<BatchExportReport>) => {
    if (disabled || lock.current) return;
    lock.current = true;
    setBusy(true);
    setStatus(null);
    setFileReport(null);
    setFileBusy(true);
    setStopRequested(false);
    setStopPending(false);
    const token = stopGate.current.begin();
    try {
      const report = await operation();
      if (report.items.length || !report.cancelled) setFileReport({ label, report });
    }
    catch { setStatus("error"); }
    finally {
      stopGate.current.finish(token);
      lock.current = false;
      setBusy(false);
      setFileBusy(false);
      setStopRequested(false);
      setStopPending(false);
    }
  };
  const requestStop = async () => {
    const token = stopGate.current.claim();
    if (!token) return;
    setStopPending(true);
    try {
      const accepted = await onCancel();
      if (stopGate.current.settle(token, accepted)) {
        setStopRequested(accepted);
        setStopPending(false);
      }
    } catch {
      if (stopGate.current.settle(token, false)) {
        setStopPending(false);
        setStatus("error");
      }
    }
  };
  const button = "snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
  return <details className="basis-full rounded-lg border border-border px-3 py-2 text-sm">
    <summary className="cursor-pointer font-medium">{title}</summary>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" className={button} disabled={disabled || busy}
        onClick={() => void run("snapvere:favorite", true)}>{favorites.addFavorite}</button>
      <button type="button" className={button} disabled={disabled || busy}
        onClick={() => void run("snapvere:favorite", false)}>{favorites.removeFavorite}</button>
      <input aria-label={label} placeholder={label} value={tag} maxLength={64}
        disabled={disabled || busy} className="min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm"
        onChange={event => { setTag(event.target.value); setStatus(null); }} />
      <button type="button" className={button} disabled={disabled || busy || !tag.trim()}
        onClick={() => void run(tag, true)}>{add}</button>
      <button type="button" className={button} disabled={disabled || busy || !tag.trim()}
        onClick={() => void run(tag, false)}>{remove}</button>
    </div>
    <button type="button" className={button + " mt-2"} disabled={disabled || busy}
      onClick={() => void runFileOperation(actions.duplicate, onDuplicate)}>{actions.duplicate}</button>
    {onMove && <button type="button" className={button + " mt-2 ml-2"} disabled={disabled || busy}
      title={actions.sameVolume} onClick={() => void runFileOperation(actions.move, onMove)}>{actions.move}</button>}
    <button type="button" className={button + " mt-2 ml-2 text-danger"} disabled={disabled || busy}
      onClick={() => void runFileOperation(deleteSelection, onDelete)}>{deleteSelection}</button>
    {fileBusy && <button type="button" className={button + " mt-2 ml-2"} disabled={stopPending || stopRequested}
      onClick={() => void requestStop()}>
      {stopRequested ? stopping : stop}
    </button>}
    {onMove && <p className="mt-1 text-xs text-muted">{actions.sameVolume}</p>}
    {fileReport && <p role="status" className="mt-2 text-xs">
      {fileReport.label}: {fileReport.report.items.filter(item => item.succeeded).length}/{fileReport.report.items.length}
      {fileReport.report.cancelled ? ` · ${stopped}` : fileReport.report.items.some(item => !item.succeeded) && ` · ${actions.failed}`}
    </p>}
    {status && <p role={status === "error" ? "alert" : "status"} className="mt-2 text-xs">
      {status === "error" ? mediaActionsCopy(language).failed : success}
    </p>}
  </details>;
}
