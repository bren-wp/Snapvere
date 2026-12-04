//! Snapvere by Brendigo — localized notification-area controls.

/// Order: capture region, full screen, record region, record screen,
/// stop recording, gallery, settings, quit, active, pause, resume, paused, folder.
pub fn labels(language: &str) -> [&'static str; 13] {
    match language {
        "en" => [
            "Capture Region",
            "Capture Full Screen",
            "Record Area…",
            "Record This Screen",
            "Stop Recording",
            "Gallery",
            "Settings",
            "Quit",
            "Snapvere — recording in progress",
            "Pause Recording",
            "Resume Recording",
            "Snapvere — recording paused",
            "Open Captures Folder",
        ],
        "hr" => [
            "Snimi područje",
            "Snimi cijeli zaslon",
            "Snimi video područja…",
            "Snimi video cijelog zaslona",
            "Zaustavi snimanje",
            "Galerija",
            "Postavke",
            "Izlaz",
            "Snapvere — snimanje u tijeku",
            "Pauziraj snimanje",
            "Nastavi snimanje",
            "Snapvere — snimanje pauzirano",
            "Otvori mapu snimki",
        ],
        "de" => [
            "Bereich aufnehmen",
            "Gesamten Bildschirm aufnehmen",
            "Bereich aufzeichnen…",
            "Diesen Bildschirm aufzeichnen",
            "Aufnahme stoppen",
            "Galerie",
            "Einstellungen",
            "Beenden",
            "Snapvere — Aufnahme läuft",
            "Aufnahme pausieren",
            "Aufnahme fortsetzen",
            "Snapvere — Aufnahme pausiert",
            "Aufnahmenordner öffnen",
        ],
        "es" => [
            "Capturar región",
            "Capturar pantalla completa",
            "Grabar región…",
            "Grabar esta pantalla",
            "Detener grabación",
            "Galería",
            "Configuración",
            "Salir",
            "Snapvere — grabando",
            "Pausar grabación",
            "Reanudar grabación",
            "Snapvere — grabación pausada",
            "Abrir carpeta de capturas",
        ],
        "fr" => [
            "Capturer une zone",
            "Capturer tout l’écran",
            "Enregistrer une zone…",
            "Enregistrer cet écran",
            "Arrêter l’enregistrement",
            "Galerie",
            "Paramètres",
            "Quitter",
            "Snapvere — enregistrement en cours",
            "Mettre en pause",
            "Reprendre l’enregistrement",
            "Snapvere — enregistrement en pause",
            "Ouvrir le dossier des captures",
        ],
        "it" => [
            "Cattura area",
            "Cattura schermo intero",
            "Registra area…",
            "Registra questo schermo",
            "Interrompi registrazione",
            "Galleria",
            "Impostazioni",
            "Esci",
            "Snapvere — registrazione in corso",
            "Metti in pausa",
            "Riprendi registrazione",
            "Snapvere — registrazione in pausa",
            "Apri cartella acquisizioni",
        ],
        "pt" => [
            "Capturar região",
            "Capturar ecrã inteiro",
            "Gravar região…",
            "Gravar este ecrã",
            "Parar gravação",
            "Galeria",
            "Definições",
            "Sair",
            "Snapvere — gravação em curso",
            "Pausar gravação",
            "Retomar gravação",
            "Snapvere — gravação em pausa",
            "Abrir pasta das capturas",
        ],
        "nl" => [
            "Gebied vastleggen",
            "Volledig scherm vastleggen",
            "Gebied opnemen…",
            "Dit scherm opnemen",
            "Opname stoppen",
            "Galerij",
            "Instellingen",
            "Afsluiten",
            "Snapvere — opname actief",
            "Opname pauzeren",
            "Opname hervatten",
            "Snapvere — opname gepauzeerd",
            "Opnamemap openen",
        ],
        "pl" => [
            "Przechwyć obszar",
            "Przechwyć cały ekran",
            "Nagraj obszar…",
            "Nagraj ten ekran",
            "Zatrzymaj nagrywanie",
            "Galeria",
            "Ustawienia",
            "Zakończ",
            "Snapvere — trwa nagrywanie",
            "Wstrzymaj nagrywanie",
            "Wznów nagrywanie",
            "Snapvere — nagrywanie wstrzymane",
            "Otwórz folder przechwyceń",
        ],
        "cs" => [
            "Zachytit oblast",
            "Zachytit celou obrazovku",
            "Nahrát oblast…",
            "Nahrát tuto obrazovku",
            "Zastavit nahrávání",
            "Galerie",
            "Nastavení",
            "Ukončit",
            "Snapvere — probíhá nahrávání",
            "Pozastavit nahrávání",
            "Pokračovat v nahrávání",
            "Snapvere — nahrávání pozastaveno",
            "Otevřít složku snímků",
        ],
        "sk" => [
            "Zachytiť oblasť",
            "Zachytiť celú obrazovku",
            "Nahrať oblasť…",
            "Nahrať túto obrazovku",
            "Zastaviť nahrávanie",
            "Galéria",
            "Nastavenia",
            "Ukončiť",
            "Snapvere — prebieha nahrávanie",
            "Pozastaviť nahrávanie",
            "Pokračovať v nahrávaní",
            "Snapvere — nahrávanie pozastavené",
            "Otvoriť priečinok snímok",
        ],
        "sl" => [
            "Zajemi območje",
            "Zajemi celoten zaslon",
            "Snemaj območje…",
            "Snemaj ta zaslon",
            "Ustavi snemanje",
            "Galerija",
            "Nastavitve",
            "Izhod",
            "Snapvere — snemanje poteka",
            "Začasno ustavi snemanje",
            "Nadaljuj snemanje",
            "Snapvere — snemanje začasno ustavljeno",
            "Odpri mapo posnetkov",
        ],
        _ => labels("en"),
    }
}

