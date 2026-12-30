import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { afficherDate } from "../../shared/dates";
import { Bouton } from "../../shared/ui/Bouton";
import { Montant } from "../../shared/ui/Montant";
import { aRole } from "../../shared/session/droits";
import { useMoi } from "../../shared/session/moi";
import { useDevises } from "../dons/donnees";
import type { Demande, Plan, Saisie, Tableau } from "./donnees";

/** Au-delà, un groupe se déplie à la demande. */
const VISIBLES = 5;

/** Ce qui attend CE compte : chaque ligne mène à la page où le faire. */
export function AFaire({ tableau }: { tableau: Tableau }) {
  const { t, i18n } = useTranslation();
  const { decimales } = useDevises();
  const a = tableau.a_faire;
  const vueDEnsemble = aRole(useMoi().data, "administrateur");
  const projets = new Map(tableau.projets.map((p) => [p.id, p]));
  const nomDuProjet = (id: string) => {
    const p = projets.get(id);
    return p ? `${p.code} — ${p.intitule}` : t("tableau.un_projet");
  };

  const limite = (jours: number | null) =>
    jours === null ? [] : [jours < 0 ? t("tableau.limite_depassee") : t("tableau.limite_reste", { jours: t("dossier.jours", { count: jours }) })];

  const demande = (d: Demande & { jours?: number }) => (
    <li key={d.id}>
      <Link to="/decaissements/$id" params={{ id: d.id }} className="detail__lien detail__lien--long">
        {d.numero} — {d.objet}
      </Link>
      <span className="muted">
        <Montant valeur={d.montant} decimales={decimales(d.devise)} devise={d.devise} /> · {afficherDate(d.date_operation, i18n.language)}
        {d.jours !== undefined && ` · ${t("dossier.jours", { count: d.jours })}`}
      </span>
    </li>
  );
  const saisie = (s: Saisie & { statut?: string | null }) => (
    <li key={`${s.projet_id}-${s.annee}-${s.trimestre}`}>
      <Link
        to="/projets/$id/mise-a-jour"
        params={{ id: s.projet_id }}
        search={{ annee: s.annee, trimestre: s.trimestre }}
        className="detail__lien detail__lien--long"
      >
        {nomDuProjet(s.projet_id)}
      </Link>
      <span className="muted">
        {[t("maj.periode", { trimestre: s.trimestre, annee: s.annee }), s.statut ? t(`maj.etat_${s.statut}`) : ""].filter(Boolean).join(" · ")}
      </span>
    </li>
  );
  const plan = (p: Plan) => (
    <li key={p.id}>
      <Link to="/ptba" search={{ projet: p.projet_id, annee: p.annee, version: p.version }} className="detail__lien detail__lien--long">
        {nomDuProjet(p.projet_id)}
      </Link>
      <span className="muted">
        {[t("tableau.plan", { annee: p.annee, version: p.version }), p.statut ? t(`ptba.etat_${p.statut}`) : ""].filter(Boolean).join(" · ")}
      </span>
    </li>
  );

  const groupes: { cle: string; lignes: ReactNode[] }[] = [
    { cle: "signatures", lignes: a.signatures.map(demande) },
    { cle: "derogations", lignes: a.derogations.map(demande) },
    { cle: "avis_a_demander", lignes: a.avis_a_demander.map(demande) },
    { cle: "avis_en_attente", lignes: a.avis_en_attente.map(demande) },
    { cle: "paiements", lignes: a.paiements.map(demande) },
    { cle: "rapports_a_valider", lignes: a.rapports_a_valider.map(saisie) },
    { cle: "ptba_a_approuver", lignes: a.ptba_a_approuver.map(plan) },
    {
      cle: "dossiers",
      lignes: a.dossiers.map((d) => (
        <li key={d.id}>
          <Link to="/dons/dossiers/$id" params={{ id: d.id }} className="detail__lien detail__lien--long">
            {d.code} — {d.intitule}
          </Link>
          <span className="muted">
            {[t(`dossier.etape_${d.etape}`), t(`dossier.chez_${d.chez}`), t("dossier.jours", { count: d.jours }), ...limite(d.jours_limite)].join(" · ")}
          </span>
        </li>
      )),
    },
    { cle: "mises_a_jour", lignes: a.mises_a_jour.map(saisie) },
    { cle: "ptba_a_finir", lignes: a.ptba_a_finir.map(plan) },
    { cle: "demandes_a_finir", lignes: a.demandes_a_finir.map(demande) },
  ].filter((g) => g.lignes.length > 0);

  return (
    <section className="card detail__zone" aria-labelledby="a-faire">
      <div className="tableau__afaire-tete">
        <h2 id="a-faire" className="detail__titre">
          {t("tableau.a_faire")}
        </h2>
        {groupes.length > 0 && (
          <span className="tableau__compte" aria-hidden="true">
            {groupes.reduce((total, g) => total + g.lignes.length, 0)}
          </span>
        )}
      </div>
      {vueDEnsemble && <p className="muted">{t("tableau.vue_d_ensemble")}</p>}
      {groupes.length === 0 ? (
        <p className="muted">{t("tableau.rien_a_faire")}</p>
      ) : (
        <div className="detail__cartes">
          {groupes.map((g) => (
            <Groupe key={g.cle} titre={t(`tableau.faire_${g.cle}`)} lignes={g.lignes} />
          ))}
        </div>
      )}
    </section>
  );
}

function Groupe({ titre, lignes }: { titre: string; lignes: ReactNode[] }) {
  const { t } = useTranslation();
  const [tout, definirTout] = useState(false);
  return (
    <div>
      <h3 className="titre-section">
        {titre} ({lignes.length})
      </h3>
      <ul className="tableau__liste">{tout ? lignes : lignes.slice(0, VISIBLES)}</ul>
      {!tout && lignes.length > VISIBLES && (
        <Bouton variante="discret" onClick={() => definirTout(true)}>
          {t("tableau.tout_afficher", { nombre: lignes.length })}
        </Bouton>
      )}
    </div>
  );
}
