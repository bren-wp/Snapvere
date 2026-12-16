// Snapvere by Brendigo
import { useRef, useState } from "react";
import { History, RefreshCw } from "lucide-react";
import { ipc } from "../../lib/ipc";
import type { Language } from "../../lib/i18n";
import type { FileBatchHistoryItem, FileBatchHistoryPage } from "../../lib/types";

type Labels = readonly [string, string, string, string, string, string, string, string, string, string, string, string, string, string, string];
const labels: Record<Language, Labels> = {
  en: ["Batch history", "Review saved results. No operation is repeated here.", "Refresh", "Next page", "No saved operations", "Could not load batch history.", "Duplicate", "Move", "Delete", "Not started", "In progress or interrupted", "Completed", "Unresolved", "Skipped", "Copy reference"],
  hr: ["Povijest skupnih radnji", "Pregledajte spremljene rezultate. Ovdje se radnje ne ponavljaju.", "Osvježi", "Sljedeća stranica", "Nema spremljenih radnji", "Povijest skupnih radnji nije učitana.", "Dupliciranje", "Premještanje", "Brisanje", "Nije započeto", "U tijeku ili prekinuto", "Dovršeno", "Nerazriješeno", "Preskočeno", "Oznaka kopije"],
  de: ["Stapelverlauf", "Gespeicherte Ergebnisse prüfen. Hier wird keine Aktion wiederholt.", "Aktualisieren", "Nächste Seite", "Keine gespeicherten Aktionen", "Stapelverlauf konnte nicht geladen werden.", "Duplizieren", "Verschieben", "Löschen", "Nicht begonnen", "Läuft oder unterbrochen", "Abgeschlossen", "Ungeklärt", "Übersprungen", "Kopierreferenz"],
  es: ["Historial de lotes", "Consulta los resultados guardados. Aquí no se repite ninguna acción.", "Actualizar", "Página siguiente", "No hay operaciones guardadas", "No se pudo cargar el historial.", "Duplicar", "Mover", "Eliminar", "Sin iniciar", "En curso o interrumpida", "Completada", "Sin resolver", "Omitida", "Referencia de copia"],
  fr: ["Historique des lots", "Consultez les résultats enregistrés. Aucune action n’est répétée ici.", "Actualiser", "Page suivante", "Aucune opération enregistrée", "Impossible de charger l’historique.", "Dupliquer", "Déplacer", "Supprimer", "Non démarrée", "En cours ou interrompue", "Terminée", "Non résolue", "Ignorée", "Référence de copie"],
  it: ["Cronologia delle azioni in blocco", "Consulta i risultati salvati. Nessuna azione viene ripetuta qui.", "Aggiorna", "Pagina successiva", "Nessuna operazione salvata", "Impossibile caricare la cronologia.", "Duplica", "Sposta", "Elimina", "Non avviata", "In corso o interrotta", "Completata", "Non risolta", "Saltata", "Riferimento copia"],
  pt: ["Histórico de ações em lote", "Consulte os resultados guardados. Nenhuma ação é repetida aqui.", "Atualizar", "Página seguinte", "Sem operações guardadas", "Não foi possível carregar o histórico.", "Duplicar", "Mover", "Eliminar", "Não iniciada", "Em curso ou interrompida", "Concluída", "Por resolver", "Ignorada", "Referência da cópia"],
  nl: ["Batchgeschiedenis", "Bekijk opgeslagen resultaten. Hier wordt geen actie herhaald.", "Vernieuwen", "Volgende pagina", "Geen opgeslagen acties", "De batchgeschiedenis kon niet worden geladen.", "Dupliceren", "Verplaatsen", "Verwijderen", "Niet gestart", "Bezig of onderbroken", "Voltooid", "Onopgelost", "Overgeslagen", "Kopiereferentie"],
  pl: ["Historia operacji zbiorczych", "Sprawdź zapisane wyniki. Żadna operacja nie jest tutaj powtarzana.", "Odśwież", "Następna strona", "Brak zapisanych operacji", "Nie udało się wczytać historii.", "Duplikowanie", "Przenoszenie", "Usuwanie", "Nierozpoczęta", "W toku lub przerwana", "Zakończona", "Nierozstrzygnięta", "Pominięta", "Identyfikator kopii"],
  cs: ["Historie hromadných akcí", "Prohlédněte uložené výsledky. Žádná akce se zde neopakuje.", "Obnovit", "Další stránka", "Žádné uložené operace", "Historii se nepodařilo načíst.", "Duplikování", "Přesun", "Odstranění", "Nezahájeno", "Probíhá nebo přerušeno", "Dokončeno", "Nevyřešeno", "Přeskočeno", "Identifikátor kopie"],
  sk: ["História hromadných akcií", "Prezrite uložené výsledky. Žiadna akcia sa tu neopakuje.", "Obnoviť", "Ďalšia strana", "Žiadne uložené operácie", "Históriu sa nepodarilo načítať.", "Duplikovanie", "Presun", "Odstránenie", "Nezačaté", "Prebieha alebo prerušené", "Dokončené", "Nevyriešené", "Preskočené", "Identifikátor kópie"],
  sl: ["Zgodovina paketnih dejanj", "Preglejte shranjene rezultate. Nobeno dejanje se tu ne ponovi.", "Osveži", "Naslednja stran", "Ni shranjenih dejanj", "Zgodovine ni bilo mogoče naložiti.", "Podvajanje", "Premikanje", "Brisanje", "Ni začeto", "V teku ali prekinjeno", "Končano", "Nerazrešeno", "Preskočeno", "Oznaka kopije"],
};

