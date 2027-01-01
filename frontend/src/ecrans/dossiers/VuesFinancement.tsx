import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { useLitPortefeuille } from "../portefeuille/donnees";

/** Les vues de l'écran Financements : ce qui se négocie, puis ce qui est acquis. */
export function VuesFinancement() {
  const { t } = useTranslation();
  const centrale = useLitPortefeuille();
  return (
    <nav className="subtabs all" aria-label={t("ecran.dons")}>
      <Link to="/dons/dossiers" activeOptions={{ includeSearch: false }} className="tab" activeProps={{ className: "active" }}>
        {t("dossier.titre")}
      </Link>
      <Link to="/dons" activeOptions={{ exact: true, includeSearch: false }} className="tab" activeProps={{ className: "active" }}>
        {t("don.titre")}
      </Link>
      {centrale && (
        <Link to="/dons/portefeuille" activeOptions={{ includeSearch: false }} className="tab" activeProps={{ className: "active" }}>
          {t("portefeuille.titre")}
        </Link>
      )}
    </nav>
  );
}
