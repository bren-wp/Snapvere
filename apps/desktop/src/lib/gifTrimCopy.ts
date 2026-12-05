// Snapvere by Brendigo
// Copy for the new native GIF trim surface. The additional 12 language
// entries are prepared here without enabling incomplete whole-app locales.
const labels: Record<string, readonly string[]> = {
  "en": [
    "Trim GIF",
    "Start (seconds)",
    "End (seconds)",
    "Export segment",
    "GIF segment saved.",
    "Exports a new looping GIF with full opaque frames only. The original stays unchanged. Use a valid time range.",
    "GIF export failed. Check the range, format and destination.",
    "Stop export"
  ],
  "hr": [
    "Izreži GIF",
    "Početak (sekunde)",
    "Kraj (sekunde)",
    "Izvezi segment",
    "GIF segment je spremljen.",
    "Izvozi novi GIF koji se ponavlja, samo s punim neprozirnim kadrovima. Izvornik ostaje nepromijenjen. Odaberite valjani vremenski raspon.",
    "Izvoz GIF-a nije uspio. Provjerite raspon, format i odredište.",
    "Zaustavi izvoz"
  ],
  "de": [
    "GIF zuschneiden",
    "Start (Sekunden)",
    "Ende (Sekunden)",
    "Segment exportieren",
    "GIF-Segment gespeichert.",
    "Exportiert ein neues GIF in Endlosschleife mit vollständig deckenden Einzelbildern. Das Original bleibt unverändert. Wählen Sie einen gültigen Zeitbereich.",
    "GIF-Export fehlgeschlagen. Prüfen Sie Bereich, Format und Ziel.",
    "Export stoppen"
  ],
  "es": [
    "Recortar GIF",
    "Inicio (segundos)",
    "Fin (segundos)",
    "Exportar segmento",
    "Segmento GIF guardado.",
    "Exporta un GIF nuevo en bucle, solo con fotogramas completos y opacos. El original no cambia. Elige un intervalo válido.",
    "No se pudo exportar el GIF. Comprueba el intervalo, el formato y el destino.",
    "Detener exportación"
  ],
  "fr": [
    "Découper le GIF",
    "Début (secondes)",
    "Fin (secondes)",
    "Exporter le segment",
    "Segment GIF enregistré.",
    "Exporte un nouveau GIF en boucle, uniquement avec des images complètes et opaques. L’original reste intact. Choisissez un intervalle valide.",
    "Échec de l’export GIF. Vérifiez l’intervalle, le format et la destination.",
    "Arrêter l’export"
  ],
  "it": [
    "Taglia GIF",
    "Inizio (secondi)",
    "Fine (secondi)",
    "Esporta segmento",
    "Segmento GIF salvato.",
    "Esporta un nuovo GIF in ciclo, solo con fotogrammi completi e opachi. L’originale resta invariato. Seleziona un intervallo valido.",
    "Esportazione GIF non riuscita. Controlla intervallo, formato e destinazione.",
    "Interrompi esportazione"
  ],
  "pt": [
    "Recortar GIF",
    "Início (segundos)",
    "Fim (segundos)",
    "Exportar segmento",
    "Segmento GIF guardado.",
    "Exporta um novo GIF em repetição, apenas com fotogramas completos e opacos. O original permanece intacto. Escolha um intervalo válido.",
    "Falha na exportação GIF. Verifique o intervalo, o formato e o destino.",
    "Parar exportação"
  ],
  "nl": [
    "GIF inkorten",
    "Begin (seconden)",
    "Einde (seconden)",
    "Segment exporteren",
    "GIF-segment opgeslagen.",
    "Exporteert een nieuwe herhalende GIF met alleen volledige, ondoorzichtige frames. Het origineel blijft ongewijzigd. Kies een geldig tijdsbereik.",
    "GIF-export mislukt. Controleer het bereik, formaat en doel.",
    "Export stoppen"
  ],
  "pl": [
    "Przytnij GIF",
    "Początek (sekundy)",
    "Koniec (sekundy)",
    "Eksportuj fragment",
    "Zapisano fragment GIF.",
    "Eksportuje nowy zapętlony GIF wyłącznie z pełnymi, nieprzezroczystymi klatkami. Oryginał pozostaje bez zmian. Wybierz poprawny zakres czasu.",
    "Eksport GIF nie powiódł się. Sprawdź zakres, format i miejsce docelowe.",
    "Zatrzymaj eksport"
  ],
  "cs": [
    "Oříznout GIF",
    "Začátek (sekundy)",
    "Konec (sekundy)",
    "Exportovat úsek",
    "Úsek GIF byl uložen.",
    "Exportuje nový opakovaný GIF pouze s úplnými neprůhlednými snímky. Originál zůstává beze změny. Vyberte platný časový rozsah.",
    "Export GIF se nezdařil. Zkontrolujte rozsah, formát a cíl.",
    "Zastavit export"
  ],
  "sk": [
    "Orezať GIF",
    "Začiatok (sekundy)",
    "Koniec (sekundy)",
    "Exportovať úsek",
    "Úsek GIF bol uložený.",
    "Exportuje nový opakovaný GIF iba s úplnými nepriehľadnými snímkami. Originál ostane nezmenený. Vyberte platný časový rozsah.",
    "Export GIF zlyhal. Skontrolujte rozsah, formát a cieľ.",
    "Zastaviť export"
  ],
  "sl": [
    "Obreži GIF",
    "Začetek (sekunde)",
    "Konec (sekunde)",
    "Izvozi odsek",
    "Odsek GIF je shranjen.",
    "Izvozi nov ponavljajoči se GIF samo s polnimi neprosojnimi sličicami. Izvirnik ostane nespremenjen. Izberite veljaven časovni razpon.",
    "Izvoz GIF ni uspel. Preverite razpon, obliko in cilj.",
    "Ustavi izvoz"
  ],
  "sv": [
    "Trimma GIF",
    "Start (sekunder)",
    "Slut (sekunder)",
    "Exportera segment",
    "GIF-segment sparat.",
    "Exporterar en ny loopande GIF med enbart heltäckande ogenomskinliga bildrutor. Originalet ändras inte. Välj ett giltigt tidsintervall.",
    "GIF-exporten misslyckades. Kontrollera intervallet, formatet och målet.",
    "Stoppa export"
  ],
  "da": [
    "Beskær GIF",
    "Start (sekunder)",
    "Slut (sekunder)",
    "Eksportér segment",
    "GIF-segment gemt.",
    "Eksporterer en ny GIF i løkke med kun fulde, uigennemsigtige billeder. Originalen forbliver uændret. Vælg et gyldigt tidsinterval.",
    "GIF-eksport mislykkedes. Kontrollér interval, format og destination.",
    "Stop eksport"
  ],
  "nb": [
    "Trim GIF",
    "Start (sekunder)",
    "Slutt (sekunder)",
    "Eksporter segment",
    "GIF-segment lagret.",
    "Eksporterer en ny GIF i løkke med bare hele, ugjennomsiktige bilder. Originalen forblir uendret. Velg et gyldig tidsintervall.",
    "GIF-eksport mislyktes. Kontroller intervallet, formatet og målet.",
    "Stopp eksport"
  ],
  "fi": [
    "Leikkaa GIF",
    "Alku (sekuntia)",
    "Loppu (sekuntia)",
    "Vie jakso",
    "GIF-jakso tallennettu.",
    "Vie uuden toistuvan GIF-tiedoston vain kokonaisilla, peittävillä kuvilla. Alkuperäinen ei muutu. Valitse kelvollinen aikaväli.",
    "GIF-vienti epäonnistui. Tarkista aikaväli, muoto ja kohde.",
    "Pysäytä vienti"
  ],
  "et": [
    "Lõika GIF-i",
    "Algus (sekundites)",
    "Lõpp (sekundites)",
    "Ekspordi lõik",
    "GIF-lõik salvestatud.",
    "Ekspordib uue korduva GIF-i ainult täiskaadritega, mis pole läbipaistvad. Originaal jääb muutmata. Vali kehtiv ajavahemik.",
    "GIF-i eksport ebaõnnestus. Kontrolli vahemikku, vormingut ja sihtkohta.",
    "Peata eksport"
  ],
  "lv": [
    "Apgriezt GIF",
    "Sākums (sekundēs)",
    "Beigas (sekundēs)",
    "Eksportēt segmentu",
    "GIF segments saglabāts.",
    "Eksportē jaunu atkārtotu GIF tikai ar pilniem necaurspīdīgiem kadriem. Oriģināls netiek mainīts. Izvēlieties derīgu laika intervālu.",
    "GIF eksportēšana neizdevās. Pārbaudiet intervālu, formātu un galamērķi.",
    "Apturēt eksportu"
  ],
  "lt": [
    "Apkirpti GIF",
    "Pradžia (sekundėmis)",
    "Pabaiga (sekundėmis)",
    "Eksportuoti atkarpą",
    "GIF atkarpa išsaugota.",
    "Eksportuojamas naujas kartojamas GIF tik su pilnais nepermatomais kadrais. Originalas nekeičiamas. Pasirinkite tinkamą laiko intervalą.",
    "GIF eksportuoti nepavyko. Patikrinkite intervalą, formatą ir paskirties vietą.",
    "Stabdyti eksportą"
  ],
  "hu": [
    "GIF vágása",
    "Kezdet (másodperc)",
    "Vég (másodperc)",
    "Szakasz exportálása",
    "GIF-szakasz mentve.",
    "Új, ismétlődő GIF-et exportál, kizárólag teljes, átlátszatlan képkockákkal. Az eredeti változatlan marad. Válasszon érvényes időtartományt.",
    "A GIF exportálása sikertelen. Ellenőrizze a tartományt, formátumot és célhelyet.",
    "Exportálás leállítása"
  ],
  "ro": [
    "Decupează GIF",
    "Început (secunde)",
    "Sfârșit (secunde)",
    "Exportă segmentul",
    "Segment GIF salvat.",
    "Exportă un GIF nou în buclă, doar cu cadre complete și opace. Originalul rămâne neschimbat. Alege un interval valid.",
    "Exportul GIF a eșuat. Verifică intervalul, formatul și destinația.",
    "Oprește exportul"
  ],
  "bg": [
    "Изрежи GIF",
    "Начало (секунди)",
    "Край (секунди)",
    "Експортирай сегмент",
    "GIF сегментът е запазен.",
    "Експортира нов повтарящ се GIF само с пълни непрозрачни кадри. Оригиналът остава непроменен. Изберете валиден времеви интервал.",
    "Експортирането на GIF е неуспешно. Проверете интервала, формата и местоназначението.",
    "Спри експортирането"
  ],
  "el": [
    "Περικοπή GIF",
    "Αρχή (δευτερόλεπτα)",
    "Τέλος (δευτερόλεπτα)",
    "Εξαγωγή τμήματος",
    "Το τμήμα GIF αποθηκεύτηκε.",
    "Εξάγει νέο επαναλαμβανόμενο GIF μόνο με πλήρη αδιαφανή καρέ. Το πρωτότυπο παραμένει αμετάβλητο. Επιλέξτε έγκυρο χρονικό διάστημα.",
    "Η εξαγωγή GIF απέτυχε. Ελέγξτε το διάστημα, τη μορφή και τον προορισμό.",
    "Διακοπή εξαγωγής"
  ],
  "uk": [
    "Обрізати GIF",
    "Початок (секунди)",
    "Кінець (секунди)",
    "Експортувати фрагмент",
    "Фрагмент GIF збережено.",
    "Експортує новий циклічний GIF лише з повними непрозорими кадрами. Оригінал не змінюється. Виберіть дійсний часовий діапазон.",
    "Не вдалося експортувати GIF. Перевірте діапазон, формат і місце призначення.",
    "Зупинити експорт"
  ]
};
export const gifTrimCopy = (language: string) => labels[language] ?? labels.en;

export function gifTrimRange(start: string, end: string): { startCs: number; endCs: number } | null {
  const parse = (value: string) => {
    if (!/^\d{1,5}(?:\.\d{1,2})?$/.test(value)) return NaN;
    return Math.round(Number(value) * 100);
  };
  const startCs = parse(start);
  const endCs = parse(end);
  if (!Number.isSafeInteger(startCs) || !Number.isSafeInteger(endCs)
    || endCs > 8_640_000 || endCs - startCs < 2) return null;
  return { startCs, endCs };
}
