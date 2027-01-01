import { Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { useVue } from "../../shared/liste/vue";
import { Onglets } from "../../shared/ui/Onglets";
import { PageEntete } from "../../shared/ui/PageEntete";
import { Audit } from "./Audit";
import { Circuit } from "./Circuit";
import { Comptes } from "./Comptes";
import { Connexions } from "./Connexions";
import { useEstAdministrateur } from "./donnees";
import { Entites } from "./Entites";
import "../../shared/gabarits/detail.css";

const VUES = ["comptes", "entites", "circuit", "audit", "connexions", "referentiels"] as const;
/** Ce qui a déjà son écran : on y mène, on ne le refait pas. */
const AILLEURS = [
  { chemin: "/besoins", cle: "admin.domaines" },
  { chemin: "/besoins/taux", cle: "taux.titre" },
  { chemin: "/dons/donateurs", cle: "donateur.titre" },
] as const;

export function Administration() {
  const { t } = useTranslation();
  const administrateur = useEstAdministrateur();
  const [vue] = useVue(VUES, "comptes");
  const naviguer = useNavigate();
  // La recherche et la page d'une liste ne suivent pas d'un onglet à l'autre.
  const choisir = (choisie: (typeof VUES)[number]) => void naviguer({ to: "/administration", search: { vue: choisie }, replace: true, resetScroll: false });
  return (
    <>
      <PageEntete titre={t("ecran.administration")} />
      {administrateur ? (
        <Onglets
          nom={t("ecran.administration")}
          onglets={VUES.map((code) => ({ code, titre: t(`admin.${code}`) }))}
          actif={vue}
          onChange={choisir}
        >
          <div className="detail__zone">
            {vue === "comptes" && <Comptes />}
            {vue === "entites" && <Entites />}
            {vue === "circuit" && <Circuit />}
            {vue === "audit" && <Audit />}
            {vue === "connexions" && <Connexions />}
            {vue === "referentiels" && (
              <ul className="card">
                {AILLEURS.map((a) => (
                  <li key={a.chemin}>
                    <Link to={a.chemin} className="detail__lien">
                      {t(a.cle)}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Onglets>
      ) : (
        <Audit />
      )}
    </>
  );
}
