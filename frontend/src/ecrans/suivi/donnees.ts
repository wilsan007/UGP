import { useQuery } from "@tanstack/react-query";

import { appeler } from "../../shared/api/client";
import { aRole } from "../../shared/session/droits";
import { useMoi } from "../../shared/session/moi";
import type { Chez } from "../dossiers/donnees";

/** Ce que rend l'API. Voir backend/ugp/vues/taches.py. */
export const STATUTS = ["a_faire", "en_cours", "a_corriger", "faite", "annulee"] as const;
export type StatutTache = (typeof STATUTS)[number];
/** Ce qu'une tâche bloque tant qu'elle n'est pas faite ; une condition de l'accord, ou un préalable du projet. */
export const MOMENTS_ACCORD = ["entree_vigueur", "premier_versement", "engagement"] as const;
export type Moment = (typeof MOMENTS_ACCORD)[number] | "execution";
export type GenreEchange = "echange" | "faite" | "renvoyee" | "annulee";

/** Une action d'une tâche : une étape qu'on coche avant sa finalisation (comme les actions de Compta). */
export interface ActionTache {
  id: string;
  numero: number;
  intitule: string;
  /** Sa part dans l'avancement de la tâche, de 1 à 100. */
  poids: number;
  faite: boolean;
  faite_le: string | null;
}

/** Une étape du circuit d'une tâche, lue dans la tâche elle-même. */
export interface EtapeCircuit {
  cle: "ouverte" | "echanges" | "preuve";
  fait: boolean;
}

export interface Tache {
  id: string;
  entite_id: string;
  entite_nom: string;
  projet_id: string | null;
  dossier_id: string | null;
  /** Le code du projet ou du dossier. */
  rattachement: string;
  cle_activite: string | null;
  activite: string | null;
  intitule: string;
  piece_attendue: string;
  condition: Moment | null;
  responsable: string;
  echeance: string;
  en_retard: boolean;
  statut: StatutTache;
  chez: Chez;
  evenements: number;
  renvois: number;
  /** La preuve : présente si et seulement si la tâche est faite. */
  document_id: string | null;
  document_nom: string | null;
  faite_le: string | null;
  bouge_le: string;
  /** Les étapes franchies : ouverte, échangée, pièce déposée. */
  circuit: EtapeCircuit[];
  /** Les actions libres de la tâche, dans leur ordre. */
  actions: ActionTache[];
  /** La part des actions faites, pondérée par leur poids ; vide quand la tâche n'a pas d'action. */
  avancement: number | null;
}

export interface Echange {
  id: string;
  numero: number;
  genre: GenreEchange;
  chez: Chez;
  note: string;
  document_id: string | null;
  document_nom: string | null;
  par_nom: string;
  cree_le: string;
}

export interface Bilan {
  total: number;
  faites: number;
  a_corriger: number;
  en_retard: number;
}

export const fermee = (t: Pick<Tache, "statut">) => t.statut === "faite" || t.statut === "annulee";

/** Ce que montrent les boutons ; la base revérifie chaque geste. */
export function useDroitsTaches() {
  const { data: moi } = useMoi();
  const gestion = (moi?.centrale ?? false) && aRole(moi, "gestionnaire");
  const saisit = (entite: string) => moi?.entite_id === entite && aRole(moi, "gestionnaire", "responsable_entite", "point_focal");
  return {
    /** Ouvrir une tâche depuis le tableau général : chacun y choisit parmi ses projets. */
    cree: gestion || (moi?.entite_id !== undefined && !moi?.centrale && aRole(moi, "responsable_entite", "point_focal")),
    /** Suivre : créer, noter un échange, annuler. */
    suit: (entite: string) => gestion || saisit(entite),
    /** Annuler : lever une condition revient à la centrale. */
    annule: (t: Pick<Tache, "entite_id" | "condition">) => gestion || (t.condition === null && saisit(t.entite_id)),
    /** Écrire les conditions d'un accord. */
    conditions: gestion,
    /** Déposer la preuve : l'entité qui mène le projet, la centrale pour un dossier. */
    depose: (t: Pick<Tache, "entite_id" | "dossier_id">) => (t.dossier_id ? gestion : saisit(t.entite_id)),
    /** Renvoyer pour correction : celui qui contrôle, pas celui qui saisit. */
    renvoie: (entite: string) =>
      ((moi?.centrale ?? false) && aRole(moi, "gestionnaire", "decideur")) || (moi?.entite_id === entite && aRole(moi, "responsable_entite")),
  };
}

export const useEchanges = (id: string) =>
  useQuery({
    queryKey: ["liste", `/taches/${id}/evenements`],
    queryFn: ({ signal }) => appeler<{ lignes: Echange[]; total: number }>(`/taches/${id}/evenements`, { signal }),
  });

export const useBilan = (filtre: string) =>
  useQuery({
    queryKey: ["liste", `/taches/bilan${filtre}`],
    queryFn: ({ signal }) => appeler<Bilan>(`/taches/bilan${filtre}`, { signal }),
  });

/** Une tâche telle que la rend le plan du PTBA : ce qu'il faut pour lire une ligne et son état. */
export interface TacheDuPlan {
  id: string;
  intitule: string;
  statut: StatutTache;
  chez: Chez;
  echeance: string;
  responsable: string;
  en_retard: boolean;
  document_id: string | null;
}

/** Une activité du plan annuel, dans l'ordre du PTBA, avec la ou les tâches qui la suivent. */
export interface ActiviteDuPlan {
  cle: string;
  /** Le code du plan, « 2026-3 » : l'année et le numéro de l'activité. */
  code: string;
  intitule: string;
  responsable: string;
  trimestre_debut: number;
  trimestre_fin: number;
  /** Le dernier jour du trimestre où l'activité doit être finie. */
  echeance: string;
  taches: TacheDuPlan[];
}

export interface AnneeDuPlan {
  annee: number;
  version: number;
  activites: ActiviteDuPlan[];
  faites: number;
  total: number;
}

export interface PlanDuProjet {
  annees: AnneeDuPlan[];
  /** Les tâches du projet qui ne suivent aucune activité du plan. */
  hors_plan: TacheDuPlan[];
  a_reprendre: number;
}

export const usePlanTaches = (projet: string) =>
  useQuery({
    queryKey: ["liste", `/taches/plan?projet=${projet}`],
    queryFn: ({ signal }) => appeler<PlanDuProjet>(`/taches/plan?projet=${projet}`, { signal }),
  });
