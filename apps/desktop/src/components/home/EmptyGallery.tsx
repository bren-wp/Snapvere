// Snapvere by Brendigo
import { Crop, ImageOff, Monitor, Video } from "lucide-react";
import { useLanguage } from "../../lib/LanguageProvider";
import type { Language } from "../../lib/i18n";

const copy: Record<Language, readonly [string, string]> = {
  en: ["No captures yet", "Take a capture, record your screen, or import existing media to get started."],
  hr: ["Još nema snimki", "Za početak snimite zaslon, videozapis zaslona ili uvezite postojeće medije."],
  de: ["Noch keine Aufnahmen", "Erstellen Sie eine Aufnahme, zeichnen Sie Ihren Bildschirm auf oder importieren Sie vorhandene Medien."],
  es: ["Aún no hay capturas", "Haz una captura, graba la pantalla o importa archivos multimedia para empezar."],
  fr: ["Aucune capture pour le moment", "Effectuez une capture, enregistrez votre écran ou importez des médias pour commencer."],
  it: ["Nessuna acquisizione", "Per iniziare, acquisisci un'immagine, registra lo schermo o importa file multimediali."],
  pt: ["Ainda não existem capturas", "Para começar, faça uma captura, grave o ecrã ou importe ficheiros multimédia."],
  nl: ["Nog geen opnamen", "Maak een schermafbeelding, neem je scherm op of importeer bestaande media om te beginnen."],
  pl: ["Brak przechwyconych materiałów", "Zrób zrzut ekranu, nagraj ekran lub zaimportuj istniejące multimedia."],
  cs: ["Zatím žádné snímky ani záznamy", "Pořiďte snímek, nahrajte obrazovku nebo importujte existující média."],
  sk: ["Zatiaľ žiadne snímky ani záznamy", "Vytvorte snímku, nahrajte obrazovku alebo importujte existujúce médiá."],
  sl: ["Ni še zajemov", "Za začetek zajemite sliko, posnemite zaslon ali uvozite obstoječe predstavnostne datoteke."],
};

export default function EmptyGallery({ onCapture, onRecord, onFull, hasQuery, disabled }: {
  onCapture: () => void; onRecord: () => void; onFull: () => void; hasQuery: boolean; disabled: boolean;
}) {
  const { t, language } = useLanguage();
  const [title, description] = copy[language];
  return (
    <section className="snapvere-empty-gallery" data-filtered={hasQuery} aria-labelledby="empty-gallery-title">
      <div className="snapvere-empty-gallery-content">
        {hasQuery ? <ImageOff size={48} aria-hidden="true" className="mx-auto text-muted" /> : (
          <svg className="snapvere-empty-gallery-art" viewBox="0 0 160 128" fill="none" aria-hidden="true">
            <defs>
              <linearGradient id="empty-gallery-tile" x1="30" y1="24" x2="105" y2="112" gradientUnits="userSpaceOnUse">
                <stop stopColor="#6750ac" /><stop offset="1" stopColor="#33275c" />
              </linearGradient>
              <linearGradient id="empty-gallery-mountains" x1="28" y1="61" x2="104" y2="110" gradientUnits="userSpaceOnUse">
                <stop stopColor="#bda6ff" /><stop offset="1" stopColor="#8750df" />
              </linearGradient>
            </defs>
            <rect x="43" y="15" width="103" height="81" rx="14" transform="rotate(-13 43 15)" fill="#302b53" stroke="#67558b" strokeWidth="2" />
            <rect x="18" y="30" width="108" height="81" rx="13" fill="url(#empty-gallery-tile)" stroke="#b48bff" strokeWidth="3" />
            <circle cx="101" cy="52" r="9" fill="#d7c5ff" />
            <path d="M22 96 53 65Q57 61 61 65L76 81 86 73Q90 70 94 74L122 103V107H22Z" fill="url(#empty-gallery-mountains)" />
          </svg>
        )}
        <h2 id="empty-gallery-title">{hasQuery ? t("No results") : title}</h2>
        <p>{hasQuery ? t("Try a different term.") : description}</p>
        {!hasQuery && <div className="snapvere-empty-gallery-actions">
          <button type="button" disabled={disabled} onClick={onCapture} className="snapvere-btn-primary"><Crop size={21} aria-hidden="true" />{t("Capture region")}</button>
          <button type="button" disabled={disabled} onClick={onRecord} className="snapvere-btn-secondary"><Video size={21} aria-hidden="true" />{t("Record screen")}</button>
          <button type="button" disabled={disabled} onClick={onFull} className="snapvere-btn-secondary"><Monitor size={21} aria-hidden="true" />{t("Full screen")}</button>
        </div>}
      </div>
    </section>
  );
}
