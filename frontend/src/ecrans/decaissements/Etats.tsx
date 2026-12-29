import { useTranslation } from "react-i18next";

import { formater } from "../../shared/money/montant";
import { Pastille } from "../../shared/ui/Pastille";
import { useDevises } from "../dons/donnees";
import type { Demande, EtatDemande } from "./donnees";

const DEMANDES = { brouillon: "neutre", en_signature: "accent", signe: "attention", paye: "succes", rejete: "alerte", annule: "neutre" } as const;

export function EtatDeLaDemande({ etat }: { etat: EtatDemande }) {
  const { t } = useTranslation();
  return <Pastille variante={DEMANDES[etat]}>{t(`decaissement.etat_${etat}`)}</Pastille>;
}

/** Un montant de la demande au milieu d'une phrase : « 1 250,00 USD ». */
export function useSomme(demande: Pick<Demande, "devise">) {
  const { i18n } = useTranslation();
  const { decimales } = useDevises();
  return (valeur: string) => `${formater(valeur, i18n.language, decimales(demande.devise))}\u00a0${demande.devise}`;
}
