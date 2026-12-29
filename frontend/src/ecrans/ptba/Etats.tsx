import { useTranslation } from "react-i18next";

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

/** « T2 » ou « T1 à T3 ». */
export function useTrimestres() {
  const { t } = useTranslation();
  return (debut: number, fin: number) => (debut === fin ? t("activite.trimestre_un", { debut }) : t("activite.trimestre_de_a", { debut, fin }));
}
