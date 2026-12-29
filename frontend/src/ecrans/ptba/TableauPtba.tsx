import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { formater, lireSaisie } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Montant } from "../../shared/ui/Montant";
import { useDevises } from "../dons/donnees";
import { usePourcent } from "../projets/Etats";
import { Cellule, deplacer } from "./Cellule";
import type { Activite, DetailPtba, Total } from "./donnees";
import { cleDetail } from "./donnees";
import { EtatDeLActivite, useTrimestres } from "./Etats";
import "../../shared/liste/liste.css";

export interface DonDuProjet {
  id: string;
  code: string;
  devise: string;
}

const PLAGES = [1, 2, 3, 4].flatMap((debut) => [1, 2, 3, 4].filter((fin) => fin >= debut).map((fin) => [debut, fin] as const));

/** Le reste, avec l'engagé au survol, au clavier, et toujours écrit sur un téléphone (plan, §10.2). */
function Reste({ nom, reste, engage }: { nom: string; reste: ReactNode; engage: ReactNode }) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <span className="ptba__reste">
      <button type="button" className="ptba__repere" aria-describedby={id}>
        <span className="visually-hidden">{nom}</span> {reste}
      </button>
      <span id={id} role="tooltip" className="ptba__bulle">
        {t("activite.dont_engage")} {engage}
      </span>
    </span>
  );
}

