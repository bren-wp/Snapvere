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

const socialCopy: Record<Language, readonly [string,string]> = {
  en: ["Social image presets", "Center-crop original image; replace output geometry only. Undo restores the previous geometry."],
  hr: ["Formati slika za društvene mreže", "Središnje obreži izvornu sliku; mijenja se samo geometrija izlaza. Poništavanje vraća prethodnu geometriju."],
  de: ["Bildformate für soziale Medien", "Originalbild mittig zuschneiden; nur Ausgabegeometrie ersetzen. Rückgängig stellt die vorherige Geometrie wieder her."],
  es: ["Formatos de imagen para redes sociales", "Recorta el original desde el centro; solo cambia la geometría de salida. Deshacer restaura la anterior."],
  fr: ["Formats d’image pour les réseaux sociaux", "Recadrer l’original au centre ; seule la géométrie de sortie change. Annuler restaure la géométrie précédente."],
  it: ["Formati immagine per i social", "Ritaglia l’originale al centro; cambia solo la geometria di uscita. Annulla ripristina quella precedente."],
  pt: ["Formatos de imagem para redes sociais", "Recorta o original ao centro; altera apenas a geometria de saída. Desfazer repõe a geometria anterior."],
  nl: ["Beeldformaten voor sociale media", "Snijd het origineel gecentreerd bij; alleen de uitvoergeometrie wijzigt. Ongedaan maken herstelt de vorige geometrie."],
  pl: ["Formaty obrazów do mediów społecznościowych", "Kadruj oryginał centralnie; zmienia się tylko geometria wyjścia. Cofnij przywraca poprzednią geometrię."],
  cs: ["Formáty obrázků pro sociální sítě", "Oříznutí originálu na střed; změní se pouze geometrie výstupu. Zpět obnoví předchozí geometrii."],
  sk: ["Formáty obrázkov pre sociálne siete", "Orezanie originálu na stred; mení sa iba geometria výstupu. Späť obnoví predchádzajúcu geometriu."],
  sl: ["Formati slik za družbena omrežja", "Sredinsko obrezovanje izvirnika; spremeni se le geometrija izhoda. Razveljavitev povrne prejšnjo geometrijo."],
};
export function socialImageCopy(language: Language) {
  const [title,hint] = socialCopy[language];
  return {title,hint};
}

const effectCopy: Record<Language, readonly [string,string,string,string,string]> = {
  en:["Image effects","Original colors","Grayscale","Sepia","High contrast"],
  hr:["Efekti slike","Izvorne boje","Sivi tonovi","Sepija","Visoki kontrast"],
  de:["Bildeffekte","Originalfarben","Graustufen","Sepia","Hoher Kontrast"],
  es:["Efectos de imagen","Colores originales","Escala de grises","Sepia","Alto contraste"],
  fr:["Effets d’image","Couleurs d’origine","Niveaux de gris","Sépia","Contraste élevé"],
  it:["Effetti immagine","Colori originali","Scala di grigi","Seppia","Contrasto elevato"],
  pt:["Efeitos de imagem","Cores originais","Escala de cinzentos","Sépia","Alto contraste"],
  nl:["Beeldeffecten","Originele kleuren","Grijswaarden","Sepia","Hoog contrast"],
  pl:["Efekty obrazu","Oryginalne kolory","Skala szarości","Sepia","Wysoki kontrast"],
  cs:["Efekty obrazu","Původní barvy","Stupně šedi","Sépie","Vysoký kontrast"],
  sk:["Efekty obrazu","Pôvodné farby","Odtiene sivej","Sépia","Vysoký kontrast"],
  sl:["Slikovni učinki","Izvirne barve","Sivine","Sepija","Visok kontrast"],
};
export function imageEffectCopy(language: Language) {
  const [title,original,grayscale,sepia,contrast]=effectCopy[language];
  return {title,original,grayscale,sepia,contrast};
}
