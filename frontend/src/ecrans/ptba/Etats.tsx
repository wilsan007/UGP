import { useTranslation } from "react-i18next";

import { decimalesExactes, epurer, formater, lireSaisie } from "../../shared/money/montant";
import { Pastille } from "../../shared/ui/Pastille";
import type { EtatActivite, EtatPtba } from "./donnees";

const PLANS = { brouillon: "neutre", soumis: "accent", approuve: "succes", rejete: "alerte", remplace: "neutre" } as const;
const ACTIVITES = { non_commence: "neutre", en_cours: "accent", termine: "succes", en_retard: "alerte" } as const;

export function EtatDuPtba({ etat }: { etat: EtatPtba }) {
  const { t } = useTranslation();
  return <Pastille variante={PLANS[etat]}>{t(`ptba.etat_${etat}`)}</Pastille>;
}

export function EtatDeLActivite({ etat }: { etat: EtatActivite }) {
  const { t } = useTranslation();
  return <Pastille variante={ACTIVITES[etat]}>{t(`activite.etat_${etat}`)}</Pastille>;
}

/** « 20 forages », et l'inverse : ce qu'on tape rend la quantité et son unité, ou `null` si l'une manque. */
export function useQuantites() {
  const { i18n } = useTranslation();
  const nombre = (valeur: string) => formater(epurer(valeur), i18n.language, decimalesExactes(valeur, 0));
  return {
    nombre,
    ecrire: (quantite: string | null, unite: string | null) => (quantite === null || unite === null ? "" : `${nombre(quantite)} ${unite}`),
    lire: (texte: string): { quantite: string; unite: string } | null => {
      const [, chiffres = "", unite = ""] = /^([\d\s.,]+)(\D.*)$/.exec(texte.trim()) ?? [];
      const quantite = lireSaisie(chiffres, i18n.language);
      return quantite !== null && /^\d+(\.\d{1,2})?$/.test(quantite) && /[1-9]/.test(quantite) && unite.trim() ? { quantite, unite: unite.trim() } : null;
    },
  };
}

/** « T2 » ou « T1 à T3 ». */
export function useTrimestres() {
  const { t } = useTranslation();
  return (debut: number, fin: number) => (debut === fin ? t("activite.trimestre_un", { debut }) : t("activite.trimestre_de_a", { debut, fin }));
}
