import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Montant } from "../../shared/ui/Montant";
import { Pastille } from "../../shared/ui/Pastille";
import { useDevises } from "../dons/donnees";
import { usePourcent } from "../projets/Etats";
import type { LigneProjet, MontantsProjet, Tableau } from "./donnees";

export const estFerme = (projet: Pick<LigneProjet, "statut">) => projet.statut === "clos" || projet.statut === "annule";

export function useMontant() {
  const { decimales } = useDevises();
  return (valeur: string, devise: string) => <Montant valeur={valeur} decimales={decimales(devise)} devise={devise} />;
}

/** Les montants d'un projet, une ligne par devise : on ne les additionne jamais. */
export function Sommes({ montants, champ, vide }: { montants: MontantsProjet[]; champ: Exclude<keyof MontantsProjet, "devise">; vide: string }) {
  const montant = useMontant();
  if (montants.length === 0) return vide;
  return montants.map((m) => (
    <span key={m.devise} className="tableau__somme">
      {montant(m[champ], m.devise)}
    </span>
  ));
}

/** Le chemin direct vers les pièces : celles du projet et de ses financements, selon les droits du compte. */
export function DocumentsDuProjet({ projet }: { projet: LigneProjet }) {
  const { t } = useTranslation();
  return (
    <Link
      to="/projets/$id"
      params={{ id: projet.id }}
      search={{ vue: "documents" }}
      className="detail__lien tableau__documents sans-impression"
      aria-label={t("tableau.documents_de", { code: projet.code, nombre: projet.documents })}
    >
      {t("tableau.documents", { nombre: projet.documents })}
    </Link>
  );
}

type ChampBilan = "mobilise" | "recu" | "decaisse" | "realloue" | "reste";
type Argent = { devise: string } & Partial<Record<ChampBilan, string>>;

/** Les chiffres d'un temps, devise par devise, puis leur total converti quand tous les taux existent. */
export function Bilan({ champs, argent }: { champs: readonly ChampBilan[]; argent: { chiffres: Argent[]; total_converti: Argent | null } }) {
  const { t } = useTranslation();
  const montant = useMontant();
  const { chiffres, total_converti: total } = argent;
  if (chiffres.length === 0) return null;
  const aConvertir = total === null || chiffres.some((c) => c.devise !== total.devise);
  return (
    <dl className="card tableau__bilan" data-testid="bilan">
      {champs.map((champ) => (
        <div key={champ}>
          <dt>{t(`tableau.${champ}`)}</dt>
          {chiffres.map((c) => (
            <dd key={c.devise} className="tableau__bilan-montant">
              {montant(c[champ] ?? "0", c.devise)}
            </dd>
          ))}
          {aConvertir && (
            <dd className="muted">{total ? <>{t("tableau.soit")} {montant(total[champ] ?? "0", total.devise)}</> : t("projet.taux_manquant")}</dd>
          )}
          <dd className="muted">{t(`tableau.aide_${champ}`)}</dd>
        </div>
      ))}
    </dl>
  );
}

interface Colonne<T> {
  titre: string;
  num?: boolean;
  cellule: (ligne: T) => ReactNode;
}

