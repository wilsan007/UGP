import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { Bouton } from "../../shared/ui/Bouton";
import { Icon } from "../../shared/ui/icons";
import { PageEntete } from "../../shared/ui/PageEntete";
import { AFaire } from "./AFaire";
import { useTableau } from "./donnees";
import { ChargerTableau } from "./Etat";
import { Synthese } from "./Synthese";
import "./tableau.css";

/** L'accueil : ce qui attend la personne, puis les chiffres de son périmètre (plan, §10.2). */
export function TableauDeBord() {
  const { t } = useTranslation();
  const { refetch } = useTableau();
  return (
    <ChargerTableau titre={t("ecran.tableau")}>
      {(tableau) => (
        <>
          <PageEntete titre={t("ecran.tableau")} surtitre={t("tableau.surtitre")} intro={tableau.perimetre}>
            <div className="page-head__actions">
              <Bouton variante="secondaire" onClick={() => void refetch()}>
                <Icon name="actualiser" size={18} />
                {t("tableau.actualiser")}
              </Bouton>
              <Link to="/tableau-de-bord/rapport" className="detail__lien">
                {t("tableau.rapport")}
              </Link>
            </div>
          </PageEntete>
          <AFaire tableau={tableau} />
          {tableau.chiffres.length === 0 && tableau.projets.length === 0 ? (
            <section className="card empty">
              <p>{t("tableau.vide")}</p>
              <Link to="/dons" className="detail__lien">
                {t("tableau.voir_dons")}
              </Link>
            </section>
          ) : (
            <Synthese tableau={tableau} />
          )}
        </>
      )}
    </ChargerTableau>
  );
}
