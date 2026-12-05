// Snapvere by Brendigo
import { useRef, useState } from "react";
import { Filter, Clock, Image, Video, Star } from "lucide-react";
import { useLanguage } from "../lib/LanguageProvider";
import type { BaseGalleryFilter } from "../lib/galleryPaging";
import { collectionWorkspaceCopy } from "../lib/collectionWorkspaceCopy";
import CollectionEmptyArt from "./home/CollectionEmptyArt";
import type { Language } from "../lib/i18n";
import { SAVED_LIMIT } from "../lib/proSavedWorkspaces";

const labels: Record<Language, readonly [string, string, string, string, string, string]> = {
  en: ["Smart collections", "Custom export profiles", "Name", "Save current", "Remove", "Unable to save. Use a unique name (1–48 characters) or remove an existing entry."],
  hr: ["Pametne kolekcije", "Prilagođeni profili izvoza", "Naziv", "Spremi trenutno", "Ukloni", "Spremanje nije uspjelo. Unesite jedinstven naziv (1–48 znakova) ili uklonite postojeći unos."],
  de: ["Intelligente Sammlungen", "Eigene Exportprofile", "Name", "Aktuelle speichern", "Entfernen", "Speichern fehlgeschlagen. Eindeutigen Namen (1–48 Zeichen) verwenden oder einen Eintrag entfernen."],
  es: ["Colecciones inteligentes", "Perfiles de exportación", "Nombre", "Guardar actual", "Eliminar", "No se pudo guardar. Usa un nombre único (1–48 caracteres) o elimina una entrada."],
  fr: ["Collections intelligentes", "Profils d’export personnalisés", "Nom", "Enregistrer", "Supprimer", "Échec de l’enregistrement. Utilisez un nom unique (1–48 caractères) ou supprimez une entrée."],
  it: ["Raccolte intelligenti", "Profili di esportazione", "Nome", "Salva corrente", "Rimuovi", "Salvataggio non riuscito. Usa un nome univoco (1–48 caratteri) o rimuovi una voce."],
  pt: ["Coleções inteligentes", "Perfis de exportação", "Nome", "Guardar atual", "Remover", "Não foi possível guardar. Use um nome único (1–48 caracteres) ou remova uma entrada."],
  nl: ["Slimme collecties", "Aangepaste exportprofielen", "Naam", "Huidige opslaan", "Verwijderen", "Opslaan mislukt. Gebruik een unieke naam (1–48 tekens) of verwijder een item."],
  pl: ["Inteligentne kolekcje", "Własne profile eksportu", "Nazwa", "Zapisz bieżące", "Usuń", "Nie zapisano. Użyj unikalnej nazwy (1–48 znaków) lub usuń wpis."],
  cs: ["Chytré kolekce", "Vlastní profily exportu", "Název", "Uložit aktuální", "Odebrat", "Uložení selhalo. Použijte jedinečný název (1–48 znaků) nebo odeberte položku."],
  sk: ["Inteligentné kolekcie", "Vlastné profily exportu", "Názov", "Uložiť aktuálne", "Odstrániť", "Uloženie zlyhalo. Použite jedinečný názov (1–48 znakov) alebo odstráňte položku."],
  sl: ["Pametne zbirke", "Profili izvoza po meri", "Ime", "Shrani trenutno", "Odstrani", "Shranjevanje ni uspelo. Uporabite enolično ime (1–48 znakov) ali odstranite vnos."],
};

export const smartCollectionsTitle = (language: Language) => labels[language][0];