/** Une section et son tableau : une ligne par carte sur un téléphone, comme les autres sections de l'écran. */
function Section<T>({ id, titre, sous, vide, lignes, cle, colonnes }: { id: string; titre: string; sous: string; vide: string; lignes: T[]; cle: (ligne: T) => string; colonnes: Colonne<T>[] }) {
  return (
    <section className="card detail__zone tableau__section" aria-labelledby={`tableau-${id}`}>
      <div className="tableau__entete">
        <div>
          <h2 id={`tableau-${id}`} className="detail__titre">
            {titre}
          </h2>
          <p className="muted">{sous}</p>
        </div>
      </div>
      {lignes.length === 0 ? (
        <p className="muted">{vide}</p>
      ) : (
        <div className="table-defilante">
          <table className="table stacked">
            <caption className="visually-hidden">{titre}</caption>
            <thead>
              <tr>
                {colonnes.map((c) => (
                  <th key={c.titre} scope="col" className={c.num ? "num" : undefined}>
                    {c.titre}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lignes.map((ligne) => (
                <tr key={cle(ligne)} data-testid={id}>
                  {colonnes.map((c) => (
                    <td key={c.titre} data-label={c.titre} className={c.num ? "num" : undefined}>
                      {c.cellule(ligne)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Ce qui est demandé et pas encore financé : par domaine, par ministère, puis requête par requête. */
export function AVenir({ tableau }: { tableau: Tableau }) {
  const { t } = useTranslation();
  const montant = useMontant();
  const { pourcent } = usePourcent();
  const { domaines, ministeres, besoins, requetes } = tableau.a_venir;
  const reference = tableau.devise_reference;
  const ouTaux = (valeur: string | null) => (valeur === null ? t("projet.taux_manquant") : montant(valeur, reference));
  const compte = ({ nombre, montant: somme }: { nombre: number; montant: string | null }) =>
    nombre === 0 ? (
      t("commun.sans_objet")
    ) : (
      <>
        <span className="muted">{t("tableau.nombre_montant", { nombre })}</span> {ouTaux(somme)}
      </>
    );
  return (
    <>
      {domaines.length > 0 && (
        <Section
          id="couverture"
          titre={t("tableau.couverture")}
          sous={t("tableau.sous_couverture")}
          vide=""
          lignes={domaines}
          cle={(d) => d.id}
          colonnes={[
            {
              titre: t("tableau.domaine"),
              cellule: (d) => (
                <Link to="/besoins/$id" params={{ id: d.id }} className="detail__lien detail__lien--long">
                  {d.nom}
                </Link>
              ),
            },
            { titre: t("tableau.besoin"), num: true, cellule: (d) => montant(d.besoin, reference) },
            { titre: t("tableau.mobilise"), num: true, cellule: (d) => ouTaux(d.mobilise) },
            { titre: t("tableau.reste_a_mobiliser"), num: true, cellule: (d) => ouTaux(d.reste) },
            { titre: t("tableau.couvert"), num: true, cellule: (d) => (d.taux_couverture === null ? t("commun.sans_objet") : pourcent(d.taux_couverture)) },
          ]}
        />
      )}
      <Section
        id="ministeres"
        titre={t("tableau.par_ministere_a_venir")}
        sous={t("tableau.sous_ministere_a_venir")}
        vide={t("tableau.aucune_demande")}
        lignes={ministeres}
        cle={(m) => m.id ?? "national"}
        colonnes={[
          { titre: t("besoin.ministere"), cellule: (m) => m.nom ?? t("besoin.national") },
          { titre: t("tableau.besoins_exprimes"), num: true, cellule: (m) => compte(m.besoins) },
          { titre: t("tableau.requetes_dons"), num: true, cellule: (m) => compte(m.dons) },
          { titre: t("tableau.requetes_prets"), num: true, cellule: (m) => compte(m.prets) },
        ]}
      />
      <Section
        id="requetes"
        titre={t("tableau.requetes")}
        sous={t("tableau.sous_requetes")}
        vide={t("tableau.aucune_requete")}
        lignes={requetes}
        cle={(r) => r.id}
        colonnes={[
          {
            titre: t("tableau.requete"),
            cellule: (r) => (
              <>
                <Link to="/dons/dossiers/$id" params={{ id: r.id }} className="detail__lien detail__lien--long">
                  {r.code} — {r.intitule}
                </Link>
                <Link
                  to="/dons/dossiers/$id"
                  params={{ id: r.id }}
                  search={{ vue: "documents" }}
                  className="detail__lien tableau__documents sans-impression"
                  aria-label={t("tableau.documents_de", { code: r.code, nombre: r.documents })}
                >
                  {t("tableau.documents", { nombre: r.documents })}
                </Link>
              </>
            ),
          },
          { titre: t("besoin.ministere"), cellule: (r) => r.entite },
          { titre: t("dossier.bailleur"), cellule: (r) => r.donateur },
          { titre: t("dossier.nature"), cellule: (r) => t(`dossier.nature_${r.nature}`) },
          { titre: t("dossier.etape"), cellule: (r) => t(`dossier.etape_${r.etape}`) },
          { titre: t("dossier.montant_demande"), num: true, cellule: (r) => montant(r.montant, r.devise) },
        ]}
      />
      <Section
        id="besoins"
        titre={t("tableau.besoins")}
        sous={t("tableau.sous_besoins")}
        vide={t("tableau.aucun_besoin")}
        lignes={besoins}
        cle={(b) => b.id}
        colonnes={[
          { titre: t("besoin.intitule"), cellule: (b) => b.intitule },
          { titre: t("besoin.ministere"), cellule: (b) => b.entite ?? t("besoin.national") },
          { titre: t("tableau.domaine"), cellule: (b) => b.domaine },
          { titre: t("besoin.periode"), cellule: (b) => `${b.annee_debut}–${b.annee_fin}` },
          { titre: t("tableau.besoin"), num: true, cellule: (b) => montant(b.montant, reference) },
        ]}
      />
    </>
  );
}

/** Les projets finis : ce qu'ils ont obtenu, dépensé, puis rendu pour d'autres projets. */
export function Clos({ tableau }: { tableau: Tableau }) {
  const { t } = useTranslation();
  const colonne = (champ: Exclude<keyof MontantsProjet, "devise">): Colonne<LigneProjet> => ({
    titre: t(`tableau.${champ}`),
    num: true,
    cellule: (p) => <Sommes montants={p.montants} champ={champ} vide={t("commun.sans_objet")} />,
  });
  return (
    <>
      <Bilan champs={["mobilise", "decaisse", "realloue", "reste"]} argent={tableau.clos} />
      <Section
        id="clos-projets"
        titre={t("tableau.projets_clos")}
        sous={t("tableau.sous_projets_clos")}
        vide={t("tableau.aucun_projet_clos")}
        lignes={tableau.projets.filter(estFerme)}
        cle={(p) => p.id}
        colonnes={[
          {
            titre: t("ptba.projet"),
            cellule: (p) => (
              <>
                <Link to="/projets/$id" params={{ id: p.id }} className="detail__lien detail__lien--long">
                  {p.code} — {p.intitule}
                </Link>
                <DocumentsDuProjet projet={p} />
              </>
            ),
          },
          { titre: t("projet.entite"), cellule: (p) => p.entite },
          { titre: t("projet.etat"), cellule: (p) => <Pastille>{t(`projet.etat.${p.statut}`)}</Pastille> },
          colonne("mobilise"),
          colonne("decaisse"),
          colonne("realloue"),
          colonne("reste"),
        ]}
      />
    </>
  );
}
