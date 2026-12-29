import { useTranslation } from "react-i18next";

import { formater } from "../../shared/money/montant";
import { Montant } from "../../shared/ui/Montant";
import { useDevises } from "../dons/donnees";
import type { Domaine } from "./donnees";

/** Besoin, acquis, à financer, couverture : ce qu'un taux manquant empêche de dire est écrit. */
export function useChiffresDomaine() {
  const { t, i18n } = useTranslation();
  const { reference, decimales } = useDevises();
  const montant = (valeur: string | null) =>
    valeur === null ? t("projet.taux_manquant") : <Montant valeur={valeur} decimales={decimales(reference)} devise={reference} />;
  const couverture = (d: Domaine) =>
    d.taux_couverture !== null
      ? t("projet.pourcent", { nombre: formater(d.taux_couverture, i18n.language, 1) })
      : d.acquis === null
        ? t("projet.taux_manquant")
        : t("besoin.sans_besoin");
  return { montant, couverture };
}
