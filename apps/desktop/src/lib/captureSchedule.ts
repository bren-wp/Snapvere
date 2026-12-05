// Snapvere by Brendigo
import type { Language } from "./i18n";
import type { ImageFormat } from "./types";

export type CaptureSchedule = "single" | "delayed" | "delayed5" | "burst";

export function isCaptureSchedule(value: string): value is CaptureSchedule {
  return value === "single" || value === "delayed" || value === "delayed5" || value === "burst";
}

const copy: Record<Language, readonly [string, string, string, string, string, string]> = {
  "en": [
    "Full-screen capture mode",
    "Single screenshot",
    "After 3 seconds",
    "Burst — 3 screenshots",
    "Three screenshots saved.",
    "Capture series interrupted; saved screenshots are retained."
  ],
  "hr": [
    "Način snimanja cijelog zaslona",
    "Jedna snimka zaslona",
    "Nakon 3 sekunde",
    "Serija — 3 snimke zaslona",
    "Spremljene su tri snimke zaslona.",
    "Serija je prekinuta; spremljene snimke zaslona su sačuvane."
  ],
  "de": [
    "Vollbild-Aufnahmemodus",
    "Ein Screenshot",
    "Nach 3 Sekunden",
    "Serie — 3 Screenshots",
    "Drei Screenshots gespeichert.",
    "Aufnahmeserie unterbrochen; gespeicherte Screenshots bleiben erhalten."
  ],
  "es": [
    "Modo de captura de pantalla completa",
    "Una captura de pantalla",
    "Después de 3 segundos",
    "Ráfaga — 3 capturas",
    "Tres capturas guardadas.",
    "Serie interrumpida; se conservan las capturas guardadas."
  ],
  "fr": [
    "Mode de capture plein écran",
    "Une capture d’écran",
    "Après 3 secondes",
    "Rafale — 3 captures",
    "Trois captures enregistrées.",
    "Série interrompue ; les captures enregistrées sont conservées."
  ],
  "it": [
    "Modalità di cattura a schermo intero",
    "Una schermata",
    "Dopo 3 secondi",
    "Sequenza — 3 schermate",
    "Tre schermate salvate.",
    "Sequenza interrotta; le schermate salvate vengono conservate."
  ],
  "pt": [
    "Modo de captura de ecrã inteiro",
    "Uma captura de ecrã",
    "Após 3 segundos",
    "Rajada — 3 capturas",
    "Três capturas guardadas.",
    "Sequência interrompida; as capturas guardadas são preservadas."
  ],
  "nl": [
    "Opnamemodus volledig scherm",
    "Eén schermafbeelding",
    "Na 3 seconden",
    "Reeks — 3 schermafbeeldingen",
    "Drie schermafbeeldingen opgeslagen.",
    "Reeks onderbroken; opgeslagen schermafbeeldingen blijven behouden."
  ],
  "pl": [
    "Tryb przechwytywania pełnego ekranu",
    "Jeden zrzut ekranu",
    "Po 3 sekundach",
    "Seria — 3 zrzuty ekranu",
    "Zapisano trzy zrzuty ekranu.",
    "Seria przerwana; zapisane zrzuty ekranu pozostają zachowane."
  ],
  "cs": [
    "Režim snímání celé obrazovky",
    "Jeden snímek obrazovky",
    "Po 3 sekundách",
    "Série — 3 snímky",
    "Uloženy tři snímky obrazovky.",
    "Série přerušena; uložené snímky zůstávají zachovány."
  ],
  "sk": [
    "Režim snímania celej obrazovky",
    "Jedna snímka obrazovky",
    "Po 3 sekundách",
    "Séria — 3 snímky",
    "Uložené tri snímky obrazovky.",
    "Séria prerušená; uložené snímky zostávajú zachované."
  ],
  "sl": [
    "Način zajema celotnega zaslona",
    "En posnetek zaslona",
    "Po 3 sekundah",
    "Serija — 3 posnetki",
    "Shranjeni so trije posnetki zaslona.",
    "Serija je prekinjena; shranjeni posnetki ostanejo ohranjeni."
  ]
};

