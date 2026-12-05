// Snapvere by Brendigo
import type { Language } from "./i18n";

const copy: Record<Language, readonly [string, string, string, string, string]> = {
  "en": [
    "Selected window",
    "Active window after 3 seconds",
    "Window screenshot saved.",
    "Window capture is unavailable or the window has changed.",
    "No capturable windows available."
  ],
  "hr": [
    "Odabrani prozor",
    "Aktivni prozor nakon 3 sekunde",
    "Snimka prozora je spremljena.",
    "Snimanje prozora nije dostupno ili se prozor promijenio.",
    "Nema dostupnih prozora za snimanje."
  ],
  "de": [
    "Ausgewähltes Fenster",
    "Aktives Fenster nach 3 Sekunden",
    "Fensteraufnahme gespeichert.",
    "Fensteraufnahme nicht verfügbar oder Fenster geändert.",
    "Keine erfassbaren Fenster verfügbar."
  ],
  "es": [
    "Ventana seleccionada",
    "Ventana activa después de 3 segundos",
    "Captura de ventana guardada.",
    "La captura no está disponible o la ventana ha cambiado.",
    "No hay ventanas disponibles para capturar."
  ],
  "fr": [
    "Fenêtre sélectionnée",
    "Fenêtre active après 3 secondes",
    "Capture de fenêtre enregistrée.",
    "La capture est indisponible ou la fenêtre a changé.",
    "Aucune fenêtre disponible pour la capture."
  ],
  "it": [
    "Finestra selezionata",
    "Finestra attiva dopo 3 secondi",
    "Schermata della finestra salvata.",
    "Cattura non disponibile o finestra modificata.",
    "Nessuna finestra disponibile per la cattura."
  ],
  "pt": [
    "Janela selecionada",
    "Janela ativa após 3 segundos",
    "Captura da janela guardada.",
    "A captura não está disponível ou a janela mudou.",
    "Não há janelas disponíveis para captura."
  ],
  "nl": [
    "Geselecteerd venster",
    "Actief venster na 3 seconden",
    "Vensterschermafbeelding opgeslagen.",
    "Vensteropname niet beschikbaar of venster gewijzigd.",
    "Geen vensters beschikbaar om vast te leggen."
  ],
  "pl": [
    "Wybrane okno",
    "Aktywne okno po 3 sekundach",
    "Zapisano zrzut okna.",
    "Przechwytywanie niedostępne lub okno uległo zmianie.",
    "Brak dostępnych okien do przechwycenia."
  ],
  "cs": [
    "Vybrané okno",
    "Aktivní okno po 3 sekundách",
    "Snímek okna uložen.",
    "Snímání není dostupné nebo se okno změnilo.",
    "Žádná dostupná okna ke snímání."
  ],
  "sk": [
    "Vybrané okno",
    "Aktívne okno po 3 sekundách",
    "Snímka okna uložená.",
    "Snímanie nie je dostupné alebo sa okno zmenilo.",
    "Žiadne dostupné okná na snímanie."
  ],
  "sl": [
    "Izbrano okno",
    "Aktivno okno po 3 sekundah",
    "Posnetek okna je shranjen.",
    "Zajem ni na voljo ali se je okno spremenilo.",
    "Ni oken, ki bi jih lahko zajeli."
  ]
};

export function windowCaptureCopy(language: Language) {
  const [selected, active, saved, failed, empty] = copy[language];
  return { selected, active, saved, failed, empty };
}
