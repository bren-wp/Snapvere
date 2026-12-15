// Snapvere by Brendigo
import { normalizeLanguage, type Language } from "./i18n.ts";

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
  return words[normalizeLanguage(language)];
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
export function localImportCopy(language: Language, mp4 = false): ClipboardCopy {
  const code = normalizeLanguage(language);
  return mp4 ? videoWords[code] : fileWords[code];
}

const videoWords: Record<Language, ClipboardCopy> = {
  en: { action: "Import media", saved: "Media imported into your gallery.", failed: "Import failed. Choose a readable PNG, JPEG, WebP, GIF or MP4 (MP4 up to 64 MiB)." },
  hr: { action: "Uvezi medij", saved: "Medij je uvezen u galeriju.", failed: "Uvoz nije uspio. Odaberite čitljiv PNG, JPEG, WebP, GIF ili MP4 (MP4 do 64 MiB)." },
  de: { action: "Medien importieren", saved: "Medium in die Galerie importiert.", failed: "Import fehlgeschlagen. Wählen Sie PNG, JPEG, WebP, GIF oder MP4 (MP4 bis 64 MiB)." },
  es: { action: "Importar medios", saved: "Archivo importado en la galería.", failed: "No se pudo importar. Elige PNG, JPEG, WebP, GIF o MP4 (MP4 hasta 64 MiB)." },
  fr: { action: "Importer un média", saved: "Média importé dans la galerie.", failed: "Échec de l’importation. Choisissez PNG, JPEG, WebP, GIF ou MP4 (MP4 jusqu’à 64 Mio)." },
  it: { action: "Importa contenuto", saved: "Contenuto importato nella galleria.", failed: "Importazione non riuscita. Scegli PNG, JPEG, WebP, GIF o MP4 (MP4 fino a 64 MiB)." },
  pt: { action: "Importar multimédia", saved: "Ficheiro importado na galeria.", failed: "Falha na importação. Escolha PNG, JPEG, WebP, GIF ou MP4 (MP4 até 64 MiB)." },
  nl: { action: "Media importeren", saved: "Media geïmporteerd in de galerij.", failed: "Import mislukt. Kies PNG, JPEG, WebP, GIF of MP4 (MP4 tot 64 MiB)." },
  pl: { action: "Importuj media", saved: "Plik zaimportowano do galerii.", failed: "Import nieudany. Wybierz PNG, JPEG, WebP, GIF lub MP4 (MP4 do 64 MiB)." },
  cs: { action: "Importovat média", saved: "Soubor byl importován do galerie.", failed: "Import se nezdařil. Vyberte PNG, JPEG, WebP, GIF nebo MP4 (MP4 do 64 MiB)." },
  sk: { action: "Importovať médiá", saved: "Súbor bol importovaný do galérie.", failed: "Import zlyhal. Vyberte PNG, JPEG, WebP, GIF alebo MP4 (MP4 do 64 MiB)." },
  sl: { action: "Uvozi medij", saved: "Medij je uvožen v galerijo.", failed: "Uvoz ni uspel. Izberite PNG, JPEG, WebP, GIF ali MP4 (MP4 do 64 MiB)." },
};
