// Snapvere by Brendigo
import type { Language } from "./i18n";

// Save/open are private local project operations, not flattened image exports.
export const PROJECT_COPY: Record<Language, readonly [string, string, string, string, string, string]> = {
  en: ["Save project", "Open project", "Project saved", "Project opened", "No compatible saved project", "Pixelation (not secure redaction)"],
  hr: ["Spremi projekt", "Otvori projekt", "Projekt spremljen", "Projekt otvoren", "Nema kompatibilnog spremljenog projekta", "Pikselizacija (nije sigurna redakcija)"],
  de: ["Projekt speichern", "Projekt öffnen", "Projekt gespeichert", "Projekt geöffnet", "Kein kompatibles gespeichertes Projekt", "Verpixelung (keine sichere Schwärzung)"],
  es: ["Guardar proyecto", "Abrir proyecto", "Proyecto guardado", "Proyecto abierto", "No hay proyecto guardado compatible", "Pixelado (no es censura segura)"],
  fr: ["Enregistrer le projet", "Ouvrir le projet", "Projet enregistré", "Projet ouvert", "Aucun projet enregistré compatible", "Pixellisation (pas un masquage sécurisé)"],
  it: ["Salva progetto", "Apri progetto", "Progetto salvato", "Progetto aperto", "Nessun progetto salvato compatibile", "Pixelatura (non è oscuramento sicuro)"],
  pt: ["Guardar projeto", "Abrir projeto", "Projeto guardado", "Projeto aberto", "Nenhum projeto guardado compatível", "Pixelização (não é ocultação segura)"],
  nl: ["Project opslaan", "Project openen", "Project opgeslagen", "Project geopend", "Geen compatibel opgeslagen project", "Pixelvorming (geen veilige redactie)"],
  pl: ["Zapisz projekt", "Otwórz projekt", "Projekt zapisany", "Projekt otwarty", "Brak zgodnego zapisanego projektu", "Pikselizacja (nie jest bezpiecznym maskowaniem)"],
  cs: ["Uložit projekt", "Otevřít projekt", "Projekt uložen", "Projekt otevřen", "Žádný kompatibilní uložený projekt", "Pixelizace (není bezpečné zakrytí)"],
  sk: ["Uložiť projekt", "Otvoriť projekt", "Projekt uložený", "Projekt otvorený", "Žiadny kompatibilný uložený projekt", "Pixelizácia (nie je bezpečné zakrytie)"],
  sl: ["Shrani projekt", "Odpri projekt", "Projekt shranjen", "Projekt odprt", "Ni združljivega shranjenega projekta", "Pikselizacija (ni varno zakrivanje)"],
};