#[cfg(test)]
mod tests {
    use super::labels;

    #[test]
    fn native_menu_has_all_labels_in_all_supported_languages() {
        for language in [
            "en", "hr", "de", "es", "fr", "it", "pt", "nl", "pl", "cs", "sk", "sl",
        ] {
            let words = labels(language);
            assert_eq!(words.len(), 13);
            assert!(words.iter().all(|label| !label.trim().is_empty()));
        }
        assert_eq!(labels("en-US"), labels("en"));
        assert_eq!(labels("en")[12], "Open Captures Folder");
        assert_eq!(labels("hr")[12], "Otvori mapu snimki");
    }
}

/// Recording title, screenshot title, warning, confirm and cancel.
pub fn deletion_labels(language: &str) -> [&'static str; 5] {
    match language {
        "hr" => [
            "Izbrisati videozapis?",
            "Izbrisati snimku zaslona?",
            "Stavka će biti uklonjena iz galerije i izbrisana s diska.",
            "Izbriši",
            "Odustani",
        ],
        "de" => [
            "Aufnahme löschen?",
            "Screenshot löschen?",
            "Dieses Element wird aus der Galerie und von der Festplatte gelöscht.",
            "Löschen",
            "Abbrechen",
        ],
        "es" => [
            "¿Eliminar grabación?",
            "¿Eliminar captura de pantalla?",
            "Este elemento se eliminará de la galería y del disco.",
            "Eliminar",
            "Cancelar",
        ],
        "fr" => [
            "Supprimer l’enregistrement ?",
            "Supprimer la capture ?",
            "Cet élément sera supprimé de la galerie et du disque.",
            "Supprimer",
            "Annuler",
        ],
        "it" => [
            "Eliminare la registrazione?",
            "Eliminare la schermata?",
            "L’elemento verrà rimosso dalla galleria ed eliminato dal disco.",
            "Elimina",
            "Annulla",
        ],
        "pt" => [
            "Eliminar gravação?",
            "Eliminar captura de ecrã?",
            "Este item será removido da galeria e eliminado do disco.",
            "Eliminar",
            "Cancelar",
        ],
        "nl" => [
            "Opname verwijderen?",
            "Schermafbeelding verwijderen?",
            "Dit item wordt uit de galerij en van de schijf verwijderd.",
            "Verwijderen",
            "Annuleren",
        ],
        "pl" => [
            "Usunąć nagranie?",
            "Usunąć zrzut ekranu?",
            "Element zostanie usunięty z galerii i dysku.",
            "Usuń",
            "Anuluj",
        ],
        "cs" => [
            "Smazat záznam?",
            "Smazat snímek obrazovky?",
            "Položka bude odebrána z galerie a smazána z disku.",
            "Smazat",
            "Zrušit",
        ],
        "sk" => [
            "Vymazať záznam?",
            "Vymazať snímku obrazovky?",
            "Položka bude odstránená z galérie a disku.",
            "Odstrániť",
            "Zrušiť",
        ],
        "sl" => [
            "Izbrišem posnetek?",
            "Izbrišem posnetek zaslona?",
            "Element bo odstranjen iz galerije in z diska.",
            "Izbriši",
            "Prekliči",
        ],
        _ => [
            "Delete recording?",
            "Delete screenshot?",
            "This item will be removed from the gallery and deleted from disk.",
            "Delete",
            "Cancel",
        ],
    }
}

