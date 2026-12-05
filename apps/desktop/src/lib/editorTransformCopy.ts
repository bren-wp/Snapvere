// Snapvere by Brendigo
import type { Language } from "./i18n";
const copy: Record<Language, readonly [string,string,string,string,string,string,string,string,string,string,string]> = {
  "en": [
    "Output transformations",
    "Crop (source pixels)",
    "Rotation",
    "Flip horizontally",
    "Flip vertically",
    "Resize output (pixels)",
    "Preview output",
    "Reset output",
    "Invalid output dimensions",
    "Output only — project layers remain in source coordinates.",
    "Blank dimensions use the remaining or natural size."
  ],
  "hr": [
    "Izlazne transformacije",
    "Obrezivanje (izvorni pikseli)",
    "Rotacija",
    "Zrcali vodoravno",
    "Zrcali okomito",
    "Promijeni veličinu izlaza (pikseli)",
    "Pregled izlaza",
    "Poništi izlazne postavke",
    "Neispravne dimenzije izlaza",
    "Samo izlaz — slojevi projekta ostaju u izvornim koordinatama.",
    "Prazne dimenzije koriste preostalu ili prirodnu veličinu."
  ],
  "de": [
    "Ausgabetransformationen",
    "Zuschneiden (Quellpixel)",
    "Drehung",
    "Horizontal spiegeln",
    "Vertikal spiegeln",
    "Ausgabegröße (Pixel)",
    "Ausgabevorschau",
    "Ausgabe zurücksetzen",
    "Ungültige Ausgabeabmessungen",
    "Nur Ausgabe — Projektebenen bleiben in Quellkoordinaten.",
    "Leere Abmessungen verwenden die verbleibende oder natürliche Größe."
  ],
  "es": [
    "Transformaciones de salida",
    "Recorte (píxeles de origen)",
    "Rotación",
    "Voltear horizontalmente",
    "Voltear verticalmente",
    "Redimensionar salida (píxeles)",
    "Vista previa de salida",
    "Restablecer salida",
    "Dimensiones de salida no válidas",
    "Solo salida — las capas conservan las coordenadas de origen.",
    "Las dimensiones vacías usan el tamaño restante o natural."
  ],
  "fr": [
    "Transformations de sortie",
    "Recadrage (pixels source)",
    "Rotation",
    "Retourner horizontalement",
    "Retourner verticalement",
    "Redimensionner la sortie (pixels)",
    "Aperçu de sortie",
    "Réinitialiser la sortie",
    "Dimensions de sortie invalides",
    "Sortie uniquement — les calques conservent les coordonnées source.",
    "Les dimensions vides utilisent la taille restante ou naturelle."
  ],
  "it": [
    "Trasformazioni di esportazione",
    "Ritaglio (pixel sorgente)",
    "Rotazione",
    "Rifletti orizzontalmente",
    "Rifletti verticalmente",
    "Ridimensiona uscita (pixel)",
    "Anteprima uscita",
    "Ripristina uscita",
    "Dimensioni di uscita non valide",
    "Solo uscita — i livelli mantengono le coordinate sorgente.",
    "Le dimensioni vuote usano la misura restante o naturale."
  ],
  "pt": [
    "Transformações de saída",
    "Recorte (píxeis de origem)",
    "Rotação",
    "Inverter horizontalmente",
    "Inverter verticalmente",
    "Redimensionar saída (píxeis)",
    "Pré-visualizar saída",
    "Repor saída",
    "Dimensões de saída inválidas",
    "Só saída — as camadas mantêm as coordenadas de origem.",
    "Dimensões vazias usam o tamanho restante ou natural."
  ],
  "nl": [
    "Uitvoertransformaties",
    "Bijsnijden (bronpixels)",
    "Rotatie",
    "Horizontaal spiegelen",
    "Verticaal spiegelen",
    "Uitvoerformaat (pixels)",
    "Uitvoervoorbeeld",
    "Uitvoer herstellen",
    "Ongeldige uitvoerafmetingen",
    "Alleen uitvoer — lagen behouden broncoördinaten.",
    "Lege afmetingen gebruiken de resterende of natuurlijke grootte."
  ],
  "pl": [
    "Przekształcenia wyjścia",
    "Kadrowanie (piksele źródłowe)",
    "Obrót",
    "Odbij poziomo",
    "Odbij pionowo",
    "Rozmiar wyjściowy (piksele)",
    "Podgląd wyjścia",
    "Resetuj wyjście",
    "Nieprawidłowe wymiary wyjścia",
    "Tylko wyjście — warstwy zachowują współrzędne źródłowe.",
    "Puste wymiary oznaczają pozostały lub naturalny rozmiar."
  ],
  "cs": [
    "Transformace výstupu",
    "Ořez (zdrojové pixely)",
    "Otočení",
    "Převrátit vodorovně",
    "Převrátit svisle",
    "Rozměry výstupu (pixely)",
    "Náhled výstupu",
    "Obnovit výstup",
    "Neplatné rozměry výstupu",
    "Pouze výstup — vrstvy zachovávají zdrojové souřadnice.",
    "Prázdné rozměry používají zbývající nebo přirozenou velikost."
  ],
  "sk": [
    "Transformácie výstupu",
    "Orezanie (zdrojové pixely)",
    "Otočenie",
    "Prevrátiť vodorovne",
    "Prevrátiť zvisle",
    "Rozmery výstupu (pixely)",
    "Náhľad výstupu",
    "Obnoviť výstup",
    "Neplatné rozmery výstupu",
    "Iba výstup — vrstvy zachovávajú zdrojové súradnice.",
    "Prázdne rozmery používajú zostávajúcu alebo prirodzenú veľkosť."
  ],
  "sl": [
    "Izhodne pretvorbe",
    "Obrezovanje (izvorne slikovne pike)",
    "Vrtenje",
    "Zrcali vodoravno",
    "Zrcali navpično",
    "Spremeni velikost izhoda (slikovne pike)",
    "Predogled izhoda",
    "Ponastavi izhod",
    "Neveljavne izhodne mere",
    "Samo izhod — plasti ohranijo izvorne koordinate.",
    "Prazne mere uporabijo preostalo ali naravno velikost."
  ]
};
export function transformCopy(language: Language) {
  const [title,crop,rotation,flipX,flipY,resize,preview,reset,invalid,hint,blank] = copy[language];
  return {title,crop,rotation,flipX,flipY,resize,preview,reset,invalid,hint,blank};
}
