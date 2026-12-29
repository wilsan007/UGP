import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { afficherInstant } from "../../shared/dates";
import { retourSur } from "../../shared/session/retour";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { PageEntete } from "../../shared/ui/PageEntete";
import { Pastille } from "../../shared/ui/Pastille";
import { Squelette } from "../../shared/ui/Squelette";
import type { Notification } from "./donnees";
import { useNotifications } from "./donnees";
import "../../shared/gabarits/detail.css";
import "./notifications.css";

/** Mes alertes, la plus récente d'abord. L'ouvrir ou la marquer la compte comme lue. */
export function Notifications() {
  const { t, i18n } = useTranslation();
  const naviguer = useNavigate();
  const { data, error, refetch } = useNotifications();
  const [refus, definirRefus] = useState<string | null>(null);

  const marquer = (n: Notification) => appeler(`/notifications/${n.id}/lue`, { methode: "POST", corps: {} });
  async function lue(n: Notification) {
    definirRefus(null);
    try {
      await marquer(n);
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    }
  }
  function ouvrir(n: Notification) {
    // Aller voir ne doit pas attendre, ni échouer, parce que la marque n'a pas pu s'écrire.
    if (!n.lu_le) void marquer(n).catch(() => undefined);
    void naviguer({ href: retourSur(n.lien) });
  }

  return (
    <>
      <PageEntete titre={t("notification.titre")} {...(data ? { intro: t("notification.non_lues", { nombre: data.non_lues }) } : {})} />
      {refus && <Message variante="danger">{refus}</Message>}
      {error ? (
        <>
          <Message variante="danger">{messageErreur(error, t)}</Message>
          <div>
            <Bouton variante="secondaire" onClick={() => void refetch()}>
              {t("commun.reessayer")}
            </Bouton>
          </div>
        </>
      ) : !data ? (
        <Squelette />
      ) : data.lignes.length === 0 ? (
        <section className="card empty">
          <p role="status">{t("notification.vide")}</p>
        </section>
      ) : (
        <ul className="card notifications">
          {data.lignes.map((n) => (
            <li key={n.id} data-testid="notification" data-lue={n.lu_le !== null}>
              <div className="notifications__texte">
                <span>
                  {!n.lu_le && <Pastille variante="accent">{t("notification.nouvelle")}</Pastille>} {n.message}
                </span>
                <span className="muted">{afficherInstant(n.cree_le, i18n.language)}</span>
              </div>
              <div className="actions">
                {n.lien && (
                  <Bouton variante="secondaire" aria-label={t("notification.ouvrir_de", { message: n.message })} onClick={() => ouvrir(n)}>
                    {t("notification.ouvrir")}
                  </Bouton>
                )}
                {!n.lu_le && (
                  <Bouton variante="discret" aria-label={t("notification.marquer_de", { message: n.message })} onClick={() => void lue(n)}>
                    {t("notification.marquer")}
                  </Bouton>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
