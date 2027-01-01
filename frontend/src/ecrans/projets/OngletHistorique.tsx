import { useTranslation } from "react-i18next";

import { Historique } from "../../shared/historique/Historique";
import type { Projet } from "./donnees";

/** Qui a fait quoi sur ce projet, et quand : le journal d'audit relu pour le projet et tout ce qui s'y rattache. */
export function OngletHistorique({ projet }: { projet: Projet }) {
  const { t } = useTranslation();
  return (
    <div className="detail__zone">
      <p className="muted">{t("projet.historique_intro")}</p>
      <Historique chemin={`/projets/${projet.id}/historique`} vide={t("projet.historique_vide")} />
    </div>
  );
}
