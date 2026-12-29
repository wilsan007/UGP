import { useTranslation } from "react-i18next";

import { PageEntete } from "../../shared/ui/PageEntete";
import { FormulaireMotDePasse } from "../compte/FormulaireMotDePasse";
import { useSuite } from "./suite";

/** Première connexion : remplacer le mot de passe provisoire, que l'administrateur connaît. */
export function MotDePasseInitial() {
  const { t } = useTranslation();
  const suite = useSuite();
  return (
    <div className="etroite">
      <PageEntete titre={t("premiers_pas.mot_de_passe_titre")} intro={t("premiers_pas.mot_de_passe_intro")} />
      <FormulaireMotDePasse onChange={suite} />
    </div>
  );
}
