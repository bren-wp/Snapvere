// Snapvere by Brendigo
import { useEffect, useRef, useState } from "react";
import { Search, FolderSearch, Layers } from "lucide-react";
import { referenceToolsCopy } from "../../lib/referenceToolsCopy";
import type { Language } from "../../lib/i18n";
import type { MediaIndexCursor } from "../../lib/types";
import { ipc } from "../../lib/ipc";

const words: Record<Language, readonly [string, string, string, string, string, string, string, string, string, string, string]> = {
  en: ["Library indexing","Index library","Stop after current page","Processed","Content hashes","Visual fingerprints","Unavailable files","Unavailable visual fingerprints","Indexing stopped","Indexing finished","Indexing failed. Restart to rescan the library."],
  hr: ["Indeksiranje biblioteke","Indeksiraj biblioteku","Zaustavi nakon trenutačne stranice","Obrađeno","Kontrolni zbrojevi sadržaja","Vizualni otisci","Nedostupne datoteke","Nedostupni vizualni otisci","Indeksiranje zaustavljeno","Indeksiranje završeno","Indeksiranje nije uspjelo. Pokrenite novu provjeru biblioteke."],
  de: ["Bibliothek indizieren","Bibliothek indizieren","Nach aktueller Seite stoppen","Verarbeitet","Inhaltsprüfsummen","Visuelle Fingerabdrücke","Nicht verfügbare Dateien","Nicht verfügbare visuelle Fingerabdrücke","Indizierung gestoppt","Indizierung beendet","Indizierung fehlgeschlagen. Starten Sie eine neue Prüfung."],
  es: ["Indexación de biblioteca","Indexar biblioteca","Detener tras la página actual","Procesados","Hashes de contenido","Huellas visuales","Archivos no disponibles","Huellas visuales no disponibles","Indexación detenida","Indexación finalizada","Error de indexación. Reinicia el análisis de la biblioteca."],
  fr: ["Indexation de la bibliothèque","Indexer la bibliothèque","Arrêter après la page actuelle","Traités","Empreintes de contenu","Empreintes visuelles","Fichiers indisponibles","Empreintes visuelles indisponibles","Indexation arrêtée","Indexation terminée","Échec de l’indexation. Relancez l’analyse."],
  it: ["Indicizzazione libreria","Indicizza libreria","Arresta dopo la pagina corrente","Elaborati","Hash dei contenuti","Impronte visive","File non disponibili","Impronte visive non disponibili","Indicizzazione arrestata","Indicizzazione terminata","Indicizzazione non riuscita. Avvia una nuova scansione."],
  pt: ["Indexação da biblioteca","Indexar biblioteca","Parar após a página atual","Processados","Hashes de conteúdo","Impressões visuais","Ficheiros indisponíveis","Impressões visuais indisponíveis","Indexação parada","Indexação terminada","Falha na indexação. Reinicie a análise."],
  nl: ["Bibliotheekindexering","Bibliotheek indexeren","Stoppen na huidige pagina","Verwerkt","Inhoudshashes","Visuele vingerafdrukken","Niet-beschikbare bestanden","Niet-beschikbare visuele vingerafdrukken","Indexering gestopt","Indexering voltooid","Indexering mislukt. Start een nieuwe scan."],
  pl: ["Indeksowanie biblioteki","Indeksuj bibliotekę","Zatrzymaj po bieżącej stronie","Przetworzono","Sumy kontrolne treści","Odciski wizualne","Niedostępne pliki","Niedostępne odciski wizualne","Indeksowanie zatrzymane","Indeksowanie zakończone","Indeksowanie nie powiodło się. Rozpocznij ponowne skanowanie."],
  cs: ["Indexace knihovny","Indexovat knihovnu","Zastavit po aktuální stránce","Zpracováno","Kontrolní součty obsahu","Vizuální otisky","Nedostupné soubory","Nedostupné vizuální otisky","Indexace zastavena","Indexace dokončena","Indexace se nezdařila. Spusťte novou kontrolu."],
  sk: ["Indexovanie knižnice","Indexovať knižnicu","Zastaviť po aktuálnej stránke","Spracované","Kontrolné súčty obsahu","Vizuálne odtlačky","Nedostupné súbory","Nedostupné vizuálne odtlačky","Indexovanie zastavené","Indexovanie dokončené","Indexovanie zlyhalo. Spustite novú kontrolu."],
  sl: ["Indeksiranje knjižnice","Indeksiraj knjižnico","Ustavi po trenutni strani","Obdelano","Kontrolne vsote vsebine","Vizualni prstni odtisi","Nedostopne datoteke","Nedostopni vizualni odtisi","Indeksiranje ustavljeno","Indeksiranje končano","Indeksiranje ni uspelo. Zaženite nov pregled."],
};
const candidateLabels: Record<Language, string> = {
  en: "Same-hash candidate groups / files (verify originals before acting)",
  hr: "Grupe / datoteke s istim otiskom (provjerite originale prije radnje)",
  de: "Kandidatengruppen / Dateien mit gleichem Hash (Originale vor einer Aktion prüfen)",
  es: "Grupos / archivos candidatos con el mismo hash (verifica los originales antes de actuar)",
  fr: "Groupes / fichiers candidats de même empreinte (vérifiez les originaux avant toute action)",
  it: "Gruppi / file candidati con lo stesso hash (verifica gli originali prima di agire)",
  pt: "Grupos / ficheiros candidatos com o mesmo hash (verifique os originais antes de agir)",
  nl: "Kandidaatgroepen / bestanden met gelijke hash (controleer originelen vóór een actie)",
  pl: "Grupy / pliki o tej samej sumie (sprawdź oryginały przed działaniem)",
  cs: "Skupiny / soubory se stejným otiskem (před akcí ověřte originály)",
  sk: "Skupiny / súbory s rovnakým odtlačkom (pred akciou overte originály)",
  sl: "Skupine / datoteke z enakim odtisom (pred dejanjem preverite izvirnike)",
};
type Counts = { processed: number; total: number; observed: number; visual: number; unavailable: number; visualUnavailable: number; candidateGroups: number | null; candidateFiles: number | null };
const empty: Counts = { processed: 0, total: 0, observed: 0, visual: 0, unavailable: 0, visualUnavailable: 0, candidateGroups: null, candidateFiles: null };

