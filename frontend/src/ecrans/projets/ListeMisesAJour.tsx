import { Link, useSearch } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { Grille } from "../../shared/liste/Grille";
import type { RechercheListe } from "../../shared/liste/recherche";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import type { MiseAJourDeProjet } from "./donnees";
import { EtatDeLaMiseAJour, usePourcent } from "./Etats";

/** Les mises à jour de tous les projets : celles qui attendent une décision d'abord. */
export function ListeMisesAJour() {
  const { t } = useTranslation();
  const { pourcent } = usePourcent();
  const recherche = useSearch({ strict: false }) as RechercheListe;
  return (
    <Grille<MiseAJourDeProjet>
      legende={t("projet.vue_mises_a_jour")}
      chemin="/rapports?tri=attente"
      identifiant={(m) => m.id}
      recherche={recherche}
      onRecherche={useChangerRecherche()}
      chercher={t("projet.chercher")}
      vide={t("maj.vide_liste")}
      colonnes={[
        {
          cle: "projet",
          titre: t("ptba.projet"),
          cellule: (m) => (
            <Link
              to="/projets/$id/mise-a-jour"
              params={{ id: m.projet_id }}
              search={{ annee: m.annee, trimestre: m.trimestre }}
              className="detail__lien detail__lien--long"
            >
              {m.projet_code} — {m.projet_intitule}
            </Link>
          ),
        },
        { cle: "entite", titre: t("projet.entite"), cellule: (m) => m.entite_nom },
        { cle: "trimestre", titre: t("maj.trimestre"), cellule: (m) => t("maj.periode", { trimestre: m.trimestre, annee: m.annee }) },
        { cle: "avancement", titre: t("projet.avancement"), montant: true, cellule: (m) => pourcent(m.avancement_global) },
        { cle: "etat", titre: t("projet.etat"), cellule: (m) => <EtatDeLaMiseAJour etat={m.statut} /> },
      ]}
    />
  );
}
