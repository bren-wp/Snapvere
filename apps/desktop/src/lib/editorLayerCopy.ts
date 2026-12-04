// Snapvere by Brendigo
import type {Language} from "./i18n";
// English first, with labels for every currently shipped locale.
export const LAYER_COPY: Record<Language, readonly [string, string, string, string, string, string]> = {
  en: ["Layers", "Opaque redaction", "Visible", "Opacity", "Move up", "Move down"],
  hr: ["Slojevi", "Neprozirna redakcija", "Vidljivo", "Neprozirnost", "Pomakni gore", "Pomakni dolje"],
  de: ["Ebenen", "Deckende Schwärzung", "Sichtbar", "Deckkraft", "Nach oben", "Nach unten"],
  es: ["Capas", "Censura opaca", "Visible", "Opacidad", "Subir", "Bajar"],
  fr: ["Calques", "Masquage opaque", "Visible", "Opacité", "Monter", "Descendre"],
  it: ["Livelli", "Oscuramento opaco", "Visibile", "Opacità", "Sposta su", "Sposta giù"],
  pt: ["Camadas", "Ocultação opaca", "Visível", "Opacidade", "Subir", "Descer"],
  nl: ["Lagen", "Dekkende redactie", "Zichtbaar", "Dekking", "Omhoog", "Omlaag"],
  pl: ["Warstwy", "Nieprzezroczyste maskowanie", "Widoczna", "Krycie", "Przesuń w górę", "Przesuń w dół"],
  cs: ["Vrstvy", "Neprůhledné zakrytí", "Viditelná", "Krytí", "Posunout nahoru", "Posunout dolů"],
  sk: ["Vrstvy", "Nepriehľadné zakrytie", "Viditeľná", "Krytie", "Posunúť hore", "Posunúť dole"],
  sl: ["Plasti", "Neprosojno zakrivanje", "Vidno", "Motnost", "Premakni gor", "Premakni dol"],
};
