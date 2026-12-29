import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import type { Tableau } from "./donnees";

/** Où en sont les financements qui se négocient. Prêts et dons restent côte à côte, jamais additionnés. */
export function DossiersEnCours({ etapes }: { etapes: Tableau["dossiers"] }) {
  const { t } = useTranslation();
  const occupees = etapes.filter((e) => e.dons + e.prets > 0);
  const titres = [t("dossier.etape"), t("tableau.dossiers_dons"), t("tableau.dossiers_prets")];
  return (
    <section className="card detail__zone tableau__section" aria-labelledby="tableau-dossiers">
      <div className="tableau__entete">
        <div>
          <h2 id="tableau-dossiers" className="detail__titre">
            {t("tableau.dossiers")}
          </h2>
          <p className="muted">{t("tableau.sous_dossiers")}</p>
        </div>
        <Link to="/dons/dossiers" className="detail__lien sans-impression">
          {t("tableau.voir_dossiers")}
        </Link>
      </div>
      {occupees.length === 0 ? (
        <p className="muted">{t("tableau.aucun_dossier")}</p>
      ) : (
        <div className="table-defilante">
          <table className="table stacked">
            <caption className="visually-hidden">{t("tableau.dossiers")}</caption>
            <thead>
              <tr>
                {titres.map((titre, i) => (
                  <th key={titre} scope="col" className={i > 0 ? "num" : undefined}>
                    {titre}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {occupees.map((e) => (
                <tr key={e.etape} data-testid="etape-dossiers">
                  <td data-label={titres[0]}>{t(`dossier.etape_${e.etape}`)}</td>
                  <td data-label={titres[1]} className="num">
                    {e.dons}
                  </td>
                  <td data-label={titres[2]} className="num">
                    {e.prets}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