export function captureScheduleCopy(language: Language) {
  const [label, single, delayed, burst, saved, interrupted] = copy[language];
  return { label, single, delayed, delayed5: delayed.replace("3", "5"), burst, saved, interrupted };
}

/**
 * Each shot is a separate awaited native capture/registration. Never queue
 * multiple framebuffers or retry a failed capture against a changed display.
 * The interval is a minimum gap after saving, not a fixed capture rate.
 */
export async function runCaptureSchedule<T>(
  mode: CaptureSchedule,
  capture: () => Promise<T>,
  onSaved: (shot: T) => void,
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
): Promise<void> {
  if (!isCaptureSchedule(mode)) throw new Error("Invalid capture schedule");
  if (mode === "delayed") await wait(3000);
  if (mode === "delayed5") await wait(5000);
  const count = mode === "burst" ? 3 : 1;
  for (let index = 0; index < count; index++) {
    if (index > 0) await wait(350);
    onSaved(await capture());
  }
}

export type QuickCaptureFormat = "default" | ImageFormat;

export function isQuickCaptureFormat(value: string): value is QuickCaptureFormat {
  return value === "default" || value === "png" || value === "jpg" || value === "webp";
}

/** Session-only full-screen override. Other native capture paths continue
 * to read the persisted settings. No store write or privilege expansion. */
export function resolveQuickCaptureFormat(value: QuickCaptureFormat, persisted: ImageFormat): ImageFormat {
  if (!isQuickCaptureFormat(value)) throw new Error("Invalid capture format");
  return value === "default" ? persisted : value;
}

const quickCopy: Record<Language, readonly [string, string, string, string, string, string]> = {
  en: ["Quick options", "Full-screen image format", "Use default format", "Save location", "Recording cursor", "Full-screen countdown and burst"],
  hr: ["Brze opcije", "Format snimke cijelog zaslona", "Koristi zadani format", "Mjesto spremanja", "Pokazivač pri snimanju videa", "Odbrojavanje i serija cijelog zaslona"],
  de: ["Schnelloptionen", "Vollbild-Bildformat", "Standardformat verwenden", "Speicherort", "Mauszeiger bei Videoaufnahmen", "Vollbild-Countdown und Serie"],
  es: ["Opciones rápidas", "Formato de imagen de pantalla completa", "Usar formato predeterminado", "Ubicación de guardado", "Cursor en grabaciones", "Cuenta atrás y ráfaga de pantalla completa"],
  fr: ["Options rapides", "Format d’image plein écran", "Utiliser le format par défaut", "Emplacement d’enregistrement", "Curseur dans les vidéos", "Compte à rebours et rafale plein écran"],
  it: ["Opzioni rapide", "Formato immagine a schermo intero", "Usa formato predefinito", "Posizione di salvataggio", "Cursore nelle registrazioni", "Conto alla rovescia e sequenza a schermo intero"],
  pt: ["Opções rápidas", "Formato de imagem de ecrã inteiro", "Usar formato predefinido", "Local de gravação", "Cursor nas gravações", "Contagem decrescente e rajada de ecrã inteiro"],
  nl: ["Snelle opties", "Beeldformaat volledig scherm", "Standaardformaat gebruiken", "Opslaglocatie", "Cursor in opnamen", "Aftellen en reeks voor volledig scherm"],
  pl: ["Szybkie opcje", "Format obrazu pełnego ekranu", "Użyj formatu domyślnego", "Miejsce zapisu", "Kursor w nagraniach", "Odliczanie i seria pełnego ekranu"],
  cs: ["Rychlé volby", "Formát snímku celé obrazovky", "Použít výchozí formát", "Místo uložení", "Kurzor v záznamech", "Odpočet a série celé obrazovky"],
  sk: ["Rýchle voľby", "Formát snímky celej obrazovky", "Použiť predvolený formát", "Miesto uloženia", "Kurzor v záznamoch", "Odpočet a séria celej obrazovky"],
  sl: ["Hitre možnosti", "Oblika slike celotnega zaslona", "Uporabi privzeto obliko", "Mesto shranjevanja", "Kazalec v posnetkih", "Odštevanje in serija celotnega zaslona"],
};

