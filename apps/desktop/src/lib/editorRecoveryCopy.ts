// Snapvere by Brendigo
import type { Language } from "./i18n";
export const RECOVERY_COPY: Record<Language, readonly [string,string,string,string,string]> = {
  "en": [
    "Autosave recovery draft (local)",
    "Recover draft",
    "Recovery draft unavailable",
    "Recovery draft saved",
    "Recovery draft could not be saved"
  ],
  "hr": [
    "Automatski spremi nacrt za oporavak (lokalno)",
    "Oporavi nacrt",
    "Nacrt za oporavak nije dostupan",
    "Nacrt za oporavak spremljen",
    "Nacrt za oporavak nije spremljen"
  ],
  "de": [
    "Wiederherstellungsentwurf automatisch lokal speichern",
    "Entwurf wiederherstellen",
    "Wiederherstellungsentwurf nicht verfügbar",
    "Wiederherstellungsentwurf gespeichert",
    "Wiederherstellungsentwurf konnte nicht gespeichert werden"
  ],
  "es": [
    "Guardar borrador de recuperación automáticamente (local)",
    "Recuperar borrador",
    "Borrador de recuperación no disponible",
    "Borrador de recuperación guardado",
    "No se pudo guardar el borrador de recuperación"
  ],
  "fr": [
    "Enregistrer automatiquement le brouillon de récupération (local)",
    "Récupérer le brouillon",
    "Brouillon de récupération indisponible",
    "Brouillon de récupération enregistré",
    "Impossible d’enregistrer le brouillon de récupération"
  ],
  "it": [
    "Salva automaticamente la bozza di recupero (locale)",
    "Recupera bozza",
    "Bozza di recupero non disponibile",
    "Bozza di recupero salvata",
    "Impossibile salvare la bozza di recupero"
  ],
  "pt": [
    "Guardar automaticamente o rascunho de recuperação (local)",
    "Recuperar rascunho",
    "Rascunho de recuperação indisponível",
    "Rascunho de recuperação guardado",
    "Não foi possível guardar o rascunho de recuperação"
  ],
  "nl": [
    "Herstelconcept automatisch lokaal opslaan",
    "Concept herstellen",
    "Herstelconcept niet beschikbaar",
    "Herstelconcept opgeslagen",
    "Herstelconcept kon niet worden opgeslagen"
  ],
  "pl": [
    "Automatycznie zapisuj lokalną wersję odzyskiwania",
    "Odzyskaj wersję roboczą",
    "Wersja odzyskiwania niedostępna",
    "Zapisano wersję odzyskiwania",
    "Nie udało się zapisać wersji odzyskiwania"
  ],
  "cs": [
    "Automaticky ukládat místní koncept pro obnovení",
    "Obnovit koncept",
    "Koncept pro obnovení není dostupný",
    "Koncept pro obnovení uložen",
    "Koncept pro obnovení nelze uložit"
  ],
  "sk": [
    "Automaticky ukladať miestny koncept na obnovenie",
    "Obnoviť koncept",
    "Koncept na obnovenie nie je dostupný",
    "Koncept na obnovenie uložený",
    "Koncept na obnovenie sa nepodarilo uložiť"
  ],
  "sl": [
    "Samodejno lokalno shrani osnutek za obnovitev",
    "Obnovi osnutek",
    "Osnutek za obnovitev ni na voljo",
    "Osnutek za obnovitev je shranjen",
    "Osnutka za obnovitev ni bilo mogoče shraniti"
  ]
};

export const PREVIOUS_PROJECT_COPY: Record<Language, string> = {
  "en": "Recover previous saved project",
  "hr": "Oporavi prethodni spremljeni projekt",
  "de": "Vorheriges gespeichertes Projekt wiederherstellen",
  "es": "Recuperar proyecto guardado anterior",
  "fr": "Récupérer le projet enregistré précédent",
  "it": "Recupera il progetto salvato precedente",
  "pt": "Recuperar projeto guardado anterior",
  "nl": "Vorig opgeslagen project herstellen",
  "pl": "Odzyskaj poprzedni zapisany projekt",
  "cs": "Obnovit předchozí uložený projekt",
  "sk": "Obnoviť predchádzajúci uložený projekt",
  "sl": "Obnovi prejšnji shranjeni projekt"
};
