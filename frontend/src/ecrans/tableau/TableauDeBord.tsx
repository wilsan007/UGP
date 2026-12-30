import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { Bouton } from "../../shared/ui/Bouton";
import { Icon } from "../../shared/ui/icons";
import { PageEntete } from "../../shared/ui/PageEntete";
import { AFaire } from "./AFaire";
import { useTableau } from "./donnees";
import { ChargerTableau } from "./Etat";
import { usePeriode } from "./periode";
import { Synthese } from "./Synthese";
import "./tableau.css";

/** L'accueil : ce qui attend la personne, puis les chiffres de son périmètre (plan, §10.2). */
export function TableauDeBord() {
  const { t, i18n } = useTranslation();
  const [depuis, choisirDepuis] = usePeriode();
  const { refetch, dataUpdatedAt } = useTableau(depuis);
  const heure = new Date(dataUpdatedAt).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" });
  return (
    <ChargerTableau titre={t("ecran.tableau")} depuis={depuis}>
      {(tableau) => (
        <>
          <div className="tableau__hero">
          <PageEntete titre={t("ecran.tableau")} surtitre={t("tableau.surtitre")} intro={tableau.perimetre}>
            <div className="page-head__actions">
              <span className="muted tableau__heure">{t("tableau.mis_a_jour", { heure })}</span>
              <Bouton variante="secondaire" onClick={() => void refetch()}>
                <Icon name="actualiser" size={18} />
                {t("tableau.actualiser")}
              </Bouton>
              <Link to="/tableau-de-bord/rapport" className="detail__lien">
                {t("tableau.rapport")}
              </Link>
            </div>
          </PageEntete>
          </div>
          <AFaire tableau={tableau} />
          {tableau.chiffres.length === 0 && tableau.projets.length === 0 && tableau.a_venir.besoins.length === 0 && tableau.dossiers.every((e) => e.dons + e.prets === 0) ? (
            <section className="card empty">
              <p>{t("tableau.vide")}</p>
              <Link to="/dons" className="detail__lien">
                {t("tableau.voir_dons")}
              </Link>
            </section>
          ) : (
            <Synthese tableau={tableau} periode={{ depuis, choisir: choisirDepuis }} />
          )}
        </>
      )}
    </ChargerTableau>
  );
}
