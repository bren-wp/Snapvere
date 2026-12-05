// Snapvere by Brendigo
import type { Language } from "./i18n";

const labels: Record<Language, readonly [string,string,string,string,string,string,string,string]> = {
  en:["Recording presets","Profile details","Your saved profiles","Select items & scope","Batch actions","Export & summary","No items loaded","Choose captures from your library or import media to get started."],
  hr:["Predlošci snimanja","Detalji profila","Vaši spremljeni profili","Odaberite stavke i opseg","Skupne radnje","Izvoz i sažetak","Nema učitanih stavki","Za početak odaberite snimke iz biblioteke ili uvezite medije."],
  de:["Aufnahmevorlagen","Profildetails","Gespeicherte Profile","Elemente und Umfang auswählen","Stapelaktionen","Export und Übersicht","Keine Elemente geladen","Wählen Sie Aufnahmen aus der Bibliothek oder importieren Sie Medien."],
  es:["Preajustes de grabación","Detalles del perfil","Tus perfiles guardados","Seleccionar elementos y alcance","Acciones por lotes","Exportación y resumen","No hay elementos cargados","Selecciona capturas de la biblioteca o importa archivos multimedia."],
  fr:["Préréglages d’enregistrement","Détails du profil","Vos profils enregistrés","Sélection et périmètre","Actions par lot","Export et récapitulatif","Aucun élément chargé","Sélectionnez des captures dans la bibliothèque ou importez des médias."],
  it:["Preset di registrazione","Dettagli del profilo","I tuoi profili salvati","Selezione e ambito","Azioni in blocco","Esportazione e riepilogo","Nessun elemento caricato","Seleziona acquisizioni dalla libreria o importa file multimediali."],
  pt:["Predefinições de gravação","Detalhes do perfil","Os seus perfis guardados","Selecionar itens e âmbito","Ações em lote","Exportação e resumo","Nenhum item carregado","Selecione capturas da biblioteca ou importe ficheiros multimédia."],
  nl:["Opnamevoorinstellingen","Profieldetails","Je opgeslagen profielen","Items en bereik selecteren","Batchacties","Export en overzicht","Geen items geladen","Selecteer opnamen uit de bibliotheek of importeer media."],
  pl:["Ustawienia nagrywania","Szczegóły profilu","Zapisane profile","Wybór elementów i zakresu","Działania zbiorcze","Eksport i podsumowanie","Brak wczytanych elementów","Wybierz materiały z biblioteki lub zaimportuj multimedia."],
  cs:["Předvolby nahrávání","Podrobnosti profilu","Uložené profily","Výběr položek a rozsahu","Hromadné akce","Export a přehled","Žádné načtené položky","Vyberte snímky z knihovny nebo importujte média."],
  sk:["Predvoľby nahrávania","Podrobnosti profilu","Uložené profily","Výber položiek a rozsahu","Hromadné akcie","Export a súhrn","Žiadne načítané položky","Vyberte snímky z knižnice alebo importujte médiá."],
  sl:["Prednastavitve snemanja","Podrobnosti profila","Shranjeni profili","Izbira elementov in obsega","Paketna dejanja","Izvoz in povzetek","Ni naloženih elementov","Izberite zajeme iz knjižnice ali uvozite predstavnostne datoteke."],
};
const batchIntro: Record<Language, string> = {
  en:"Apply actions to multiple captures, such as tagging, exporting, moving or deleting files.",
  hr:"Primijenite radnje na više snimki, poput označavanja, izvoza, premještanja ili brisanja datoteka.",
  de:"Wenden Sie Aktionen wie Markieren, Exportieren, Verschieben oder Löschen auf mehrere Aufnahmen an.",
  es:"Aplica acciones a varias capturas, como etiquetar, exportar, mover o eliminar archivos.",
  fr:"Appliquez des actions à plusieurs captures : étiquetage, exportation, déplacement ou suppression.",
  it:"Applica azioni a più acquisizioni, come aggiungere tag, esportare, spostare o eliminare file.",
  pt:"Aplique ações a várias capturas, como etiquetar, exportar, mover ou eliminar ficheiros.",
  nl:"Pas acties toe op meerdere opnamen, zoals taggen, exporteren, verplaatsen of verwijderen.",
  pl:"Wykonuj działania na wielu materiałach, takie jak tagowanie, eksport, przenoszenie lub usuwanie plików.",
  cs:"Provádějte akce s více snímky, například označování, export, přesun nebo odstranění souborů.",
  sk:"Vykonávajte akcie s viacerými snímkami, napríklad označovanie, export, presun alebo odstránenie súborov.",
  sl:"Izvedite dejanja na več zajemih, na primer označevanje, izvoz, premikanje ali brisanje datotek.",
};
export function profileBatchWorkspaceCopy(language: Language) {
  const [presets,details,saved,scope,actions,summary,empty,emptyHint]=labels[language];
  return {presets,details,saved,scope,actions,summary,empty,emptyHint,intro:batchIntro[language]};
}
