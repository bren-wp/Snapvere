// Snapvere by Brendigo
import { useEffect, useRef, useState } from "react";
import { Folder, Layers, Search, Tag } from "lucide-react";
import { collectionWorkspaceCopy } from "../../lib/collectionWorkspaceCopy";
import CollectionEmptyArt from "./CollectionEmptyArt";
import { ipc, type ManualCollection } from "../../lib/ipc";
import type { Language } from "../../lib/i18n";
import type { GalleryFilter } from "../../lib/galleryPaging";

const labels: Record<Language, readonly [string, string, string, string, string, string, string, string, string, string]> = {
  en: ["My collections","Collection name","Create","Open","Delete collection","Add selection","Remove selection","Could not update collections.","Delete collection only? Media files will be retained.","All media"],
  hr: ["Moje kolekcije","Naziv kolekcije","Stvori","Otvori","Izbriši kolekciju","Dodaj odabir","Ukloni odabir","Ažuriranje kolekcija nije uspjelo.","Izbrisati samo kolekciju? Medijske datoteke ostaju sačuvane.","Svi mediji"],
  de: ["Meine Sammlungen","Sammlungsname","Erstellen","Öffnen","Sammlung löschen","Auswahl hinzufügen","Auswahl entfernen","Sammlungen konnten nicht aktualisiert werden.","Nur Sammlung löschen? Mediendateien bleiben erhalten.","Alle Medien"],
  es: ["Mis colecciones","Nombre de colección","Crear","Abrir","Eliminar colección","Añadir selección","Quitar selección","No se pudieron actualizar las colecciones.","¿Eliminar solo la colección? Se conservarán los archivos.","Todos los medios"],
  fr: ["Mes collections","Nom de collection","Créer","Ouvrir","Supprimer la collection","Ajouter la sélection","Retirer la sélection","Impossible de mettre à jour les collections.","Supprimer uniquement la collection ? Les fichiers seront conservés.","Tous les médias"],
  it: ["Le mie raccolte","Nome raccolta","Crea","Apri","Elimina raccolta","Aggiungi selezione","Rimuovi selezione","Impossibile aggiornare le raccolte.","Eliminare solo la raccolta? I file saranno conservati.","Tutti i media"],
  pt: ["As minhas coleções","Nome da coleção","Criar","Abrir","Eliminar coleção","Adicionar seleção","Remover seleção","Não foi possível atualizar as coleções.","Eliminar apenas a coleção? Os ficheiros serão preservados.","Todos os ficheiros"],
  nl: ["Mijn collecties","Collectienaam","Maken","Openen","Collectie verwijderen","Selectie toevoegen","Selectie verwijderen","Collecties konden niet worden bijgewerkt.","Alleen de collectie verwijderen? Mediabestanden blijven behouden.","Alle media"],
  pl: ["Moje kolekcje","Nazwa kolekcji","Utwórz","Otwórz","Usuń kolekcję","Dodaj wybór","Usuń wybór","Nie udało się zaktualizować kolekcji.","Usunąć tylko kolekcję? Pliki pozostaną zachowane.","Wszystkie media"],
  cs: ["Moje kolekce","Název kolekce","Vytvořit","Otevřít","Smazat kolekci","Přidat výběr","Odebrat výběr","Kolekce se nepodařilo aktualizovat.","Smazat pouze kolekci? Soubory zůstanou zachovány.","Všechna média"],
  sk: ["Moje kolekcie","Názov kolekcie","Vytvoriť","Otvoriť","Odstrániť kolekciu","Pridať výber","Odobrať výber","Kolekcie sa nepodarilo aktualizovať.","Odstrániť iba kolekciu? Súbory zostanú zachované.","Všetky médiá"],
  sl: ["Moje zbirke","Ime zbirke","Ustvari","Odpri","Izbriši zbirko","Dodaj izbor","Odstrani izbor","Zbirk ni bilo mogoče posodobiti.","Izbrisati samo zbirko? Datoteke bodo ohranjene.","Vsi mediji"],
};

export const manualCollectionsTitle = (language: Language) => labels[language][0];