/// Linux removal hides the item but deliberately retains the media on disk.
#[cfg(target_os = "linux")]
pub fn quarantine_warning(language: &str) -> &'static str {
    match language {
        "hr" => "Stavka će biti uklonjena iz galerije. Datoteke ostaju na disku radi oporavka; prostor se neće osloboditi.",
        "de" => "Das Element wird aus der Galerie entfernt. Die Dateien bleiben zur Wiederherstellung auf dem Datenträger; es wird kein Speicherplatz freigegeben.",
        "es" => "El elemento se quitará de la galería. Los archivos se conservarán en el disco para su recuperación; no se liberará espacio.",
        "fr" => "L’élément sera retiré de la galerie. Les fichiers restent sur le disque pour la récupération ; aucun espace ne sera libéré.",
        "it" => "L’elemento verrà rimosso dalla galleria. I file resteranno sul disco per il recupero; lo spazio non verrà liberato.",
        "pt" => "O item será removido da galeria. Os ficheiros permanecerão no disco para recuperação; não será libertado espaço.",
        "nl" => "Het item wordt uit de galerij verwijderd. De bestanden blijven op de schijf voor herstel; er komt geen ruimte vrij.",
        "pl" => "Element zostanie usunięty z galerii. Pliki pozostaną na dysku do odzyskania; miejsce nie zostanie zwolnione.",
        "cs" => "Položka bude odebrána z galerie. Soubory zůstanou na disku pro obnovení; místo se neuvolní.",
        "sk" => "Položka bude odstránená z galérie. Súbory zostanú na disku na obnovu; miesto sa neuvoľní.",
        "sl" => "Element bo odstranjen iz galerije. Datoteke ostanejo na disku za obnovitev; prostor se ne sprosti.",
        _ => "This item will be removed from the gallery. Files remain on disk for recovery; disk space will not be freed.",
    }
}

#[cfg(test)]
mod deletion_label_tests {
    use super::deletion_labels;

    #[test]
    fn all_supported_languages_have_native_confirmation_copy() {
        for code in [
            "en", "hr", "de", "es", "fr", "it", "pt", "nl", "pl", "cs", "sk", "sl",
        ] {
            let labels = deletion_labels(code);
            assert!(labels.iter().all(|label| !label.trim().is_empty()));
            assert_ne!(labels[3], labels[4]);
        }
        assert_eq!(deletion_labels("hr")[3], "Izbriši");
        assert_eq!(deletion_labels("unknown"), deletion_labels("en"));
    }
}

#[cfg(target_os = "linux")]
pub fn quarantine_restore_title(language: &str) -> &'static str {
    match language {
        "hr" => "Vratiti posljednju uklonjenu snimku?",
        "de" => "Zuletzt entfernte Aufnahme wiederherstellen?",
        "es" => "¿Restaurar la última captura retirada?",
        "fr" => "Restaurer la dernière capture retirée ?",
        "it" => "Ripristinare l’ultima acquisizione rimossa?",
        "pt" => "Restaurar a última captura removida?",
        "nl" => "Laatst verwijderde opname herstellen?",
        "pl" => "Przywrócić ostatnio usunięty zapis?",
        "cs" => "Obnovit poslední odebraný snímek?",
        "sk" => "Obnoviť poslednú odstránenú snímku?",
        "sl" => "Obnovim zadnji odstranjeni posnetek?",
        _ => "Restore the last removed capture?",
    }
}

/// Lokalizirana potvrdna akcija za oporavak na Linuxu.
#[cfg(target_os = "linux")]
pub fn quarantine_restore_action(language: &str) -> &'static str {
    match language {
        "hr" => "Vrati",
        "de" => "Wiederherstellen",
        "es" => "Restaurar",
        "fr" => "Restaurer",
        "it" => "Ripristina",
        "pt" => "Restaurar",
        "nl" => "Herstellen",
        "pl" => "Przywróć",
        "cs" => "Obnovit",
        "sk" => "Obnoviť",
        "sl" => "Obnovi",
        _ => "Restore",
    }
}

