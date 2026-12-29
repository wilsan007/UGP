import type { TFunction } from "i18next";

import type { ChampSaisie } from "../../shared/formulaire/Formulaire";
import { optionReference } from "../projets/SaisieProjet";

export const champsDomaine = (t: TFunction): ChampSaisie[] => [
  { nom: "code", etiquette: t("besoin.code"), genre: "texte", obligatoire: true, maximum: 20 },
  { nom: "nom", etiquette: t("besoin.nom_domaine"), genre: "texte", obligatoire: true, maximum: 200 },
];

export const champsBesoin = (t: TFunction, devise: string, modification: boolean): ChampSaisie[] => [
  { nom: "intitule", etiquette: t("besoin.intitule"), genre: "texte", obligatoire: true, maximum: 300 },
  {
    nom: "entite_id",
    etiquette: t("besoin.ministere"),
    genre: "combo",
    parcourir: true,
    aide: t("besoin.ministere_aide"),
    source: { chemin: "/entites?actif=1", option: optionReference },
  },
  { nom: "montant", etiquette: t("besoin.montant", { devise }), genre: "montant", obligatoire: true },
  { nom: "annee_debut", etiquette: t("besoin.annee_debut"), genre: "entier", obligatoire: true },
  { nom: "annee_fin", etiquette: t("besoin.annee_fin"), genre: "entier", obligatoire: true },
  { nom: "source", etiquette: t("besoin.source"), genre: "texte", obligatoire: true, maximum: 200 },
  ...(modification ? [{ nom: "actif", etiquette: t("besoin.actif_aide"), genre: "booleen" as const }] : []),
];
