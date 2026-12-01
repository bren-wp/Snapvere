// Snapvere by Brendigo
import type { Language } from "./i18n";

type GalleryStatusCopy = Readonly<{ retry: string; refresh: string; previewUnavailable: string; layout: string; grid: string; list: string; recentSaved: string; outsideFilter: string; showAll: string }>;
const copy: Record<Language, GalleryStatusCopy> = {
  en: { retry: "Try again", refresh: "Refresh gallery", previewUnavailable: "Preview unavailable", layout: "Library layout", grid: "Grid view", list: "List view", recentSaved: "Recently saved", outsideFilter: "Not in current results", showAll: "Show all media" },
  hr: { retry: "Pokušaj ponovno", refresh: "Osvježi galeriju", previewUnavailable: "Pretpregled nije dostupan", layout: "Prikaz biblioteke", grid: "Mrežni prikaz", list: "Prikaz popisa", recentSaved: "Nedavno spremljeno", outsideFilter: "Nije u trenutačnim rezultatima", showAll: "Prikaži sve medije" },
  de: { retry: "Erneut versuchen", refresh: "Galerie aktualisieren", previewUnavailable: "Vorschau nicht verfügbar", layout: "Bibliotheksansicht", grid: "Rasteransicht", list: "Listenansicht", recentSaved: "Kürzlich gespeichert", outsideFilter: "Nicht in aktuellen Ergebnissen", showAll: "Alle Medien anzeigen" },
  es: { retry: "Reintentar", refresh: "Actualizar galería", previewUnavailable: "Vista previa no disponible", layout: "Vista de biblioteca", grid: "Vista de cuadrícula", list: "Vista de lista", recentSaved: "Guardado recientemente", outsideFilter: "Fuera de los resultados actuales", showAll: "Mostrar todos los medios" },
  fr: { retry: "Réessayer", refresh: "Actualiser la galerie", previewUnavailable: "Aperçu indisponible", layout: "Vue de la bibliothèque", grid: "Vue en grille", list: "Vue en liste", recentSaved: "Enregistré récemment", outsideFilter: "Hors des résultats actuels", showAll: "Afficher tous les médias" },
  it: { retry: "Riprova", refresh: "Aggiorna galleria", previewUnavailable: "Anteprima non disponibile", layout: "Vista libreria", grid: "Vista griglia", list: "Vista elenco", recentSaved: "Salvato di recente", outsideFilter: "Non nei risultati attuali", showAll: "Mostra tutti i media" },
  pt: { retry: "Tentar novamente", refresh: "Atualizar galeria", previewUnavailable: "Pré-visualização indisponível", layout: "Vista da biblioteca", grid: "Vista em grelha", list: "Vista em lista", recentSaved: "Guardado recentemente", outsideFilter: "Fora dos resultados atuais", showAll: "Mostrar todos os ficheiros" },
  nl: { retry: "Opnieuw proberen", refresh: "Galerij vernieuwen", previewUnavailable: "Voorbeeld niet beschikbaar", layout: "Bibliotheekweergave", grid: "Rasterweergave", list: "Lijstweergave", recentSaved: "Recent opgeslagen", outsideFilter: "Niet in huidige resultaten", showAll: "Alle media tonen" },
  pl: { retry: "Spróbuj ponownie", refresh: "Odśwież galerię", previewUnavailable: "Podgląd niedostępny", layout: "Widok biblioteki", grid: "Widok siatki", list: "Widok listy", recentSaved: "Ostatnio zapisane", outsideFilter: "Poza bieżącymi wynikami", showAll: "Pokaż wszystkie media" },
  cs: { retry: "Zkusit znovu", refresh: "Obnovit galerii", previewUnavailable: "Náhled není k dispozici", layout: "Zobrazení knihovny", grid: "Mřížka", list: "Seznam", recentSaved: "Nedávno uloženo", outsideFilter: "Mimo aktuální výsledky", showAll: "Zobrazit všechna média" },
  sk: { retry: "Skúsiť znova", refresh: "Obnoviť galériu", previewUnavailable: "Náhľad nie je k dispozícii", layout: "Zobrazenie knižnice", grid: "Mriežka", list: "Zoznam", recentSaved: "Nedávno uložené", outsideFilter: "Mimo aktuálnych výsledkov", showAll: "Zobraziť všetky médiá" },
  sl: { retry: "Poskusi znova", refresh: "Osveži galerijo", previewUnavailable: "Predogled ni na voljo", layout: "Pogled knjižnice", grid: "Mrežni pogled", list: "Seznamski pogled", recentSaved: "Nedavno shranjeno", outsideFilter: "Zunaj trenutnih rezultatov", showAll: "Prikaži vse medije" },
};
export function galleryStatusCopy(language: Language): GalleryStatusCopy {
  return copy[language] ?? copy.en;
}