/// Native consent for releasing original gallery bytes to the sharing UI.
pub fn sharing_labels(language: &str) -> [&'static str; 4] {
    match language {
        "hr" => ["Podijeliti snimku?", "Izvorna datoteka dijeli se izravno s primateljem. Oba uređaja moraju biti online. Medij se ne pohranjuje na snpv.re.", "Podijeli", "Odustani"],
        "de" => ["Aufnahme teilen?", "Die Originaldatei wird direkt mit dem Empfänger geteilt. Beide Geräte müssen online sein. Die Datei wird nicht auf snpv.re gespeichert.", "Teilen", "Abbrechen"],
        "es" => ["¿Compartir captura?", "El archivo original se comparte directamente con el destinatario. Ambos dispositivos deben estar conectados. El archivo no se almacena en snpv.re.", "Compartir", "Cancelar"],
        "fr" => ["Partager la capture ?", "Le fichier original est partagé directement avec le destinataire. Les deux appareils doivent être en ligne. Aucun fichier ne sera stocké sur snpv.re.", "Partager", "Annuler"],
        "it" => ["Condividere la cattura?", "Il file originale viene condiviso direttamente con il destinatario. Entrambi i dispositivi devono essere online. Il file non viene salvato su snpv.re.", "Condividi", "Annulla"],
        "pt" => ["Partilhar captura?", "O ficheiro original é partilhado diretamente com o destinatário. Ambos os dispositivos devem estar online. O ficheiro não é guardado em snpv.re.", "Partilhar", "Cancelar"],
        "nl" => ["Opname delen?", "Het originele bestand wordt rechtstreeks met de ontvanger gedeeld. Beide apparaten moeten online zijn. Het bestand wordt niet op snpv.re opgeslagen.", "Delen", "Annuleren"],
        "pl" => ["Udostępnić zrzut?", "Oryginalny plik jest udostępniany bezpośrednio odbiorcy. Oba urządzenia muszą być online. Plik nie jest zapisywany na snpv.re.", "Udostępnij", "Anuluj"],
        "cs" => ["Sdílet snímek?", "Původní soubor se sdílí přímo s příjemcem. Obě zařízení musí být online. Soubor se neukládá na snpv.re.", "Sdílet", "Zrušit"],
        "sk" => ["Zdieľať snímku?", "Pôvodný súbor sa zdieľa priamo s príjemcom. Obe zariadenia musia byť online. Súbor sa neukladá na snpv.re.", "Zdieľať", "Zrušiť"],
        "sl" => ["Deliti posnetek?", "Izvirna datoteka se deli neposredno s prejemnikom. Obe napravi morata biti povezani. Datoteka se ne shrani na snpv.re.", "Deli", "Prekliči"],
        _ => ["Share capture?", "The original file is shared directly with the recipient. Both devices must remain online. No media is stored on snpv.re.", "Share", "Cancel"],
    }
}

/// Native consent for releasing an OS-protected vault passphrase.
pub fn vault_unlock_labels(language: &str) -> [&'static str; 4] {
    match language {
        "hr" => ["Otključati spremljenu lozinku?", "Spremljena lozinka bit će dostupna prozoru Snapvere. Nastavite samo ako vjerujete ovoj sesiji.", "Otključaj", "Odustani"],
        "de" => ["Gespeicherte Passphrase entsperren?", "Die gespeicherte Passphrase wird im Snapvere-Fenster verfügbar. Fahren Sie nur fort, wenn Sie dieser Sitzung vertrauen.", "Entsperren", "Abbrechen"],
        "es" => ["¿Desbloquear contraseña guardada?", "La contraseña guardada estará disponible en Snapvere. Continúa solo si confías en esta sesión.", "Desbloquear", "Cancelar"],
        "fr" => ["Déverrouiller la phrase secrète enregistrée ?", "La phrase secrète sera disponible dans Snapvere. Continuez uniquement si vous faites confiance à cette session.", "Déverrouiller", "Annuler"],
        "it" => ["Sbloccare la passphrase salvata?", "La passphrase salvata sarà disponibile in Snapvere. Continua solo se ritieni sicura questa sessione.", "Sblocca", "Annulla"],
        "pt" => ["Desbloquear a frase-passe guardada?", "A frase-passe ficará disponível no Snapvere. Continue apenas se confiar nesta sessão.", "Desbloquear", "Cancelar"],
        "nl" => ["Opgeslagen wachtwoord ontgrendelen?", "Het opgeslagen wachtwoord wordt beschikbaar in Snapvere. Ga alleen verder als u deze sessie vertrouwt.", "Ontgrendelen", "Annuleren"],
        "pl" => ["Odblokować zapisane hasło?", "Zapisane hasło będzie dostępne w Snapvere. Kontynuuj tylko, jeśli ufasz tej sesji.", "Odblokuj", "Anuluj"],
        "cs" => ["Odemknout uložené heslo?", "Uložené heslo bude dostupné v aplikaci Snapvere. Pokračujte, pouze pokud této relaci důvěřujete.", "Odemknout", "Zrušit"],
        "sk" => ["Odomknúť uložené heslo?", "Uložené heslo bude dostupné v Snapvere. Pokračujte, iba ak dôverujete tejto relácii.", "Odomknúť", "Zrušiť"],
        "sl" => ["Odkleniti shranjeno geslo?", "Shranjeno geslo bo na voljo v Snapvere. Nadaljujte le, če zaupate tej seji.", "Odkleni", "Prekliči"],
        _ => ["Unlock saved passphrase?", "The saved passphrase will be available to the Snapvere window. Continue only if you trust this session.", "Unlock", "Cancel"],
    }
}

