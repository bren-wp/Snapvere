// Snapvere by Brendigo
import type { Language } from "./i18n";
import type { MonitorInfo } from "./types";

export type DesktopRegion = { x: number; y: number; width: number; height: number };
export type RegionDraft = Record<keyof DesktopRegion, string>;

const maxBytes = 256 * 1024 * 1024;
const i32min = -2147483648;
const i32max = 2147483647;
const u32max = 4294967295;

function validRect(rect: DesktopRegion): boolean {
  return [rect.x, rect.y, rect.width, rect.height].every(Number.isSafeInteger) &&
    rect.x >= i32min && rect.x <= i32max && rect.y >= i32min && rect.y <= i32max &&
    rect.width > 0 && rect.width <= u32max && rect.height > 0 && rect.height <= u32max;
}

function overlaps(a: DesktopRegion, b: DesktopRegion): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width &&
    a.y < b.y + b.height && b.y < a.y + a.height;
}

export function desktopBounds(monitors: MonitorInfo[]): DesktopRegion | null {
  if (monitors.length < 2 || monitors.length > 16 ||
      new Set(monitors.map(m => m.id)).size !== monitors.length ||
      monitors.some((m, i) => !validRect(m) || !Number.isFinite(m.scale) || m.scale <= 0 ||
        monitors.slice(0, i).some(other => overlaps(m, other)))) return null;
  const x = Math.min(...monitors.map(m => m.x));
  const y = Math.min(...monitors.map(m => m.y));
  const width = Math.max(...monitors.map(m => m.x + m.width)) - x;
  const height = Math.max(...monitors.map(m => m.y + m.height)) - y;
  const bounds = { x, y, width, height };
  return validRect(bounds) && width * height * 4 <= maxBytes ? bounds : null;
}

export function regionDraft(rect: DesktopRegion): RegionDraft {
  return { x: String(rect.x), y: String(rect.y), width: String(rect.width), height: String(rect.height) };
}

export function parseDesktopRegion(draft: RegionDraft, monitors: MonitorInfo[]): DesktopRegion | null {
  if (!Object.values(draft).every(v => /^-?\d+$/.test(v))) return null;
  const rect = { x: Number(draft.x), y: Number(draft.y), width: Number(draft.width), height: Number(draft.height) };
  const bounds = desktopBounds(monitors);
  if (!bounds || !validRect(rect) || rect.x < bounds.x || rect.y < bounds.y ||
      rect.x + rect.width > bounds.x + bounds.width || rect.y + rect.height > bounds.y + bounds.height ||
      monitors.filter(m => overlaps(m, rect)).length < 2) return null;
  return rect;
}

const copy: Record<Language, readonly [string, string, string, string, string]> = {
  "en": [
    "Cross-monitor region",
    "Capture selected area",
    "Region screenshot saved.",
    "Select an area within the desktop that intersects at least two displays.",
    "Physical desktop pixels"
  ],
  "hr": [
    "Područje preko monitora",
    "Snimi odabrano područje",
    "Snimka područja je spremljena.",
    "Odaberite područje unutar radne površine koje zahvaća najmanje dva monitora.",
    "Fizički pikseli radne površine"
  ],
  "de": [
    "Monitorübergreifender Bereich",
    "Ausgewählten Bereich erfassen",
    "Bereichsaufnahme gespeichert.",
    "Wählen Sie einen Desktopbereich, der mindestens zwei Bildschirme schneidet.",
    "Physische Desktoppixel"
  ],
  "es": [
    "Región entre monitores",
    "Capturar área seleccionada",
    "Captura de región guardada.",
    "Seleccione un área del escritorio que intersecte al menos dos pantallas.",
    "Píxeles físicos del escritorio"
  ],
  "fr": [
    "Zone sur plusieurs écrans",
    "Capturer la zone sélectionnée",
    "Capture de zone enregistrée.",
    "Sélectionnez une zone du bureau qui chevauche au moins deux écrans.",
    "Pixels physiques du bureau"
  ],
  "it": [
    "Area su più monitor",
    "Cattura area selezionata",
    "Cattura dell’area salvata.",
    "Seleziona un’area del desktop che intersechi almeno due schermi.",
    "Pixel fisici del desktop"
  ],
  "pt": [
    "Região entre monitores",
    "Capturar área selecionada",
    "Captura da região guardada.",
    "Selecione uma área do ambiente de trabalho que intersete pelo menos dois ecrãs.",
    "Píxeis físicos do ambiente de trabalho"
  ],
  "nl": [
    "Gebied over meerdere schermen",
    "Geselecteerd gebied vastleggen",
    "Gebiedsopname opgeslagen.",
    "Selecteer een bureaubladgebied dat minstens twee schermen overlapt.",
    "Fysieke bureaubladpixels"
  ],
  "pl": [
    "Obszar na wielu monitorach",
    "Przechwyć wybrany obszar",
    "Zapisano zrzut obszaru.",
    "Wybierz obszar pulpitu obejmujący co najmniej dwa ekrany.",
    "Fizyczne piksele pulpitu"
  ],
  "cs": [
    "Oblast přes více monitorů",
    "Zachytit vybranou oblast",
    "Snímek oblasti uložen.",
    "Vyberte oblast plochy zasahující alespoň do dvou obrazovek.",
    "Fyzické pixely plochy"
  ],
  "sk": [
    "Oblasť cez viac monitorov",
    "Zachytiť vybranú oblasť",
    "Snímka oblasti uložená.",
    "Vyberte oblasť plochy zasahujúcu aspoň do dvoch obrazoviek.",
    "Fyzické pixely plochy"
  ],
  "sl": [
    "Območje čez več zaslonov",
    "Zajemi izbrano območje",
    "Posnetek območja je shranjen.",
    "Izberite območje namizja, ki seka vsaj dva zaslona.",
    "Fizične slikovne pike namizja"
  ]
};

export function desktopRegionCopy(language: Language) {
  const [label, capture, saved, invalid, units] = copy[language];
  return { label, capture, saved, invalid, units };
}
