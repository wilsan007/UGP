import { aRole } from "../../shared/session/droits";
import { useMoi } from "../../shared/session/moi";
import type { Role } from "../../shared/session/types";

/** Ce que rend backend/ugp/vues/comptes.py et les entités de referentiels.py. */
export interface Utilisateur {
  id: string;
  courriel: string;
  nom_complet: string;
  fonction: string;
  entite_id: string;
  entite_nom: string;
  role: Role;
  is_active: boolean;
  last_login: string | null;
}
export interface Entite {
  id: string;
  code: string;
  nom: string;
  type: "centrale" | "ministere" | "agence";
  actif: boolean;
}
export interface EtapeCircuit {
  id: string;
  rang: number;
  libelle: string;
  cote: "entite" | "centrale";
  role: Role;
}
export interface LigneAudit {
  id: number;
  survenu_le: string;
  acteur: string | null;
  adresse_ip: string | null;
  action: "INSERT" | "UPDATE" | "DELETE" | "SELECT";
  table_nom: string;
  objet: string | null;
  changements: { champ: string; avant: unknown; apres: unknown; avant_nom: string | null; apres_nom: string | null }[];
}

/** Une ligne du journal des connexions (backend/ugp/vues/comptes.py, `connexions`). */
export interface LigneConnexion {
  id: string;
  utilisateur_id: string | null;
  acteur: string | null;
  debut: string;
  derniere_activite: string;
  fin: string | null;
  ferme_par: "deconnexion" | "expiration" | null;
  adresse_ip: string | null;
  agent: string;
  resultat: "reussie" | "refusee";
  motif: string;
  nb_requetes: number;
  expiree: boolean;
  duree_secondes: number;
}

export const ROLES: Role[] = ["administrateur", "gestionnaire", "decideur", "responsable_entite", "point_focal", "lecteur"];
export const ROLES_SIGNATAIRES: Role[] = ["responsable_entite", "gestionnaire", "decideur"];
export const TYPES_ENTITE = ["centrale", "ministere", "agence"] as const;

/** L'administrateur tient tout l'écran ; le décideur n'y lit que l'audit. */
export function useEstAdministrateur(): boolean {
  const { data: moi } = useMoi();
  return !!moi && moi.centrale && aRole(moi, "administrateur");
}