/// Native plural confirmation; platform policy remains identical to single deletion.
pub(crate) fn batch_deletion_labels(language: &str) -> (&'static str, &'static str) {
    let (title, delete_warning, quarantine_warning) = match language {
        "hr" => ("Izbrisati odabrane medije?", "Odabrane stavke bit će uklonjene iz galerije i izbrisane s diska.", "Odabrane stavke bit će uklonjene iz galerije. Datoteke ostaju na disku radi oporavka; prostor se neće osloboditi."),
        "de" => ("Ausgewählte Medien löschen?", "Die ausgewählten Elemente werden aus der Galerie und von der Festplatte gelöscht.", "Die ausgewählten Elemente werden aus der Galerie entfernt. Die Dateien bleiben zur Wiederherstellung erhalten; es wird kein Speicherplatz freigegeben."),
        "es" => ("¿Eliminar los medios seleccionados?", "Los elementos seleccionados se eliminarán de la galería y del disco.", "Los elementos seleccionados se quitarán de la galería. Los archivos se conservarán para su recuperación; no se liberará espacio."),
        "fr" => ("Supprimer les médias sélectionnés ?", "Les éléments sélectionnés seront supprimés de la galerie et du disque.", "Les éléments sélectionnés seront retirés de la galerie. Les fichiers restent disponibles pour la récupération ; aucun espace ne sera libéré."),
        "it" => ("Eliminare i contenuti selezionati?", "Gli elementi selezionati verranno rimossi dalla galleria ed eliminati dal disco.", "Gli elementi selezionati verranno rimossi dalla galleria. I file resteranno sul disco per il recupero; lo spazio non verrà liberato."),
        "pt" => ("Eliminar os meios selecionados?", "Os itens selecionados serão removidos da galeria e eliminados do disco.", "Os itens selecionados serão removidos da galeria. Os ficheiros permanecerão no disco para recuperação; não será libertado espaço."),
        "nl" => ("Geselecteerde media verwijderen?", "De geselecteerde items worden uit de galerij en van de schijf verwijderd.", "De geselecteerde items worden uit de galerij verwijderd. De bestanden blijven beschikbaar voor herstel; er komt geen ruimte vrij."),
        "pl" => ("Usunąć wybrane multimedia?", "Wybrane elementy zostaną usunięte z galerii i dysku.", "Wybrane elementy zostaną usunięte z galerii. Pliki pozostaną na dysku do odzyskania; miejsce nie zostanie zwolnione."),
        "cs" => ("Smazat vybraná média?", "Vybrané položky budou odebrány z galerie a smazány z disku.", "Vybrané položky budou odebrány z galerie. Soubory zůstanou na disku pro obnovení; místo se neuvolní."),
        "sk" => ("Odstrániť vybrané médiá?", "Vybrané položky budú odstránené z galérie a disku.", "Vybrané položky budú odstránené z galérie. Súbory zostanú na disku na obnovu; miesto sa neuvoľní."),
        "sl" => ("Izbrisati izbrane medije?", "Izbrani elementi bodo odstranjeni iz galerije in z diska.", "Izbrani elementi bodo odstranjeni iz galerije. Datoteke ostanejo na disku za obnovitev; prostor se ne sprosti."),
        _ => ("Delete selected media?", "The selected items will be removed from the gallery and deleted from disk.", "The selected items will be removed from the gallery. Files remain on disk for recovery; disk space will not be freed."),
    };
    if cfg!(target_os = "linux") {
        (title, quarantine_warning)
    } else {
        (title, delete_warning)
    }
}

