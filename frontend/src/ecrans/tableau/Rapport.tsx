import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { afficherDate } from "../../shared/dates";
import { Bouton } from "../../shared/ui/Bouton";
import { PageEntete } from "../../shared/ui/PageEntete";
import { ChargerTableau } from "./Etat";
import { Synthese } from "./Synthese";
import "./tableau.css";

/** La page d'impression : la date, le périmètre et la date des taux en tête (plan, lot 10). */
export function RapportDeSynthese() {
  const { t, i18n } = useTranslation();
  return (
    <ChargerTableau titre={t("tableau.rapport")}>
      {(tableau) => (
        <div className="tableau__rapport detail__zone">
          <PageEntete
            titre={t("tableau.rapport")}
            intro={t("tableau.rapport_entete", {
              perimetre: tableau.perimetre,
              date: afficherDate(tableau.date, i18n.language),
              taux: tableau.date_taux
                ? t("tableau.taux_du", { date: afficherDate(tableau.date_taux, i18n.language) })
                : t("tableau.aucun_taux"),
            })}
          >
            <div className="actions sans-impression">
              <Bouton onClick={() => window.print()}>{t("tableau.imprimer")}</Bouton>
              <Link to="/tableau-de-bord" className="detail__lien">
                {t("tableau.retour")}
              </Link>
            </div>
          </PageEntete>
          <Synthese tableau={tableau} entier />
        </div>
      )}
    </ChargerTableau>
  );
}
