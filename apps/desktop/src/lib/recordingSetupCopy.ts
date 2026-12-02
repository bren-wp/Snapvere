// Snapvere by Brendigo
import type { Language } from "./i18n";
const labels: Record<Language, readonly [string, string, string, string]> = {
  "en": [
    "Monitor",
    "Current monitor",
    "2× follow-cursor zoom",
    "Drag on this screen to record an area, or choose a monitor to record it in full."
  ],
  "hr": [
    "Monitor",
    "Trenutačni monitor",
    "2× zumiranje oko miša",
    "Povucite na ovom zaslonu za odabir područja ili odaberite monitor za snimanje cijelog zaslona."
  ],
  "de": [
    "Monitor",
    "Aktueller Monitor",
    "2× Zoom am Mauszeiger",
    "Ziehen Sie auf diesem Bildschirm einen Bereich auf oder wählen Sie einen Monitor für die Vollbildaufnahme."
  ],
  "es": [
    "Monitor",
    "Monitor actual",
    "Zoom 2× siguiendo el cursor",
    "Arrastra en esta pantalla para seleccionar un área o elige un monitor para grabarlo entero."
  ],
  "fr": [
    "Écran",
    "Écran actuel",
    "Zoom 2× suivant le curseur",
    "Délimitez une zone sur cet écran ou choisissez un écran à enregistrer en entier."
  ],
  "it": [
    "Monitor",
    "Monitor attuale",
    "Zoom 2× sul puntatore",
    "Trascina su questo schermo per selezionare un'area o scegli un monitor da registrare per intero."
  ],
  "pt": [
    "Monitor",
    "Monitor atual",
    "Zoom 2× seguindo o cursor",
    "Arraste neste ecrã para selecionar uma área ou escolha um monitor para gravar por inteiro."
  ],
  "nl": [
    "Beeldscherm",
    "Huidig beeldscherm",
    "2× zoom rond de cursor",
    "Sleep op dit scherm om een gebied te selecteren of kies een volledig beeldscherm."
  ],
  "pl": [
    "Monitor",
    "Bieżący monitor",
    "Powiększenie 2× za kursorem",
    "Przeciągnij na tym ekranie, aby wybrać obszar, lub wybierz cały monitor."
  ],
  "cs": [
    "Monitor",
    "Aktuální monitor",
    "2× přiblížení podle kurzoru",
    "Tažením na této obrazovce vyberte oblast nebo zvolte celý monitor."
  ],
  "sk": [
    "Monitor",
    "Aktuálny monitor",
    "2× priblíženie podľa kurzora",
    "Ťahaním na tejto obrazovke vyberte oblasť alebo zvoľte celý monitor."
  ],
  "sl": [
    "Zaslon",
    "Trenutni zaslon",
    "2× povečava s sledenjem kazalcu",
    "Povlecite na tem zaslonu za izbiro območja ali izberite celoten zaslon."
  ]
};
export function recordingSetupCopy(language: Language) {
  const [monitor, current, zoom, regionHint] = labels[language] ?? labels.en;
  return { monitor, current, zoom, regionHint };
}