/// Separate native consent for hosted storage, never the direct-share warning.
pub(crate) fn cloud_sharing_labels(language: &str) -> [&'static str; 4] {
    let direct = sharing_labels(language);
    let (title, warning) = match language {
        "hr" => ("Spremiti u Snapvere Cloud?", "Izvorna datoteka prenijet će se u privatnu pohranu računa na snpv.re. Lokalna datoteka ostaje nepromijenjena."),
        "de" => ("In Snapvere Cloud speichern?", "Die Originaldatei wird in den privaten Kontospeicher auf snpv.re hochgeladen. Die lokale Datei bleibt unverändert."),
        "es" => ("¿Guardar en Snapvere Cloud?", "El archivo original se subirá al almacenamiento privado de la cuenta en snpv.re. El archivo local no cambiará."),
        "fr" => ("Enregistrer dans Snapvere Cloud ?", "Le fichier original sera envoyé vers le stockage privé du compte sur snpv.re. Le fichier local reste inchangé."),
        "it" => ("Salvare in Snapvere Cloud?", "Il file originale verrà caricato nello spazio privato dell'account su snpv.re. Il file locale resta invariato."),
        "pt" => ("Guardar no Snapvere Cloud?", "O ficheiro original será enviado para o armazenamento privado da conta em snpv.re. O ficheiro local permanece inalterado."),
        "nl" => ("Opslaan in Snapvere Cloud?", "Het oorspronkelijke bestand wordt geüpload naar de privéopslag van het account op snpv.re. Het lokale bestand blijft ongewijzigd."),
        "pl" => ("Zapisać w Snapvere Cloud?", "Oryginalny plik zostanie przesłany do prywatnej przestrzeni konta na snpv.re. Plik lokalny pozostanie bez zmian."),
        "cs" => ("Uložit do Snapvere Cloud?", "Původní soubor bude nahrán do soukromého úložiště účtu na snpv.re. Místní soubor zůstane beze změny."),
        "sk" => ("Uložiť do Snapvere Cloud?", "Pôvodný súbor sa nahrá do súkromného úložiska účtu na snpv.re. Lokálny súbor zostane nezmenený."),
        "sl" => ("Shrani v Snapvere Cloud?", "Izvirna datoteka bo naložena v zasebno shrambo računa na snpv.re. Lokalna datoteka ostane nespremenjena."),
        _ => ("Save to Snapvere Cloud?", "The original file will be uploaded to private account storage on snpv.re. Your local file remains unchanged."),
    };
    [title, warning, direct[2], direct[3]]
}

