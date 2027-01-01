import { memo, type RefObject, type UIEvent } from "react";
import { useTranslation } from "react-i18next";

import type { ActionFinancement, CaseAction as Cellule } from "../donnees";
import { COLONNE_ACTION, PANEL_H, TETE_H, fondBande } from "./kit";
import { hauteurLigne, type LigneTableau } from "./lignes";

export interface GesteAction {
  onCocher: (dossier: string, action: ActionFinancement, faite: boolean) => void;
  onPreuve: (dossier: string, action: ActionFinancement) => void;
  onRetirer: (action: ActionFinancement) => void;
}

/**
 * Panneau de DROITE : **une colonne par action**, les mêmes lignes que le panneau de gauche, aux mêmes hauteurs
 * (c'est ce qui les tient alignés au pixel). Les colonnes du dossier choisi passent les premières et sont
 * soulignées, comme dans Compta.
 */
export function ColonnesAction({
  lignes,
  colonnes,
  choisie,
  marquees,
  ecrit,
  gestes,
  defilementRef,
  onDefilement,
}: {
  lignes: LigneTableau[];
  colonnes: ActionFinancement[];
  choisie: string | null;
  marquees: ReadonlySet<string>;
  ecrit: boolean;
  gestes: GesteAction;
  defilementRef: RefObject<HTMLDivElement | null>;
  onDefilement: (e: UIEvent<HTMLDivElement>) => void;
}) {
  const { t } = useTranslation();
  if (colonnes.length === 0) {
    return (
      <div
        ref={defilementRef}
        className="tableau__panneau tableau__panneau--vide"
        style={{ blockSize: PANEL_H }}
        onScroll={onDefilement}
        data-panel="actions"
      >
        <div className="tableau__vide">
          <p>{t("dyn.aucune_colonne")}</p>
          <p className="muted">{t("dyn.aucune_colonne_aide")}</p>
        </div>
      </div>
    );
  }
  const large = { width: COLONNE_ACTION, minWidth: COLONNE_ACTION, maxWidth: COLONNE_ACTION };
  return (
    <div
      ref={defilementRef}
      className="tableau__panneau"
      style={{ blockSize: PANEL_H }}
      onScroll={onDefilement}
      data-panel="actions"
    >
      <table className="tableau__table tableau__table--actions">
        <thead className="tableau__entete">
          <tr style={{ height: TETE_H }}>
            {colonnes.map((a) => (
              <th
                key={a.id}
                scope="col"
                data-action-column={a.id}
                className={
                  marquees.has(a.id)
                    ? "tableau__th tableau__th--action tableau__th--chaude"
                    : "tableau__th tableau__th--action"
                }
                style={large}
                title={t("dyn.colonne_aide", { nombre: a.dossiers, poids: a.poids })}
              >
                <span className="tableau__th-titre">{a.intitule}</span>
                {ecrit && (
                  <button
                    type="button"
                    className="tableau__retirer"
                    aria-label={t("dyn.retirer_colonne", { intitule: a.intitule })}
                    onClick={() => gestes.onRetirer(a)}
                  >
                    ×
                  </button>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lignes.map((ligne) => {
            if (ligne.genre === "bande") {
              return (
                <tr key={ligne.cle} style={{ height: hauteurLigne(ligne) }}>
                  <td
                    colSpan={colonnes.length}
                    className="tableau__bande"
                    style={{ backgroundColor: fondBande(ligne.couleur) }}
                  />
                </tr>
              );
            }
            if (ligne.genre === "fantome") {
              return (
                <tr key={ligne.cle} style={{ height: hauteurLigne(ligne) }}>
                  {colonnes.map((a) => (
                    <td key={a.id} className="tableau__case tableau__case--fantome" style={large} />
                  ))}
                </tr>
              );
            }
            const cases = new Map((ligne.dossier.actions ?? []).map((c) => [c.action_id, c]));
            const choisieLigne = choisie === ligne.dossier.id;
            return (
              <tr
                key={ligne.cle}
                className={choisieLigne ? "tableau__ligne tableau__ligne--choisie" : "tableau__ligne"}
                style={{ height: hauteurLigne(ligne) }}
              >
                {colonnes.map((a) => (
                  <td key={a.id} className="tableau__case" style={large}>
                    <CaseAction
                      dossier={ligne.dossier.id}
                      code={ligne.dossier.code}
                      action={a}
                      cellule={cases.get(a.id)}
                      choisie={choisieLigne}
                      ecrit={ecrit}
                      onCocher={gestes.onCocher}
                      onPreuve={gestes.onPreuve}
                    />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * La case d'une colonne d'action, comme dans Compta : la case à cocher (zone de 24 px, case de 18 px, verte une
 * fois faite), le poids dessous, et l'attache de la preuve avec son compteur. Sans preuve, la case est grisée —
 * la base refuserait de toute façon.
 */
const CaseAction = memo(function CaseAction({
  dossier,
  code,
  action,
  cellule,
  choisie,
  ecrit,
  onCocher,
  onPreuve,
}: {
  dossier: string;
  code: string;
  action: ActionFinancement;
  cellule: Cellule | undefined;
  choisie: boolean;
  ecrit: boolean;
  onCocher: (dossier: string, action: ActionFinancement, faite: boolean) => void;
  onPreuve: (dossier: string, action: ActionFinancement) => void;
}) {
  const { t } = useTranslation();
  const faite = cellule?.faite ?? false;
  const preuve = cellule?.preuve_id ?? null;
  const verrou = !faite && !preuve;
  return (
    <span className="case-action">
      <span className="case-action__colonne">
        <button
          type="button"
          role="checkbox"
          aria-checked={faite}
          aria-label={t("dyn.cochage", { action: action.intitule, dossier: code })}
          title={verrou ? t("dyn.preuve_obligatoire") : undefined}
          disabled={!ecrit || verrou}
          className={faite ? "case-action__case case-action__case--faite" : "case-action__case"}
          onClick={(e) => {
            e.stopPropagation();
            onCocher(dossier, action, !faite);
          }}
        >
          {faite && <span aria-hidden="true">✓</span>}
        </button>
        <span className={choisie ? "case-action__poids case-action__poids--chaude" : "case-action__poids"}>
          {t("dyn.pourcent", { valeur: action.poids })}
        </span>
      </span>
      {ecrit && (
        <button
          type="button"
          className={preuve ? "case-action__preuve case-action__preuve--jointe" : "case-action__preuve"}
          aria-label={t("dyn.preuve_pour", { action: action.intitule, dossier: code })}
          title={preuve ? t("dyn.preuve_jointe") : t("dyn.preuve_ajouter")}
          onClick={(e) => {
            e.stopPropagation();
            onPreuve(dossier, action);
          }}
        >
          <span aria-hidden="true">📎</span>
        </button>
      )}
    </span>
  );
});