export const libraryIndexTitle = (language: Language) => words[language][0];

export default function LibraryIndexPanel({ language, disabled, expanded }: { language: Language; disabled: boolean; expanded?: boolean }) {
  const [title, start, stop, processed, hashes, fingerprints, unavailable, visualUnavailable, stopped, finished, failed] = words[language];
  const copy = referenceToolsCopy(language);
  const [counts, setCounts] = useState<Counts>(empty);
  const [phase, setPhase] = useState<"idle" | "running" | "stopped" | "finished" | "failed">("idle");
  const lock = useRef(false);
  const stopRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stopRef.current = true; };
  }, []);
  const run = async () => {
    if (lock.current || disabled) return;
    lock.current = true;
    stopRef.current = false;
    let totals = { ...empty };
    setCounts(totals);
    setPhase("running");
    try {
      let cursor: MediaIndexCursor | undefined;
      do {
        const page = await ipc.indexMediaLibrary(cursor);
        if (!page || page.processed < totals.processed || page.processed > page.total
          || (page.next && page.processed <= totals.processed)) throw new Error("Invalid index progress");
        totals = { processed: page.processed, total: page.total, observed: totals.observed + page.observed,
          visual: totals.visual + page.visual, unavailable: totals.unavailable + page.unavailable,
          visualUnavailable: totals.visualUnavailable + page.visualUnavailable,
          candidateGroups: page.candidateGroups, candidateFiles: page.candidateFiles };
        if (!mounted.current) return;
        setCounts(totals);
        cursor = page.next ?? undefined;
      } while (cursor && !stopRef.current);
      if (mounted.current) setPhase(cursor ? "stopped" : "finished");
    } catch { if (mounted.current) setPhase("failed"); }
    finally { lock.current = false; }
  };
  const button = "snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
  return <details open={expanded} className="snapvere-reference-tools">
    <summary className="snapvere-collection-title">{title}</summary>
    <p className="snapvere-collection-intro">{copy.indexHint}</p>
    <div className="snapvere-reference-toolbar">
      <button type="button" className="snapvere-btn-primary snapvere-reference-command" disabled={disabled || phase === "running"} onClick={() => void run()}><Search size={24} aria-hidden="true" />{start}</button>
      {phase === "running" && <button type="button" className={button} onClick={() => { stopRef.current = true; }}>{stop}</button>}
    </div>
    <section className="snapvere-index-status" aria-label={copy.indexStatus}>
      <div className="snapvere-reference-art"><FolderSearch size={58} aria-hidden="true" /><Layers size={28} aria-hidden="true" /></div>
      <div className="snapvere-index-details"><h2>{copy.indexStatus}</h2>
      {phase === "idle" && <p>{copy.idle}</p>}
    {phase !== "idle" && <div aria-live="polite" className="snapvere-index-counts">
      <progress className="w-full" max={Math.max(1, counts.total)} value={counts.processed} aria-label={processed} />
      <p>{processed}: {counts.processed.toLocaleString(language)}/{counts.total.toLocaleString(language)}</p>
      <p>{hashes}: {counts.observed.toLocaleString(language)} · {fingerprints}: {counts.visual.toLocaleString(language)}</p>
      <p>{unavailable}: {counts.unavailable.toLocaleString(language)} · {visualUnavailable}: {counts.visualUnavailable.toLocaleString(language)}</p>
      {phase === "stopped" && <p>{stopped}</p>}
      {phase === "finished" && <p>{finished}</p>}
      {phase === "finished" && counts.candidateGroups != null && counts.candidateFiles != null &&
        <p>{candidateLabels[language]}: {counts.candidateGroups.toLocaleString(language)} / {counts.candidateFiles.toLocaleString(language)}</p>}
      {phase === "failed" && <p role="alert" className="text-danger">{failed}</p>}
    </div>}
      </div>
    </section>
  </details>;
}
