import { useSearch } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { afficherInstant } from "../../shared/dates";
import { Grille } from "../../shared/liste/Grille";
import type { RechercheListe } from "../../shared/liste/recherche";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import type { LigneConnexion } from "./donnees";

const RESULTATS = ["reussie", "refusee"] as const;

/** La durée d'une session, en clair : « 1 h 12 min », « 8 min 30 s », « 45 s ». */
export function duree(secondes: number, t: TFunction): string {
  const heures = Math.floor(secondes / 3600);
  const minutes = Math.floor((secondes % 3600) / 60);
  const restantes = secondes % 60;
  if (heures > 0) return t("connexions.duree_heures", { heures, minutes });
  if (minutes > 0) return t("connexions.duree_minutes", { minutes, secondes: restantes });
  return t("connexions.duree_secondes", { secondes });
}

/** Qui s'est connecté, quand, d'où, combien de temps — et les tentatives refusées. */
export function Connexions() {
  const { t, i18n } = useTranslation();
  const recherche = useSearch({ strict: false }) as RechercheListe;
  const changer = useChangerRecherche();
  return (
    <section className="card">
      <Grille<LigneConnexion>
        legende={t("admin.connexions")}
        chemin="/connexions"
        identifiant={(l) => l.id}
        recherche={recherche}
        onRecherche={changer}
        chercher={t("connexions.chercher")}
        filtres={[{ cle: "resultat", titre: t("connexions.resultat"), options: RESULTATS.map((code) => ({ valeur: code, libelle: t(`connexions.${code}`) })) }]}
        colonnesAuChoix
        vide={t("connexions.vide")}
        colonnes={[
          { cle: "debut", titre: t("connexions.quand"), cellule: (l) => afficherInstant(l.debut, i18n.language) },
          { cle: "qui", titre: t("connexions.qui"), cellule: (l) => l.acteur ?? t("connexions.inconnu") },
          {
            cle: "resultat",
            titre: t("connexions.resultat"),
            cellule: (l) => (l.resultat === "reussie" ? t("connexions.reussie") : `${t("connexions.refusee")} · ${l.motif}`),
          },
          {
            cle: "duree",
            titre: t("connexions.duree"),
            cellule: (l) =>
              l.resultat === "reussie"
                ? `${duree(l.duree_secondes, t)}${l.expiree ? ` (${t("connexions.expiree")})` : ""}`
                : "—",
          },
          { cle: "adresse", titre: t("connexions.adresse"), cellule: (l) => l.adresse_ip ?? "—" },
          { cle: "appareil", titre: t("connexions.appareil"), cellule: (l) => l.agent || "—" },
          { cle: "requetes", titre: t("connexions.requetes"), montant: true, cellule: (l) => l.nb_requetes },
        ]}
      />
    </section>
  );
}
