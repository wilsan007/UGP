import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { usePourcent } from "../projets/Etats";
import type { Tableau } from "./donnees";
import { useMontant } from "./TroisTemps";

type Gravite = "attention" | "alerte" | null;

/** Un point : un chiffre, ce qu'il veut dire, puis les cas les plus pressants, chacun avec son lien. */
function Point({ titre, valeur, gravite, aide, children }: { titre: string; valeur: ReactNode; gravite: Gravite; aide: ReactNode; children?: ReactNode }) {
  return (
    <article className={`card tableau__point${gravite ? ` tableau__point--${gravite}` : ""}`} data-testid="point">
      <h3 className="tableau__nom">{titre}</h3>
      <p className="tableau__point-valeur">{valeur}</p>
      <p className="muted">{aide}</p>
      {children}
    </article>
  );
}

/** Ce qui demande une décision (30/12/2026, KPI_TABLEAU_DE_BORD.md) : six points, dans le périmètre du compte. */
export function Vigilance({ tableau }: { tableau: Tableau }) {
  const { t } = useTranslation();
  const montant = useMontant();
  const { pourcent } = usePourcent();
  const { projets, versements, echeances, dossiers, paiements, resultats } = tableau.vigilance;
  const somme = (valeur: string | null) => (valeur === null ? t("projet.taux_manquant") : montant(valeur, tableau.devise_reference));
  const signales = projets.rouge + projets.orange;
  const atteinte = resultats.total ? String(Math.round((1000 * resultats.atteints) / resultats.total) / 10) : null;
  return (
    <section className="detail__zone" aria-labelledby="tableau-vigilance">
      <h2 id="tableau-vigilance" className="detail__titre">
        {t("vigilance.titre")}
      </h2>
      <div className="tableau__vigilance">
        <Point
          titre={t("vigilance.projets")}
          valeur={signales}
          gravite={projets.rouge ? "alerte" : projets.orange ? "attention" : null}
          aide={signales ? t("vigilance.projets_detail", { rouge: projets.rouge, orange: projets.orange }) : t("vigilance.rien")}
        >
          <ul>
            {projets.lignes.map((p) => (
              <li key={p.id}>
                <Link to="/projets/$id" params={{ id: p.id }} className="detail__lien">
                  {p.code}
                </Link>
                <span className="muted">{p.mot}</span>
              </li>
            ))}
          </ul>
        </Point>
        <Point
          titre={t("vigilance.versements")}
          valeur={versements.nombre}
          gravite={versements.nombre ? "attention" : null}
          aide={versements.nombre ? <>{t("vigilance.versements_detail")} {somme(versements.montant)}</> : t("vigilance.rien")}
        >
          <ul>
            {versements.lignes.map((v, i) => (
              <li key={`${v.don_id}-${i}`}>
                <Link to="/dons/$id" params={{ id: v.don_id }} search={{ vue: "versements" }} className="detail__lien">
                  {v.code}
                </Link>
                {montant(v.montant, v.devise)}
                <span className="muted">{t("vigilance.retard", { count: v.jours })}</span>
              </li>
            ))}
          </ul>
        </Point>
        <Point
          titre={t("vigilance.echeances")}
          valeur={somme(echeances.montant)}
          gravite={echeances.lignes.some((e) => e.jours < 0) ? "alerte" : echeances.nombre ? "attention" : null}
          aide={echeances.nombre ? t("vigilance.echeances_detail", { count: echeances.nombre }) : t("vigilance.rien")}
        >
          <ul>
            {echeances.lignes.map((e) => (
              <li key={e.don_id}>
                <Link to="/dons/$id" params={{ id: e.don_id }} className="detail__lien">
                  {e.code}
                </Link>
                {montant(e.montant, e.devise)}
                <span className="muted">{e.jours < 0 ? t("vigilance.finie", { count: -e.jours }) : t("vigilance.finit", { count: e.jours })}</span>
              </li>
            ))}
          </ul>
        </Point>
        <Point
          titre={t("vigilance.dossiers")}
          valeur={dossiers.nombre}
          gravite={dossiers.lignes.some((d) => (d.jours_limite ?? 0) < 0) ? "alerte" : dossiers.nombre ? "attention" : null}
          aide={dossiers.nombre ? t("vigilance.dossiers_detail") : t("vigilance.rien")}
        >
          <ul>
            {dossiers.lignes.map((d) => (
              <li key={d.id}>
                <Link to="/dons/dossiers/$id" params={{ id: d.id }} className="detail__lien">
                  {d.code}
                </Link>
                <span className="muted">
                  {d.jours_limite === null
                    ? t("vigilance.sans_mouvement", { count: d.jours })
                    : d.jours_limite < 0
                      ? t("vigilance.limite_depassee", { count: -d.jours_limite })
                      : t("vigilance.limite", { count: d.jours_limite })}
                </span>
              </li>
            ))}
          </ul>
        </Point>
        <Point
          titre={t("vigilance.paiements")}
          valeur={paiements.delai_median === null ? t("commun.sans_objet") : t("vigilance.jours", { count: paiements.delai_median })}
          gravite={null}
          aide={
            <>
              {paiements.payes ? t("vigilance.paiements_detail", { count: paiements.payes }) : t("vigilance.aucun_paiement")}{" "}
              {t("vigilance.en_attente", { count: paiements.en_attente })}
            </>
          }
        >
          <ul>
            {paiements.lignes.map((d) => (
              <li key={d.id}>
                <Link to="/decaissements/$id" params={{ id: d.id }} className="detail__lien">
                  {d.numero}
                </Link>
                <span className="muted">{t("vigilance.attend", { count: d.jours })}</span>
              </li>
            ))}
          </ul>
        </Point>
        <Point
          titre={t("vigilance.resultats")}
          valeur={atteinte === null ? t("commun.sans_objet") : pourcent(atteinte)}
          gravite={resultats.sans_mesure ? "attention" : null}
          aide={
            resultats.total
              ? t("vigilance.resultats_detail", { atteints: resultats.atteints, total: resultats.total, sans: resultats.sans_mesure })
              : t("vigilance.aucun_indicateur")
          }
        >
          <ul>
            {resultats.lignes.map((r) => (
              <li key={r.id}>
                <Link to="/projets/$id" params={{ id: r.projet_id }} search={{ vue: "resultats" }} className="detail__lien detail__lien--long">
                  {r.code} — {r.intitule}
                </Link>
              </li>
            ))}
          </ul>
        </Point>
      </div>
    </section>
  );
}
