// Snapvere by Brendigo
import type { Language } from "./i18n";

const labels: Record<Language, readonly [string, string, string, string, string, string]> = {
  en: ["Segment review", "Set start", "Set end", "Loop segment", "Clear range", "Preview only — source unchanged"],
  hr: ["Pregled segmenta", "Postavi početak", "Postavi kraj", "Ponavljaj segment", "Poništi raspon", "Samo pregled — izvor ostaje nepromijenjen"],
  de: ["Segmentprüfung", "Start setzen", "Ende setzen", "Segment wiederholen", "Bereich löschen", "Nur Vorschau — Original unverändert"],
  es: ["Revisión de segmento", "Fijar inicio", "Fijar fin", "Repetir segmento", "Borrar intervalo", "Solo vista previa — original intacto"],
  fr: ["Révision du segment", "Définir le début", "Définir la fin", "Boucler le segment", "Effacer la plage", "Aperçu uniquement — source intacte"],
  it: ["Revisione segmento", "Imposta inizio", "Imposta fine", "Ripeti segmento", "Cancella intervallo", "Solo anteprima — origine invariata"],
  pt: ["Revisão do segmento", "Definir início", "Definir fim", "Repetir segmento", "Limpar intervalo", "Só pré-visualização — original intacto"],
  nl: ["Segmentcontrole", "Begin instellen", "Einde instellen", "Segment herhalen", "Bereik wissen", "Alleen voorbeeld — bron ongewijzigd"],
  pl: ["Przegląd fragmentu", "Ustaw początek", "Ustaw koniec", "Zapętl fragment", "Wyczyść zakres", "Tylko podgląd — źródło bez zmian"],
  cs: ["Kontrola úseku", "Nastavit začátek", "Nastavit konec", "Opakovat úsek", "Zrušit rozsah", "Pouze náhled — zdroj beze změny"],
  sk: ["Kontrola úseku", "Nastaviť začiatok", "Nastaviť koniec", "Opakovať úsek", "Zrušiť rozsah", "Len náhľad — zdroj nezmenený"],
  sl: ["Pregled odseka", "Nastavi začetek", "Nastavi konec", "Ponavljaj odsek", "Počisti obseg", "Samo predogled — vir nespremenjen"],
};
export const proTimelineCopy = (language: Language) => labels[language] ?? labels.en;

const savedLabels: Record<Language, readonly [string,string,string,string,string,string]> = {
  en:["Save review range","Open saved range","Review range saved","Saved range opened","No saved range","Could not access saved review range"],
  hr:["Spremi raspon pregleda","Otvori spremljeni raspon","Raspon pregleda spremljen","Spremljeni raspon otvoren","Nema spremljenog raspona","Nije moguće pristupiti spremljenom rasponu"],
  de:["Prüfbereich speichern","Gespeicherten Bereich öffnen","Prüfbereich gespeichert","Gespeicherter Bereich geöffnet","Kein gespeicherter Bereich","Zugriff auf gespeicherten Prüfbereich fehlgeschlagen"],
  es:["Guardar intervalo","Abrir intervalo guardado","Intervalo guardado","Intervalo abierto","No hay intervalo guardado","No se pudo acceder al intervalo guardado"],
  fr:["Enregistrer la plage","Ouvrir la plage enregistrée","Plage enregistrée","Plage ouverte","Aucune plage enregistrée","Impossible d’accéder à la plage enregistrée"],
  it:["Salva intervallo","Apri intervallo salvato","Intervallo salvato","Intervallo aperto","Nessun intervallo salvato","Impossibile accedere all’intervallo salvato"],
  pt:["Guardar intervalo","Abrir intervalo guardado","Intervalo guardado","Intervalo aberto","Sem intervalo guardado","Não foi possível aceder ao intervalo guardado"],
  nl:["Bereik opslaan","Opgeslagen bereik openen","Bereik opgeslagen","Bereik geopend","Geen opgeslagen bereik","Opgeslagen bereik niet toegankelijk"],
  pl:["Zapisz zakres","Otwórz zapisany zakres","Zakres zapisany","Zapisany zakres otwarty","Brak zapisanego zakresu","Nie można uzyskać dostępu do zapisanego zakresu"],
  cs:["Uložit rozsah","Otevřít uložený rozsah","Rozsah uložen","Uložený rozsah otevřen","Žádný uložený rozsah","Nelze otevřít uložený rozsah"],
  sk:["Uložiť rozsah","Otvoriť uložený rozsah","Rozsah uložený","Uložený rozsah otvorený","Žiadny uložený rozsah","Nedá sa otvoriť uložený rozsah"],
  sl:["Shrani obseg","Odpri shranjeni obseg","Obseg shranjen","Shranjeni obseg odprt","Ni shranjenega obsega","Dostop do shranjenega obsega ni mogoč"],
};
const previousLabels: Record<Language, string> = {
  en: "Open previous range",
  hr: "Otvori prethodni raspon",
  de: "Vorherigen Bereich öffnen",
  es: "Abrir intervalo anterior",
  fr: "Ouvrir la plage précédente",
  it: "Apri intervallo precedente",
  pt: "Abrir intervalo anterior",
  nl: "Vorig bereik openen",
  pl: "Otwórz poprzedni zakres",
  cs: "Otevřít předchozí rozsah",
  sk: "Otvoriť predchádzajúci rozsah",
  sl: "Odpri prejšnji obseg",
};
export function savedReviewCopy(language:Language) {
  const [save,open,saved,opened,empty,error]=savedLabels[language];
  return {save,open,saved,opened,empty,error,previous:previousLabels[language] ?? previousLabels.en};
}
