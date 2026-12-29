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

/** L'écran PTBA (plan, §10.2) : les plans de tous les projets, groupés par projet, puis celui qu'on ouvre. */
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
  // La grille garde la recherche, les pages et l'adresse ; le rendu remplace le tableau plat par les groupes.
  const colonnes: ColonneGrille<Ptba>[] = [{ cle: "projet", titre: t("ptba.projet"), cellule: (p) => p.projet_code }];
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
          rendu={(plans) => <PlansParProjet plans={plans} />}
        />
      </section>
    </>
  );
}

/**
 * Les plans d'une page, groupés par projet : un projet, un groupe dépliable (fermé par défaut), et
 * dedans ses années et versions, de la plus récente à la plus ancienne. Chaque ligne ouvre la version.
 */
function PlansParProjet({ plans }: { plans: Ptba[] }) {
  const { t } = useTranslation();
  const groupes = new Map<string, Ptba[]>();
  for (const plan of plans) groupes.set(plan.projet_id, [...(groupes.get(plan.projet_id) ?? []), plan]);
  const parProjet = [...groupes.values()].sort((a, b) => (a[0]?.projet_code ?? "").localeCompare(b[0]?.projet_code ?? ""));
  return (
    <div className="plans">
      {parProjet.map((groupe) => {
        const premier = groupe[0]!;
        const versions = [...groupe].sort((a, b) => b.annee - a.annee || b.version - a.version);
        return (
          <details key={premier.projet_id} className="plans__projet">
            <summary className="plans__resume">
              <span className="plans__nom">
                {premier.projet_code} — {premier.projet_intitule}
              </span>{" "}
              <span className="muted">{premier.entite_nom}</span>{" "}
              <span className="muted">{t("ptba.plans_nombre", { count: versions.length })}</span>
            </summary>
            <ul className="plans__liste">
              {versions.map((plan) => (
                <li key={plan.id}>
                  <Link
                    to="/ptba"
                    search={{ projet: plan.projet_id, annee: plan.annee, version: plan.version }}
                    className="detail__lien"
                  >
                    {t("ptba.legende", { annee: plan.annee, version: plan.version })}
                  </Link>
                  <EtatDuPtba etat={plan.statut} />
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </div>
  );
}

