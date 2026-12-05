// Snapvere by Brendigo
import type { Language } from "./i18n";

export type CaptureSchedule = "single" | "delayed" | "burst";

export function isCaptureSchedule(value: string): value is CaptureSchedule {
  return value === "single" || value === "delayed" || value === "burst";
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
  return { label, single, delayed, burst, saved, interrupted };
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
  const count = mode === "burst" ? 3 : 1;
  for (let index = 0; index < count; index++) {
    if (index > 0) await wait(350);
    onSaved(await capture());
  }
}
