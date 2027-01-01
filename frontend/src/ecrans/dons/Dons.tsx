import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { afficherDate } from "../../shared/dates";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Grille } from "../../shared/liste/Grille";
import type { ColonneGrille } from "../../shared/liste/Grille";
import type { RechercheListe } from "../../shared/liste/recherche";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import { ImportTableur } from "../../shared/tableur/ImportTableur";
import { Bouton } from "../../shared/ui/Bouton";
import { Montant } from "../../shared/ui/Montant";
import { PageEntete } from "../../shared/ui/PageEntete";
import { VuesFinancement } from "../dossiers/VuesFinancement";
import type { Don } from "./donnees";
import { useDevises, useDroitsDons } from "./donnees";
import { EtatDuDon } from "./EtatDuDon";
import { SaisieDon } from "./SaisieDon";
import "../../shared/gabarits/detail.css";

/** L'écran Dons (plan, §10.2) : la liste, et la saisie d'un nouveau don. */
const STATUTS_DON = ["brouillon", "actif", "suspendu", "clos", "annule"] as const;

export function Dons() {
  const { t, i18n } = useTranslation();
  const naviguer = useNavigate();
  const recherche = useSearch({ strict: false }) as RechercheListe;
  const { centrale, ecrit } = useDroitsDons();
  const { decimales, devises } = useDevises();
  const saisie = useSaisie<true>();
  const [importe, definirImporte] = useState(false);
  const filtres = [
    { cle: "statut", titre: t("don.etat"), options: STATUTS_DON.map((valeur) => ({ valeur, libelle: t(`don.etat.${valeur}`) })) },
    { cle: "devise", titre: t("don.devise"), options: devises.map((d) => ({ valeur: d.code, libelle: d.code })) },
  ];
  const montant = (don: Don, valeur: string) => <Montant valeur={valeur} decimales={decimales(don.devise)} devise={don.devise} />;
  const colonnes: ColonneGrille<Don>[] = [
    {
      cle: "code",
      titre: t("don.code"),
      tri: "croissant",
      cellule: (d) => (
        <Link to="/dons/$id" params={{ id: d.id }} className="detail__lien">
          {d.code}
        </Link>
      ),
    },
    { cle: "donateur", titre: t("don.donateur"), cellule: (d) => d.donateur_nom },
    { cle: "intitule", titre: t("don.intitule"), tri: "croissant", cellule: (d) => d.intitule },
    { cle: "montant", titre: t("don.montant"), montant: true, tri: "decroissant", cellule: (d) => montant(d, d.montant) },
    { cle: "recu", titre: t("don.recu"), montant: true, tri: "decroissant", cellule: (d) => montant(d, d.recu) },
    {
      cle: "alloue",
      titre: centrale ? t("don.reparti") : t("don.reparti_part"),
      montant: true,
      tri: "decroissant",
      cellule: (d) => montant(d, d.alloue),
    },
    {
      cle: "paye",
      titre: centrale ? t("don.depense") : t("don.depense_part"),
      montant: true,
      tri: "decroissant",
      cellule: (d) => montant(d, d.paye),
    },
    { cle: "ugp", titre: t("don.ugp"), cellule: (d) => d.ugp || t("commun.non_renseigne") },
    { cle: "agence", titre: t("don.agence_execution"), cellule: (d) => d.agence_execution || t("commun.non_renseigne") },
    { cle: "debut", titre: t("don.debut"), tri: "croissant", cellule: (d) => afficherDate(d.date_debut, i18n.language) },
    { cle: "fin", titre: t("don.fin"), tri: "croissant", cellule: (d) => afficherDate(d.date_fin_courante, i18n.language) },
    { cle: "statut", titre: t("don.etat"), tri: "croissant", cellule: (d) => <EtatDuDon etat={d.statut} /> },
  ];
  return (
    <>
      <PageEntete titre={t("don.titre")} {...(centrale ? {} : { intro: t("don.intro_ministere") })}>
        <div className="page-tools">
          <Link to="/dons/donateurs" className="bouton bouton--secondaire">
            {t("donateur.titre")}
          </Link>
          {ecrit && (
            <>
              <Bouton variante="secondaire" aria-expanded={importe} onClick={() => definirImporte(true)}>
                {t("import.bouton")}
              </Bouton>
              <Bouton aria-expanded={saisie.ouverte !== null} onClick={() => saisie.ouvrir(true)}>
                {t("don.nouveau")}
              </Bouton>
            </>
          )}
        </div>
      </PageEntete>
      <VuesFinancement />
      {importe && <ImportTableur genre="dons" onFermer={() => definirImporte(false)} />}
      {saisie.ouverte && (
        <SaisieDon onFermer={saisie.fermer} onEnregistre={(don) => void naviguer({ to: "/dons/$id", params: { id: don.id } })} />
      )}
      <section className="card">
        <Grille
          legende={t("don.titre")}
          chemin="/dons"
          exportation="/exports/dons.xlsx"
          colonnes={colonnes}
          identifiant={(d) => d.id}
          recherche={recherche}
          onRecherche={useChangerRecherche()}
          chercher={t("don.chercher")}
          filtres={filtres}
          vide={ecrit ? t("don.vide_gestion") : centrale ? t("don.vide") : t("don.vide_ministere")}
        />
      </section>
    </>
  );
}