const recoveryLabels: Record<Language, readonly [string, string, string]> = {
  en: ["Skip unstarted items","Only items that have not started will be skipped. Files and unresolved results are retained.","Could not confirm the updated history. Refresh to check."],
  hr: ["Preskoči nezapočete stavke","Preskaču se samo nezapočete stavke. Datoteke i nerazriješeni rezultati ostaju sačuvani.","Ažurirana povijest nije potvrđena. Osvježite popis."],
  de: ["Nicht begonnene Elemente überspringen","Nur nicht begonnene Elemente werden übersprungen. Dateien und ungeklärte Ergebnisse bleiben erhalten.","Der aktualisierte Verlauf konnte nicht bestätigt werden. Bitte aktualisieren."],
  es: ["Omitir elementos sin iniciar","Solo se omiten los elementos sin iniciar. Se conservan los archivos y los resultados sin resolver.","No se pudo confirmar el historial actualizado. Actualiza la lista."],
  fr: ["Ignorer les éléments non démarrés","Seuls les éléments non démarrés seront ignorés. Les fichiers et les résultats non résolus sont conservés.","Impossible de confirmer l’historique actualisé. Actualisez la liste."],
  it: ["Salta elementi non avviati","Vengono saltati solo gli elementi non avviati. File e risultati non risolti vengono conservati.","Impossibile confermare la cronologia aggiornata. Aggiorna l’elenco."],
  pt: ["Ignorar itens não iniciados","Só serão ignorados os itens não iniciados. Os ficheiros e resultados por resolver são mantidos.","Não foi possível confirmar o histórico atualizado. Atualize a lista."],
  nl: ["Niet gestarte items overslaan","Alleen niet gestarte items worden overgeslagen. Bestanden en onopgeloste resultaten blijven behouden.","De bijgewerkte geschiedenis kon niet worden bevestigd. Vernieuw de lijst."],
  pl: ["Pomiń nierozpoczęte elementy","Pominięte zostaną tylko nierozpoczęte elementy. Pliki i nierozstrzygnięte wyniki zostaną zachowane.","Nie udało się potwierdzić zaktualizowanej historii. Odśwież listę."],
  cs: ["Přeskočit nezahájené položky","Přeskočí se pouze nezahájené položky. Soubory a nevyřešené výsledky zůstanou zachovány.","Aktualizovanou historii se nepodařilo potvrdit. Obnovte seznam."],
  sk: ["Preskočiť nezačaté položky","Preskočia sa len nezačaté položky. Súbory a nevyriešené výsledky zostanú zachované.","Aktualizovanú históriu sa nepodarilo potvrdiť. Obnovte zoznam."],
  sl: ["Preskoči nezačete elemente","Preskočijo se samo nezačeti elementi. Datoteke in nerazrešeni rezultati ostanejo ohranjeni.","Posodobljene zgodovine ni bilo mogoče potrditi. Osvežite seznam."],
};

