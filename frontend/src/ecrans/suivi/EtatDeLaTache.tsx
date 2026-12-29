import { useTranslation } from "react-i18next";

import { Pastille } from "../../shared/ui/Pastille";
import type { Tache } from "./donnees";

const VARIANTES = { a_faire: "neutre", en_cours: "accent", a_corriger: "attention", faite: "succes", annulee: "neutre" } as const;

/** L'état, et le retard s'il y en a un : toujours en toutes lettres. */
export function EtatDeLaTache({ tache }: { tache: Pick<Tache, "statut" | "en_retard"> }) {
  const { t } = useTranslation();
  return (
    <span className="suivi__etat">
      <Pastille variante={VARIANTES[tache.statut]}>{t(`tache.etat_${tache.statut}`)}</Pastille>
      {tache.en_retard && <Pastille variante="alerte">{t("tache.en_retard")}</Pastille>}
    </span>
  );
}