export default function ProSavedWorkspace<T extends { name: string }>({ language, kind, entries, disabled, unavailable = false, saveDisabled = false, expanded, onSave, onApply, onDelete }: {
  language: Language; kind: "collection" | "export"; entries: readonly T[]; disabled: boolean; unavailable?: boolean; saveDisabled?: boolean; expanded?: boolean;
  onSave: (name: string, rule?: BaseGalleryFilter) => void | Promise<void>; onApply: (entry: T) => void; onDelete: (name: string) => void | Promise<void>;
}) {
  const copy = labels[language] ?? labels.en;
  const { t } = useLanguage();
  const workspaceCopy = collectionWorkspaceCopy(language);
  const [rule, setRule] = useState<BaseGalleryFilter | undefined>(undefined);
  const rules = [{value:undefined,label:workspaceCopy.current,Icon:Filter}, {value:"all",label:t("All"),Icon:Clock}, {value:"images",label:t("Images"),Icon:Image}, {value:"videos",label:t("Videos"),Icon:Video}, {value:"favorites",label:workspaceCopy.favorites,Icon:Star}] as const;
  const [name, setName] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const blocked = disabled || busy;
  const cannotSave = saveDisabled && rule === undefined;
  const mutate = async (operation: () => void | Promise<void>, clearName: boolean) => {
    if (lock.current || disabled) return;
    lock.current = true;
    setBusy(true);
    setError(false);
    try { await operation(); if (clearName) setName(""); }
    catch { setError(true); }
    finally { lock.current = false; setBusy(false); }
  };
  const title = copy[kind === "collection" ? 0 : 1];
  const buttonClass = "snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
  return (
    <details open={expanded} className={kind === "collection" ? "snapvere-collection-workspace snapvere-smart-workspace" : "basis-full rounded-lg border border-border px-3 py-2 text-sm"}>
      <summary className={kind === "collection" ? "snapvere-collection-title" : "cursor-pointer font-medium"}>{title} · {entries.length}/{SAVED_LIMIT}</summary>
      {kind === "collection" && <p className="snapvere-collection-intro">{workspaceCopy.smartIntro}</p>}
      <div className={kind === "collection" ? "snapvere-collection-form" : "mt-2 flex flex-wrap items-center gap-2"}>
        <input value={name} maxLength={48} disabled={blocked || cannotSave} aria-label={copy[2]}
          placeholder={copy[2]} onChange={event => { setName(event.target.value); setError(false); }}
          className="snapvere-collection-name min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm" />
        <button type="button" className={kind === "collection" ? "snapvere-btn-primary snapvere-collection-submit" : buttonClass} disabled={blocked || cannotSave || !name.trim() || entries.length >= SAVED_LIMIT}
          onClick={() => void mutate(() => onSave(name, kind === "collection" ? rule : undefined), true)}>{copy[3]}</button>
      </div>
      {kind === "collection" && <section className="snapvere-collection-rules" aria-label={workspaceCopy.rules}>
        <h2><Filter size={24} aria-hidden="true" />{workspaceCopy.rules}</h2>
        <div>{rules.map(({value,label,Icon}) => <button key={value ?? "current"} type="button" disabled={blocked} aria-pressed={rule === value} onClick={() => setRule(value)} className="snapvere-btn-secondary"><Icon size={24} aria-hidden="true" />{label}</button>)}</div>
      </section>}
      {kind === "collection" && !disabled && !unavailable && !error && entries.length === 0 && <section className="snapvere-collection-empty" aria-label={workspaceCopy.smartEmpty}>
        <CollectionEmptyArt /><h2>{workspaceCopy.smartEmpty}</h2><p>{workspaceCopy.smartHint}</p>
      </section>}
      <div className="mt-2 flex flex-wrap gap-2">
        {entries.map(entry => <div key={entry.name} className="flex max-w-full items-center gap-1 rounded-lg border border-border p-1">
          <button type="button" className={buttonClass + " min-w-0 truncate"} disabled={blocked}
            title={entry.name} onClick={() => onApply(entry)}>{entry.name}</button>
          <button type="button" className={buttonClass} disabled={blocked} aria-label={copy[4] + ": " + entry.name}
            onClick={() => void mutate(() => onDelete(entry.name), false)}>{copy[4]}</button>
        </div>)}
      </div>
      {(error || unavailable) && <p role="alert" className="mt-2 text-xs text-danger">{copy[5]}</p>}
    </details>
  );
}
