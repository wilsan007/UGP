import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { Icon } from "../../shared/ui/icons";
import { useNotifications } from "./donnees";
import "./notifications.css";

/** Dans l'en-tête : le chemin vers les notifications, avec le nombre de non lues écrit. */
export function Cloche() {
  const { t } = useTranslation();
  const { data } = useNotifications();
  const nombre = data?.non_lues ?? 0;
  return (
    <Link
      to="/notifications"
      className="entete__compte cloche"
      aria-label={nombre > 0 ? t("notification.cloche_non_lues", { count: nombre }) : t("notification.titre")}
    >
      <Icon name="bell" />
      {nombre > 0 && (
        <span className="cloche__nombre" aria-hidden="true">
          {nombre > 99 ? "99+" : nombre}
        </span>
      )}
    </Link>
  );
}
