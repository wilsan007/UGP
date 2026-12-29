/**
 * Les textes de l'interface. Aucun libellé n'est écrit dans un composant : tout passe par
 * `t(…)` et une clé de `fr.json`. L'interface n'existe qu'en français ; une autre langue s'ajoute par un fichier.
 */
import i18next from "i18next";
import { initReactI18next } from "react-i18next";

import { definirLangueApi } from "../shared/api/client";
import fr from "./fr.json";

const LANGUES = ["fr"];

void i18next.use(initReactI18next).init({
  resources: { fr: { translation: fr } },
  lng: "fr",
  fallbackLng: "fr",
  interpolation: { escapeValue: false }, // React échappe déjà
  returnNull: false,
});

export const i18n = i18next;

/** Change la langue de l'interface, du document et des messages de l'API. Langue inconnue : le français. */
export async function appliquerLangue(demandee: string): Promise<string> {
  const langue = LANGUES.includes(demandee) ? demandee : "fr";
  await i18next.changeLanguage(langue);
  document.documentElement.lang = langue;
  definirLangueApi(langue);
  return langue;
}