const captureWorkspaceCopy: Record<Language, readonly [string,string,string,string]> = {
  en:["Start a capture","Take a screenshot or record your screen, then find it in your library.","Recent captures","View library"],
  hr:["Pokrenite snimanje","Snimite sliku ili video zaslona, a zatim ih pronađite u biblioteci.","Nedavne snimke","Otvori biblioteku"],
  de:["Aufnahme starten","Erstellen Sie einen Screenshot oder eine Bildschirmaufnahme und finden Sie diese in Ihrer Bibliothek.","Letzte Aufnahmen","Bibliothek ansehen"],
  es:["Iniciar una captura","Haz una captura o graba la pantalla y encuentra el resultado en tu biblioteca.","Capturas recientes","Ver biblioteca"],
  fr:["Démarrer une capture","Effectuez une capture ou enregistrez votre écran, puis retrouvez le résultat dans votre bibliothèque.","Captures récentes","Voir la bibliothèque"],
  it:["Avvia una cattura","Acquisisci un'immagine o registra lo schermo, poi trova il risultato nella libreria.","Acquisizioni recenti","Apri la libreria"],
  pt:["Iniciar uma captura","Faça uma captura ou grave o ecrã e encontre o resultado na biblioteca.","Capturas recentes","Ver biblioteca"],
  nl:["Start een opname","Maak een schermafbeelding of neem je scherm op en vind het resultaat in je bibliotheek.","Recente opnamen","Bibliotheek bekijken"],
  pl:["Rozpocznij przechwytywanie","Zrób zrzut lub nagraj ekran, a następnie znajdź wynik w bibliotece.","Ostatnie materiały","Wyświetl bibliotekę"],
  cs:["Zahájit snímání","Pořiďte snímek nebo nahrajte obrazovku a výsledek najděte v knihovně.","Nedávné snímky","Zobrazit knihovnu"],
  sk:["Spustiť snímanie","Vytvorte snímku alebo nahrajte obrazovku a výsledok nájdite v knižnici.","Nedávne snímky","Zobraziť knižnicu"],
  sl:["Začni zajem","Zajemi sliko ali posnemi zaslon in nato poišči rezultat v knjižnici.","Nedavni zajemi","Prikaži knjižnico"],
};

const screenshotCursorCopy: Record<Language, readonly [string,string]> = {
  en:["Include cursor","Windows · screen and region"],
  hr:["Uključi pokazivač","Windows · zaslon i područje"],
  de:["Mauszeiger einbeziehen","Windows · Bildschirm und Bereich"],
  es:["Incluir cursor","Windows · pantalla y región"],
  fr:["Inclure le curseur","Windows · écran et zone"],
  it:["Includi cursore","Windows · schermo e area"],
  pt:["Incluir cursor","Windows · ecrã e região"],
  nl:["Cursor opnemen","Windows · scherm en gebied"],
  pl:["Uwzględnij kursor","Windows · ekran i obszar"],
  cs:["Zahrnout kurzor","Windows · obrazovka a oblast"],
  sk:["Zahrnúť kurzor","Windows · obrazovka a oblasť"],
  sl:["Vključi kazalec","Windows · zaslon in območje"],
};

export function quickCaptureCopy(language: Language) {
  const [title, format, defaultFormat, location, cursor, countdown] = quickCopy[language];
  const [start,intro,recent,library] = captureWorkspaceCopy[language];
  const [screenshotCursor,cursorScope] = screenshotCursorCopy[language];
  return { title, format, defaultFormat, location, cursor, countdown, start, intro, recent, library, screenshotCursor, cursorScope };
}

/** Standard file-format names are invariant across locales. */
export const QUICK_IMAGE_FORMATS = [{value:"png",label:"PNG"},{value:"jpg",label:"JPEG"},{value:"webp",label:"WebP"}] as const;
