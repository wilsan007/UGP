import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { afficherDate } from "../../shared/dates";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import "../../shared/gabarits/detail.css";
import { Grille } from "../../shared/liste/Grille";
import type { ColonneGrille } from "../../shared/liste/Grille";
import type { RechercheListe } from "../../shared/liste/recherche";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import { useVue } from "../../shared/liste/vue";
import { ImportTableur } from "../../shared/tableur/ImportTableur";
import { Bouton } from "../../shared/ui/Bouton";
import { Onglets } from "../../shared/ui/Onglets";
import { PageEntete } from "../../shared/ui/PageEntete";
import type { Projet } from "./donnees";
import { useDroitsProjets } from "./donnees";
import { EtatDuProjet, FeuDuProjet, usePourcent } from "./Etats";
import { Frise } from "./Frise";
import { Kanban } from "./Kanban";
import { ListeMisesAJour } from "./ListeMisesAJour";
import { useDroitsTaches } from "../suivi/donnees";
import { SuiviTaches } from "../suivi/SuiviTaches";
import { SaisieProjet } from "./SaisieProjet";
import "./projets.css";

const VUES = ["liste", "kanban", "frise", "suivi", "mises_a_jour"] as const;
const ETAPES = ["identification", "financement", "passation", "execution", "reception", "cloture"] as const;
const STATUTS_PROJET = ["actif", "suspendu", "clos", "annule"] as const;

/** L'écran Projets (plan, §10.2) : la liste avec le feu, la frise des dates, ou les mises à jour trimestrielles. */
export function Projets() {
  const { t, i18n } = useTranslation();
  const naviguer = useNavigate();
  const recherche = useSearch({ strict: false }) as RechercheListe;
  const changer = useChangerRecherche();
  const { centrale, ecrit } = useDroitsProjets();
  const { cree } = useDroitsTaches();
  const { pourcent, depense } = usePourcent();
  const [vue, choisirVue] = useVue(VUES, "liste");
  const saisie = useSaisie<true>();
  const [importe, definirImporte] = useState(false);
  const colonnes: ColonneGrille<Projet>[] = [
    {
      cle: "code",
      titre: t("projet.code"),
      tri: "croissant",
      cellule: (p) => (
        <Link to="/projets/$id" params={{ id: p.id }} className="detail__lien">
          {p.code}
        </Link>
      ),
    },
    { cle: "intitule", titre: t("projet.intitule"), tri: "croissant", cellule: (p) => p.intitule },
    { cle: "entite", titre: t("projet.entite"), cellule: (p) => p.entite_nom },
    { cle: "etape", titre: t("projet.etape"), cellule: (p) => t(`projet.etape_${p.etape}`) },
    { cle: "feu", titre: t("projet.feu"), cellule: (p) => <FeuDuProjet projet={p} /> },
    { cle: "avancement", titre: t("projet.avancement"), montant: true, tri: "decroissant", cellule: (p) => pourcent(p.taux_physique) },
    { cle: "depense", titre: t("projet.depense"), montant: true, tri: "decroissant", cellule: depense },
    { cle: "fin", titre: t("projet.fin"), tri: "croissant", cellule: (p) => afficherDate(p.date_fin, i18n.language) },
    { cle: "statut", titre: t("projet.etat"), tri: "croissant", cellule: (p) => <EtatDuProjet etat={p.statut} /> },
  ];
  return (
    <>
      <PageEntete titre={t("ecran.projets")}>
        {ecrit && (
          <div className="page-tools">
            <Bouton variante="secondaire" aria-expanded={importe} onClick={() => definirImporte(true)}>
              {t("import.bouton")}
            </Bouton>
            <Bouton aria-expanded={saisie.ouverte !== null} onClick={() => saisie.ouvrir(true)}>
              {t("projet.nouveau")}
            </Bouton>
          </div>
        )}
      </PageEntete>
      {importe && <ImportTableur genre="projets" onFermer={() => definirImporte(false)} />}
      {saisie.ouverte && (
        <SaisieProjet
          onFermer={saisie.fermer}
          onEnregistre={(projet) => void naviguer({ to: "/projets/$id", params: { id: projet.id } })}
        />
      )}
      <section className="card">
        <Onglets
          nom={t("projet.presentation")}
          onglets={VUES.map((code) => ({ code, titre: t(`projet.vue_${code}`) }))}
          actif={vue}
          onChange={choisirVue}
        >
          {vue === "mises_a_jour" ? (
            <ListeMisesAJour />
          ) : vue === "suivi" ? (
            <SuiviTaches ecrit={cree} />
          ) : (
            <Grille
              key={vue}
              legende={t("ecran.projets")}
              chemin={vue === "frise" ? "/projets?jalons=1" : "/projets"}
              exportation="/exports/projets.xlsx"
              colonnes={colonnes}
              identifiant={(p) => p.id}
              recherche={recherche}
              onRecherche={changer}
              chercher={t("projet.chercher")}
              colonnesAuChoix
              groupes={[
                { cle: "entite", titre: t("projet.entite"), valeur: (p) => p.entite_nom },
                { cle: "etape", titre: t("projet.etape"), valeur: (p) => t(`projet.etape_${p.etape}`) },
              ]}
              filtres={[
                { cle: "etape", titre: t("projet.etape"), options: ETAPES.map((valeur) => ({ valeur, libelle: t(`projet.etape_${valeur}`) })) },
                { cle: "statut", titre: t("projet.etat"), options: STATUTS_PROJET.map((valeur) => ({ valeur, libelle: t(`projet.etat.${valeur}`) })) },
              ]}
              vide={ecrit ? t("projet.vide_gestion") : centrale ? t("projet.vide") : t("projet.vide_ministere")}
              rendu={
                vue === "frise"
                  ? (projets) => <Frise projets={projets} />
                  : vue === "kanban"
                    ? (projets) => <Kanban projets={projets} />
                    : undefined
              }
            />
          )}
        </Onglets>
      </section>
    </>
  );
}
