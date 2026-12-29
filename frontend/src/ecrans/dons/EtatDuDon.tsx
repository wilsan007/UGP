import { useTranslation } from "react-i18next";

import { Pastille } from "../../shared/ui/Pastille";
import type { EtatDon } from "./donnees";

const VARIANTES = { brouillon: "neutre", actif: "succes", suspendu: "attention", clos: "neutre", annule: "neutre" } as const;

export function EtatDuDon({ etat }: { etat: EtatDon }) {
  const { t } = useTranslation();
  return <Pastille variante={VARIANTES[etat]}>{t(`don.etat.${etat}`)}</Pastille>;
}
