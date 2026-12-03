// Snapvere by Brendigo
import type { Language } from "./i18n";
const words: Record<Language, readonly [string, string, string, string, string, string]> = {
  en: ["Drop files here to import","Importing dropped files…","Imported","Rejected","Drag files out (copy)","Could not start native drag."],
  hr: ["Ispustite datoteke ovdje za uvoz","Uvoz ispuštenih datoteka…","Uvezeno","Odbijeno","Povucite datoteke iz galerije (kopiranje)","Nativno povlačenje nije pokrenuto."],
  de: ["Dateien zum Importieren hier ablegen","Dateien werden importiert…","Importiert","Abgelehnt","Dateien herausziehen (Kopie)","Dateien konnten nicht gezogen werden."],
  es: ["Suelta archivos aquí para importar","Importando archivos…","Importados","Rechazados","Arrastrar archivos fuera (copiar)","No se pudo iniciar el arrastre nativo."],
  fr: ["Déposez des fichiers ici pour les importer","Importation des fichiers…","Importés","Rejetés","Glisser les fichiers vers l’extérieur (copie)","Impossible de démarrer le glissement natif."],
  it: ["Rilascia qui i file da importare","Importazione dei file…","Importati","Rifiutati","Trascina i file all’esterno (copia)","Impossibile avviare il trascinamento nativo."],
  pt: ["Largue ficheiros aqui para importar","A importar ficheiros…","Importados","Rejeitados","Arrastar ficheiros para fora (cópia)","Não foi possível iniciar o arrasto nativo."],
  nl: ["Sleep bestanden hierheen om te importeren","Bestanden importeren…","Geïmporteerd","Geweigerd","Bestanden naar buiten slepen (kopie)","Slepen kon niet worden gestart."],
  pl: ["Upuść pliki tutaj, aby zaimportować","Importowanie plików…","Zaimportowano","Odrzucono","Przeciągnij pliki na zewnątrz (kopiuj)","Nie udało się rozpocząć przeciągania."],
  cs: ["Přetažením sem importujete soubory","Import souborů…","Importováno","Odmítnuto","Přetáhnout soubory ven (kopie)","Přetažení se nepodařilo spustit."],
  sk: ["Sem presuňte súbory na import","Importovanie súborov…","Importované","Odmietnuté","Presunúť súbory von (kopírovať)","Presúvanie sa nepodarilo spustiť."],
  sl: ["Spustite datoteke sem za uvoz","Uvažanje datotek…","Uvoženo","Zavrnjeno","Povleci datoteke navzven (kopija)","Vlečenja ni bilo mogoče začeti."],
};
export function dragCopy(language: Language) {
  const [drop, importing, result, rejected, out, failed] = words[language];
  return { drop, importing, result, rejected, out, failed };
}
