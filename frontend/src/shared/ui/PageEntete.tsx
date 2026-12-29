import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Le titre d'un écran : celui de la page, et celui de l'onglet du navigateur. */
export function PageEntete({ titre, intro, children }: { titre: string; intro?: string; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="page-head">
      <title>{t("app.titre_onglet", { titre })}</title>
      <div>
        <h1>{titre}</h1>
        {intro && <p className="muted">{intro}</p>}
      </div>
      {children}
    </div>
  );
}
