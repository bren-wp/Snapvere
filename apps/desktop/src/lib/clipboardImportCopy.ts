// Snapvere by Brendigo
import type { Language } from "./i18n";

type ClipboardCopy = Readonly<{ action: string; saved: string; failed: string }>;
const words: Record<Language, ClipboardCopy> = {
  en: { action: "Import from clipboard", saved: "Clipboard screenshot saved in your gallery.", failed: "Clipboard import failed. Copy a PNG image from the browser editor and try again." },
  hr: { action: "Uvezi iz međuspremnika", saved: "Slika iz međuspremnika spremljena je u galeriju.", failed: "Uvoz nije uspio. Kopirajte PNG iz pregledničkog uređivača i pokušajte ponovno." },
  de: { action: "Aus Zwischenablage importieren", saved: "Screenshot aus der Zwischenablage in der Galerie gespeichert.", failed: "Import fehlgeschlagen. Kopieren Sie ein PNG aus dem Browsereditor und versuchen Sie es erneut." },
  es: { action: "Importar del portapapeles", saved: "Captura del portapapeles guardada en la galería.", failed: "No se pudo importar. Copia un PNG desde el editor del navegador e inténtalo de nuevo." },
  fr: { action: "Importer du presse-papiers", saved: "Capture du presse-papiers enregistrée dans la galerie.", failed: "Import impossible. Copiez un PNG depuis l’éditeur du navigateur et réessayez." },
  it: { action: "Importa dagli appunti", saved: "Schermata dagli appunti salvata nella galleria.", failed: "Importazione non riuscita. Copia un PNG dall’editor del browser e riprova." },
  pt: { action: "Importar da área de transferência", saved: "Captura da área de transferência guardada na galeria.", failed: "Falha ao importar. Copie um PNG do editor do navegador e tente novamente." },
  nl: { action: "Importeren van klembord", saved: "Schermafbeelding van klembord opgeslagen in galerij.", failed: "Import mislukt. Kopieer een PNG vanuit de browsereditor en probeer opnieuw." },
  pl: { action: "Importuj ze schowka", saved: "Zrzut ekranu ze schowka zapisany w galerii.", failed: "Import nieudany. Skopiuj PNG z edytora przeglądarki i spróbuj ponownie." },
  cs: { action: "Importovat ze schránky", saved: "Snímek ze schránky byl uložen do galerie.", failed: "Import se nezdařil. Zkopírujte PNG z editoru prohlížeče a zkuste to znovu." },
  sk: { action: "Importovať zo schránky", saved: "Snímka zo schránky bola uložená do galérie.", failed: "Import zlyhal. Skopírujte PNG z editora prehliadača a skúste to znova." },
  sl: { action: "Uvozi iz odložišča", saved: "Posnetek iz odložišča je shranjen v galerijo.", failed: "Uvoz ni uspel. Kopirajte PNG iz urejevalnika brskalnika in poskusite znova." },
};
export function clipboardImportCopy(language: Language): ClipboardCopy {
  return words[language] ?? words.en;
}

const fileWords: Record<Language, ClipboardCopy> = {
  en: { action: "Import image", saved: "Image imported into your gallery.", failed: "Image import failed. Choose a readable PNG, JPEG, WebP or GIF within the supported size." },
  hr: { action: "Uvezi sliku", saved: "Slika je uvezena u galeriju.", failed: "Uvoz slike nije uspio. Odaberite čitljiv PNG, JPEG, WebP ili GIF podržane veličine." },
  de: { action: "Bild importieren", saved: "Bild in die Galerie importiert.", failed: "Bildimport fehlgeschlagen. Wählen Sie eine lesbare PNG-, JPEG-, WebP- oder GIF-Datei in unterstützter Größe." },
  es: { action: "Importar imagen", saved: "Imagen importada en la galería.", failed: "No se pudo importar. Elige un PNG, JPEG, WebP o GIF legible de tamaño compatible." },
  fr: { action: "Importer une image", saved: "Image importée dans la galerie.", failed: "Échec de l’importation. Choisissez un PNG, JPEG, WebP ou GIF lisible de taille compatible." },
  it: { action: "Importa immagine", saved: "Immagine importata nella galleria.", failed: "Importazione non riuscita. Scegli un PNG, JPEG, WebP o GIF leggibile di dimensioni supportate." },
  pt: { action: "Importar imagem", saved: "Imagem importada para a galeria.", failed: "Falha na importação. Escolha um PNG, JPEG, WebP ou GIF legível de tamanho compatível." },
  nl: { action: "Afbeelding importeren", saved: "Afbeelding geïmporteerd in de galerij.", failed: "Import mislukt. Kies een leesbaar PNG-, JPEG-, WebP- of GIF-bestand van ondersteunde grootte." },
  pl: { action: "Importuj obraz", saved: "Obraz zaimportowano do galerii.", failed: "Import nieudany. Wybierz poprawny plik PNG, JPEG, WebP lub GIF o obsługiwanym rozmiarze." },
  cs: { action: "Importovat obrázek", saved: "Obrázek byl importován do galerie.", failed: "Import se nezdařil. Vyberte čitelný soubor PNG, JPEG, WebP nebo GIF podporované velikosti." },
  sk: { action: "Importovať obrázok", saved: "Obrázok bol importovaný do galérie.", failed: "Import zlyhal. Vyberte čitateľný súbor PNG, JPEG, WebP alebo GIF podporovanej veľkosti." },
  sl: { action: "Uvozi sliko", saved: "Slika je uvožena v galerijo.", failed: "Uvoz ni uspel. Izberite berljivo datoteko PNG, JPEG, WebP ali GIF podprte velikosti." },
};
export function localImportCopy(language: Language): ClipboardCopy {
  return fileWords[language] ?? fileWords.en;
}
