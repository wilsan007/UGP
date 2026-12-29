import { useTranslation } from "react-i18next";

/** La place d'un contenu qui arrive : la page ne saute pas quand il est là. */
export function Squelette({ lignes = 4 }: { lignes?: number }) {
  const { t } = useTranslation();
  return (
    <div className="skeleton" role="status" aria-label={t("commun.chargement")}>
      {Array.from({ length: lignes }, (_, i) => (
        <span key={i} />
      ))}
    </div>
  );
}
