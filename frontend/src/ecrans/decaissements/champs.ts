import { useTranslation } from "react-i18next";

import type { ChampSaisie } from "../../shared/formulaire/Formulaire";

/** Ce qu'on paie, à qui, combien et quand : les mêmes champs à la création et à la correction. */
export function useChampsDemande(devise: string): ChampSaisie[] {
  const { t } = useTranslation();
  return [
    { nom: "objet", etiquette: t("decaissement.objet"), genre: "texte", obligatoire: true, maximum: 300 },
    { nom: "beneficiaire", etiquette: t("decaissement.beneficiaire"), genre: "texte", obligatoire: true, maximum: 300 },
    { nom: "montant", etiquette: t("decaissement.montant_en", { devise }), genre: "montant", obligatoire: true },
    { nom: "date_operation", etiquette: t("decaissement.date"), genre: "date", obligatoire: true },
    { nom: "paiement_direct", etiquette: t("decaissement.paiement_direct"), genre: "booleen" },
  ];
}
