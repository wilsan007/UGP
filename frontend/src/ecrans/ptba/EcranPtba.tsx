import { Link, useSearch } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { ChargerFiche } from "../../shared/gabarits/ChargerFiche";
import { Grille } from "../../shared/liste/Grille";
import type { ColonneGrille } from "../../shared/liste/Grille";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import { PageEntete } from "../../shared/ui/PageEntete";
import type { Projet } from "../projets/donnees";
import { ChoixProjet } from "./ChoixProjet";
import type { Ptba, RecherchePtba } from "./donnees";
import { EtatDuPtba } from "./Etats";
import { PlanAnnuel } from "./PlanAnnuel";
import "./ptba.css";

/** L'écran PTBA (plan, §10.2) : les plans de tous les projets, puis celui qu'on ouvre. */
export function EcranPtba() {
  const { t } = useTranslation();
  const { projet } = useSearch({ strict: false }) as RecherchePtba;
  if (!projet) return <Plans />;
  return (
    <ChargerFiche<Projet> key={projet} chemin={`/projets/${projet}`} liste="/ptba" retour={t("ptba.retour")} titre={t("ptba.fiche")}>
      {(element) => <PlanAnnuel projet={element} />}
    </ChargerFiche>
  );
}

function Plans() {
  const { t } = useTranslation();
  const recherche = useSearch({ strict: false }) as RecherchePtba;
  const changer = useChangerRecherche();
  const colonnes: ColonneGrille<Ptba>[] = [
    {
      cle: "projet",
      titre: t("ptba.projet"),
      cellule: (p) => (
        <Link to="/ptba" search={{ projet: p.projet_id, annee: p.annee, version: p.version }} className="detail__lien detail__lien--long">
          {p.projet_code} — {p.projet_intitule}
        </Link>
      ),
    },
    { cle: "entite", titre: t("projet.entite"), cellule: (p) => p.entite_nom },
    { cle: "annee", titre: t("ptba.annee"), tri: "decroissant", cellule: (p) => p.annee },
    { cle: "version", titre: t("ptba.version"), cellule: (p) => p.version },
    { cle: "etat", titre: t("projet.etat"), cellule: (p) => <EtatDuPtba etat={p.statut} /> },
  ];
  return (
    <>
      <PageEntete titre={t("ecran.ptba")} intro={t("ptba.fiche")} />
      <section className="card ptba__choix" aria-label={t("ptba.choisir")}>
        <ChoixProjet etiquette={t("ptba.choisir")} />
      </section>
      <section className="card">
        <Grille
          legende={t("ecran.ptba")}
          chemin="/ptba"
          colonnes={colonnes}
          identifiant={(p) => p.id}
          recherche={recherche}
          onRecherche={changer}
          chercher={t("ptba.chercher")}
          vide={t("ptba.vide")}
        />
      </section>
    </>
  );
}
