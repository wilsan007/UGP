import { ErreurApi, appeler } from "../api/client";
import type { Moi } from "./types";

/** Qui est connecté ? `null` quand personne : ce n'est pas une erreur, c'est l'état de départ. */
export async function lireMoi(): Promise<Moi | null> {
  try {
    return await appeler<Moi>("/moi", { sansAlerteSession: true });
  } catch (erreur) {
    if (erreur instanceof ErreurApi && erreur.statut === 401) return null;
    throw erreur;
  }
}

/** `code` : celui de l'application d'authentification, ou un code de secours. */
export function seConnecter(courriel: string, motDePasse: string, code?: string): Promise<void> {
  return appeler("/connexion", {
    methode: "POST",
    corps: { courriel, mot_de_passe: motDePasse, ...(code ? { code } : {}) },
  });
}

export function seDeconnecter(): Promise<void> {
  return appeler("/deconnexion", { methode: "POST" });
}

export function changerMotDePasse(actuel: string, nouveau: string): Promise<void> {
  return appeler("/moi/mot-de-passe", { methode: "POST", corps: { actuel, nouveau } });
}

/** Crée un nouveau secret et rend son adresse `otpauth://…`, à dessiner ici même et nulle part ailleurs. */
export async function preparerDoubleFacteur(): Promise<string> {
  return (await appeler<{ adresse: string }>("/moi/double-facteur", { methode: "POST", corps: {} })).adresse;
}

export function confirmerDoubleFacteur(code: string): Promise<void> {
  return appeler("/moi/double-facteur", { methode: "POST", corps: { code } });
}

/** Dix nouveaux codes, montrés une seule fois ; les précédents cessent de marcher. */
export async function creerCodesSecours(): Promise<string[]> {
  return (await appeler<{ codes: string[] }>("/moi/codes-secours", { methode: "POST", corps: {} })).codes;
}
