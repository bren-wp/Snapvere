// Snapvere by Brendigo
import type { Language } from "./i18n";
const labels: Record<Language, readonly [string,string,string,string,string,string,string,string]> = {
 en:["Recovery copies","Refresh to inspect retained recovery copies. Export copies without removing the originals.","Loaded recovery copies","Scan and index your library so you can quickly search, filter, and find your captures.","Library status","No scan in this session","Video output","Inputs & options"],
 hr:["Oporavne kopije","Osvježite popis zadržanih kopija. Izvezite ih bez uklanjanja izvornika.","Učitane oporavne kopije","Skenirajte i indeksirajte biblioteku za brzo pretraživanje i filtriranje snimki.","Status biblioteke","Nema skeniranja u ovoj sesiji","Videoizlaz","Ulazi i mogućnosti"],
 de:["Wiederherstellungskopien","Aktualisieren Sie die Liste. Exportieren Sie Kopien, ohne Originale zu entfernen.","Geladene Wiederherstellungskopien","Scannen und indizieren Sie die Bibliothek, um Aufnahmen schnell zu finden und zu filtern.","Bibliotheksstatus","Kein Scan in dieser Sitzung","Videoausgabe","Eingänge und Optionen"],
 es:["Copias de recuperación","Actualiza la lista. Exporta copias sin eliminar los originales.","Copias cargadas","Escanea e indexa la biblioteca para buscar y filtrar tus capturas rápidamente.","Estado de la biblioteca","Sin análisis en esta sesión","Salida de vídeo","Entradas y opciones"],
 fr:["Copies de récupération","Actualisez la liste. Exportez les copies sans supprimer les originaux.","Copies chargées","Analysez et indexez la bibliothèque pour retrouver et filtrer rapidement vos captures.","État de la bibliothèque","Aucune analyse dans cette session","Sortie vidéo","Entrées et options"],
 it:["Copie di recupero","Aggiorna l’elenco. Esporta copie senza rimuovere gli originali.","Copie caricate","Scansiona e indicizza la libreria per cercare e filtrare rapidamente le acquisizioni.","Stato della libreria","Nessuna scansione in questa sessione","Uscita video","Ingressi e opzioni"],
 pt:["Cópias de recuperação","Atualize a lista. Exporte cópias sem remover os originais.","Cópias carregadas","Analise e indexe a biblioteca para pesquisar e filtrar capturas rapidamente.","Estado da biblioteca","Sem análise nesta sessão","Saída de vídeo","Entradas e opções"],
 nl:["Herstelkopieën","Vernieuw de lijst. Exporteer kopieën zonder originelen te verwijderen.","Geladen herstelkopieën","Scan en indexeer de bibliotheek om opnamen snel te zoeken en te filteren.","Bibliotheekstatus","Geen scan in deze sessie","Video-uitvoer","Invoer en opties"],
 pl:["Kopie odzyskiwania","Odśwież listę. Eksportuj kopie bez usuwania oryginałów.","Wczytane kopie","Skanuj i indeksuj bibliotekę, aby szybko wyszukiwać i filtrować materiały.","Stan biblioteki","Brak skanowania w tej sesji","Wyjście wideo","Wejścia i opcje"],
 cs:["Obnovovací kopie","Obnovte seznam. Exportujte kopie bez odstranění originálů.","Načtené obnovovací kopie","Prohledejte a indexujte knihovnu pro rychlé hledání a filtrování snímků.","Stav knihovny","V této relaci neproběhlo skenování","Výstup videa","Vstupy a možnosti"],
 sk:["Obnovovacie kópie","Obnovte zoznam. Exportujte kópie bez odstránenia originálov.","Načítané obnovovacie kópie","Preskenujte a indexujte knižnicu na rýchle vyhľadávanie a filtrovanie snímok.","Stav knižnice","V tejto relácii neprebehlo skenovanie","Výstup videa","Vstupy a možnosti"],
 sl:["Obnovitvene kopije","Osvežite seznam. Izvozite kopije brez odstranitve izvirnikov.","Naložene obnovitvene kopije","Preglejte in indeksirajte knjižnico za hitro iskanje in filtriranje zajemov.","Stanje knjižnice","V tej seji ni bilo pregleda","Videoizhod","Vhodi in možnosti"],
};
export function referenceToolsCopy(language: Language) {
 const [recovery,recoveryHint,loaded,indexHint,indexStatus,idle,output,inputs]=labels[language];
 return {recovery,recoveryHint,loaded,indexHint,indexStatus,idle,output,inputs};
}