export default function ManualCollections({ language, activeFilter, disabled, selected, onApply, onChanged, expanded }: {
  expanded?: boolean;
  language: Language; activeFilter: GalleryFilter; disabled: boolean; selected: string[];
  onApply: (id: string | null) => void; onChanged: () => Promise<void>;
}) {
  const [title, nameLabel, create, open, remove, add, unassign, failure, confirm, all] = labels[language];
  const workspaceCopy = collectionWorkspaceCopy(language);
  const [entries, setEntries] = useState<ManualCollection[]>([]);
  const [name, setName] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    void ipc.listManualCollections().then(items => {
      if (!Array.isArray(items)) throw new Error("Invalid collection catalog");
      if (active) { setEntries(items); setReady(true); }
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, []);
  const run = async (operation: () => Promise<void>) => {
    if (disabled || !ready || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(false);
    try {
      await operation();
      setEntries(await ipc.listManualCollections());
      await onChanged();
    } catch { setError(true); }
    finally { lock.current = false; setBusy(false); }
  };
  const button = "snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
  const blocked = disabled || busy || !ready;
  return <details open={expanded} className="snapvere-collection-workspace snapvere-manual-workspace">
    <summary className="snapvere-collection-title">{title} · {entries.length}/100</summary>
    <p className="snapvere-collection-intro">{workspaceCopy.manualIntro}</p>
    <div className="snapvere-collection-form">
      <span className="snapvere-collection-form-icon" aria-hidden="true"><Folder size={28} /></span>
      <input aria-label={nameLabel} placeholder={nameLabel} value={name} maxLength={48}
        disabled={blocked} onChange={event => setName(event.target.value)}
        className="snapvere-collection-name min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm" />
      <button type="button" className="snapvere-btn-primary snapvere-collection-submit" disabled={blocked || !name.trim() || entries.length >= 100}
        onClick={() => void run(async () => { await ipc.createManualCollection(name.trim()); setName(""); })}>{create}</button>
      {activeFilter.startsWith("collection:") && <button type="button" className={button}
        disabled={blocked} onClick={() => onApply(null)}>{all}</button>}
    </div>
    {ready && !error && entries.length === 0 && <section className="snapvere-collection-empty" aria-label={workspaceCopy.manualEmpty}>
      <CollectionEmptyArt folder />
      <h2>{workspaceCopy.manualEmpty}</h2><p>{workspaceCopy.manualHint}</p>
      <div className="snapvere-collection-benefits">
        <span><Layers size={24} aria-hidden="true" />{workspaceCopy.organized}</span>
        <span><Search size={24} aria-hidden="true" />{workspaceCopy.find}</span>
        <span><Tag size={24} aria-hidden="true" />{workspaceCopy.group}</span>
      </div>
    </section>}
    <div className="mt-2 grid gap-2">
      {entries.map(entry => <div key={entry.id} className="flex flex-wrap items-center gap-1 rounded-lg border border-border p-2">
        <button type="button" className={button + " min-w-0 truncate"} title={entry.name}
          aria-pressed={activeFilter === "collection:" + entry.id} disabled={blocked}
          onClick={() => onApply(entry.id)}>{entry.name} · {entry.count}</button>
        <button type="button" className={button} disabled={blocked} onClick={() => onApply(entry.id)}>{open}</button>
        <button type="button" className={button} disabled={blocked || !selected.length}
          onClick={() => void run(() => ipc.changeManualCollectionMembers(entry.id, selected, true))}>{add}</button>
        <button type="button" className={button} disabled={blocked || !selected.length}
          onClick={() => void run(() => ipc.changeManualCollectionMembers(entry.id, selected, false))}>{unassign}</button>
        <button type="button" className={button} disabled={blocked}
          onClick={() => setConfirmId(confirmId === entry.id ? null : entry.id)}>{remove}</button>
        {confirmId === entry.id && <div className="basis-full flex flex-wrap items-center gap-2 text-xs">
          <span>{confirm}</span>
          <button type="button" className={button} disabled={blocked} onClick={() => void run(async () => {
            await ipc.removeManualCollection(entry.id);
            setConfirmId(null);
            if (activeFilter === "collection:" + entry.id) onApply(null);
          })}>{remove}</button>
        </div>}
      </div>)}
    </div>
    {error && <p role="alert" className="mt-2 text-xs text-danger">{failure}</p>}
  </details>;
}
