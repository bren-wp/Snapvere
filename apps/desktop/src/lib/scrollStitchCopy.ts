// Snapvere by Brendigo
import type { Language } from "./i18n";

const copy: Record<Language, readonly [string, string, string, string]> = {
  "en": [
    "Join scroll captures",
    "Select two overlapping PNG captures, top first, then bottom.",
    "Joined screenshot saved.",
    "Could not join the selected captures. Use two PNG images with a unique, unchanged overlap."
  ],
  "hr": [
    "Spoji snimke pomicanja",
    "Odaberite dvije preklapajuće PNG snimke, prvo gornju, zatim donju.",
    "Spojena snimka je spremljena.",
    "Spajanje nije uspjelo. Upotrijebite dvije PNG slike s jedinstvenim, nepromijenjenim preklapanjem."
  ],
  "de": [
    "Scroll-Aufnahmen verbinden",
    "Wählen Sie zwei überlappende PNG-Aufnahmen, zuerst oben, dann unten.",
    "Verbundene Aufnahme gespeichert.",
    "Verbinden fehlgeschlagen. Verwenden Sie zwei PNG-Bilder mit eindeutiger, unveränderter Überlappung."
  ],
  "es": [
    "Unir capturas de desplazamiento",
    "Seleccione dos capturas PNG superpuestas, primero la superior y después la inferior.",
    "Captura unida guardada.",
    "No se pudieron unir las capturas. Use dos imágenes PNG con una superposición única y sin cambios."
  ],
  "fr": [
    "Assembler les captures défilantes",
    "Sélectionnez deux captures PNG superposées, celle du haut puis celle du bas.",
    "Capture assemblée enregistrée.",
    "Assemblage impossible. Utilisez deux images PNG avec un chevauchement unique et inchangé."
  ],
  "it": [
    "Unisci schermate scorrevoli",
    "Seleziona due schermate PNG sovrapposte, prima quella superiore e poi quella inferiore.",
    "Schermata unita salvata.",
    "Unione non riuscita. Usa due immagini PNG con una sovrapposizione univoca e invariata."
  ],
  "pt": [
    "Unir capturas de deslocamento",
    "Selecione duas capturas PNG sobrepostas, primeiro a superior e depois a inferior.",
    "Captura unida guardada.",
    "Não foi possível unir as capturas. Use duas imagens PNG com sobreposição única e inalterada."
  ],
  "nl": [
    "Scrollopnamen samenvoegen",
    "Selecteer twee overlappende PNG-opnamen, eerst de bovenste en dan de onderste.",
    "Samengevoegde opname opgeslagen.",
    "Samenvoegen mislukt. Gebruik twee PNG-afbeeldingen met een unieke, ongewijzigde overlap."
  ],
  "pl": [
    "Połącz przewijane zrzuty",
    "Wybierz dwa nakładające się zrzuty PNG, najpierw górny, potem dolny.",
    "Zapisano połączony zrzut.",
    "Nie udało się połączyć zrzutów. Użyj dwóch obrazów PNG z jednoznacznym, niezmienionym obszarem wspólnym."
  ],
  "cs": [
    "Spojit posouvané snímky",
    "Vyberte dva překrývající se snímky PNG, nejprve horní a potom dolní.",
    "Spojený snímek uložen.",
    "Spojení se nezdařilo. Použijte dva obrázky PNG s jedinečným nezměněným překryvem."
  ],
  "sk": [
    "Spojiť posúvané snímky",
    "Vyberte dve prekrývajúce sa snímky PNG, najprv hornú a potom dolnú.",
    "Spojená snímka uložená.",
    "Spojenie zlyhalo. Použite dva obrázky PNG s jednoznačným nezmeneným prekrytím."
  ],
  "sl": [
    "Združi posnetke pomikanja",
    "Izberite dva prekrivajoča se posnetka PNG, najprej zgornjega in nato spodnjega.",
    "Združeni posnetek je shranjen.",
    "Združevanje ni uspelo. Uporabite dve sliki PNG z enoličnim, nespremenjenim prekrivanjem."
  ]
};

export function scrollStitchCopy(language: Language) {
  const [join, hint, saved, failed] = copy[language];
  return { join, hint, saved, failed };
}
