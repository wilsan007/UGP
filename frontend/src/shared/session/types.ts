/** Ce que renvoie `GET /api/moi`. Voir backend/ugp/vues/noyau.py. */

export type Role = "administrateur" | "gestionnaire" | "decideur" | "responsable_entite" | "point_focal" | "lecteur";

/** Ce que le compte doit encore faire avant d'utiliser l'application. */
export type Etape = "MOT_DE_PASSE_A_CHANGER" | "DOUBLE_FACTEUR_REQUIS";

export interface Moi {
  id: string;
  nom: string;
  fonction: string;
  role: Role;
  /** Son organisation (le tenant) : il ne voit rien des autres. */
  organisation: string;
  langue: string;
  /** Rattaché à l'administration centrale (sinon : à un ministère). */
  centrale: boolean;
  /** Son ministère : ses projets sont ceux qu'il met à jour. */
  entite_id: string;
  etape: Etape | null;
}
