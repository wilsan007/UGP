import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

/** Les deux vues de l'écran Financements : ce qui se négocie, puis ce qui est acquis. */
export function VuesFinancement() {
  const { t } = useTranslation();
  return (
    <nav className="subtabs all" aria-label={t("ecran.dons")}>
      <Link to="/dons/dossiers" activeOptions={{ includeSearch: false }} className="tab" activeProps={{ className: "active" }}>
        {t("dossier.titre")}
      </Link>
      <Link to="/dons" activeOptions={{ exact: true, includeSearch: false }} className="tab" activeProps={{ className: "active" }}>
        {t("don.titre")}
      </Link>
    </nav>
  );
}