/// Consent for the fixed, expiring Cloud copy scope.
pub(crate) fn cloud_copy_labels(language: &str) -> [&'static str; 4] {
    let direct = sharing_labels(language);
    let (title, warning) = match language {
        "hr" => ("Dopustiti Cloud sinkronizaciju?", "Najdulje jedan sat navedeni originali mogu se prenijeti na snpv.re, a Cloud datoteke kopirati u odabranu mapu. Datoteke se ne brišu niti prepisuju."),
        "de" => ("Cloud-Kopiersitzung erlauben?", "Bis zu einer Stunde dürfen die aufgeführten Originale auf snpv.re hochgeladen und Cloud-Dateien in den gewählten Ordner kopiert werden. Keine Dateien werden gelöscht oder überschrieben."),
        "es" => ("¿Autorizar sesión de copia Cloud?", "Durante una hora como máximo, los originales indicados podrán subirse a snpv.re y los archivos Cloud copiarse a la carpeta elegida. No se borrarán ni sobrescribirán archivos."),
        "fr" => ("Autoriser la session de copie Cloud ?", "Pendant une heure au maximum, les originaux listés peuvent être envoyés sur snpv.re et les fichiers Cloud copiés dans le dossier choisi. Aucun fichier ne sera supprimé ni écrasé."),
        "it" => ("Autorizzare la sessione Cloud?", "Per un massimo di un'ora, gli originali elencati possono essere caricati su snpv.re e i file Cloud copiati nella cartella scelta. Nessun file verrà eliminato o sovrascritto."),
        "pt" => ("Autorizar sessão de cópia Cloud?", "Durante até uma hora, os originais listados podem ser enviados para snpv.re e os ficheiros Cloud copiados para a pasta escolhida. Nenhum ficheiro será eliminado ou substituído."),
        "nl" => ("Cloud-kopieersessie toestaan?", "Maximaal één uur mogen de vermelde originelen naar snpv.re worden geüpload en Cloud-bestanden naar de gekozen map gekopieerd. Geen bestanden worden verwijderd of overschreven."),
        "pl" => ("Zezwolić na sesję kopiowania Cloud?", "Przez maksymalnie godzinę wymienione oryginały mogą być przesyłane do snpv.re, a pliki Cloud kopiowane do wybranego folderu. Pliki nie będą usuwane ani nadpisywane."),
        "cs" => ("Povolit relaci kopírování Cloud?", "Nejvýše jednu hodinu mohou být uvedené originály nahrány na snpv.re a soubory Cloud kopírovány do zvolené složky. Žádné soubory nebudou smazány ani přepsány."),
        "sk" => ("Povoliť reláciu kopírovania Cloud?", "Najviac jednu hodinu možno uvedené originály nahrať na snpv.re a súbory Cloud kopírovať do vybraného priečinka. Súbory sa nevymažú ani neprepíšu."),
        "sl" => ("Dovoliti sejo kopiranja Cloud?", "Največ eno uro se navedeni izvirniki lahko naložijo na snpv.re, datoteke Cloud pa kopirajo v izbrano mapo. Datoteke se ne izbrišejo ali prepišejo."),
        _ => ("Authorize Cloud copy session?", "For up to one hour, the listed originals may be uploaded to snpv.re and Cloud files copied into the chosen folder. No files are deleted or overwritten."),
    };
    [title, warning, direct[2], direct[3]]
}

#[cfg(windows)]
pub fn update_install_labels(language: &str) -> [&'static str; 4] {
    match language {
        "hr" => [
            "Ažuriraj Snapvere na",
            "Spremite rad prije nastavka. Snapvere će se zatvoriti radi nadogradnje.",
            "Ažuriraj",
            "Odustani",
        ],
        "de" => [
            "Snapvere aktualisieren auf",
            "Speichern Sie Ihre Arbeit. Snapvere wird für das Update geschlossen.",
            "Aktualisieren",
            "Abbrechen",
        ],
        "es" => [
            "Actualizar Snapvere a",
            "Guarde su trabajo. Snapvere se cerrará para actualizarse.",
            "Actualizar",
            "Cancelar",
        ],
        "fr" => [
            "Mettre Snapvere à jour vers",
            "Enregistrez votre travail. Snapvere se fermera pour la mise à jour.",
            "Mettre à jour",
            "Annuler",
        ],
        "it" => [
            "Aggiorna Snapvere a",
            "Salva il lavoro. Snapvere si chiuderà per aggiornarsi.",
            "Aggiorna",
            "Annulla",
        ],
        "pt" => [
            "Atualizar Snapvere para",
            "Guarde o trabalho. O Snapvere será fechado para atualizar.",
            "Atualizar",
            "Cancelar",
        ],
        "nl" => [
            "Snapvere bijwerken naar",
            "Sla uw werk op. Snapvere wordt gesloten voor de update.",
            "Bijwerken",
            "Annuleren",
        ],
        "pl" => [
            "Zaktualizuj Snapvere do",
            "Zapisz pracę. Snapvere zostanie zamknięty na czas aktualizacji.",
            "Aktualizuj",
            "Anuluj",
        ],
        "cs" => [
            "Aktualizovat Snapvere na",
            "Uložte práci. Snapvere se kvůli aktualizaci zavře.",
            "Aktualizovat",
            "Zrušit",
        ],
        "sk" => [
            "Aktualizovať Snapvere na",
            "Uložte prácu. Snapvere sa pri aktualizácii zavrie.",
            "Aktualizovať",
            "Zrušiť",
        ],
        "sl" => [
            "Posodobi Snapvere na",
            "Shranite delo. Snapvere se bo zaprl zaradi posodobitve.",
            "Posodobi",
            "Prekliči",
        ],
        _ => [
            "Update Snapvere to",
            "Save your work before continuing. Snapvere will close for the update.",
            "Update",
            "Cancel",
        ],
    }
}
