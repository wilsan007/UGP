import type { ErrorComponentProps } from "@tanstack/react-router";
import { Link, useRouter } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../shared/api/erreurs";
import { Bouton } from "../shared/ui/Bouton";
import { Chargement } from "../shared/ui/Chargement";
import { Message } from "../shared/ui/Message";
import { PageEntete } from "../shared/ui/PageEntete";

/** Une page qui se prépare : le même signal partout. */
export function PageEnAttente() {
  return (
    <div className="page__attente">
      <Chargement />
    </div>
  );
}

/** Une page qui a échoué : un message lisible, jamais la trace technique. */
export function PageErreur({ error, reset }: ErrorComponentProps) {
  const { t } = useTranslation();
  const routeur = useRouter();
  const motif = messageErreur(error, t);
  return (
    <>
      <PageEntete titre={t("page.erreur_titre")} />
      {/* Le motif quand on le connaît ; sinon l'avis général. Jamais les deux, qui se répètent. */}
      <Message variante="danger">{motif === t("erreur.inconnue") ? t("page.erreur") : motif}</Message>
      <div className="actions">
        <Bouton
          onClick={() => {
            // Rejouer les gardes et les chargements, pas seulement redessiner la page en échec.
            reset();
            void routeur.invalidate();
          }}
        >
          {t("commun.reessayer")}
        </Bouton>
        <Link to="/">{t("page.retour_accueil")}</Link>
      </div>
    </>
  );
}

export function PageIntrouvable() {
  const { t } = useTranslation();
  return (
    <>
      <PageEntete titre={t("page.introuvable_titre")} intro={t("page.introuvable")} />
      <p>
        <Link to="/">{t("page.retour_accueil")}</Link>
      </p>
    </>
  );
}
