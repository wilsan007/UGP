import type { Moi, Role } from "./types";

/**
 * Faut-il MONTRER ceci à cette personne ? Une question d'interface, jamais de sécurité : le serveur
 * revérifie chaque demande (« l'interface masque, elle ne protège pas »).
 */
export function aRole(moi: Moi | null | undefined, ...roles: Role[]): boolean {
  return moi ? roles.includes(moi.role) : false;
}

/** Les rôles qui ne travaillent qu'avec un code à usage unique (ROLES_AVEC_CODE, côté serveur). */
export function avecCode(moi: Moi | null | undefined): boolean {
  return aRole(moi, "administrateur", "gestionnaire", "decideur", "responsable_entite");
}