const exportLabels: Record<Language, readonly [string, string, string]> = {
  en: ["Export","Convert","Output reference"],
  hr: ["Izvoz","Konverzija","Oznaka izlaza"],
  de: ["Exportieren","Konvertieren","Ausgabereferenz"],
  es: ["Exportar","Convertir","Referencia de salida"],
  fr: ["Exporter","Convertir","Référence de sortie"],
  it: ["Esporta","Converti","Riferimento output"],
  pt: ["Exportar","Converter","Referência de saída"],
  nl: ["Exporteren","Converteren","Uitvoerreferentie"],
  pl: ["Eksportowanie","Konwersja","Identyfikator wyniku"],
  cs: ["Export","Převod","Identifikátor výstupu"],
  sk: ["Export","Konverzia","Identifikátor výstupu"],
  sl: ["Izvoz","Pretvorba","Oznaka izhoda"],
};

export default function FileBatchHistoryPanel({language, disabled}: {language: Language; disabled: boolean}) {
  const [title, hint, refresh, next, empty, failed, duplicate, move, remove, pending, running, succeeded, uncertain, skipped, result] = labels[language];
  const [skipPending, skipHint, updateFailed] = recoveryLabels[language];
  const [page, setPage] = useState<FileBatchHistoryPage | null>(null);
  const [pageAfter, setPageAfter] = useState("");
  const [updateError, setUpdateError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const lock = useRef(false);
  const [exportName, convert, outputReference] = exportLabels[language];
  const kinds = {duplicate, move, delete: remove, export: exportName, convert};
  const statuses = {pending, running, succeeded, uncertain, skipped};
  const load = async (after = "", skipOperation?: string) => {
    if (disabled || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(false);
    setUpdateError(false);
    try {
      if (skipOperation) await ipc.skipPendingFileBatch(skipOperation);
      const loaded = await ipc.listFileBatchHistory(after);
      setPage(loaded);
      setPageAfter(after);
    } catch {
      setPage(null);
      if (skipOperation) setUpdateError(true);
      else setError(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const groups = new Map<string, FileBatchHistoryItem[]>();
  for (const item of page?.items ?? []) {
    const group = groups.get(item.operationId);
    if (group) group.push(item);
    else groups.set(item.operationId, [item]);
  }
  const button = "snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
  return <details className="snapvere-reference-tools">
    <summary className="snapvere-collection-title">{title}</summary>
    <p className="snapvere-collection-intro">{hint}</p>
    <div className="snapvere-reference-toolbar">
      <button type="button" className="snapvere-btn-primary snapvere-reference-command" disabled={disabled || busy}
        onClick={() => void load()}><RefreshCw size={22} aria-hidden="true" />{refresh}</button>
      {page?.nextAfter && <button type="button" className={button} disabled={disabled || busy}
        onClick={() => void load(page.nextAfter ?? "")}>{next}</button>}
    </div>
    <section className="snapvere-reference-results" aria-label={title} aria-busy={busy}>
      {error && <p role="alert" className="mt-2 text-sm">{failed}</p>}
      {updateError && <p role="alert" className="mt-2 text-sm">{updateFailed}</p>}
      {!error && page && groups.size === 0 && <p role="status">{empty}</p>}
      {[...groups].map(([operation, items]) => <details key={operation} className="mt-2 rounded-lg border border-border p-2">
        <summary className="cursor-pointer text-sm">
          <span className="inline-flex items-center gap-2"><History size={16} aria-hidden="true" />
            {kinds[items[0].kind]} · {items.filter(item => item.status === "succeeded").length}/{items.length} {succeeded}</span>
        </summary>
        <p className="break-all text-xs text-muted mt-2">{operation}</p>
        {items.some(item => item.status === "pending") && <div className="mt-2">
          <p className="text-xs text-muted">{skipHint}</p>
          <button type="button" className={button + " mt-2"} disabled={disabled || busy}
            onClick={() => void load(pageAfter, operation)}>{skipPending}</button>
        </div>}
        <ul className="mt-2 space-y-2">
          {items.map(item => <li key={item.mediaId} className="border-t border-border pt-2">
            <p className="text-sm">{item.ordinal + 1}. {statuses[item.status]}</p>
            <p className="break-all text-xs text-muted">{item.mediaId}</p>
            {item.resultId && <p className="break-all text-xs text-muted">{item.kind === "duplicate" ? result : outputReference}: {item.resultId}</p>}
            {item.digest && <p className="break-all text-xs text-muted">SHA-256: {item.digest}</p>}
          </li>)}
        </ul>
      </details>)}
    </section>
  </details>;
}
