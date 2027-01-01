import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState, type UIEvent } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { useDevises } from "../dons/donnees";
import type { ActionFinancement, Dossier } from "./donnees";
import { useActionsFinancement } from "./donnees";
import { ColonnesAction } from "./tableau/ColonnesAction";
import { ColonnesDossier } from "./tableau/ColonnesDossier";
import { PanneauRedimensionnable } from "./tableau/PanneauRedimensionnable";
import { cleRepli, construireLignes } from "./tableau/lignes";
import "./tableau/tableau.css";

const AUCUNE: ActionFinancement[] = [];

/**
 * Le tableau dynamique du module Financements, **porté tel quel de Compta** : deux panneaux qui défilent ensemble
 * (les colonnes du dossier à gauche, une colonne par action à droite), séparés par une poignée qu'on tire ; **une
 * seule liste de lignes** pour les deux — bandes de groupe, lignes de 64 px, ligne fantôme —, ce qui les garde
 * alignés au pixel. Le gestionnaire ajoute autant de colonnes d'action qu'il veut ; une case ne se coche qu'avec
 * sa preuve (une pièce du dossier) ; l'avancement est la part pondérée des actions faites.
 */
export function TableauDossiers({
  lignes: dossiers,
  ecrit,
  onNouveau,
}: {
  lignes: Dossier[];
  ecrit: boolean;
  onNouveau?: (() => void) | undefined;
}) {
  const { t, i18n } = useTranslation();
  const { decimales } = useDevises();
  const client = useQueryClient();
  const actions = useActionsFinancement().data?.lignes ?? AUCUNE;
  const [choisi, definirChoisi] = useState<string | null>(null);
  const [replies, definirReplies] = useState<ReadonlySet<string>>(new Set());
  const [intitule, definirIntitule] = useState("");
  const [envoi, definirEnvoi] = useState<string | null>(null);
  const [refus, definirRefus] = useState<string | null>(null);
  const [preuve, definirPreuve] = useState<{ dossier: Dossier; action: ActionFinancement } | null>(null);
  const gauche = useRef<HTMLDivElement>(null);
  const droite = useRef<HTMLDivElement>(null);

  const lignes = useMemo(() => construireLignes(dossiers, replies, ecrit), [dossiers, replies, ecrit]);
  const choisie = dossiers.find((d) => d.id === choisi) ?? null;
  const marquees = useMemo(() => new Set((choisie?.actions ?? []).map((c) => c.action_id)), [choisie]);
  // Les colonnes du dossier choisi passent devant, comme celles de la tâche sélectionnée dans Compta.
  const colonnes = useMemo(
    () =>
      marquees.size === 0
        ? actions
        : [...actions.filter((a) => marquees.has(a.id)), ...actions.filter((a) => !marquees.has(a.id))],
    [actions, marquees],
  );

  async function geste(cle: string, chemin: string, methode: "POST" | "PATCH" | "DELETE", corps?: Record<string, unknown>) {
    definirRefus(null);
    definirEnvoi(cle);
    try {
      await appeler(chemin, corps === undefined ? { methode } : { methode, corps });
      void client.invalidateQueries({ queryKey: ["liste"] }); // la liste, ses cases et l'avancement se relisent
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    } finally {
      definirEnvoi(null);
    }
  }

  const ajouterColonne = () => {
    const titre = intitule.trim();
    if (!titre) return;
    definirIntitule("");
    void geste("colonne", "/actions-financement", "POST", { id: crypto.randomUUID(), intitule: titre, poids: 100 });
  };
  const poserPreuve = (dossier: Dossier, action: ActionFinancement, piece: string) => {
    definirPreuve(null);
    void geste(`preuve-${dossier.id}-${action.id}`, `/dossiers/${dossier.id}/actions/${action.id}`, "PATCH", {
      preuve_id: piece,
    });
  };
  const basculerGroupe = (groupe: string) =>
    definirReplies((avant) => {
      const apres = new Set(avant);
      if (!apres.delete(cleRepli(groupe))) apres.add(cleRepli(groupe));
      return apres;
    });
  const sync = (de: "gauche" | "droite", e: UIEvent<HTMLDivElement>) => {
    const autre = de === "gauche" ? droite.current : gauche.current;
    if (autre && Math.abs(autre.scrollTop - e.currentTarget.scrollTop) > 1) autre.scrollTop = e.currentTarget.scrollTop;
  };

  const gestes = {
    onChoisir: (id: string) => definirChoisi(choisi === id ? null : id),
    onReplier: basculerGroupe,
    onNouveau: () => onNouveau?.(),
  };
  const gestesAction = {
    onCocher: (dossier: string, a: ActionFinancement, faite: boolean) =>
      void geste(`case-${dossier}-${a.id}`, `/dossiers/${dossier}/actions/${a.id}`, "PATCH", { faite }),
    onPreuve: (dossier: string, a: ActionFinancement) => {
      const d = dossiers.find((x) => x.id === dossier);
      if (d) definirPreuve({ dossier: d, action: a });
    },
    onRetirer: (a: ActionFinancement) => void geste(`retire-${a.id}`, `/actions-financement/${a.id}`, "DELETE"),
  };

  return (
    <div className="tableau" role="region" aria-label={t("dyn.titre")}>
      {ecrit && (
        <div className="tableau__barre" data-choisie={choisie ? "oui" : undefined}>
          <span className="tableau__barre-etiquette">
            {choisie
              ? t("dyn.action_sur", { dossier: `${choisie.code} — ${choisie.intitule}` })
              : t("dyn.choisir_dossier")}
          </span>
          <div className="tableau__barre-champ">
            <input
              value={intitule}
              onChange={(e) => definirIntitule(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && intitule.trim()) {
                  e.preventDefault();
                  ajouterColonne();
                }
              }}
              maxLength={120}
              placeholder={t("dyn.nouvelle_colonne")}
              aria-label={t("dyn.nouvelle_colonne")}
              className="champ__saisie tableau__saisie"
            />
            <Bouton onClick={ajouterColonne} chargement={envoi === "colonne"} disabled={!intitule.trim()}>
              {t("dyn.ajouter")}
            </Bouton>
          </div>
        </div>
      )}
      {refus && <Message variante="danger">{refus}</Message>}
      {preuve && <ChoixPreuve {...preuve} onValider={poserPreuve} onFermer={() => definirPreuve(null)} />}
      <div className="tableau__cadre">
        <PanneauRedimensionnable
          etiquette={t("dyn.poignee")}
          gauche={
            <ColonnesDossier
              lignes={lignes}
              choisie={choisi}
              decimales={decimales}
              langue={i18n.language}
              gestes={gestes}
              defilementRef={gauche}
              onDefilement={(e) => sync("gauche", e)}
            />
          }
          droite={
            <ColonnesAction
              lignes={lignes}
              colonnes={colonnes}
              choisie={choisi}
              marquees={marquees}
              ecrit={ecrit}
              gestes={gestesAction}
              defilementRef={droite}
              onDefilement={(e) => sync("droite", e)}
            />
          }
        />
      </div>
    </div>
  );
}

