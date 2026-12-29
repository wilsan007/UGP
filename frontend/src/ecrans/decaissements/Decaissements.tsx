import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { afficherDate } from "../../shared/dates";
import "../../shared/gabarits/detail.css";
import { Grille } from "../../shared/liste/Grille";
import type { ColonneGrille } from "../../shared/liste/Grille";
import type { RechercheListe } from "../../shared/liste/recherche";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import { useVue } from "../../shared/liste/vue";
import { Bouton } from "../../shared/ui/Bouton";
import { Montant } from "../../shared/ui/Montant";
import { Onglets } from "../../shared/ui/Onglets";
import { PageEntete } from "../../shared/ui/PageEntete";
import { useDevises } from "../dons/donnees";
import type { Demande } from "./donnees";
import { sansAccord, useDroitsDemandes } from "./donnees";
import { EtatDeLaDemande } from "./Etats";
import "./decaissements.css";

/** Ce que chaque vue demande au serveur, pour la liste comme pour son classeur Excel. */
const FILTRES = { toutes: "", a_signer: "?a_signer=1", a_deroger: "?a_deroger=1", a_payer: "?statut=signe" } as const;
type Vue = keyof typeof FILTRES;

/** L'écran Décaissements (plan, §10.2) : toutes les demandes, ou celles qui attendent la personne. */
export function Decaissements() {
  const { t, i18n } = useTranslation();
  const naviguer = useNavigate();
  const recherche = useSearch({ strict: false }) as RechercheListe;
  const changer = useChangerRecherche();
  const { decimales } = useDevises();
  const droits = useDroitsDemandes();
  const vues: Vue[] = [
    "toutes",
    ...(droits.signe ? (["a_signer"] as const) : []),
    ...(droits.decide ? (["a_deroger"] as const) : []),
    ...(droits.gestion ? (["a_payer"] as const) : []),
  ];
  const [vue, choisirVue] = useVue<Vue>(vues, "toutes");
  const colonnes: ColonneGrille<Demande>[] = [
    {
      cle: "numero",
      titre: t("decaissement.numero"),
      tri: "croissant",
      cellule: (d) => (
        <Link to="/decaissements/$id" params={{ id: d.id }} className="detail__lien">
          {d.numero}
        </Link>
      ),
    },
    { cle: "objet", titre: t("decaissement.objet"), cellule: (d) => d.objet },
    { cle: "beneficiaire", titre: t("decaissement.beneficiaire"), cellule: (d) => d.beneficiaire },
    { cle: "projet", titre: t("ptba.projet"), cellule: (d) => <span className="decaissement__code">{d.projet_code}</span> },
    ...(droits.centrale ? [{ cle: "entite", titre: t("projet.entite"), cellule: (d: Demande) => d.entite_nom }] : []),
    {
      cle: "montant",
      titre: t("decaissement.montant"),
      montant: true,
      cellule: (d) => <Montant valeur={d.montant} decimales={decimales(d.devise)} devise={d.devise} />,
    },
    { cle: "date", titre: t("decaissement.date"), tri: "croissant", cellule: (d) => afficherDate(d.date_operation, i18n.language) },
    {
      cle: "statut",
      titre: t("projet.etat"),
      cellule: (d) => (
        <span className="decaissement__etat">
          <EtatDeLaDemande etat={d.statut} />
          {d.etape && <span className="muted">{t("decaissement.attend", { etape: d.etape })}</span>}
          {(d.statut === "en_signature" || d.statut === "signe") && sansAccord(d) && <span className="muted">{t(`accord.liste_${d.accord}`)}</span>}
        </span>
      ),
    },
  ];
  const grille = (
    <Grille
      key={vue}
      legende={t(`decaissement.vue_${vue}`)}
      chemin={`/decaissements${FILTRES[vue]}`}
      exportation={`/exports/decaissements.xlsx${FILTRES[vue]}`}
      colonnes={colonnes}
      identifiant={(d) => d.id}
      recherche={recherche}
      onRecherche={changer}
      chercher={t("decaissement.chercher")}
      vide={t(vue === "toutes" && droits.cree && !droits.centrale ? "decaissement.vide_saisie" : `decaissement.vide_${vue}`)}
    />
  );
  return (
    <>
      <PageEntete titre={t("ecran.decaissements")}>
        {droits.cree && (
          <div className="page-tools">
            <Bouton onClick={() => void naviguer({ to: "/decaissements/nouveau" })}>{t("decaissement.nouveau")}</Bouton>
          </div>
        )}
      </PageEntete>
      <section className="card">
        {vues.length > 1 ? (
          <Onglets
            nom={t("decaissement.vues")}
            onglets={vues.map((code) => ({ code, titre: t(`decaissement.vue_${code}`) }))}
            actif={vue}
            onChange={choisirVue}
          >
            {grille}
          </Onglets>
        ) : (
          grille
        )}
      </section>
    </>
  );
}
