// Snapvere by Brendigo
import { useEffect, useRef, useState } from "react";
import { ipc } from "../../lib/ipc";
import type { Language } from "../../lib/i18n";
import { Row } from "./SettingsControls";

const words: Record<Language, readonly [string, string, string, string, string, string]> = {
  en: ["Filename template","Use letters A–Z, numbers, - or _. Optional {date} (UTC); end with {seq}.","Save template","Template saved.","Could not load template.","Could not save template."],
  hr: ["Predložak naziva","Koristite slova A–Z, brojeve, - ili _. Opcionalno {date} (UTC); završite s {seq}.","Spremi predložak","Predložak je spremljen.","Učitavanje predloška nije uspjelo.","Spremanje predloška nije uspjelo."],
  de: ["Dateinamenvorlage","Buchstaben A–Z, Ziffern, - oder _. Optional {date} (UTC); am Ende {seq}.","Vorlage speichern","Vorlage gespeichert.","Vorlage konnte nicht geladen werden.","Vorlage konnte nicht gespeichert werden."],
  es: ["Plantilla de nombre","Letras A–Z, números, - o _. Opcional {date} (UTC); termina con {seq}.","Guardar plantilla","Plantilla guardada.","No se pudo cargar la plantilla.","No se pudo guardar la plantilla."],
  fr: ["Modèle de nom","Lettres A–Z, chiffres, - ou _. {date} (UTC) facultatif ; terminer par {seq}.","Enregistrer le modèle","Modèle enregistré.","Impossible de charger le modèle.","Impossible d’enregistrer le modèle."],
  it: ["Modello nome file","Lettere A–Z, numeri, - o _. {date} (UTC) facoltativo; termina con {seq}.","Salva modello","Modello salvato.","Impossibile caricare il modello.","Impossibile salvare il modello."],
  pt: ["Modelo de nome","Letras A–Z, números, - ou _. {date} (UTC) opcional; termine com {seq}.","Guardar modelo","Modelo guardado.","Não foi possível carregar o modelo.","Não foi possível guardar o modelo."],
  nl: ["Bestandsnaamsjabloon","Letters A–Z, cijfers, - of _. Optioneel {date} (UTC); eindig met {seq}.","Sjabloon opslaan","Sjabloon opgeslagen.","Sjabloon laden mislukt.","Sjabloon opslaan mislukt."],
  pl: ["Szablon nazwy","Litery A–Z, cyfry, - lub _. Opcjonalne {date} (UTC); zakończ {seq}.","Zapisz szablon","Szablon zapisany.","Nie udało się wczytać szablonu.","Nie udało się zapisać szablonu."],
  cs: ["Šablona názvu","Písmena A–Z, číslice, - nebo _. Volitelné {date} (UTC); zakončete {seq}.","Uložit šablonu","Šablona uložena.","Šablonu se nepodařilo načíst.","Šablonu se nepodařilo uložit."],
  sk: ["Šablóna názvu","Písmená A–Z, číslice, - alebo _. Voliteľné {date} (UTC); ukončite {seq}.","Uložiť šablónu","Šablóna uložená.","Šablónu sa nepodarilo načítať.","Šablónu sa nepodarilo uložiť."],
  sl: ["Predloga imena","Črke A–Z, številke, - ali _. Neobvezno {date} (UTC); zaključite s {seq}.","Shrani predlogo","Predloga je shranjena.","Predloge ni bilo mogoče naložiti.","Predloge ni bilo mogoče shraniti."],
};

export default function NamingSettings({ language }: { language: Language }) {
  const [label, hint, save, saved, loadFailed, saveFailed] = words[language];
  const [value, setValue] = useState("");
  const [persisted, setPersisted] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"saved" | "loadFailed" | "saveFailed" | null>(null);
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    void ipc.getMediaNameTemplate().then(template => {
      if (active) { setValue(template); setPersisted(template); }
    }).catch(() => { if (active) setStatus("loadFailed"); });
    return () => { active = false; };
  }, []);
  const commit = async () => {
    if (lock.current || persisted === null || value === persisted) return;
    lock.current = true;
    setBusy(true);
    setStatus(null);
    try {
      await ipc.setMediaNameTemplate(value);
      setPersisted(value);
      setStatus("saved");
    } catch { setStatus("saveFailed"); }
    finally { lock.current = false; setBusy(false); }
  };
  return <Row label={label} hint={hint}>
    <div className="flex flex-col items-end gap-2">
      <input aria-label={label} value={value} maxLength={80}
        disabled={busy || persisted === null}
        className="max-w-full rounded-lg border border-border bg-elevated px-3 py-2 font-mono text-sm"
        onChange={event => { setValue(event.target.value); setStatus(null); }} />
      <button type="button" disabled={busy || persisted === null || value === persisted || !value}
        className="snapvere-btn-secondary rounded-lg px-3 py-1.5 text-sm disabled:opacity-50"
        onClick={() => void commit()}>{save}</button>
      {status && <span role={status === "saved" ? "status" : "alert"} className="text-xs text-muted">
        {status === "saved" ? saved : status === "loadFailed" ? loadFailed : saveFailed}
      </span>}
    </div>
  </Row>;
}