/** Choisir la pièce du dossier qui atteste l'action : sans elle, la case reste grise. */
function ChoixPreuve({
  dossier,
  action,
  onValider,
  onFermer,
}: {
  dossier: Dossier;
  action: ActionFinancement;
  onValider: (dossier: Dossier, action: ActionFinancement, piece: string) => void;
  onFermer: () => void;
}) {
  const { t } = useTranslation();
  const [choisie, definirChoisie] = useState("");
  const { data } = useQuery({
    queryKey: ["liste", "/documents", dossier.id],
    queryFn: ({ signal }) =>
      appeler<{ lignes: { id: string; nom: string }[] }>(`/documents?dossier=${dossier.id}`, { signal }),
  });
  const pieces = data?.lignes ?? [];
  return (
    <div className="tableau__preuves" role="group" aria-label={t("dyn.preuve_choisir")}>
      <p>{t("dyn.preuve_entete", { action: action.intitule, dossier: dossier.code })}</p>
      {pieces.length === 0 ? (
        <p className="muted">{t("dyn.aucune_piece")}</p>
      ) : (
        <label className="tableau__preuves-champ">
          {t("dyn.piece")}
          <select className="champ__saisie" value={choisie} onChange={(e) => definirChoisie(e.target.value)}>
            <option value="">{t("dyn.choisir_piece")}</option>
            {pieces.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nom}
              </option>
            ))}
          </select>
        </label>
      )}
      <Bouton disabled={!choisie} onClick={() => onValider(dossier, action, choisie)}>
        {t("dyn.preuve_valider")}
      </Bouton>
      <Bouton variante="discret" onClick={onFermer}>
        {t("commun.annuler")}
      </Bouton>
    </div>
  );
}

