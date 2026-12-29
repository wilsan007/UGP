import { useEffect, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { constater, estJoignable, surReseau, verifierReseau } from "../shared/api/client";
import { Icon } from "../shared/ui/icons";

const RELANCE = 10_000;

/** Le bandeau « hors réseau ». Il s'efface seul dès que le serveur répond de nouveau. */
export function EtatReseau() {
  const { t } = useTranslation();
  const joignable = useSyncExternalStore(surReseau, estJoignable);

  useEffect(() => {
    const perdu = () => constater(false);
    const revenu = () => void verifierReseau();
    window.addEventListener("offline", perdu);
    window.addEventListener("online", revenu);
    return () => {
      window.removeEventListener("offline", perdu);
      window.removeEventListener("online", revenu);
    };
  }, []);
  // « En ligne » selon le navigateur ne prouve rien : on interroge le serveur jusqu'à sa réponse.
  useEffect(() => {
    if (joignable) return;
    const minuterie = setInterval(() => void verifierReseau(), RELANCE);
    return () => clearInterval(minuterie);
  }, [joignable]);

  // La zone reste dans la page : un lecteur d'écran n'annonce que ce qui change dans une zone déjà là.
  return (
    <div role="status" className="reseau">
      {!joignable && (
        <p className="callout warn">
          <Icon name="offline" />
          <span>{t("reseau.coupe")}</span>
        </p>
      )}
    </div>
  );
}
