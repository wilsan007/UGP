import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { afficherDate } from "../../shared/dates";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Grille } from "../../shared/liste/Grille";
import type { ColonneGrille } from "../../shared/liste/Grille";
import type { RechercheListe } from "../../shared/liste/recherche";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import { Bouton } from "../../shared/ui/Bouton";
import { Pastille } from "../../shared/ui/Pastille";
import { Montant } from "../../shared/ui/Montant";
import { PageEntete } from "../../shared/ui/PageEntete";
import { useDevises, useDroitsDons } from "../dons/donnees";
import type { Dossier } from "./donnees";
import { CHEZ, ETAPES, NATURES, STATUTS } from "./donnees";
import { EtatDuDossier } from "./EtatDuDossier";
import { SaisieDossier } from "./SaisieDossier";
import { TableauDossiers } from "./TableauDossiers";
import { VuesFinancement } from "./VuesFinancement";
import "../../shared/gabarits/detail.css";

/** Les financements qui se négocient, le plus ancien en attente d'abord (plan, §10.2). */
export function Dossiers() {
  const { t, i18n } = useTranslation();
  const naviguer = useNavigate();
  const recherche = useSearch({ strict: false }) as RechercheListe;
  const { centrale, ecrit } = useDroitsDons();
  const { decimales } = useDevises();
  const saisie = useSaisie<true>();
  const filtres = [
    { cle: "nature", titre: t("dossier.nature"), options: NATURES.map((valeur) => ({ valeur, libelle: t(`dossier.nature_${valeur}`) })) },
    { cle: "etape", titre: t("dossier.etape"), options: ETAPES.map((valeur) => ({ valeur, libelle: t(`dossier.etape_${valeur}`) })) },
    { cle: "chez", titre: t("dossier.chez"), options: CHEZ.map((valeur) => ({ valeur, libelle: t(`dossier.chez_${valeur}`) })) },
    { cle: "statut", titre: t("dossier.etat"), options: STATUTS.map((valeur) => ({ valeur, libelle: t(`dossier.etat_${valeur}`) })) },
  ];
  const colonnes: ColonneGrille<Dossier>[] = [
    {
      cle: "intitule",
      titre: t("dossier.intitule"),
      tri: "croissant",
      cellule: (d) => (
        <Link to="/dons/dossiers/$id" params={{ id: d.id }} className="detail__lien detail__lien--long">
          {d.code} — {d.intitule}
        </Link>
      ),
    },
    { cle: "bailleur", titre: t("dossier.bailleur"), cellule: (d) => d.donateur_nom },
    { cle: "nature", titre: t("dossier.nature"), cellule: (d) => t(`dossier.nature_${d.nature}`) },
    {
      cle: "montant",
      titre: t("dossier.montant_demande"),
      montant: true,
      tri: "decroissant",
      cellule: (d) => <Montant valeur={d.montant_demande} decimales={decimales(d.devise)} devise={d.devise} />,
    },
    {
      cle: "etape",
      titre: t("dossier.etape"),
      cellule: (d) => (d.statut === "en_cours" ? t(`dossier.etape_${d.etape}`) : <EtatDuDossier statut={d.statut} />),
    },
    { cle: "chez", titre: t("dossier.chez"), cellule: (d) => (d.statut === "en_cours" ? t(`dossier.chez_${d.chez}`) : t("commun.sans_objet")) },
    {
      cle: "attente",
      titre: t("dossier.attente"),
      tri: "decroissant",
      cellule: (d) => (d.jours === null ? t("commun.sans_objet") : t("dossier.jours", { count: d.jours })),
    },
    {
      cle: "limite",
      titre: t("dossier.limite"),
      tri: "croissant",
      cellule: (d) =>
        d.date_limite === null || d.jours_limite === null ? (
          t("commun.sans_objet")
        ) : (
          <>
            {afficherDate(d.date_limite, i18n.language)}
            {d.jours_limite <= 30 && (
              <Pastille variante={d.jours_limite < 0 ? "alerte" : "attention"}>
                {d.jours_limite < 0 ? t("dossier.depassee") : t("dossier.jours", { count: d.jours_limite })}
              </Pastille>
            )}
          </>
        ),
    },
  ];
  return (
    <>
      <PageEntete titre={t("dossier.titre")} intro={centrale ? t("dossier.intro") : t("dossier.intro_ministere")}>
        {ecrit && (
          <div className="page-tools">
            <Bouton aria-expanded={saisie.ouverte !== null} onClick={() => saisie.ouvrir(true)}>
              {t("dossier.nouveau")}
            </Bouton>
          </div>
        )}
      </PageEntete>
      <VuesFinancement />
      {saisie.ouverte && (
        <SaisieDossier onFermer={saisie.fermer} onEnregistre={(d) => void naviguer({ to: "/dons/dossiers/$id", params: { id: d.id } })} />
      )}
      <section className="card">
        <Grille
          legende={t("dossier.titre")}
          chemin="/dossiers"
          exportation="/exports/dossiers.xlsx"
          colonnes={colonnes}
          identifiant={(d) => d.id}
          recherche={recherche}
          onRecherche={useChangerRecherche()}
          chercher={t("don.chercher")}
          filtres={filtres}
          vide={ecrit ? t("dossier.vide_gestion") : t("dossier.vide")}
          // Le tableau dynamique repris de Compta : colonnes du dossier à gauche, une colonne par action à droite.
          rendu={(lignes) => <TableauDossiers lignes={lignes} ecrit={ecrit} onNouveau={() => saisie.ouvrir(true)} />}
        />
      </section>
    </>
  );
}
