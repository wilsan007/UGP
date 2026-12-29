import { useTranslation } from "react-i18next";

import { Pastille } from "../../shared/ui/Pastille";
import type { StatutDossier } from "./donnees";

const VARIANTES = { en_cours: "accent", en_vigueur: "succes", refuse: "alerte", abandonne: "neutre" } as const;

export function EtatDuDossier({ statut }: { statut: StatutDossier }) {
  const { t } = useTranslation();
  return <Pastille variante={VARIANTES[statut]}>{t(`dossier.etat_${statut}`)}</Pastille>;
}