/** Le tableau du plan annuel. En brouillon, ses cellules se modifient sur place. */
export function TableauPtba({
  ptba,
  modifiable,
  dons,
  suivre,
  onErreur,
  onRetirer,
}: {
  ptba: DetailPtba;
  modifiable: boolean;
  dons: DonDuProjet[];
  /** Met un enregistrement à la suite des précédents, et dit où l'on en est. */
  suivre: (envoi: () => Promise<void>) => Promise<void>;
  onErreur: (cellule: string, enErreur: boolean) => void;
  onRetirer: (activite: Activite) => void;
}) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const { decimales } = useDevises();
  const { pourcent } = usePourcent();
  const trimestres = useTrimestres();
  const langue = i18n.language;
  const montant = (valeur: string, devise: string) => <Montant valeur={valeur} decimales={decimales(devise)} devise={devise} />;
  const enTexte = (valeur: string, devise: string) => `${formater(valeur, langue, decimales(devise))} ${devise}`;
  const taux = (valeur: string | null) => (valeur === null ? t("commun.sans_objet") : pourcent(valeur));

  const enregistrer = (activite: Activite, corps: Record<string, unknown>) =>
    suivre(async () => {
      const rendue = await appeler<Partial<Activite>>(`/activites/${activite.id}`, { methode: "PATCH", corps });
      // La valeur rendue s'affiche tout de suite ; les totaux et les écarts arrivent avec la relecture.
      client.setQueryData<DetailPtba>(
        cleDetail(ptba.id),
        (d) => d && { ...d, activites: d.activites.map((a) => (a.id === activite.id ? { ...a, ...rendue } : a)) },
      );
    });

  /** « Modifiée. Avant : budget 400,00 USD ; trimestre T1 à T4 ». */
  const ecart = (a: Activite): string | null => {
    if (a.changement === "ajoutee") return t("activite.ajoutee");
    if (a.changement !== "modifiee") return null;
    const { intitule, responsable, don_id, don_code, trimestre_debut, trimestre_fin, budget, devise } = a.avant ?? {};
    const parties = [
      intitule !== undefined && t("activite.avant_intitule", { valeur: intitule }),
      responsable !== undefined && t("activite.avant_responsable", { valeur: responsable }),
      don_id !== undefined && t("activite.avant_don", { valeur: don_code }),
      (trimestre_debut !== undefined || trimestre_fin !== undefined) &&
        t("activite.avant_trimestre", { valeur: trimestres(trimestre_debut ?? a.trimestre_debut, trimestre_fin ?? a.trimestre_fin) }),
      budget !== undefined && t("activite.avant_budget", { valeur: enTexte(budget, devise ?? a.devise) }),
    ].filter((p) => p !== false);
    return t("activite.modifiee", { liste: parties.join(" ; ") });
  };

  const colonnes = {
    numero: t("activite.numero"),
    intitule: t("activite.intitule"),
    responsable: t("projet.responsable"),
    don: t("financement.don"),
    trimestre: t("activite.trimestre"),
    budget: t("activite.budget"),
    paye: t("activite.decaisse"),
    reste: t("activite.reste"),
    depense: t("activite.taux_depense"),
    realise: t("activite.taux_realise"),
    etat: t("projet.etat"),
  };
  const montants = new Set(["budget", "paye", "reste", "depense", "realise"]);

  const rang = (a: Activite, ligne: number) => {
    const cellule = (colonne: number, cle: "intitule" | "responsable" | "don" | "trimestre" | "budget") => ({
      nom: t("activite.cellule", { colonne: colonnes[cle], numero: a.numero }),
      place: { ligne, colonne },
      onErreur: (enErreur: boolean) => onErreur(`${a.id}/${cle}`, enErreur),
    });
    const texte = ecart(a);
    const options = dons.some((d) => d.id === a.don_id) ? dons : [...dons, { id: a.don_id, code: a.don_code, devise: a.devise }];
    return (
      <tr key={a.id} data-testid="activite">
        <td data-label={colonnes.numero}>{a.numero}</td>
        <td data-label={colonnes.intitule} className="ptba__intitule">
          {modifiable ? (
            <Cellule {...cellule(0, "intitule")} valeur={a.intitule} maximum={300} onEnregistrer={(intitule) => enregistrer(a, { intitule })} />
          ) : (
            a.intitule
          )}
          {texte && <p className="ptba__ecart">{texte}</p>}
        </td>
        <td data-label={colonnes.responsable} className="ptba__responsable">
          {modifiable ? (
            <Cellule {...cellule(1, "responsable")} valeur={a.responsable} maximum={200} onEnregistrer={(responsable) => enregistrer(a, { responsable })} />
          ) : (
            a.responsable
          )}
        </td>
        <td data-label={colonnes.don}>
          {modifiable ? (
            <Cellule
              {...cellule(2, "don")}
              genre="choix"
              valeur={a.don_id}
              choix={options.map((d) => ({ valeur: d.id, libelle: d.code }))}
              onEnregistrer={(don_id) => enregistrer(a, { don_id })}
            />
          ) : (
            <Link to="/dons/$id" params={{ id: a.don_id }} className="detail__lien" title={a.don_intitule}>
              {a.don_code}
            </Link>
          )}
        </td>
        <td data-label={colonnes.trimestre} className="ptba__trimestre">
          {modifiable ? (
            <Cellule
              {...cellule(3, "trimestre")}
              genre="choix"
              valeur={`${a.trimestre_debut}-${a.trimestre_fin}`}
              choix={PLAGES.map(([debut, fin]) => ({ valeur: `${debut}-${fin}`, libelle: trimestres(debut, fin) }))}
              onEnregistrer={(plage) => {
                const [debut, fin] = plage.split("-").map(Number);
                return enregistrer(a, { trimestre_debut: debut, trimestre_fin: fin });
              }}
            />
          ) : (
            trimestres(a.trimestre_debut, a.trimestre_fin)
          )}
        </td>
        <td data-label={colonnes.budget} className="num">
          {modifiable ? (
            <Cellule
              {...cellule(4, "budget")}
              genre="montant"
              valeur={formater(a.budget, langue, decimales(a.devise))}
              suffixe={a.devise}
              verifier={(saisi) => (lireSaisie(saisi, langue) === null ? t("saisie.montant_invalide") : null)}
              onEnregistrer={(saisi) => enregistrer(a, { budget: lireSaisie(saisi, langue) })}
            />
          ) : (
            montant(a.budget, a.devise)
          )}
        </td>
        <td data-label={colonnes.paye} className="num">
          {montant(a.paye, a.devise)}
        </td>
        <td data-label={colonnes.reste} className="num">
          <Reste
            nom={t("activite.reste_de", { element: a.intitule })}
            reste={montant(a.reste, a.devise)}
            engage={montant(a.engage, a.devise)}
          />
        </td>
        <td data-label={colonnes.depense} className="num">
          {taux(a.taux_depense)}
        </td>
        <td data-label={colonnes.realise} className="num">
          {pourcent(a.realise)}
        </td>
        <td data-label={colonnes.etat}>
          <EtatDeLActivite etat={a.etat} />
          {modifiable && (
            <Bouton variante="discret" aria-label={t("activite.retirer_nom", { intitule: a.intitule })} onClick={() => onRetirer(a)}>
              {t("activite.retirer")}
            </Bouton>
          )}
        </td>
      </tr>
    );
  };

  const total = (ligne: Total, nom: string) => (
    <tr key={nom} data-testid="total">
      <th scope="row" colSpan={5}>
        {nom}
      </th>
      <td data-label={colonnes.budget} className="num">
        {montant(ligne.budget, ligne.devise)}
      </td>
      <td data-label={colonnes.paye} className="num">
        {montant(ligne.paye, ligne.devise)}
      </td>
      <td data-label={colonnes.reste} className="num">
        <Reste
          nom={t("activite.reste_de", { element: nom })}
          reste={montant(ligne.reste, ligne.devise)}
          engage={montant(ligne.engage, ligne.devise)}
        />
      </td>
      <td data-label={colonnes.depense} className="num">
        {taux(ligne.taux_execution)}
      </td>
      <td data-label={colonnes.realise} className="num">
        {taux(ligne.realise)}
      </td>
      <td />
    </tr>
  );

  return (
    <div className="table-defilante">
      <table className="table stacked ptba__table">
        <caption className="visually-hidden">{t("ptba.legende", { annee: ptba.annee, version: ptba.version })}</caption>
        <thead>
          <tr>
            {Object.entries(colonnes).map(([cle, titre]) => (
              <th key={cle} scope="col" className={montants.has(cle) ? "num" : undefined}>
                {titre}
              </th>
            ))}
          </tr>
        </thead>
        <tbody onKeyDown={modifiable ? deplacer : undefined}>
          {ptba.activites.map(rang)}
        </tbody>
        <tfoot>
          {ptba.totaux.map((x) => total(x, t("activite.total", { devise: x.devise })))}
          {ptba.total_reference && total(ptba.total_reference, t("activite.total_converti", { devise: ptba.total_reference.devise }))}
        </tfoot>
      </table>
    </div>
  );
}
