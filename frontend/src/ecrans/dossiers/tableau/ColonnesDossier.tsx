import { Link } from "@tanstack/react-router";
import { memo, type RefObject, type UIEvent } from "react";
import { useTranslation } from "react-i18next";

import { afficherDate } from "../../../shared/dates";
import { Montant } from "../../../shared/ui/Montant";
import { Pastille } from "../../../shared/ui/Pastille";
import { EtatDuDossier } from "../EtatDuDossier";
import { PANEL_H, TETE_H, encre, fondBande } from "./kit";
import { hauteurLigne, type LigneTableau } from "./lignes";

const COLONNES: { cle: string; min: number }[] = [
  { cle: "dossier", min: 200 },
  { cle: "nature", min: 96 },
  { cle: "montant", min: 120 },
  { cle: "etape", min: 140 },
  { cle: "chez", min: 130 },
  { cle: "attente", min: 100 },
  { cle: "limite", min: 150 },
  { cle: "avancement", min: 110 },
];

/** La première colonne reste visible quand on fait défiler les autres vers la droite (comme dans Compta). */
const COLLANT = "tableau__cellule--collante";

export interface GesteLigne {
  onChoisir: (id: string) => void;
  onReplier: (groupe: string) => void;
  onNouveau: () => void;
}

/** Panneau de GAUCHE : les colonnes du dossier — en-tête à la couleur de la marque, lignes de 64 px. */
export function ColonnesDossier({
  lignes,
  choisie,
  decimales,
  langue,
  gestes,
  defilementRef,
  onDefilement,
}: {
  lignes: LigneTableau[];
  choisie: string | null;
  decimales: (devise: string) => number;
  langue: string;
  gestes: GesteLigne;
  defilementRef: RefObject<HTMLDivElement | null>;
  onDefilement: (e: UIEvent<HTMLDivElement>) => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      ref={defilementRef}
      className="tableau__panneau"
      style={{ blockSize: PANEL_H }}
      onScroll={onDefilement}
      data-panel="dossiers"
    >
      <table className="tableau__table">
        <thead className="tableau__entete">
          <tr style={{ height: TETE_H }}>
            {COLONNES.map((c) => (
              <th
                key={c.cle}
                scope="col"
                className={c.cle === "dossier" ? "tableau__th tableau__th--collant" : "tableau__th"}
                style={{ minWidth: c.min }}
              >
                {t(`dyn.col_${c.cle}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lignes.map((ligne) =>
            ligne.genre === "bande" ? (
              <Bande key={ligne.cle} ligne={ligne} onReplier={gestes.onReplier} nombreColonnes={COLONNES.length} />
            ) : ligne.genre === "fantome" ? (
              <Fantome key={ligne.cle} onNouveau={gestes.onNouveau} nombreColonnes={COLONNES.length} />
            ) : (
              <LigneDossier
                key={ligne.cle}
                ligne={ligne}
                choisie={choisie === ligne.dossier.id}
                decimales={decimales}
                langue={langue}
                onChoisir={gestes.onChoisir}
              />
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

/** La bande d'un groupe : sa couleur à 12 %, un filet de 4 px à gauche, le chevron, le nombre, l'avancement. */
function Bande({
  ligne,
  onReplier,
  nombreColonnes,
}: {
  ligne: Extract<LigneTableau, { genre: "bande" }>;
  onReplier: (groupe: string) => void;
  nombreColonnes: number;
}) {
  const { t } = useTranslation();
  return (
    <tr style={{ height: hauteurLigne(ligne) }} data-groupe={ligne.groupe}>
      <td
        colSpan={nombreColonnes}
        className="tableau__bande"
        style={{ backgroundColor: fondBande(ligne.couleur), boxShadow: `inset 4px 0 0 0 ${ligne.couleur}` }}
      >
        <button
          type="button"
          className="tableau__bande-bouton"
          onClick={() => onReplier(ligne.groupe)}
          aria-expanded={!ligne.replie}
        >
          <span aria-hidden="true">{ligne.replie ? "▸" : "▾"}</span>
          <span className="tableau__bande-nom" style={{ color: encre(ligne.couleur) }}>
            {ligne.nom}
          </span>
          <span className="tableau__bande-nombre">({ligne.nombre})</span>
        </button>
        {ligne.avancement !== null && (
          <span className="tableau__jauge" aria-label={t("dyn.pourcent", { valeur: ligne.avancement })}>
            <span className="tableau__jauge-part" style={{ inlineSize: `${ligne.avancement}%` }} />
            <span className="tableau__jauge-texte">{t("dyn.pourcent", { valeur: ligne.avancement })}</span>
          </span>
        )}
      </td>
    </tr>
  );
}

/** La ligne fantôme qui termine le tableau : « Nouveau dossier » (une seule, comme dans Compta). */
function Fantome({ onNouveau, nombreColonnes }: { onNouveau: () => void; nombreColonnes: number }) {
  const { t } = useTranslation();
  return (
    <tr className="tableau__fantome" style={{ height: 64 }}>
      <td className="tableau__cellule tableau__cellule--collante tableau__cellule--fantome">
        <button type="button" className="tableau__fantome-bouton" onClick={onNouveau}>
          {t("dyn.fantome")}
        </button>
      </td>
      <td colSpan={nombreColonnes - 1} className="tableau__cellule--fantome" />
    </tr>
  );
}

/** Une ligne de dossier : cliquable (elle se choisit). */
const LigneDossier = memo(function LigneDossier({
  ligne,
  choisie,
  decimales,
  langue,
  onChoisir,
}: {
  ligne: Extract<LigneTableau, { genre: "dossier" }>;
  choisie: boolean;
  decimales: (devise: string) => number;
  langue: string;
  onChoisir: (id: string) => void;
}) {
  const { t } = useTranslation();
  const d = ligne.dossier;
  return (
    <tr
      className={choisie ? "tableau__ligne tableau__ligne--choisie" : "tableau__ligne"}
      style={{ height: hauteurLigne(ligne) }}
      aria-selected={choisie}
      data-testid="ligne"
      onClick={() => onChoisir(d.id)}
    >
      <td className={`tableau__cellule ${COLLANT}`} style={{ boxShadow: `inset 3px 0 0 0 ${ligne.couleur}` }}>
        <Link to="/dons/dossiers/$id" params={{ id: d.id }} className="detail__lien detail__lien--long">
          {d.code} — {d.intitule}
        </Link>
      </td>
      <td className="tableau__cellule">{t(`dossier.nature_${d.nature}`)}</td>
      <td className="tableau__cellule tableau__cellule--nombre">
        <Montant valeur={d.montant_demande} decimales={decimales(d.devise)} devise={d.devise} />
      </td>
      <td className="tableau__cellule">
        {d.statut === "en_cours" ? t(`dossier.etape_${d.etape}`) : <EtatDuDossier statut={d.statut} />}
      </td>
      <td className="tableau__cellule">
        {d.statut === "en_cours" ? t(`dossier.chez_${d.chez}`) : t("commun.sans_objet")}
      </td>
      <td className="tableau__cellule">
        {d.jours === null ? t("commun.sans_objet") : t("dossier.jours", { count: d.jours })}
      </td>
      <td className="tableau__cellule">
        {d.date_limite === null || d.jours_limite === null ? (
          t("commun.sans_objet")
        ) : (
          <>
            {afficherDate(d.date_limite, langue)}
            {d.jours_limite <= 30 && (
              <Pastille variante={d.jours_limite < 0 ? "alerte" : "attention"}>
                {d.jours_limite < 0 ? t("dossier.depassee") : t("dossier.jours", { count: d.jours_limite })}
              </Pastille>
            )}
          </>
        )}
      </td>
      <td className="tableau__cellule">
        {d.avancement === null || d.avancement === undefined ? (
          <span className="muted">{t("commun.sans_objet")}</span>
        ) : (
          <span className="tableau__jauge tableau__jauge--ligne">
            <span
              className="tableau__jauge-part"
              style={{ inlineSize: `${d.avancement}%`, backgroundColor: ligne.couleur }}
            />
            <span className="tableau__jauge-texte">{t("dyn.pourcent", { valeur: d.avancement })}</span>
          </span>
        )}
      </td>
    </tr>
  );
});

